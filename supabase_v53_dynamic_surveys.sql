-- ============================================================
-- v53: アンケートを管理画面で作成できるようにする
--   ・surveys          : アンケート本体（質問・公開状態・回答報酬の設定）
--   ・survey_answers   : 回答（質問IDごとの回答をJSONで保存）
--   ・point_serials    : ポイント報酬のシリアルコード（1コード1回限り）
--   ・coupons に source / source_survey_id を追加（アンケートで自動発行したクーポンの目印）
--   ・RPC
--       survey_get_public(slug)        … 回答ページ用（ログイン不要）
--       survey_submit(slug, answers)   … 回答保存＋報酬発行（ログイン不要）
--       point_serial_redeem(code)      … ポイントコード入力（会員のみ）
--   ・これまでの固定アンケート（survey_responses）を
--     「商品リクエストアンケート（slug: product-request）」として移行
-- 使い方: Supabase の SQL Editor に貼り付けて実行（1回だけでOK・再実行しても安全）
-- ============================================================

-- ---------- 0) ランダムコード生成（紛らわしい文字 0/O/1/I を除いた32文字） ----------
create or replace function public._random_code(p_len integer)
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  v_alpha constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea := ''::bytea;
  v_out   text := '';
  i       integer;
begin
  -- gen_random_uuid() は暗号論的乱数（1つで16バイト）
  while length(v_bytes) < p_len loop
    v_bytes := v_bytes || uuid_send(gen_random_uuid());
  end loop;
  for i in 0 .. p_len - 1 loop
    v_out := v_out || substr(v_alpha, (get_byte(v_bytes, i) % 32) + 1, 1);
  end loop;
  return v_out;
end;
$$;

-- 管理画面からの surveys 作成時（slugの既定値）にも使うため、会員ロールにも実行を許可
revoke all on function public._random_code(integer) from public, anon;
grant execute on function public._random_code(integer) to authenticated;

-- ---------- 0.5) 管理者判定（profiles.is_admin を見る。RLSで使う） ----------
create or replace function public._survey_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
     where p.id = auth.uid() and coalesce(p.is_admin, false)
  );
$$;

revoke all on function public._survey_is_admin() from public, anon;
grant execute on function public._survey_is_admin() to authenticated;

-- ---------- 1) アンケート本体 ----------
create table if not exists public.surveys (
  id                      uuid primary key default gen_random_uuid(),
  slug                    text not null unique
                            default lower(public._random_code(8)),
  title                   text not null,
  description             text not null default '',
  thanks_message          text not null default '',
  -- [{ id, type: single|multi|text|textarea, label, help, placeholder, required, options[] }]
  questions               jsonb not null default '[]'::jsonb,
  is_active               boolean not null default true,
  require_login           boolean not null default false,

  -- 回答報酬
  reward_type             text not null default 'none',
  -- クーポン報酬（1コード1回限り・ゲストも使用可は固定）
  coupon_discount_type    text not null default 'yen',
  coupon_discount_value   integer,
  coupon_max_discount_yen integer,
  coupon_min_subtotal     integer,
  coupon_target_scope     text not null default 'all',
  coupon_product_ids      integer[] not null default '{}',
  coupon_valid_days       integer,          -- null = 期限なし
  -- ポイント報酬（シリアルコード1回限りは固定）
  reward_points           integer,

  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),

  constraint surveys_slug_chk        check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  constraint surveys_reward_type_chk check (reward_type in ('none', 'coupon', 'points')),
  constraint surveys_coupon_type_chk check (coupon_discount_type in ('yen', 'percent')),
  constraint surveys_coupon_scope_chk check (coupon_target_scope in ('all', 'products')),
  constraint surveys_coupon_days_chk check (coupon_valid_days is null or coupon_valid_days between 1 and 3650),
  constraint surveys_coupon_cfg_chk  check (
    reward_type <> 'coupon'
    or (coupon_discount_value is not null and coupon_discount_value > 0
        and (coupon_discount_type <> 'percent' or coupon_discount_value <= 100))
  ),
  constraint surveys_points_cfg_chk  check (
    reward_type <> 'points' or (reward_points is not null and reward_points > 0)
  )
);

comment on table public.surveys is '管理画面で作成するアンケート';

-- ---------- 2) 回答 ----------
create table if not exists public.survey_answers (
  id            uuid primary key default gen_random_uuid(),
  survey_id     uuid not null references public.surveys(id) on delete cascade,
  user_id       uuid references auth.users(id) on delete set null,
  answers       jsonb not null default '{}'::jsonb,
  reward_type   text not null default 'none',
  reward_code   text,          -- 発行したクーポンコード or ポイントシリアル
  reward_points integer,
  user_agent    text,
  created_at    timestamptz not null default now()
);

