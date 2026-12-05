-- v55: 商品説明を管理画面から設定する（デプロイなしで反映）
-- ・products.description に説明文（改行あり）を保存する
-- ・空（null）の商品は、商品ページに「説明はありません」と出す

alter table public.products
  add column if not exists description text;

comment on column public.products.description is
  '商品説明（管理画面で入力。改行をそのまま表示する）。null なら説明なし。';

-- 列単位の公開設定（v48 で列ごとに grant しているため追加が必要）
grant select (description) on public.products to anon, authenticated;

-- 管理画面用ビューに新しい列を含める（p.* は作成時に展開されるため作り直す）
create or replace view public.products_admin as
select p.* from public.products p where public.is_admin();

grant select on public.products_admin to authenticated;

notify pgrst, 'reload schema';
