-- ============================================================
-- v52: アンケートに学年・利用頻度を追加
-- 使い方: Supabase の SQL Editor に貼り付けて実行
-- ============================================================

alter table public.survey_responses
  add column if not exists grade text,
  add column if not exists usage_frequency text;