create index if not exists survey_answers_survey_time_idx
  on public.survey_answers (survey_id, created_at desc);

-- 会員は同じアンケートに1回だけ回答できる
create unique index if not exists survey_answers_one_per_user
  on public.survey_answers (survey_id, user_id)
  where user_id is not null;

-- ---------- 3) ポイントのシリアルコード ----------
create table if not exists public.point_serials (
  code        text primary key,                 -- 例: PT + 12文字（ハイフンなしで保存）
  points      integer not null check (points > 0),
  survey_id   uuid references public.surveys(id) on delete set null,
  answer_id   uuid references public.survey_answers(id) on delete set null,
  created_at  timestamptz not null default now(),
  redeemed_by uuid references auth.users(id) on delete set null,
  redeemed_at timestamptz
);

create index if not exists point_serials_survey_idx on public.point_serials (survey_id);

-- ---------- 4) クーポンに「どこで発行したか」を追加 ----------
alter table public.coupons
  add column if not exists source           text not null default 'manual',
  add column if not exists source_survey_id uuid references public.surveys(id) on delete set null;

comment on column public.coupons.source is 'manual=管理画面で作成／survey=アンケート回答で自動発行';

create index if not exists idx_coupons_source on public.coupons (source);

-- ---------- 5) RLS（管理者だけが直接読み書きできる。お客様はRPC経由のみ） ----------
alter table public.surveys        enable row level security;
alter table public.survey_answers enable row level security;
alter table public.point_serials  enable row level security;

drop policy if exists surveys_admin_all on public.surveys;
create policy surveys_admin_all on public.surveys
  for all to authenticated
  using (public._survey_is_admin())
  with check (public._survey_is_admin());

drop policy if exists survey_answers_admin_select on public.survey_answers;
create policy survey_answers_admin_select on public.survey_answers
  for select to authenticated using (public._survey_is_admin());

drop policy if exists survey_answers_admin_delete on public.survey_answers;
create policy survey_answers_admin_delete on public.survey_answers
  for delete to authenticated using (public._survey_is_admin());

drop policy if exists point_serials_admin_select on public.point_serials;
create policy point_serials_admin_select on public.point_serials
  for select to authenticated using (public._survey_is_admin());

revoke all on public.surveys, public.survey_answers, public.point_serials from anon;
grant select, insert, update, delete on public.surveys to authenticated;
grant select, delete on public.survey_answers to authenticated;
grant select on public.point_serials to authenticated;

