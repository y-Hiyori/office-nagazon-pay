// src/data/homeSlides.ts
// ホームのヒーロー（スライド）のうち、商品以外の「固定のお知らせ」だけをここに書く。
// 商品のスライドは src/lib/homeHero.ts が商品データ（セール中・新着・在庫）から自動で作るので、
// 商品を追加・変更してもここを書き換える必要はありません。

export type FixedSlide = {
  id: string;
  /** 左上の小さなラベル */
  tag: string;
  title: string;
  desc: string;
  /** 右側に大きく出す絵文字 */
  icon: string;
  link: string;
  buttonText: string;
  /** 商品スライドの前（first）か後ろ（last）か */
  position: "first" | "last";
  isVisible?: boolean;
};

export const FIXED_SLIDES: FixedSlide[] = [
  {
    id: "app",
    tag: "NAGAZON PAY",
    title: "スマホで買える社内売店",
    desc: "商品を選んで PayPay で支払うだけ。使い方はこちら。",
    icon: "📱",
    link: "/how-to",
    buttonText: "使い方を見る",
    position: "first",
    isVisible: true,
  },
  {
    id: "game",
    tag: "GAME",
    title: "がん細胞キラー",
    desc: "がん細胞をやっつけて、クーポンをゲットしよう！",
    icon: "🎮",
    link: "/game",
    buttonText: "プレイする",
    position: "last",
    isVisible: true,
  },
];
