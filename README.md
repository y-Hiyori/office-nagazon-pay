# NAGAZON Pay

オフィス向けの購買アプリ（React + Vite / Supabase / PayPay）。

- `src/` … フロントエンド（Vercel で配信）
- `api/` … Vercel のサーバーレス関数（メール送信・画像・売上エクスポートなど）
- `vps/` … PayPay 決済サーバー（VPS で稼働。デプロイ手順は `vps/README.md`）
- `supabase/functions/` … Supabase Edge Functions
- `supabase_v*.sql` … DB の変更（番号順に SQL Editor で実行）

## 開発
```bash
npm ci
npm run dev
```
`.env.local` に `VITE_SUPABASE_URL` と `VITE_SUPABASE_ANON_KEY` が必要です。
秘密鍵（PayPay・Supabase の service role など）はリポジトリに入れないでください。