-- ---------- 6) 回答ページ用：アンケート取得 ----------
create or replace function public.survey_get_public(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  s public.surveys;
  v_answered boolean := false;
begin
  select * into s from public.surveys where slug = lower(btrim(coalesce(p_slug, '')));
  if s.id is null then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  end if;
  if not s.is_active then
    return jsonb_build_object('ok', false, 'error', 'CLOSED', 'title', s.title);
  end if;

  if auth.uid() is not null then
    select exists (
      select 1 from public.survey_answers a
       where a.survey_id = s.id and a.user_id = auth.uid()
    ) into v_answered;
  end if;

  return jsonb_build_object(
    'ok', true,
    'already_answered', v_answered,
    'survey', jsonb_build_object(
      'slug', s.slug,
      'title', s.title,
      'description', s.description,
      'thanks_message', s.thanks_message,
      'questions', s.questions,
      'require_login', s.require_login,
      'reward_type', s.reward_type,
      'coupon_discount_type', s.coupon_discount_type,
      'coupon_discount_value', s.coupon_discount_value,
      'coupon_max_discount_yen', s.coupon_max_discount_yen,
      'coupon_min_subtotal', s.coupon_min_subtotal,
      'coupon_target_scope', s.coupon_target_scope,
      'coupon_product_count', coalesce(array_length(s.coupon_product_ids, 1), 0),
      'coupon_valid_days', s.coupon_valid_days,
      'reward_points', s.reward_points
    )
  );
end;
$$;

revoke all on function public.survey_get_public(text) from public;
grant execute on function public.survey_get_public(text) to anon, authenticated;

-- ---------- 7) 回答の保存＋報酬発行 ----------
create or replace function public.survey_submit(
  p_slug       text,
  p_answers    jsonb,
  p_user_agent text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  s          public.surveys;
  v_uid      uuid := auth.uid();
  q          jsonb;
  v_qid      text;
  v_type     text;
  v_required boolean;
  v_opts     jsonb;
  v_raw      jsonb;
  v_txt      text;
  v_arr      jsonb;
  v_item     jsonb;
  v_clean    jsonb := '{}'::jsonb;
  v_answer   uuid;
  v_code     text;
  v_ends     timestamptz;
  v_tries    integer;
begin
  select * into s from public.surveys where slug = lower(btrim(coalesce(p_slug, '')));
  if s.id is null then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  end if;
  if not s.is_active then
    return jsonb_build_object('ok', false, 'error', 'CLOSED');
  end if;
  if s.require_login and v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'LOGIN_REQUIRED');
  end if;
  if v_uid is not null and exists (
    select 1 from public.survey_answers a where a.survey_id = s.id and a.user_id = v_uid
  ) then
    return jsonb_build_object('ok', false, 'error', 'ALREADY_ANSWERED');
  end if;

  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    p_answers := '{}'::jsonb;
  end if;

  -- 質問の定義に沿って回答を検証・整形（定義にない値は捨てる）
  for q in select * from jsonb_array_elements(coalesce(s.questions, '[]'::jsonb)) loop
    v_qid      := q->>'id';
    v_type     := coalesce(q->>'type', 'text');
    v_required := coalesce((q->>'required')::boolean, false);
    v_opts     := coalesce(q->'options', '[]'::jsonb);
    v_raw      := p_answers -> v_qid;

    if v_qid is null then
      continue;
    end if;

    if v_type = 'multi' then
      v_arr := '[]'::jsonb;
      if v_raw is not null and jsonb_typeof(v_raw) = 'array' then
        for v_item in select * from jsonb_array_elements(v_raw) loop
          if jsonb_typeof(v_item) = 'string'
             and v_opts @> jsonb_build_array(v_item)
             and not v_arr @> jsonb_build_array(v_item) then
            v_arr := v_arr || jsonb_build_array(v_item);
          end if;
        end loop;
      end if;
      if jsonb_array_length(v_arr) = 0 then
        if v_required then
          return jsonb_build_object('ok', false, 'error', 'MISSING', 'question_id', v_qid);
        end if;
      else
        v_clean := v_clean || jsonb_build_object(v_qid, v_arr);
      end if;

    elsif v_type = 'single' then
      v_txt := case when v_raw is not null and jsonb_typeof(v_raw) = 'string' then v_raw #>> '{}' end;
      if v_txt is null or not v_opts @> jsonb_build_array(v_txt) then
        if v_required then
          return jsonb_build_object('ok', false, 'error', 'MISSING', 'question_id', v_qid);
        end if;
      else
        v_clean := v_clean || jsonb_build_object(v_qid, v_txt);
      end if;

    else -- text / textarea
      v_txt := case when v_raw is not null and jsonb_typeof(v_raw) = 'string'
                    then btrim(v_raw #>> '{}') end;
      if v_txt is null or v_txt = '' then
        if v_required then
          return jsonb_build_object('ok', false, 'error', 'MISSING', 'question_id', v_qid);
        end if;
      else
        v_clean := v_clean || jsonb_build_object(
          v_qid, left(v_txt, case when v_type = 'text' then 300 else 4000 end)
        );
      end if;
    end if;
  end loop;

  insert into public.survey_answers (survey_id, user_id, answers, reward_type, user_agent)
  values (s.id, v_uid, v_clean, s.reward_type, left(coalesce(p_user_agent, ''), 500))
  returning id into v_answer;

  -- ---- 報酬：クーポン（1コード1回限り・ゲスト利用可） ----
  if s.reward_type = 'coupon' then
    if s.coupon_valid_days is not null then
      -- 発行日を1日目として N 日目の 23:59:59（日本時間）まで
      v_ends := ((((now() at time zone 'Asia/Tokyo')::date + (s.coupon_valid_days - 1))::timestamp
                 + interval '23 hours 59 minutes 59 seconds') at time zone 'Asia/Tokyo');
    end if;

    v_tries := 0;
    loop
      v_tries := v_tries + 1;
      v_code  := 'SV' || public._random_code(8);
      begin
        insert into public.coupons (
          code, discount_type, discount_value, max_discount_yen, min_subtotal,
          usage_limit, used_count, is_active, starts_at, ends_at,
          audience, per_user_limit, target_scope, source, source_survey_id
        ) values (
          v_code, s.coupon_discount_type, s.coupon_discount_value, s.coupon_max_discount_yen,
          s.coupon_min_subtotal,
          1, 0, true, now(), v_ends,
          'all', null, s.coupon_target_scope, 'survey', s.id
        );
        exit;
      exception when unique_violation then
        if v_tries >= 5 then raise; end if;
      end;
    end loop;

    if s.coupon_target_scope = 'products' and coalesce(array_length(s.coupon_product_ids, 1), 0) > 0 then
      insert into public.coupon_products (code, product_id)
      select v_code, p.id
        from public.products p
       where p.id = any (s.coupon_product_ids)
      on conflict do nothing;
    end if;

    update public.survey_answers set reward_code = v_code where id = v_answer;

    return jsonb_build_object(
      'ok', true,
      'reward_type', 'coupon',
      'code', v_code,
      'ends_at', v_ends,
      'discount_type', s.coupon_discount_type,
      'discount_value', s.coupon_discount_value,
      'max_discount_yen', s.coupon_max_discount_yen,
      'min_subtotal', s.coupon_min_subtotal,
      'target_scope', s.coupon_target_scope
    );
  end if;

  -- ---- 報酬：ポイント（シリアルコード・1回限り） ----
  if s.reward_type = 'points' then
    v_tries := 0;
    loop
      v_tries := v_tries + 1;
      v_code  := 'PT' || public._random_code(12);
      begin
        insert into public.point_serials (code, points, survey_id, answer_id)
        values (v_code, s.reward_points, s.id, v_answer);
        exit;
      exception when unique_violation then
        if v_tries >= 5 then raise; end if;
      end;
    end loop;

    update public.survey_answers
       set reward_code = v_code, reward_points = s.reward_points
     where id = v_answer;

    return jsonb_build_object(
      'ok', true,
      'reward_type', 'points',
      'code', v_code,
      'points', s.reward_points
    );
  end if;

  return jsonb_build_object('ok', true, 'reward_type', 'none');
end;
$$;

revoke all on function public.survey_submit(text, jsonb, text) from public;
grant execute on function public.survey_submit(text, jsonb, text) to anon, authenticated;

-- ---------- 8) ポイントコードの入力（会員のみ・1コード1回限り） ----------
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

  insert into public.point_transactions (user_id, type, amount, balance_after, description, created_at)
  values (v_uid, 'earn', r.points, v_balance,
          format('ポイントコード入力で %s pt 獲得', r.points), now());

  return jsonb_build_object('ok', true, 'points', r.points, 'balance', v_balance);
