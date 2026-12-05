// src/lib/productImageApi.ts
// 商品画像：ブラウザでの縮小と /api/product-image の呼び出し
import { supabase } from "./supabase";
import { setProductImageUrl } from "./productImages";

export type ImageCandidate = { title: string; source: string; dataUrl: string };
export type ImageSearchResult = {
  candidates: ImageCandidate[];
  best: number;
  reason: string;
  ai: boolean;
};

const ERROR_TEXT: Record<string, string> = {
  NO_SEARCH_KEY: "画像検索の設定（YAHOO_APP_ID）がまだありません。写真を選んで登録してください。",
  NO_NAME: "先に商品名を入力してください。",
  NOT_ADMIN: "管理者だけが使えます。",
  NO_AUTH: "ログインし直してください。",
  BAD_AUTH: "ログインし直してください。",
  PRODUCT_NOT_FOUND: "商品が見つかりません。",
  IMAGE_TOO_LARGE: "画像が大きすぎます。",
  NO_AI_KEY: "AIの設定（GEMINI_API_KEY）がまだありません。",
  AI_FAILED: "AIで文字を消せませんでした。時間をおいて試すか、別の画像を選んでください。",
  AI_QUOTA: "AIの利用枠を超えています。Google AI Studio で支払い設定をするか、時間をおいて試してください。",
};

const errorText = (code?: string, status?: number) =>
  (code && ERROR_TEXT[code]) ||
  (code?.startsWith("SEARCH_FAILED") ? "画像検索に失敗しました。時間をおいて試してください。" : "") ||
  `処理に失敗しました（${code || `HTTP ${status}`}）`;

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error("ログイン情報を取得できませんでした。再ログインしてください。");

  const r = await fetch("/api/product-image", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify(body),
  });
  const j = (await r.json().catch(() => null)) as ({ ok?: boolean; error?: string } & T) | null;
  if (!r.ok || !j?.ok) throw new Error(errorText(j?.error, r.status));
  return j;
}

/** 画像を最大 size px の正方形に収め（白背景）、WebP（非対応ならJPEG）の data URL にする */
export async function resizeImage(src: File | string, size = 600): Promise<string> {
  const url = typeof src === "string" ? src : URL.createObjectURL(src);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("画像を読み込めませんでした"));
      // Storage など別ドメインの画像も canvas で扱えるようにする
      if (/^https?:/.test(url)) el.crossOrigin = "anonymous";
      el.src = url;
    });
    const scale = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const side = Math.max(w, h);
    const canvas = document.createElement("canvas");
    canvas.width = side;
    canvas.height = side;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("画像を処理できませんでした");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, side, side);
    ctx.drawImage(img, (side - w) / 2, (side - h) / 2, w, h);
    const webp = canvas.toDataURL("image/webp", 0.85);
    return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    if (typeof src !== "string") URL.revokeObjectURL(url);
  }
}

export function searchProductImages(name: string) {
  return call<ImageSearchResult>({ action: "search", name });
}

/** 「×20個」など後から載せた文字をAIで消した画像（data URL）を返す。保存はしない */
export async function cleanProductImage(dataUrl: string) {
  const j = await call<{ image: string }>({ action: "clean", image: dataUrl });
  return j.image;
}

export async function saveProductImage(productId: number, dataUrl: string) {
  const j = await call<{ image_url: string }>({ action: "save", product_id: productId, image: dataUrl });
  setProductImageUrl(productId, j.image_url);
  return j.image_url;
}

export async function removeProductImage(productId: number, url?: string | null) {
  await call({ action: "remove", product_id: productId, url: url ?? "" });
  setProductImageUrl(productId, null);
}
