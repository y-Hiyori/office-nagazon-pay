-- ============================================================
-- v60 の確認用：本番のデータを変えずに、動きだけを確かめます。
-- 最後に ROLLBACK するので、作ったテーブルや記録は残りません。
-- 成功すると result に「OK」と出ます。1つでも違えばエラーで止まります。
-- 実行場所：Supabase Dashboard → SQL Editor（全体を一度に実行）
-- ============================================================
begin;

-- ============================================================
-- v60: 新しいゲーム（ネオンスイング / おかしドロップ）のランキング
--   ・ゲームごとに、1人1件だけ（自己ベスト）を記録する
--   ・同じ端末は同じ人として扱う
--       名前を変えても、ログインしてもしなくても、記録は増えない
--       ゲストで遊んだ端末でログインすると、記録はアカウントにまとまる
--       別のアカウントの端末になっているときは、記録しない
--   ・景品の受け取り方に「ポイントコード」を追加（会員だけ・1人1回）
--   ・テーブルは外から直接さわれない。書き込みは arcade_submit_score だけ
-- 以前のゲームの記録（game_scores）は変更しません。
-- 実行場所：Supabase Dashboard → SQL Editor
-- ※ 先に supabase_v60_arcade_test.sql で確認できます（確認後に元へ戻ります）
-- ============================================================

create table if not exists public.arcade_players (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete cascade,
  display_name text not null default 'ゲスト',
  created_at timestamptz not null default now()
);

create table if not exists public.arcade_devices (
  device_hash text primary key,
  player_id uuid not null references public.arcade_players(id) on delete cascade
);
create index if not exists arcade_devices_player_idx on public.arcade_devices (player_id);

create table if not exists public.arcade_scores (
  player_id uuid not null references public.arcade_players(id) on delete cascade,
  game text not null check (game in ('swing', 'drop')),
  score integer not null check (score >= 0),
  updated_at timestamptz not null default now(),
  primary key (player_id, game)
);
create index if not exists arcade_scores_rank_idx on public.arcade_scores (game, score desc, updated_at);

alter table public.arcade_players enable row level security;
alter table public.arcade_devices enable row level security;
alter table public.arcade_scores enable row level security;
revoke all on public.arcade_players, public.arcade_devices, public.arcade_scores from public, anon, authenticated;

-- ---------- 景品：対象のゲームと、受け取り方「ポイントコード」を追加 ----------
alter table public.coupon_rewards add column if not exists reward_points integer;
comment on column public.coupon_rewards.reward_points is '受け取り方が points のときに付くポイント数';

alter table public.coupon_rewards drop constraint if exists coupon_rewards_difficulty_chk;
alter table public.coupon_rewards
  add constraint coupon_rewards_difficulty_chk
  check (difficulty in ('any', 'easy', 'normal', 'hard', 'swing', 'drop'));

alter table public.coupon_rewards drop constraint if exists coupon_rewards_display_mode_chk;
alter table public.coupon_rewards
  add constraint coupon_rewards_display_mode_chk
  check (display_mode in ('qr', 'code', 'points'));

alter table public.coupon_rewards drop constraint if exists coupon_rewards_points_chk;
alter table public.coupon_rewards
  add constraint coupon_rewards_points_chk
  check (display_mode <> 'points' or (coalesce(reward_points, 0) between 1 and 10000 and difficulty in ('swing', 'drop')));

grant select (reward_points) on public.coupon_rewards to anon, authenticated;

-- 管理画面用の一覧に、追加した列を含める
create or replace view public.coupon_rewards_admin as
select r.* from public.coupon_rewards r where public.is_admin();

