// src/pages/game/draw/drawCell.ts
// 的（がん細胞）の描画。
//  - 形・色ごとに一度だけ小さな canvas に描いて使い回す（スマホでも軽い）
//  - ふちのゆらぎを抑えた、つるっとした細胞 + 核 + ツヤのデザイン

type Sprite = { canvas: HTMLCanvasElement; size: number };

const cache = new Map<string, Sprite>();
const MAX_CACHE = 160;

function hash01(n: number) {
  const s = Math.sin(n) * 43758.5453123;
  return s - Math.floor(s);
}

function shade(hex: string, amt: number) {
  // amt: -1..1（マイナスで暗く、プラスで明るく）
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  if (amt >= 0) {
    r += (255 - r) * amt;
    g += (255 - g) * amt;
    b += (255 - b) * amt;
  } else {
    r *= 1 + amt;
    g *= 1 + amt;
    b *= 1 + amt;
  }
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}

function renderSprite(r: number, color: string, seed: number, dpr: number): Sprite {
  const pad = r * 0.55; // グロー用の余白
  const size = Math.ceil((r + pad) * 2);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(size * dpr);
  canvas.height = Math.ceil(size * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return { canvas, size };

  ctx.scale(dpr, dpr);
  ctx.translate(size / 2, size / 2);

  const n = (k: number) => hash01(seed * 0.137 + k * 12.9898);

  // ---- 輪郭（なめらかなゆらぎ） ----
  const pts = 48;
  const ph1 = n(1) * Math.PI * 2;
  const ph2 = n(2) * Math.PI * 2;
  const ph3 = n(3) * Math.PI * 2;
  const path = new Path2D();
  for (let i = 0; i <= pts; i++) {
    const a = (i / pts) * Math.PI * 2;
    const rr =
      r *
      (1 +
        Math.sin(a * 3 + ph1) * 0.055 +
        Math.sin(a * 5 + ph2) * 0.035 +
        Math.sin(a * 2 + ph3) * 0.04);
    const x = Math.cos(a) * rr;
    const y = Math.sin(a) * rr;
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  }
  path.closePath();

  // ---- 外側のやわらかい光 ----
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = r * 0.55;
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.55;
  ctx.fill(path);
  ctx.restore();

  // ---- 本体（立体感のあるグラデーション） ----
  const body = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r * 1.08);
  body.addColorStop(0, shade(color, 0.45));
  body.addColorStop(0.55, color);
  body.addColorStop(1, shade(color, -0.35));
  ctx.fillStyle = body;
  ctx.fill(path);

  // ふち
  ctx.lineWidth = Math.max(1.2, r * 0.06);
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.stroke(path);

  // ---- 細胞質の粒（控えめ） ----
  ctx.save();
  ctx.clip(path);
  const dots = Math.max(6, Math.floor(r * 0.35));
  for (let i = 0; i < dots; i++) {
    const a = n(20 + i) * Math.PI * 2;
    const d = Math.sqrt(n(40 + i)) * r * 0.85;
    ctx.globalAlpha = 0.18 + n(60 + i) * 0.14;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(Math.cos(a) * d, Math.sin(a) * d, r * (0.03 + n(80 + i) * 0.035), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // ---- 核 ----
  const nr = r * (0.4 + n(5) * 0.06);
  const nx = r * (n(6) - 0.5) * 0.22 + r * 0.06;
  const ny = r * (n(7) - 0.5) * 0.22 + r * 0.08;
  const nuc = ctx.createRadialGradient(nx - nr * 0.3, ny - nr * 0.35, nr * 0.1, nx, ny, nr);
  nuc.addColorStop(0, shade(color, -0.25));
  nuc.addColorStop(1, shade(color, -0.6));
  ctx.globalAlpha = 0.95;
  ctx.fillStyle = nuc;
  ctx.beginPath();
  ctx.ellipse(nx, ny, nr, nr * (0.86 + n(8) * 0.12), n(9) * Math.PI, 0, Math.PI * 2);
  ctx.fill();

  // 核小体
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ctx.beginPath();
  ctx.arc(nx - nr * 0.25, ny - nr * 0.2, nr * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  ctx.beginPath();
  ctx.arc(nx + nr * 0.28, ny + nr * 0.12, nr * 0.1, 0, Math.PI * 2);
  ctx.fill();

  // ---- ツヤ ----
  ctx.globalAlpha = 1;
  const gloss = ctx.createLinearGradient(0, -r, 0, -r * 0.1);
  gloss.addColorStop(0, "rgba(255,255,255,0.55)");
  gloss.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gloss;
  ctx.beginPath();
  ctx.ellipse(-r * 0.22, -r * 0.48, r * 0.42, r * 0.22, -0.35, 0, Math.PI * 2);
  ctx.fill();

  return { canvas, size };
}

/**
 * 的を描く。seed は的ごとに固定（形がフレームごとに変わらないように）。
 * ctx は CSS ピクセル座標（setTransform(dpr) 済み）を想定。
 */
export function drawCell(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  seed = 0,
  dpr = 1,
) {
  const key = `${color}|${Math.round(r * 2)}|${seed}|${dpr}`;
  let sp = cache.get(key);
  if (!sp) {
    if (cache.size >= MAX_CACHE) cache.clear();
    sp = renderSprite(r, color, seed, dpr);
    cache.set(key, sp);
  }
  ctx.drawImage(sp.canvas, x - sp.size / 2, y - sp.size / 2, sp.size, sp.size);
}

export function clearCellCache() {
  cache.clear();
}
