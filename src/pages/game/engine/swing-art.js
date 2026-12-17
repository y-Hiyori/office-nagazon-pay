// ネオンスイングの絵：景色（150m ごとに変わる）と障害物
export const INK = "#1f2a56";
const TAU = Math.PI * 2;

// 空の上・空の下・太陽のまわり・太陽
export const PAL = [
  ["#3fb4ff", "#dff6ff", "#fff3b8", "#ffd84a"], // 昼の街
  ["#ff8fae", "#ffeec6", "#ffe1c4", "#ff8f52"], // 夕焼けの海
  ["#35cdb8", "#f1fddc", "#fffbd0", "#ffdf5e"], // みどりの森
  ["#7cc4ff", "#fff0f7", "#fff6d6", "#ffc94a"], // 花の丘
  ["#74b9ee", "#f4fbff", "#ffffff", "#fff0b0"], // 雪の山
  ["#8f83f5", "#ffd9f0", "#ffe9fb", "#ffe58a"], // 空のはて
];
const W = 1200, H = 900;

function tile(seed, paint) {
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"); let s = seed;
  paint(g, () => ((s = (s * 16807) % 2147483647) / 2147483647));
  return c;
}
// 左右がつながるように、はみ出す物は反対側にも描く
const wrap = (x, half, fn) => { fn(x); if (x - half < 0) fn(x + W); if (x + half > W) fn(x - W); };
const circle = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };

function city(hMin, hMax, bodies, win) {
  return (g, rnd) => {
    let x = 0;
    while (x < W) {
      let w = 70 + rnd() * 110; if (x + w > W - 50) w = W - x;
      const y = H - hMin - rnd() * (hMax - hMin), top = rnd();
      g.fillStyle = bodies[Math.floor(rnd() * bodies.length)];
      g.beginPath(); g.roundRect(x, y, w - 4, H - y + 20, top < 0.35 ? [26, 26, 0, 0] : [8, 8, 0, 0]); g.fill();
      if (top > 0.65) g.fillRect(x + w * 0.45, y - 40, 5, 42);
      if (win) {
        g.fillStyle = "rgba(255,255,255,.28)"; g.fillRect(x, y + 26, 10, H);
        for (let wy = y + 24; wy < H - 10; wy += 27) for (let wx = x + 17; wx < x + w - 22; wx += 22) {
          g.globalAlpha = 0.55 + rnd() * 0.45; g.fillStyle = rnd() < 0.16 ? "#ffe27a" : win; g.beginPath(); g.roundRect(wx, wy, 11, 14, 3); g.fill();
        }
        g.globalAlpha = 1;
      }
      x += w;
    }
  };
}
/** なめらかな丘（左右がつながる波） */
function hills(base, amp, n, color, extra) {
  return (g, rnd) => {
    const p = rnd() * TAU, y = (x) => H - base - Math.sin((x / W) * TAU * n + p) * amp - Math.sin((x / W) * TAU * (n + 2) + p * 2) * amp * 0.35;
    g.fillStyle = color; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 10) g.lineTo(x, y(x)); g.lineTo(W, H); g.fill();
    extra?.(g, rnd, y);
  };
}
function peaks(base, amp, color, snow) {
  return (g, rnd) => {
    for (let i = 0; i < 7; i++) {
      const cx = (i + 0.2 + rnd() * 0.5) * (W / 7), h = base + rnd() * amp, w = h * (0.62 + rnd() * 0.2);
      wrap(cx, w, (x) => {
        g.fillStyle = color; g.beginPath(); g.moveTo(x - w, H); g.lineTo(x, H - h); g.lineTo(x + w, H); g.fill();
        g.fillStyle = "rgba(31,42,86,.07)"; g.beginPath(); g.moveTo(x, H - h); g.lineTo(x + w, H); g.lineTo(x + w * 0.2, H); g.fill();
        if (snow) { const k = 0.34; g.fillStyle = snow; g.beginPath(); g.moveTo(x, H - h); g.lineTo(x + w * k, H - h * (1 - k)); g.lineTo(x + w * k * 0.45, H - h * (1 - k * 0.72)); g.lineTo(x, H - h * (1 - k * 1.12)); g.lineTo(x - w * k * 0.5, H - h * (1 - k * 0.74)); g.lineTo(x - w * k, H - h * (1 - k)); g.fill(); }
      });
    }
  };
}
const pine = (g, x, y, s, c) => { g.fillStyle = "#9a7355"; g.fillRect(x - s * 0.08, y - s * 0.2, s * 0.16, s * 0.3); g.fillStyle = c; for (let i = 0; i < 3; i++) { const w = s * (0.46 - i * 0.1), t = y - s * (0.2 + i * 0.28); g.beginPath(); g.moveTo(x - w, t); g.lineTo(x, t - s * 0.46); g.lineTo(x + w, t); g.fill(); } };
const roundTree = (g, x, y, s, c) => { g.fillStyle = "#9a7355"; g.fillRect(x - s * 0.06, y - s * 0.4, s * 0.12, s * 0.45); g.fillStyle = c; circle(g, x, y - s * 0.62, s * 0.34); circle(g, x - s * 0.22, y - s * 0.46, s * 0.24); circle(g, x + s * 0.22, y - s * 0.46, s * 0.24); g.fillStyle = "rgba(255,255,255,.25)"; circle(g, x - s * 0.1, y - s * 0.72, s * 0.13); };

