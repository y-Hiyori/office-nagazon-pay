-- ============================================================
-- v49: 商品リクエストアンケートの回答保存
-- 使い方: Supabase の SQL Editor に貼り付けて実行
-- ============================================================

create table if not exists public.survey_responses (
  id uuid primary key default gen_random_uuid(),
  grade text,
  usage_frequency text,
  q1_want text not null,
  q2_price text not null,
  q3_drinks_meals text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

-- 書き込み・閲覧はサーバー（service role）からのみ。
-- anon / authenticated 用のポリシーは作らない（RLSで全拒否）。
alter table public.survey_responses enable row level security;

create index if not exists survey_responses_created_at_idx
  on public.survey_responses (created_at desc);
