-- v58: 不具合修正（レビューで見つかったもの）
-- 1) 「合計◯個限定」セールの残数（products.sale_remaining）を、
--    セール価格で買った分（order_items.is_sale = true）だけ減らすようにする。
--    これまでは注文の数量すべてで減らしていたため、セール開始前・停止中・終了後に
--    通常価格で買われた分まで残数が減っていた。
--    （キャンセル時の戻し apply_order_cancel は以前から is_sale の分だけ戻している）
-- 2) ポイント使用 points_use_for_order で財布の行をロックし、
--    同時に呼ばれても残高を二重に引いたりマイナスにしたりしないようにする。
-- 実行場所：Supabase Dashboard → SQL Editor
-- ※ 関数の中身を置き換えるだけで、データは変更しません。

-- ---------- 1) consume_lots_for_order ----------
create or replace function public.consume_lots_for_order(p_order_id uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  l record;
  v_left  integer;
  v_count integer := 0;
begin
  -- すでに消費済みなら何もしない（画面の再読み込みでも二重に減らない）
  if exists (select 1 from public.orders o
              where o.id = p_order_id and o.lots_consumed_at is not null) then
    return json_build_object('ok', true, 'skipped', true);
  end if;

  for r in
    select oi.product_id as product_id,
           sum(greatest(0, coalesce(oi.quantity, 0)))::integer as qty
      from public.order_items oi
     where oi.order_id = p_order_id
       and oi.product_id is not null
     group by oi.product_id
  loop
    v_left := coalesce(r.qty, 0);
    continue when v_left <= 0;

    for l in
      select id,
             coalesce(remaining, 0) as remaining,
             coalesce(cost, 0)      as cost,
             (sale_price is not null) as is_sale
        from public.product_lots
       where product_id = r.product_id
         and coalesce(remaining, 0) > 0
       order by (sale_price is not null) desc,
                expiry_date asc nulls last,
                created_at asc
    loop
      exit when v_left <= 0;

      if l.remaining <= v_left then
        insert into public.order_lot_consumptions (order_id, product_id, lot_id, cost, qty, sale)
        values (p_order_id, r.product_id, l.id, l.cost, l.remaining, l.is_sale)
        on conflict (order_id, lot_id) do nothing;

        delete from public.product_lots where id = l.id;
        v_left  := v_left - l.remaining;
        v_count := v_count + 1;
      else
        insert into public.order_lot_consumptions (order_id, product_id, lot_id, cost, qty, sale)
        values (p_order_id, r.product_id, l.id, l.cost, v_left, l.is_sale)
        on conflict (order_id, lot_id) do nothing;

        update public.product_lots
           set remaining = remaining - v_left, updated_at = now()
         where id = l.id;
        v_left  := 0;
        v_count := v_count + 1;
      end if;
    end loop;

    -- ロットが足りない分は商品の標準原価で記録（原価を追えるようにする）
    if v_left > 0
       and not exists (
         select 1 from public.order_lot_consumptions c
          where c.order_id = p_order_id
            and c.product_id = r.product_id
            and c.lot_id is null
       ) then
      insert into public.order_lot_consumptions (order_id, product_id, lot_id, cost, qty, sale)
      select p_order_id, r.product_id, null, coalesce(p.cost, 0), v_left, false
        from public.products p where p.id = r.product_id;
    end if;
  end loop;

  -- 残り0のロットは残さない
  delete from public.product_lots l
   using public.order_items oi
   where oi.order_id = p_order_id
     and l.product_id = oi.product_id
     and coalesce(l.remaining, 0) <= 0;

  -- 「合計◯個限定」セールの残りを消費（セール価格で買った分だけ。per_order は在庫がある限り続く）
  --   v58 以前は通常価格で買った分（セール期間外・停止中・セール個数を超えた分）まで減らしていた
  update public.products p
     set sale_remaining = greatest(
           0,
           coalesce(p.sale_remaining, 0)
           - least(
               coalesce((
                 select sum(greatest(0, coalesce(oi.quantity, 0)))
                   from public.order_items oi
                  where oi.order_id = p_order_id and oi.product_id = p.id
                    and coalesce(oi.is_sale, false)   -- v58：セール価格で買った分だけ
               ), 0),
               coalesce(p.sale_remaining, 0)
             )
         )
   where p.sale_price is not null
     and coalesce(p.sale_mode, 'total') = 'total'
     and coalesce(p.sale_remaining, 0) > 0
     and exists (select 1 from public.order_items oi
                  where oi.order_id = p_order_id and oi.product_id = p.id
                    and coalesce(oi.is_sale, false));

  update public.orders set lots_consumed_at = now() where id = p_order_id;

  return json_build_object('ok', true, 'lots_consumed', v_count);
end;
$$;

revoke execute on function public.consume_lots_for_order(uuid) from public, anon, authenticated;
grant execute on function public.consume_lots_for_order(uuid) to service_role;

-- ---------- 2) points_use_for_order ----------
create or replace function public.points_use_for_order(p_order_id uuid, p_points integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_points integer;
  v_balance integer;
begin
  select user_id into v_user from orders where id = p_order_id;
  if v_user is null then
    return false;
  end if;

  v_points := greatest(0, coalesce(p_points, 0));
  if v_points = 0 then
    return true;
  end if;

  -- v58：財布の行をロック（同じ人の処理が同時に走っても順番に処理する）
  select coalesce(balance, 0) into v_balance
    from points_wallet
   where user_id = v_user
   for update;

  -- 二重使用防止：この注文の使用履歴が既にあれば何もしない（ロック取得後に確認）
  perform 1 from point_transactions
   where user_id = v_user and order_id = p_order_id and type = 'use';
  if found then
    return true;
  end if;

  -- 残高チェック
  if v_points > coalesce(v_balance, 0) then
    raise exception 'INSUFFICIENT_POINTS';
  end if;

  -- 差し引き
  update points_wallet
     set balance = balance - v_points, updated_at = now()
   where user_id = v_user
  returning balance into v_balance;

  -- 履歴記録
  insert into point_transactions (user_id, type, amount, balance_after, order_id, description, created_at)
  values (v_user, 'use', -v_points, v_balance, p_order_id,
          format('決済で %s pt 使用', v_points), now());

  return true;
end;
$$;

revoke execute on function public.points_use_for_order(uuid, integer) from public, anon, authenticated;
grant execute on function public.points_use_for_order(uuid, integer) to service_role;

notify pgrst, 'reload schema';
