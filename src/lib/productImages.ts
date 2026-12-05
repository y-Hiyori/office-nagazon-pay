// src/lib/productImages.ts
// 管理画面から登録した商品画像（Supabase Storage）の URL キャッシュ。
// products.image_url を一度だけ読み込み、findProductImage() から参照する。
// image_url 列がまだ無い（SQL未実行）場合は何もせず、従来の同梱画像だけを使う。
import { useSyncExternalStore } from "react";
import { supabase } from "./supabase";

const urls = new Map<number, string>();
let version = 0;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const emit = () => {
  version += 1;
  listeners.forEach((fn) => fn());
};

export function getProductImageUrl(id: number): string | undefined {
  return urls.get(Number(id));
}

export function setProductImageUrl(id: number, url: string | null) {
  if (url) urls.set(Number(id), url);
  else urls.delete(Number(id));
  emit();
}

/** 画像URLを読み込む（2回目以降は読み込み済みの結果を返す）。force で再読み込み。 */
export function ensureProductImageUrls(force = false): Promise<void> {
  if (loading && !force) return loading;
  loading = (async () => {
    try {
      const { data, error } = await supabase
        .from("products")
        .select("id,image_url")
        .not("image_url", "is", null);
      if (error) return; // 列が無い等：従来の画像だけで動かす
      urls.clear();
      for (const r of (data ?? []) as { id: number; image_url: string | null }[]) {
        if (r.image_url) urls.set(Number(r.id), r.image_url);
      }
      emit();
    } catch {
      // ネットワークエラー時も従来の画像で表示する
    }
  })();
  return loading;
}

/** 画像URLが変わったら再描画するためのフック */
export function useProductImages(): number {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => version,
    () => version
  );
}
