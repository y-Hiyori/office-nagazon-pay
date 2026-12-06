-- v58: 不具合修正（レビューで見つかったもの）
-- ※ 本番DBの現在の関数定義（2026-12-06 時点、リポジトリの v36 / points_history_v1 とは異なる）をもとに、
--   必要な箇所だけを変えています。
-- 1) consume_lots_for_order：「合計◯個限定」セールの残数（products.sale_remaining）を、
--    セール価格で買った分（order_items.is_sale = true）だけ減らす。
--    これまでは注文の数量すべてで減らしていたため、セール開始前・停止中・終了後に
--    通常価格で買われた分まで残数が減っていた。
--    （キャンセル時の戻し apply_order_cancel は以前から is_sale の分だけ戻している）
-- 2) points_use_for_order：財布の行をロックし、同時に呼ばれても
--    残高を二重に引いたりマイナスにしたりしないようにする。
-- 実行場所：Supabase Dashboard → SQL Editor
-- ※ 関数の中身を置き換えるだけで、データは変更しません。

-- ---------- 1) consume_lots_for_order ----------
CREATE OR REPLACE FUNCTION public.consume_lots_for_order(p_order_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r record;
  l record;
  v_left integer;
  v_count integer := 0;
  v_sale integer := 0;
  v_pids bigint[] := '{}';
begin
  -- すでに処理済みなら何もしない（再読み込みでも二重に減らない）
  if exists (select 1 from public.orders o where o.id = p_order_id and o.lots_consumed_at is not null) then
    return json_build_object('ok', true, 'skipped', true, 'reason', 'already');
  end if;
  if not exists (select 1 from public.orders o where o.id = p_order_id) then
    return json_build_object('ok', true, 'skipped', true, 'reason', 'no_order');
  end if;

  -- 商品ごとにロットを消費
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
    v_pids := v_pids || r.product_id;

    for l in
      select id as lot_id,
             coalesce(remaining, 0) as rem,
             coalesce(cost, 0) as lot_cost,
             (sale_price is not null) as is_sale
        from public.product_lots
       where product_id = r.product_id
         and coalesce(remaining, 0) > 0
       order by (sale_price is not null) desc, expiry_date asc nulls last, created_at asc
    loop
      exit when v_left <= 0;
      if l.rem <= v_left then
        insert into public.order_lot_consumptions (order_id, product_id, lot_id, cost, qty, sale)
        values (p_order_id, r.product_id, l.lot_id, l.lot_cost, l.rem, l.is_sale)
        on conflict (order_id, lot_id) do nothing;
        delete from public.product_lots where id = l.lot_id;
        v_left := v_left - l.rem;
        v_count := v_count + 1;
      else
        insert into public.order_lot_consumptions (order_id, product_id, lot_id, cost, qty, sale)
        values (p_order_id, r.product_id, l.lot_id, l.lot_cost, v_left, l.is_sale)
        on conflict (order_id, lot_id) do nothing;
        update public.product_lots set remaining = remaining - v_left, updated_at = now() where id = l.lot_id;
        v_left := 0;
        v_count := v_count + 1;
      end if;
    end loop;

    -- ロットが足りない分は商品の標準原価で記録
    if v_left > 0 and not exists (
      select 1 from public.order_lot_consumptions c
       where c.order_id = p_order_id and c.product_id = r.product_id and c.lot_id is null
    ) then
      insert into public.order_lot_consumptions (order_id, product_id, lot_id, cost, qty, sale)
      select p_order_id, r.product_id, null, greatest(0, coalesce(p.cost, 0)), v_left, false
        from public.products p where p.id = r.product_id;
    end if;
  end loop;

  -- 残り0のロットは残さない（別名を使わない安全な形）
  if array_length(v_pids, 1) is not null then
    delete from public.product_lots pl
     where pl.product_id = any(v_pids) and coalesce(pl.remaining, 0) <= 0;
  end if;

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
                    and coalesce(oi.is_sale, false)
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
$function$;

revoke execute on function public.consume_lots_for_order(uuid) from public, anon, authenticated;
grant execute on function public.consume_lots_for_order(uuid) to service_role;

-- ---------- 2) points_use_for_order ----------
CREATE OR REPLACE FUNCTION public.points_use_for_order(p_order_id uuid, p_points integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user uuid;
  v_points integer;
  v_balance integer;
begin
  select user_id into v_user from public.orders where id = p_order_id;
  if v_user is null then
    return false;
  end if;

  v_points := greatest(0, coalesce(p_points, 0));
  if v_points = 0 then
    return true;
  end if;

  -- v58：財布の行をロック（同じ人の処理が同時に走っても順番に処理する）
  select coalesce(balance, 0) into v_balance
    from public.points_wallet
   where user_id = v_user
   for update;

  -- 二重使用防止（ロック取得後に確認）
  perform 1 from public.point_transactions
   where user_id = v_user and order_id = p_order_id and coalesce(type, kind, '') = 'use';
  if found then
    return true;
  end if;

  if v_points > coalesce(v_balance, 0) then
    raise exception 'INSUFFICIENT_POINTS';
  end if;

  update public.points_wallet
     set balance = balance - v_points, updated_at = now()
   where user_id = v_user;

  select coalesce(balance, 0) into v_balance from public.points_wallet where user_id = v_user;

  perform public.points_insert_tx(
    v_user, 'use', -v_points, v_balance, p_order_id,
    format('決済で %s pt 使用', v_points)
  );

  return true;
end;
$function$;

revoke execute on function public.points_use_for_order(uuid, integer) from public, anon, authenticated;
grant execute on function public.points_use_for_order(uuid, integer) to service_role;

notify pgrst, 'reload schema';
