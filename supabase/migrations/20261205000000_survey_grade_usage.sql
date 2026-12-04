-- アンケートに学年・利用頻度を追加
alter table public.survey_responses
  add column if not exists grade text,
  add column if not exists usage_frequency text;
