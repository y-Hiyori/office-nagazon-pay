-- 商品画像を Supabase Storage で管理する（デプロイなしで画像を追加・変更・削除）
-- ・products.image_url に Storage の公開URLを保存する
-- ・画像の保存/削除はサーバー（api/product-image.js, service role）だけが行う
-- ・バケットは公開読み取り（商品画像なので誰でも見られてよい）

alter table public.products
  add column if not exists image_url text;

comment on column public.products.image_url is
  '商品画像の公開URL（Supabase Storage: product-images）。null の場合は同梱画像を使う。';

-- 列単位の公開設定（v48 で列ごとに grant しているため追加が必要）
grant select (image_url) on public.products to anon, authenticated;

-- 管理画面用ビューに新しい列を含める（p.* は作成時に展開されるため作り直す）
create or replace view public.products_admin as
select p.* from public.products p where public.is_admin();

grant select on public.products_admin to authenticated;

-- 公開バケット（1ファイル2MBまで・画像のみ）
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  2097152,
  array['image/webp', 'image/jpeg', 'image/png']
)
on conflict (id) do update
  set public = true,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

notify pgrst, 'reload schema';
