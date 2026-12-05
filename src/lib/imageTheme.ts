// src/lib/imageTheme.ts
// 商品画像から「その商品らしい色」を取り出し、ヒーローの配色（背景・文字・ボタン）を作る。
// 白い背景・黒い影・透明部分は無視し、鮮やかで面積の大きい色を選ぶ。
// 結果は画像URLごとに端末へ保存し、次回からは計算しない。

export type ImageTheme = {
  /** 明るい背景（濃い文字）か、暗い背景（白い文字）か */
  tone: "light" | "dark";
  bg1: string;
  bg2: string;
  fg: string;
  sub: string;
  btnBg: string;
  btnFg: string;
  tagBg: string;
  tagFg: string;
};

const CACHE_KEY = "nagazon_hero_theme_v1";
const memory = new Map<string, ImageTheme | null>();

function loadCache(): Record<string, ImageTheme | null> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}") ?? {};
  } catch {
    return {};
  }
}
function saveCache(url: string, theme: ImageTheme | null) {
  try {
    const all = loadCache();
    all[url] = theme;
    // 古いものから消して 100 件までにする
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - 100))) delete all[k];
    localStorage.setItem(CACHE_KEY, JSON.stringify(all));
  } catch {
    // 保存できなくても動作には影響しない
  }
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

const hsl = (h: number, s: number, l: number) =>
  `hsl(${Math.round(((h % 360) + 360) % 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 画像のピクセルから代表色（色相・彩度・明るさ）を選ぶ */
function pickColor(data: Uint8ClampedArray): [number, number, number] | null {
  // 色相を 24 区分に分け、「彩度 × 面積」が最大の区分の平均色を使う
  const BINS = 24;
  const weight = new Array(BINS).fill(0);
  const sumR = new Array(BINS).fill(0);
  const sumG = new Array(BINS).fill(0);
  const sumB = new Array(BINS).fill(0);
  let grayW = 0;
  let grayL = 0;

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 128) continue;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const [h, s, l] = rgbToHsl(r, g, b);
    if (l > 0.93 || l < 0.07) continue; // 白背景・黒い影は除く
    if (s < 0.18) {
      grayW += 1;
      grayL += l;
      continue;
    }
    const bin = Math.floor(h / (360 / BINS)) % BINS;
    // 真ん中の明るさで鮮やかな色ほど重くする
    const w = s * (1 - Math.abs(l - 0.5));
    weight[bin] += w;
    sumR[bin] += r * w;
    sumG[bin] += g * w;
    sumB[bin] += b * w;
  }

  // 隣り合う区分も合わせて、いちばん重い色を選ぶ
  let best = -1;
  let bestW = 0;
  for (let k = 0; k < BINS; k++) {
    const w = weight[k] + 0.5 * (weight[(k + 1) % BINS] + weight[(k + BINS - 1) % BINS]);
    if (w > bestW) {
      bestW = w;
      best = k;
    }
  }

  if (best < 0 || weight[best] <= 0) {
    // 色がほとんど無い商品（白黒のパッケージなど）
    if (grayW === 0) return null;
    return [0, 0, grayL / grayW];
  }
  const w = weight[best];
  return rgbToHsl(sumR[best] / w, sumG[best] / w, sumB[best] / w);
}

/** 代表色から、文字が読みやすい配色を作る */
export function themeFromColor(h: number, s: number, l: number): ImageTheme {
  // 黄色・水色など明るい色は明るい背景＋濃い文字、それ以外は濃い背景＋白い文字
  const isLight = l > 0.62 || (h >= 45 && h <= 200 && l > 0.5 && s > 0.4);
  const sat = clamp(s, 0, 0.75);

  if (isLight) {
    return {
      tone: "light",
      bg1: hsl(h, clamp(sat * 0.9, 0.25, 0.85), 0.9),
      bg2: hsl(h + 8, clamp(sat * 0.9, 0.25, 0.85), 0.8),
      fg: hsl(h, clamp(sat, 0.3, 0.7), 0.16),
      sub: hsl(h, clamp(sat, 0.2, 0.5), 0.28),
      btnBg: hsl(h, clamp(sat, 0.35, 0.75), 0.24),
      btnFg: "#ffffff",
      tagBg: hsl(h, clamp(sat, 0.35, 0.75), 0.24),
      tagFg: "#ffffff",
    };
  }
  return {
    tone: "dark",
    bg1: hsl(h, clamp(sat, 0.15, 0.7), clamp(l * 0.75, 0.26, 0.38)),
    bg2: hsl(h - 10, clamp(sat, 0.15, 0.7), clamp(l * 0.45, 0.14, 0.22)),
    fg: "#ffffff",
    sub: "rgba(255,255,255,0.9)",
    btnBg: "#ffffff",
    btnFg: hsl(h, clamp(sat, 0.3, 0.75), 0.28),
    tagBg: "rgba(255,255,255,0.2)",
    tagFg: "#ffffff",
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image load failed"));
    img.src = src;
  });
}

async function computeTheme(url: string): Promise<ImageTheme | null> {
  const SIZE = 48;
  // 同じ画像がキャッシュ済みだと読み取りが拒否されることがあるので、だめなら印を付けて読み直す
  for (const src of [url, `${url}${url.includes("?") ? "&" : "?"}hh=1`]) {
    try {
      const img = await loadImage(src);
      const canvas = document.createElement("canvas");
      canvas.width = SIZE;
      canvas.height = SIZE;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, SIZE, SIZE);
      const picked = pickColor(ctx.getImageData(0, 0, SIZE, SIZE).data);
      return picked ? themeFromColor(...picked) : null;
    } catch {
      // 次の方法で試す
    }
  }
  return null;
}

/** 画像URLから配色を得る（失敗したら null＝既定の配色を使う） */
export async function getImageTheme(url: string | null | undefined): Promise<ImageTheme | null> {
  if (!url) return null;
  if (memory.has(url)) return memory.get(url) ?? null;
  const cached = loadCache();
  if (url in cached) {
    memory.set(url, cached[url]);
    return cached[url];
  }
  const theme = await computeTheme(url);
  memory.set(url, theme);
  // 失敗（null）は一時的なこともあるので端末には保存しない
  if (theme) saveCache(url, theme);
  return theme;
}