const SEA = {
  far: (g, rnd) => { // 島と帆船
    g.fillStyle = "#ffc9b8"; for (const [x, w, h] of [[180, 190, 110], [760, 250, 150]]) { g.beginPath(); g.ellipse(x, H - 330, w, h, 0, Math.PI, TAU); g.fill(); }
    for (let i = 0; i < 3; i++) { const x = 400 + i * 330 * (0.8 + rnd() * 0.2), y = H - 335, s = 34 + rnd() * 18; wrap(x, 80, (q) => { g.fillStyle = "#fff"; g.beginPath(); g.moveTo(q, y - s * 2.2); g.lineTo(q + s, y - 6); g.lineTo(q, y - 6); g.fill(); g.fillStyle = "#ffe9dc"; g.beginPath(); g.moveTo(q - 5, y - s * 1.8); g.lineTo(q - s * 0.8, y - 6); g.lineTo(q - 5, y - 6); g.fill(); g.fillStyle = "#e0785f"; g.beginPath(); g.moveTo(q - s, y); g.lineTo(q + s * 1.1, y); g.lineTo(q + s * 0.7, y + 14); g.lineTo(q - s * 0.7, y + 14); g.fill(); }); }
  },
  mid: (g) => { // 海
    const q = g.createLinearGradient(0, H - 335, 0, H); q.addColorStop(0, "#ffb59a"); q.addColorStop(0.35, "#8fd0e8"); q.addColorStop(1, "#58b7e6"); g.fillStyle = q; g.fillRect(0, H - 335, W, 335);
    g.strokeStyle = "rgba(255,255,255,.6)"; g.lineWidth = 5; g.lineCap = "round";
    for (let i = 0; i < 46; i++) { const y = H - 310 + ((i * 53) % 300), x = (i * 211) % (W - 90) + 10, w = 30 + ((i * 37) % 50); g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.stroke(); }
  },
  near: (g) => { // 桟橋の観覧車・灯台・パラソル
    g.fillStyle = "#ffe2ae"; g.beginPath(); g.roundRect(0, H - 130, W, 200, 0); g.fill();
    const cx = 290, cy = H - 315, R = 165; g.strokeStyle = "#fff"; g.lineWidth = 9; g.beginPath(); g.moveTo(cx - 80, H - 125); g.lineTo(cx, cy); g.lineTo(cx + 80, H - 125); g.stroke(); g.lineWidth = 8; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.stroke(); g.lineWidth = 4;
    const cs = ["#ff6f91", "#ffb93e", "#4fb8ef", "#58cf9e"]; for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU, x = cx + Math.cos(a) * R, y = cy + Math.sin(a) * R; g.beginPath(); g.moveTo(cx, cy); g.lineTo(x, y); g.stroke(); g.fillStyle = cs[i % 4]; g.beginPath(); g.roundRect(x - 17, y - 4, 34, 32, 10); g.fill(); } g.fillStyle = "#ff6f91"; circle(g, cx, cy, 18);
    const lx = 810; g.fillStyle = "#fff"; g.beginPath(); g.moveTo(lx - 44, H - 120); g.lineTo(lx - 27, H - 400); g.lineTo(lx + 27, H - 400); g.lineTo(lx + 44, H - 120); g.fill(); g.fillStyle = "#f0627a"; for (const [a, b] of [[160, 215], [275, 330]]) { const w = (h) => 44 - ((h - 120) / 280) * 17; g.beginPath(); g.moveTo(lx - w(a), H - a); g.lineTo(lx - w(b), H - b); g.lineTo(lx + w(b), H - b); g.lineTo(lx + w(a), H - a); g.fill(); } g.fillStyle = "#ffdf6b"; g.fillRect(lx - 21, H - 440, 42, 40); g.fillStyle = "#f0627a"; g.beginPath(); g.moveTo(lx - 32, H - 440); g.lineTo(lx, H - 478); g.lineTo(lx + 32, H - 440); g.fill();
    for (const [x, c] of [[560, "#4fb8ef"], [670, "#ff8fb0"], [1010, "#ffb93e"], [1110, "#58cf9e"]]) { g.fillStyle = "#fff"; g.fillRect(x - 3, H - 190, 6, 90); g.fillStyle = c; g.beginPath(); g.arc(x, H - 180, 52, Math.PI, TAU); g.fill(); g.fillStyle = "rgba(255,255,255,.65)"; g.beginPath(); g.moveTo(x - 20, H - 180); g.quadraticCurveTo(x - 14, H - 226, x, H - 232); g.quadraticCurveTo(x + 14, H - 226, x + 20, H - 180); g.fill(); }
  },
};
const trees = (n, make) => (g, rnd, y) => { for (let i = 0; i < n; i++) { const x = ((i + rnd() * 0.7) / n) * W, s = 90 + rnd() * 80; wrap(x, s * 0.5, (q) => make(g, q, y(((x % W) + W) % W) + 12, s, rnd, i)); } };
const flowers = (g, rnd, y) => {
  const cs = ["#ff7fa8", "#fff", "#ffd34f", "#b79bff", "#ff9d6b"];
  for (let i = 0; i < 230; i++) { const x = rnd() * W, t = y(x) + 18 + rnd() * 210, r = 4 + rnd() * 5; g.fillStyle = cs[i % 5]; for (let k = 0; k < 5; k++) circle(g, x + Math.cos(k * 1.257) * r, t + Math.sin(k * 1.257) * r, r * 0.72); g.fillStyle = i % 5 === 2 ? "#e98a1c" : "#ffcf3f"; circle(g, x, t, r * 0.55); }
};
const windmills = (g, rnd, y) => { for (const x of [230, 800]) { const b = y(x) + 10, t = b - 190; g.fillStyle = "#fff7ea"; g.beginPath(); g.moveTo(x - 40, b); g.lineTo(x - 24, t); g.lineTo(x + 24, t); g.lineTo(x + 40, b); g.fill(); g.fillStyle = "#f0627a"; g.beginPath(); g.arc(x, t, 28, Math.PI, TAU); g.fill(); g.save(); g.translate(x, t + 6); g.rotate(0.5 + rnd()); for (let i = 0; i < 4; i++) { g.rotate(TAU / 4); g.fillStyle = "#b9835a"; g.fillRect(-3, 0, 6, 112); g.fillStyle = "rgba(255,255,255,.92)"; g.fillRect(3, 24, 24, 84); } g.restore(); g.fillStyle = INK; circle(g, x, t + 6, 7); } };
const SPACE = {
  far: (g, rnd) => { for (let i = 0; i < 90; i++) { g.globalAlpha = 0.5 + rnd() * 0.5; g.fillStyle = "#fff"; circle(g, rnd() * W, rnd() * 620, 1.5 + rnd() * 3); } g.globalAlpha = 1; g.fillStyle = "#ffc1dd"; circle(g, 300, 330, 82); g.fillStyle = "rgba(255,255,255,.35)"; circle(g, 276, 304, 44); g.strokeStyle = "#fff0b8"; g.lineWidth = 13; g.beginPath(); g.ellipse(300, 330, 138, 30, -0.3, 0.12, Math.PI - 0.12); g.stroke(); g.fillStyle = "#9fe3ff"; circle(g, 880, 200, 46); g.fillStyle = "rgba(255,255,255,.4)"; circle(g, 868, 186, 22); },
  mid: (g, rnd) => { for (let i = 0; i < 26; i++) { const x = (i / 26) * W, r = 60 + rnd() * 70; wrap(x, r, (q) => { g.fillStyle = i % 2 ? "#f1ddff" : "#ffe4f3"; circle(g, q, H - 170 + rnd() * 30, r); }); } g.fillStyle = "#f6e4ff"; g.fillRect(0, H - 170, W, 170); },
  near: (g, rnd) => { // 雲の上の城
    const tower = (x, w, h, c) => { g.fillStyle = "#fff"; g.fillRect(x - w / 2, H - h, w, h); g.fillStyle = c; g.beginPath(); g.moveTo(x - w * 0.68, H - h); g.lineTo(x, H - h - w * 1.35); g.lineTo(x + w * 0.68, H - h); g.fill(); g.fillStyle = "#ffcf7a"; g.beginPath(); g.roundRect(x - 8, H - h + 26, 16, 28, 8); g.fill(); };
    for (const o of [260, 860]) { tower(o - 78, 50, 235, "#ff8fb8"); tower(o + 78, 50, 235, "#ff8fb8"); tower(o, 74, 300, "#8f7df2"); g.fillStyle = "#fff"; g.fillRect(o - 100, H - 180, 200, 180); }
    for (let i = 0; i < 22; i++) { const x = (i / 22) * W, r = 52 + rnd() * 48, y = H - 70 + rnd() * 24; wrap(x, r, (q) => { g.fillStyle = "#fff"; circle(g, q, y, r); }); } g.fillStyle = "#fff"; g.fillRect(0, H - 70, W, 70);
  },
};
const SCENE = [
  [city(300, 600, ["rgba(255,255,255,.42)"], null), city(220, 470, ["#cfeafc", "#dfe4ff", "#d6f3ee"], "rgba(255,255,255,.95)"), city(120, 320, ["#ffb9cf", "#8fd3ff", "#ffd98a", "#a8e6c4", "#c3b5ff"], "rgba(255,255,255,.92)")],
  [SEA.far, SEA.mid, SEA.near],
  [peaks(430, 190, "#c5efdf", null), hills(370, 46, 2, "#93dcb0", trees(13, (g, x, y, s) => pine(g, x, y, s * 0.95, "#6cc794"))), hills(275, 34, 3, "#6fce86", trees(11, (g, x, y, s, rnd, i) => (i % 3 ? roundTree(g, x, y, s, ["#4bb873", "#8fd65f", "#37a982"][i % 3]) : pine(g, x, y, s * 1.15, "#2f9f78"))))],
  [hills(500, 52, 2, "#dcefff"), hills(390, 50, 2, "#b9e58f", windmills), hills(320, 36, 3, "#8fd672", flowers)],
  [peaks(420, 210, "#cfe1f7", "#fff"), peaks(330, 130, "#abc9ec", "#fff"), hills(260, 30, 3, "#ffffff", trees(12, (g, x, y, s) => { pine(g, x, y, s, "#5fa9a5"); g.fillStyle = "#fff"; g.beginPath(); g.moveTo(x - s * 0.15, y - s * 0.96); g.lineTo(x, y - s * 1.22); g.lineTo(x + s * 0.15, y - s * 0.96); g.fill(); }))],
  [SPACE.far, SPACE.mid, SPACE.near],
];
const cache = new Map();
/** 景色の1枚。使うときに作り、古い景色は捨てる（メモリの節約） */
export function layer(scene, i) {
  const k = scene * 3 + i;
  if (!cache.has(k)) {
    cache.set(k, tile(1013 + k * 97, SCENE[scene][i]));
    if (cache.size > 7) cache.delete(cache.keys().next().value);
  }
  return cache.get(k);
}
export const hasLayer = (scene, i) => cache.has(scene * 3 + i);