-- 景品のポイントコードを渡した記録（1人1回）
create table if not exists public.arcade_point_claims (
  reward_id uuid not null references public.coupon_rewards(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null,
  points integer not null,
  created_at timestamptz not null default now(),
  primary key (reward_id, user_id)
);
alter table public.arcade_point_claims enable row level security;
revoke all on public.arcade_point_claims from public, anon, authenticated;

-- ---------- この端末・アカウントの「人」を決める（内部用） ----------
-- 別のアカウントが使っている端末なら null を返す。p_name が null なら名前は変えない。
create or replace function public._arcade_player(p_device_id text, p_name text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_device text := encode(sha256(convert_to(p_device_id, 'UTF8')), 'hex');
  v_name text := nullif(left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 20), '');
  v_dev_player uuid;
  v_dev_user uuid;
  v_player uuid;
begin
  -- 同時に送られても二重に登録しない
  perform pg_advisory_xact_lock(hashtextextended('arcade_player', 0));

  select d.player_id, pl.user_id into v_dev_player, v_dev_user
    from public.arcade_devices d
    join public.arcade_players pl on pl.id = d.player_id
   where d.device_hash = v_device;

  if v_uid is null then
    -- ゲスト：この端末の人（アカウントにまとまっていれば、そのアカウント）
    v_player := v_dev_player;
    if v_player is null then
      insert into public.arcade_players (display_name) values (coalesce(v_name, 'ゲスト')) returning id into v_player;
    elsif v_dev_user is null and v_name is not null then
      update public.arcade_players set display_name = v_name where id = v_player;
    end if;
  else
    if v_dev_user is not null and v_dev_user <> v_uid then return null; end if;

    select pl.id into v_player from public.arcade_players pl where pl.user_id = v_uid;

    if v_player is null and v_dev_player is not null then
      v_player := v_dev_player;
      update public.arcade_players set user_id = v_uid where id = v_player;
    elsif v_player is null then
      insert into public.arcade_players (user_id) values (v_uid) returning id into v_player;
    elsif v_dev_player is not null and v_dev_player <> v_player then
      -- この端末のゲスト記録を、アカウントの記録にまとめる（高い方を残す）
      insert into public.arcade_scores as s (player_id, game, score, updated_at)
        select v_player, g.game, g.score, g.updated_at
          from public.arcade_scores g where g.player_id = v_dev_player
      on conflict (player_id, game) do update
        set score = excluded.score, updated_at = excluded.updated_at
        where excluded.score > s.score;
      update public.arcade_devices set player_id = v_player where player_id = v_dev_player;
      delete from public.arcade_players where id = v_dev_player;
    end if;
    if v_name is not null then
      update public.arcade_players set display_name = v_name where id = v_player;
    end if;
  end if;

  insert into public.arcade_devices (device_hash, player_id) values (v_device, v_player)
  on conflict (device_hash) do update set player_id = excluded.player_id;
  return v_player;
end;
$$;

-- ---------- スコアの登録 ----------
create or replace function public.arcade_submit_score(
  p_game text, p_score integer, p_device_id text, p_name text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_player uuid;
  v_old integer;
  v_best integer;
  v_rank bigint;
begin
  if p_game is null or p_game not in ('swing', 'drop') then
    return jsonb_build_object('ok', false, 'error', 'invalid game');
  end if;
  if p_score is null or p_score < 0 or p_score > 10000000 then
    return jsonb_build_object('ok', false, 'error', 'invalid score');
  end if;
  if length(coalesce(p_device_id, '')) not between 16 and 200 then
    return jsonb_build_object('ok', false, 'error', 'invalid device');
  end if;

  v_player := public._arcade_player(p_device_id, coalesce(p_name, 'ゲスト'));
  if v_player is null then
    return jsonb_build_object('ok', true, 'recorded', false, 'reason', 'other_account');
  end if;

  select s.score into v_old from public.arcade_scores s where s.player_id = v_player and s.game = p_game;

  insert into public.arcade_scores as s (player_id, game, score) values (v_player, p_game, p_score)
  on conflict (player_id, game) do update
    set score = excluded.score, updated_at = now()
    where excluded.score > s.score;

  v_best := greatest(coalesce(v_old, 0), p_score);
  select count(*) + 1 into v_rank from public.arcade_scores s where s.game = p_game and s.score > v_best;

  return jsonb_build_object('ok', true, 'recorded', true,
    'updated', v_old is null or p_score > v_old, 'best', v_best, 'rank', v_rank);
end;
$$;

-- ---------- 景品のポイントコードを受け取る ----------
-- 会員だけ・1人1回。点数は送られてきた値ではなく、記録済みの自己ベストで判定する。
-- 受け取り済みなら、同じコードをもう一度見せる。
create or replace function public.arcade_claim_points(p_reward_id uuid, p_device_id text) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_player uuid;
  v_best integer;
  v_code text;
  v_points integer;
  r public.coupon_rewards;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'LOGIN_REQUIRED'); end if;
  if length(coalesce(p_device_id, '')) not between 16 and 200 then
    return jsonb_build_object('ok', false, 'error', 'INVALID_DEVICE');
  end if;

  v_player := public._arcade_player(p_device_id, null);

  select c.code, c.points into v_code, v_points
    from public.arcade_point_claims c where c.reward_id = p_reward_id and c.user_id = v_uid;
  if v_code is not null then
    return jsonb_build_object('ok', true, 'code', v_code, 'points', v_points, 'already', true,
      'used', exists (select 1 from public.point_serials ps where ps.code = v_code and ps.redeemed_at is not null));
  end if;

  select * into r from public.coupon_rewards cr where cr.id = p_reward_id;
  if r.id is null or r.is_active is not true or r.display_mode <> 'points' or coalesce(r.reward_points, 0) <= 0
     or r.difficulty not in ('swing', 'drop')
     or (r.valid_from is not null and r.valid_from > now())
     or (r.valid_to is not null and r.valid_to < now()) then
    return jsonb_build_object('ok', false, 'error', 'NOT_AVAILABLE');
  end if;
  if v_player is null then return jsonb_build_object('ok', false, 'error', 'OTHER_ACCOUNT'); end if;

  select s.score into v_best from public.arcade_scores s where s.player_id = v_player and s.game = r.difficulty;
  if v_best is null or v_best < coalesce(r.score_threshold, 0) then
    return jsonb_build_object('ok', false, 'error', 'NOT_ELIGIBLE');
  end if;

  for i in 1..5 loop
    v_code := 'PT' || public._random_code(12);
    begin
      insert into public.point_serials (code, points) values (v_code, r.reward_points);
      exit;
    exception when unique_violation then
      if i = 5 then raise; end if;
    end;
  end loop;
  insert into public.arcade_point_claims (reward_id, user_id, code, points) values (r.id, v_uid, v_code, r.reward_points);

  return jsonb_build_object('ok', true, 'code', v_code, 'points', r.reward_points, 'already', false, 'used', false);
end;
$$;

-- ---------- ランキング（名前・点数・自分かどうかだけを返す） ----------
create or replace function public.arcade_ranking(
  p_game text, p_limit integer default 50, p_device_id text default null
) returns table (place bigint, display_name text, score integer, mine boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select rank() over (order by s.score desc),
         pl.display_name,
         s.score,
         coalesce(pl.user_id = auth.uid(), false) or exists (
           select 1 from public.arcade_devices d
            where d.player_id = pl.id
              and d.device_hash = encode(sha256(convert_to(coalesce(p_device_id, ''), 'UTF8')), 'hex'))
    from public.arcade_scores s
    join public.arcade_players pl on pl.id = s.player_id
   where s.game = p_game
   order by s.score desc, s.updated_at
   limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

-- ---------- 管理者用 ----------
create or replace function public.arcade_admin_scores(
  p_game text default null, p_q text default null, p_from date default null, p_to date default null, p_limit integer default 200
) returns table (player_id uuid, game text, display_name text, score integer, is_guest boolean, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'not allowed'; end if;
  return query
  select s.player_id, s.game, pl.display_name, s.score, pl.user_id is null, s.updated_at
    from public.arcade_scores s
    join public.arcade_players pl on pl.id = s.player_id
   where (p_game is null or s.game = p_game)
     and (coalesce(p_q, '') = '' or position(lower(p_q) in lower(pl.display_name)) > 0)
     and (p_from is null or s.updated_at >= p_from::timestamp at time zone 'Asia/Tokyo')
     and (p_to is null or s.updated_at < (p_to + 1)::timestamp at time zone 'Asia/Tokyo')
   order by s.updated_at desc
   limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end;
$$;

create or replace function public.arcade_admin_delete(p_player uuid, p_game text) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_n integer;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'not allowed'; end if;
  delete from public.arcade_scores s where s.player_id = p_player and s.game = p_game;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

create or replace function public.arcade_admin_delete_range(p_game text, p_from date, p_to date) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_n integer;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'not allowed'; end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'invalid range'; end if;
  delete from public.arcade_scores s
   where (p_game is null or s.game = p_game)
     and s.updated_at >= p_from::timestamp at time zone 'Asia/Tokyo'
     and s.updated_at < (p_to + 1)::timestamp at time zone 'Asia/Tokyo';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke execute on function
  public._arcade_player(text, text),
  public.arcade_claim_points(uuid, text),
  public.arcade_submit_score(text, integer, text, text),
  public.arcade_ranking(text, integer, text),
  public.arcade_admin_scores(text, text, date, date, integer),
  public.arcade_admin_delete(uuid, text),
  public.arcade_admin_delete_range(text, date, date) from public, anon, authenticated;
grant execute on function
  public.arcade_submit_score(text, integer, text, text),
  public.arcade_ranking(text, integer, text) to anon, authenticated;
grant execute on function
  public.arcade_claim_points(uuid, text),
  public.arcade_admin_scores(text, text, date, date, integer),
  public.arcade_admin_delete(uuid, text),
  public.arcade_admin_delete_range(text, date, date) to authenticated;

do $$
declare
  r jsonb; n integer;
  d1 text := 'v60-test-device-000001'; d2 text := 'v60-test-device-000002';
  ua uuid; ub uuid; rw uuid; c text;
begin
  select id into ua from auth.users order by created_at limit 1;
  select id into ub from auth.users order by created_at offset 1 limit 1;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  r := public.arcade_submit_score('swing', 100, d1, 'A');
  assert (r->>'updated')::boolean and (r->>'best')::int = 100, '1: first score ' || r;
  r := public.arcade_submit_score('swing', 50, d1, 'B');
  assert not (r->>'updated')::boolean and (r->>'best')::int = 100, '2: lower score ' || r;
  r := public.arcade_submit_score('swing', 300, d1, 'C');
  assert (r->>'best')::int = 300, '3: higher score ' || r;
  r := public.arcade_submit_score('drop', 70, d1, 'C');
  select count(*) into n from public.arcade_players;  assert n = 1, '4: one player per device';
  select count(*) into n from public.arcade_scores;   assert n = 2, '5: one score per game';
  select count(*) into n from public.arcade_ranking('swing', 50, d1) where mine and display_name = 'C' and score = 300;
  assert n = 1, '6: ranking';
  assert not (public.arcade_submit_score('other', 1, d1, 'A')->>'ok')::boolean, '7: bad game';

  if ua is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', ua::text, true);
    r := public.arcade_submit_score('swing', 10, d1, 'UA');
    select count(*) into n from public.arcade_players; assert n = 1, '8: login keeps one player';
    assert (r->>'best')::int = 300, '9: login keeps best ' || r;

    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    perform public.arcade_submit_score('swing', 900, d2, 'G2');
    select count(*) into n from public.arcade_players; assert n = 2, '10: second device';
    perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', ua::text, true);
    r := public.arcade_submit_score('swing', 1, d2, 'UA');
    select count(*) into n from public.arcade_players; assert n = 1, '11: devices merge into the account';
    assert (r->>'best')::int = 900, '12: merge keeps the higher score ' || r;

    -- ポイントコード
    insert into public.coupon_rewards (is_active, store_name, product_name, score_threshold, coupon_title, difficulty, display_mode, reward_points)
      values (true, 'v60-test', '', 800, 'v60-test', 'swing', 'points', 5) returning id into rw;
    r := public.arcade_claim_points(rw, d1); c := r->>'code';
    assert (r->>'ok')::boolean and (r->>'points')::int = 5, '13: claim points ' || r;
    r := public.arcade_claim_points(rw, d1);
    assert r->>'code' = c and (r->>'already')::boolean, '14: same code again ' || r;
    update public.coupon_rewards set score_threshold = 9999 where id = rw;
    delete from public.arcade_point_claims where reward_id = rw;
    assert public.arcade_claim_points(rw, d1)->>'error' = 'NOT_ELIGIBLE', '15: score is checked';
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    assert public.arcade_claim_points(rw, d1)->>'error' = 'LOGIN_REQUIRED', '16: members only';
  end if;
  if ub is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', ub::text, true);
    r := public.arcade_submit_score('swing', 5000, d1, 'UB');
    assert r->>'reason' = 'other_account', '17: other account on the same device ' || r;
  end if;
  assert not has_table_privilege('anon', 'public.arcade_scores', 'insert, update, select'), '18: table is closed';
  assert not has_function_privilege('anon', 'public.arcade_admin_delete(uuid, text)', 'execute'), '19: admin only';
end $$;

select 'OK（' || case when (select count(*) from auth.users) >= 2 then '全19項目' else 'アカウント関連は一部省略' end || '）' as result;
rollback;
