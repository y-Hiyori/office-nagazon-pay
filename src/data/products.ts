// src/data/products.ts
import { getProductImageUrl } from "../lib/productImages";
import img1 from "./商品画像/jagariko_salad.jpg";
import img6 from "./商品画像/ラムネ.webp";
import img7 from "./商品画像/めいらくアイス.jpg";
import img10 from "./商品画像/大粒ラムネ.jpg";
import img11 from "./商品画像/チョコチップクッキー.png";
import img12 from "./商品画像/グミのわグレープ＆マスカット味.jpg";
import img13 from "./商品画像/グミのわ コーラ＆ソーダ味.jpg";
import img14 from "./商品画像/忍者飯めし 巨峰.jpg";
import img15 from "./商品画像/忍者めし ラムネ.avif";
import img16 from "./商品画像/コアラのマーチ.jpg";
import img17 from "./商品画像/タフグミ.jpg";
import img18 from "./商品画像/フットチーネグミイタリアングレープ味.webp";
import img19 from "./商品画像/フットチーネグミコーラ味.jpg";
import img20 from "./商品画像/つぶグミ ソーダ.png";
import img21 from "./商品画像/つぶグミ.jpg";
import img22 from "./商品画像/potechi_usushio.jpg";
import img23 from "./商品画像/pocky_chocolate.jpg";
import img24 from "./商品画像/pocky_fuyu_kuchidoke.jpg";
import img25 from "./商品画像/alfort_mini.jpg";
import img26 from "./商品画像/ninjameshi_kariudo_energy.jpg";
import img27 from "./商品画像/puregumi_minori_berry.jpg";

// 画像だけのマスタ
export type ProductImageMaster = {
  id: number;        // products テーブルの id と合わせる
  imageData: string; // import した画像パス
};

// 画像マスタ（名前・価格は Supabase 側）
export const PRODUCT_IMAGES: ProductImageMaster[] = [
  { id: 1, imageData: img1 },
  { id: 6, imageData: img6 },
  { id: 7, imageData: img7 },
  { id: 10, imageData: img10 },
  { id: 11, imageData: img11 },
  { id: 12, imageData: img12 },
  { id: 13, imageData: img13 },
  { id: 14, imageData: img14 },
  { id: 15, imageData: img15 },
  { id: 16, imageData: img16 },
  { id: 17, imageData: img17 },
  { id: 18, imageData: img18 },
  { id: 19, imageData: img19 },
  { id: 20, imageData: img20 },
  { id: 21, imageData: img21 },
  { id: 22, imageData: img22 },
  { id: 23, imageData: img23 },
  { id: 24, imageData: img24 },
  { id: 25, imageData: img25 },
  { id: 26, imageData: img26 },
  { id: 27, imageData: img27 },
];

// id から画像パスを取る関数（なければ undefined）
// 管理画面で登録した画像（Storage）を優先し、無ければ同梱画像を使う。
export const findProductImage = (id: number): string | undefined =>
  getProductImageUrl(id) ?? PRODUCT_IMAGES.find((p) => p.id === id)?.imageData;
