# VPS（決済API）

本番の決済API（PayPay）は VPS `opc@161.33.19.160` の `/home/opc/paypay-api/server.cjs` で動いています。
このフォルダの `server.cjs` は **VPSに実際にデプロイされているもの** の写しです。

## デプロイ
```bash
scp vps/server.cjs opc@161.33.19.160:/home/opc/paypay-api/server.cjs
ssh opc@161.33.19.160 'cd /home/opc/paypay-api && node --check server.cjs && sudo systemctl restart nagazonpay.service && curl -s http://127.0.0.1:3000/api/health'
```
※ 事前に `cp server.cjs server.cjs.bak_日付` でバックアップを取ってください。

## DB の更新（v59）
QRコードIDを注文に保存するため、デプロイ前に Supabase の SQL Editor で
`supabase_v59_paypay_code_id.sql` を実行してください（列を1つ足すだけです）。
未実行でも決済は動きますが、取り消し時のQRコード無効化は従来どおりの動きになります。
