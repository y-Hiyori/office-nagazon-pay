-- v59: PayPay の QRコードID を注文に保存する列を追加
-- 決済サーバー（vps/server.cjs）が、注文の取り消し時に無効化する QRコードを
-- クライアントから送られた値ではなく、この列の値で決めるようにするため。
-- （これまでは他人の注文の QRコードIDを指定して無効化できる余地があった）
-- 実行場所：Supabase Dashboard → SQL Editor
-- ※ 列を足すだけで、既存のデータは変更しません。

alter table public.orders add column if not exists paypay_code_id text;