/* ---------- 障害物（当たりの半径 = r） ---------- */
const eyes = (g, x, y, r, look = 0) => { for (const s of [-1, 1]) { g.fillStyle = "#fff"; circle(g, x + s * r * 0.3, y, r * 0.2); g.fillStyle = INK; circle(g, x + s * r * 0.3 - r * 0.06 + look, y, r * 0.1); } };
const angry = (g, x, y, r) => { g.lineWidth = r * 0.09; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x + s * r * 0.5, y - r * 0.36); g.lineTo(x + s * r * 0.14, y - r * 0.2); g.stroke(); } };
const KIND = {
  drone(g, r, t) {
    for (const s of [-1, 1]) { const w = r * 0.5 * Math.abs(Math.cos(t * 30 + s)); g.beginPath(); g.moveTo(s * r * 0.72 - w, -r * 0.74); g.lineTo(s * r * 0.72 + w, -r * 0.74); g.moveTo(s * r * 0.72, -r * 0.74); g.lineTo(s * r * 0.6, -r * 0.4); g.stroke(); }
    g.fillStyle = "#ff4259"; g.beginPath(); g.roundRect(-r * 0.95, -r * 0.52, r * 1.9, r * 1.1, r * 0.5); g.fill(); g.stroke();
    g.fillStyle = "#fff"; circle(g, -r * 0.18, 0, r * 0.32); g.fillStyle = INK; circle(g, -r * 0.26 + Math.sin(t * 4) * r * 0.1, 0, r * 0.16);
  },
  balloon(g, r, t, o) {
    const c = [["#ff7a59", "#ffe08a"], ["#7a6bf0", "#ffd1ec"], ["#16a98f", "#fff3b0"]][Math.floor(o.ph * 10) % 3];
    g.rotate(Math.sin(t * 1.3 + o.ph) * 0.05);
    g.beginPath(); g.moveTo(-r * 0.3, r * 0.9); g.lineTo(-r * 0.2, r * 1.25); g.moveTo(r * 0.3, r * 0.9); g.lineTo(r * 0.2, r * 1.25); g.stroke();
    g.fillStyle = "#b9794a"; g.beginPath(); g.roundRect(-r * 0.26, r * 1.22, r * 0.52, r * 0.34, r * 0.08); g.fill(); g.stroke();
    g.fillStyle = c[0]; circle(g, 0, 0, r); g.fillStyle = c[1]; g.beginPath(); g.ellipse(0, 0, r * 0.62, r, 0, 0, TAU); g.fill(); g.fillStyle = c[0]; g.beginPath(); g.ellipse(0, 0, r * 0.24, r, 0, 0, TAU); g.fill();
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); g.fillStyle = "rgba(255,255,255,.4)"; g.beginPath(); g.ellipse(-r * 0.5, -r * 0.5, r * 0.2, r * 0.12, -0.8, 0, TAU); g.fill();
  },
  bird(g, r, t, o) {
    if (Math.sin(t * o.sp + o.ph) < 0) g.scale(-1, 1);
    const f = Math.sin(t * 13 + o.ph);
    g.fillStyle = "#ff9f1c"; g.beginPath(); g.moveTo(-r * 0.85, -r * 0.16); g.lineTo(-r * 1.4, r * 0.06); g.lineTo(-r * 0.82, r * 0.24); g.fill(); g.stroke();
    g.fillStyle = "#4f6bea"; g.beginPath(); g.moveTo(r * 0.7, 0); g.lineTo(r * 1.4, -r * 0.34); g.lineTo(r * 1.25, r * 0.3); g.fill(); g.stroke(); circle(g, 0, 0, r * 0.95); g.stroke();
    g.fillStyle = "#dfe6ff"; g.beginPath(); g.ellipse(-r * 0.2, r * 0.4, r * 0.5, r * 0.38, 0, 0, TAU); g.fill();
    g.fillStyle = "#3550cf"; g.beginPath(); g.moveTo(-r * 0.1, -r * 0.1); g.quadraticCurveTo(r * 0.5, -r * 1.35 * f, r * 1.05, -r * 1.15 * f); g.quadraticCurveTo(r * 0.8, r * 0.1, r * 0.35, r * 0.28); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "#fff"; circle(g, -r * 0.44, -r * 0.24, r * 0.23); g.fillStyle = INK; circle(g, -r * 0.5, -r * 0.22, r * 0.11);
  },
  bee(g, r, t) {
    g.fillStyle = "rgba(255,255,255,.85)"; for (const s of [-1, 1]) { g.save(); g.translate(r * 0.1, -r * 0.6); g.rotate(s * 0.5 + Math.sin(t * 40) * 0.35); g.beginPath(); g.ellipse(0, -r * 0.55, r * 0.34, r * 0.62, 0, 0, TAU); g.fill(); g.stroke(); g.restore(); }
    g.fillStyle = INK; g.beginPath(); g.moveTo(r * 0.85, -r * 0.18); g.lineTo(r * 1.35, 0); g.lineTo(r * 0.85, r * 0.18); g.fill();
    g.save(); g.beginPath(); g.ellipse(0, 0, r, r * 0.8, 0, 0, TAU); g.fillStyle = "#ffc928"; g.fill(); g.clip(); g.fillStyle = INK; g.fillRect(r * 0.02, -r, r * 0.26, r * 2); g.fillRect(r * 0.52, -r, r * 0.26, r * 2); g.restore(); g.beginPath(); g.ellipse(0, 0, r, r * 0.8, 0, 0, TAU); g.stroke();
    eyes(g, -r * 0.42, -r * 0.08, r * 0.85); angry(g, -r * 0.42, -r * 0.02, r * 0.8);
  },
  cloud(g, r, t, o) {
    if (Math.sin(t * 3 + o.ph) > 0.2) { g.fillStyle = "#ffcf24"; g.beginPath(); g.moveTo(r * 0.1, r * 0.45); g.lineTo(-r * 0.26, r * 1.02); g.lineTo(0, r * 0.98); g.lineTo(-r * 0.16, r * 1.45); g.lineTo(r * 0.36, r * 0.82); g.lineTo(r * 0.1, r * 0.84); g.lineTo(r * 0.36, r * 0.45); g.fill(); g.lineWidth *= 0.7; g.stroke(); }
    const P = [[-0.55, 0.16, 0.45], [0.55, 0.16, 0.45], [-0.2, -0.28, 0.58], [0.34, -0.2, 0.5], [0, 0.24, 0.5]];
    g.fillStyle = INK; for (const [x, y, q] of P) circle(g, x * r, y * r, q * r + r * 0.07); g.fillStyle = "#8a90c4"; for (const [x, y, q] of P) circle(g, x * r, y * r, q * r); g.fillStyle = "#a9aedb"; circle(g, -r * 0.26, -r * 0.38, r * 0.34);
    eyes(g, 0, r * 0.1, r * 0.8); g.lineWidth = 3; angry(g, 0, r * 0.16, r * 0.8);
  },
  snow(g, r, t, o) {
    g.rotate(t * 0.8 * (o.ph > 3 ? 1 : -1));
    for (const [w, c] of [[r * 0.34, INK], [r * 0.2, "#e9f7ff"]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU, x = Math.cos(a), y = Math.sin(a); g.moveTo(0, 0); g.lineTo(x * r * 0.88, y * r * 0.88); for (const s of [-1, 1]) { g.moveTo(x * r * 0.52, y * r * 0.52); g.lineTo(x * r * 0.52 + Math.cos(a + s * 0.85) * r * 0.32, y * r * 0.52 + Math.sin(a + s * 0.85) * r * 0.32); } } g.stroke(); }
    g.fillStyle = "#53b4f5"; circle(g, 0, 0, r * 0.26); g.fillStyle = "#fff"; circle(g, -r * 0.06, -r * 0.07, r * 0.09);
  },
  ufo(g, r, t) {
    g.rotate(Math.sin(t * 3) * 0.12);
    g.fillStyle = "#bdf3ff"; g.beginPath(); g.arc(0, -r * 0.12, r * 0.58, Math.PI, TAU); g.closePath(); g.fill(); g.stroke(); g.fillStyle = "#5fd08a"; circle(g, 0, -r * 0.3, r * 0.26); eyes(g, 0, -r * 0.34, r * 0.4);
    g.fillStyle = "#f063a4"; g.beginPath(); g.ellipse(0, r * 0.12, r * 1.08, r * 0.42, 0, 0, TAU); g.fill(); g.stroke();
    for (let i = -2; i <= 2; i++) { g.fillStyle = Math.floor(t * 5 + i + 9) % 2 ? "#fff3a6" : "#ffb93e"; circle(g, i * r * 0.38, r * (0.24 - Math.abs(i) * 0.05), r * 0.1); }
  },
  meteor(g, r, t, o) {
    g.rotate(t * 1.2 * (o.ph > 3 ? 1 : -1)); g.fillStyle = "#b07ae0"; g.beginPath(); for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU, q = i % 2 ? r * 0.78 : r * 1.06; g.lineTo(Math.cos(a) * q, Math.sin(a) * q); } g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "#8a55bd"; circle(g, r * 0.3, r * 0.2, r * 0.22); circle(g, -r * 0.36, r * 0.3, r * 0.14); circle(g, -r * 0.1, -r * 0.4, r * 0.17); g.fillStyle = "rgba(255,255,255,.3)"; circle(g, -r * 0.34, -r * 0.3, r * 0.16);
  },
};
export const WHY = { drone: "ドローンにぶつかった！", balloon: "気球にぶつかった！", bird: "鳥にぶつかった！", bee: "ハチにぶつかった！", cloud: "かみなり雲に当たった！", snow: "氷の結晶に当たった！", ufo: "UFO にぶつかった！", meteor: "いん石に当たった！", fall: "落ちてしまった！" };
export function drawHazard(g, o, t) {
  g.save(); g.translate(o.x, o.y); g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = INK; g.lineWidth = 3 + o.r * 0.035;
  KIND[o.kind](g, o.r, t, o); g.restore();
}
