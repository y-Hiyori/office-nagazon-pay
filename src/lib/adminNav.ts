// src/lib/adminNav.ts
// 管理画面のメニュー定義（管理者メニュー画面・ヘッダーのドロワーで共通）
export type AdminNavItem = {
  label: string;
  path: string;
  icon: string;
  desc: string;
  tone?: "main" | "danger" | "warn";
};
export type AdminNavGroup = { title: string; note?: string; items: AdminNavItem[] };

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    title: "見守り",
    note: "店頭の防犯カメラ",
    items: [
      { label: "見守りダッシュボード", path: "/admin-guard", icon: "🛡", desc: "不審な動き・購入履歴・証拠写真・8秒録画", tone: "main" },
    ],
  },
  {
    title: "商品・在庫",
    items: [
      { label: "商品管理", path: "/admin-page", icon: "📦", desc: "商品の追加・編集、在庫・ロット、セール", tone: "main" },
      { label: "売上状況確認", path: "/admin-sales", icon: "📊", desc: "売上・粗利・廃棄ロス、Excel出力" },
      { label: "緊急修正（原価・廃棄ロス）", path: "/admin-corrections", icon: "🛠", desc: "入力ミスの原価・廃棄ロスを修正（履歴が残ります）", tone: "warn" },
    ],
  },
  {
    title: "お客様・販促",
    items: [
      { label: "注文検索・キャンセル", path: "/admin-orders", icon: "🔎", desc: "注文検索、キャンセル申請の対応・返金", tone: "warn" },
      { label: "決済失敗の整理", path: "/admin-failed-orders", icon: "🧹", desc: "未払い・決済失敗の注文をまとめて削除", tone: "danger" },
      { label: "ゲスト購入履歴", path: "/admin-guest-orders", icon: "🧾", desc: "アカウント未登録での購入" },
      { label: "アカウント管理", path: "/admin-users", icon: "👤", desc: "会員情報・購入履歴・ポイント" },
      { label: "クーポン管理", path: "/admin-coupons", icon: "🎟", desc: "割引クーポンの作成・停止" },
      { label: "アンケート管理", path: "/admin-surveys", icon: "📝", desc: "アンケート作成・リンク発行・回答結果・回答報酬" },
      { label: "ポイント管理", path: "/admin-points", icon: "💰", desc: "ポイントの付与・調整", tone: "danger" },
      { label: "お知らせ管理", path: "/admin-notices", icon: "📣", desc: "ホームのお知らせ（全員向け）" },
      { label: "会員へお知らせ送信", path: "/admin-user-notice", icon: "✉️", desc: "1人または複数の会員を選んで送る（メール通知つき）", tone: "main" },
    ],
  },
  {
    title: "ゲーム",
    note: "スコアと報酬（クーポン）",
    items: [
      { label: "ゲームスコア管理", path: "/admin-game-scores", icon: "🏆", desc: "ランキング・スコア" },
      { label: "ゲーム報酬設定", path: "/admin-coupon-rewards", icon: "🎁", desc: "スコアに応じたクーポン" },
    ],
  },
];

// ✅ 詳細・作成ページ → 親メニューの見出し（ヘッダーに「いまどこにいるか」を出すため）
const SUB_PAGES: { prefix: string; title: string; parent: string }[] = [
  { prefix: "/admin-add", title: "商品を追加", parent: "/admin-page" },
  { prefix: "/admin-user-detail", title: "会員の詳細", parent: "/admin-users" },
  { prefix: "/admin-user-orders", title: "会員の購入履歴", parent: "/admin-users" },
  { prefix: "/admin-order-detail", title: "注文の詳細", parent: "/admin-orders" },
  { prefix: "/admin-sales-product", title: "商品別の注文", parent: "/admin-sales" },
  { prefix: "/admin-coupon-new", title: "クーポン作成", parent: "/admin-coupons" },
  { prefix: "/admin-coupon-edit", title: "クーポン編集", parent: "/admin-coupons" },
  { prefix: "/admin-notice-new", title: "お知らせ作成", parent: "/admin-notices" },
  { prefix: "/admin-notice-edit", title: "お知らせ編集", parent: "/admin-notices" },
  { prefix: "/admin-survey-new", title: "アンケート作成", parent: "/admin-surveys" },
  { prefix: "/admin-survey-edit", title: "アンケート編集", parent: "/admin-surveys" },
  { prefix: "/admin-survey-results", title: "アンケート結果", parent: "/admin-surveys" },
];

const ALL_ITEMS = ADMIN_NAV.flatMap((g) => g.items);

const startsWithPath = (pathname: string, path: string) =>
  pathname === path || pathname.startsWith(path + "/");

export type AdminPageInfo = {
  title: string;
  icon: string;
  // 一覧などの親ページ（詳細ページのときだけ）
  parent: { label: string; path: string } | null;
};

export function adminPageInfo(pathname: string): AdminPageInfo | null {
  if (pathname === "/admin-menu") return { title: "管理者メニュー", icon: "🏠", parent: null };
  const sub = SUB_PAGES.find((x) => startsWithPath(pathname, x.prefix));
  if (sub) {
    const p = ALL_ITEMS.find((i) => i.path === sub.parent);
    return {
      title: sub.title,
      icon: p?.icon ?? "",
      parent: p ? { label: p.label, path: p.path } : null,
    };
  }
  const item = ALL_ITEMS.find((i) => startsWithPath(pathname, i.path));
  return item ? { title: item.label, icon: item.icon, parent: null } : null;
}

// ドロワーで「いまのページ」を光らせる判定（詳細ページは親メニューを光らせる）
export function isAdminNavCurrent(pathname: string, itemPath: string): boolean {
  if (startsWithPath(pathname, itemPath)) return true;
  const sub = SUB_PAGES.find((x) => startsWithPath(pathname, x.prefix));
  return !!sub && sub.parent === itemPath;
}