end;
$$;

revoke all on function public.point_serial_redeem(text) from public, anon;
grant execute on function public.point_serial_redeem(text) to authenticated;

-- ---------- 9) これまでの固定アンケートを移行 ----------
insert into public.surveys (slug, title, description, thanks_message, questions, reward_type)
values (
  'product-request',
  '欲しい商品を教えてください',
  'これから扱う商品づくりの参考にします。はじめに学年と利用頻度を選び、3つの質問にご記入ください。',
  'いただいたご意見は、今後の商品選びに活用させていただきます。',
  jsonb_build_array(
    jsonb_build_object('id', 'grade', 'type', 'single', 'label', '学年を教えてください',
      'required', true, 'options', jsonb_build_array('1年', '2年', '3年', '4年')),
    jsonb_build_object('id', 'usage', 'type', 'single', 'label', 'このアプリをどのくらい利用していますか？',
      'required', true, 'options', jsonb_build_array('ほぼ使っていない', '月に数回', '週に1〜2回', '週に3〜4回', 'ほぼ毎日')),
    jsonb_build_object('id', 'q1', 'type', 'textarea', 'label', 'お菓子で欲しい商品は？',
      'help', '何個でもOK。商品名がわかる範囲で構いません。',
      'placeholder', '例：アルフォート、コアラのマーチ、グミ全般 など', 'required', true),
    jsonb_build_object('id', 'q2', 'type', 'textarea', 'label', 'その商品は1個いくらなら買いますか？',
      'help', '商品名と価格をセットで書いてもらえると助かります。',
      'placeholder', '例：アルフォート 100円まで／グミ 80円まで', 'required', true),
    jsonb_build_object('id', 'q3', 'type', 'textarea', 'label', 'お菓子以外で置いてほしいものは？',
      'help', '飲料・インスタントご飯系など、何でもどうぞ。',
      'placeholder', '例：缶コーヒー、お茶、カップ麺、カレーメシ、パックご飯 など', 'required', true)
  ),
  'none'
)
on conflict (slug) do nothing;

do $$
begin
  if to_regclass('public.survey_responses') is not null then
    insert into public.survey_answers (id, survey_id, answers, reward_type, user_agent, created_at)
    select r.id,
           (select id from public.surveys where slug = 'product-request'),
           jsonb_strip_nulls(jsonb_build_object(
             'grade', nullif(r.grade, ''),
             'usage', nullif(r.usage_frequency, ''),
             'q1', r.q1_want,
             'q2', r.q2_price,
             'q3', r.q3_drinks_meals
           )),
           'none', r.user_agent, r.created_at
      from public.survey_responses r
    on conflict (id) do nothing;
  end if;
end;
$$;

-- ---------- 確認用（任意） ----------
-- select slug, title, reward_type, is_active from public.surveys order by created_at desc;
-- select count(*) from public.survey_answers;
-- select * from public.point_serials order by created_at desc limit 20;
-- select code, source, source_survey_id, ends_at from public.coupons where source = 'survey' order by created_at desc limit 20;
