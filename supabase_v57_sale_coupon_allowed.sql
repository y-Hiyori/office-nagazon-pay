-- v57: セール中の商品にクーポン割引を使えるかどうかを商品ごとに設定する
-- ・products.sale_coupon_allowed = true  … セール価格の分にもクーポン割引をかける（今までどおり）
-- ・products.sale_coupon_allowed = false … セール価格が適用される分にはクーポン割引をかけない
--   （セール個数を超えて通常価格になった分には、これまでどおりクーポンが使えます）
-- ・既存の商品はすべて true（今までと同じ動き）になります

alter table public.products
  add column if not exists sale_coupon_allowed boolean not null default true;

comment on column public.products.sale_coupon_allowed is
  'セール中もクーポン割引の対象にするか。false ならセール価格が適用される分にはクーポン割引をかけない。';

-- 列単位の公開設定（v48 で列ごとに grant しているため追加が必要）
grant select (sale_coupon_allowed) on public.products to anon, authenticated;

-- 管理画面用ビューに新しい列を含める（p.* は作成時に展開されるため作り直す）
create or replace view public.products_admin as
select p.* from public.products p where public.is_admin();

grant select on public.products_admin to authenticated;

notify pgrst, 'reload schema';
