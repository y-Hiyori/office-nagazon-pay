-- 20261207000000_fix_point_serial_redeem.sql
-- ポイントコード入力（アンケート報酬など）が「通信に失敗しました」で必ず失敗する不具合の修正
--
-- 原因：point_transactions.kind は NOT NULL（初期値なし）だが、
--       point_serial_redeem が kind を入れていなかったため、履歴の追加で毎回エラーになり
--       処理全体が取り消されていた（ポイントも付かない）。
-- 対応：既存の履歴と同じく kind = type、points = amount も入れる。

create or replace function public.point_serial_redeem(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_code    text;
  r         public.point_serials;
  v_balance integer;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'LOGIN_REQUIRED');
  end if;

  -- 大文字化し、ハイフン・空白などを除く
  v_code := regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
  if v_code = '' then
    return jsonb_build_object('ok', false, 'error', 'EMPTY');
  end if;

  select * into r from public.point_serials where code = v_code for update;
  if r.code is null then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  end if;
  if r.redeemed_at is not null then
    return jsonb_build_object('ok', false, 'error', 'ALREADY_USED');
  end if;

  update public.point_serials
     set redeemed_by = v_uid, redeemed_at = now()
   where code = v_code;

  update public.points_wallet
     set balance = coalesce(balance, 0) + r.points, updated_at = now()
   where user_id = v_uid;
  if not found then
    insert into public.points_wallet (user_id, balance, updated_at)
    values (v_uid, r.points, now());
  end if;

  select coalesce(balance, 0) into v_balance from public.points_wallet where user_id = v_uid;

  insert into public.point_transactions
    (user_id, kind, type, amount, points, balance_after, description, created_at)
  values
    (v_uid, 'earn', 'earn', r.points, r.points, v_balance,
     format('ポイントコード入力で %s pt 獲得', r.points), now());

  return jsonb_build_object('ok', true, 'points', r.points, 'balance', v_balance);
end;
$$;

revoke all on function public.point_serial_redeem(text) from public, anon;
grant execute on function public.point_serial_redeem(text) to authenticated;
