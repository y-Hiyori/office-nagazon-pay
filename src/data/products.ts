// src/data/products.ts
// 商品画像は管理画面から Supabase Storage に登録する（products.image_url）。
// コードに画像を同梱するのはやめ、すべて Storage の画像を使う。
import { getProductImageUrl } from "../lib/productImages";

// id から画像URLを取る関数（未登録なら undefined）
export const findProductImage = (id: number): string | undefined => getProductImageUrl(id);
