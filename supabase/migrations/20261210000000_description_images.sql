-- v56: 商品説明に写真を貼れるようにする（デプロイなしで反映）
-- ・products.description_images に写真の公開URLを表示順に保存する
-- ・写真は Storage（product-images バケットの descriptions/）に置く
-- ・保存/削除はサーバー（api/product-image.js, service role）だけが行う

alter table public.products
  add column if not exists description_images text[] not null default '{}';

comment on column public.products.description_images is
  '商品説明の写真（Storage: product-images/descriptions の公開URL。表示順）。';

-- 列単位の公開設定（v48 で列ごとに grant しているため追加が必要）
grant select (description_images) on public.products to anon, authenticated;

-- 管理画面用ビューに新しい列を含める（p.* は作成時に展開されるため作り直す）
create or replace view public.products_admin as
select p.* from public.products p where public.is_admin();

grant select on public.products_admin to authenticated;

notify pgrst, 'reload schema';
