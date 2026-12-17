import "./round-rect.js";
import { DropSim, TIERS, BOX_W, BOX_H, LINE_Y } from "./drop-sim.js";
import { se, buzz } from "./audio.js";

/* ---------- おかしの絵（丸い輪郭の中に描く・r=100 の大きさ） ---------- */
const TAU = Math.PI * 2;
const disc = (g, r, f, x = 0, y = 0) => { g.fillStyle = f; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
const rad = (g, a, b, r = 100) => { const q = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r); q.addColorStop(0, a); q.addColorStop(1, b); return q; };
const spots = (n, fn) => { for (let i = 0; i < n; i++) { const a = i * 2.39996, d = Math.sqrt((i + 0.5) / n); fn(Math.cos(a) * d, Math.sin(a) * d, i); } };
function wavy(g, r, n, amp) { g.beginPath(); for (let i = 0; i <= 120; i++) { const a = (i / 120) * TAU, q = r - amp + Math.cos(a * n) * amp; g.lineTo(Math.cos(a) * q, Math.sin(a) * q); } g.closePath(); }
function berry(g, x, y, s, rot = 0) { g.save(); g.translate(x, y); g.rotate(rot); g.scale(s, s); g.fillStyle = "#f23b55"; g.beginPath(); g.moveTo(0, 17); g.bezierCurveTo(-20, 4, -17, -14, 0, -11); g.bezierCurveTo(17, -14, 20, 4, 0, 17); g.fill(); g.fillStyle = "#ffe08a"; for (const [a, b] of [[-6, -3], [5, -4], [0, 4], [-5, 5], [6, 4]]) g.fillRect(a - 1, b - 1.5, 2, 3); g.fillStyle = "#4fae5a"; g.beginPath(); g.ellipse(0, -12, 9, 3.6, 0, 0, TAU); g.fill(); g.restore(); }
const ART = [
  (g) => { disc(g, 98, rad(g, "#ffe3f0", "#ff6fa8")); g.save(); g.beginPath(); g.arc(0, 0, 98, 0, TAU); g.clip(); g.fillStyle = "rgba(255,255,255,.9)"; for (let i = 0; i < 6; i++) { g.beginPath(); const a = (i / 6) * TAU; g.moveTo(0, 0); g.quadraticCurveTo(Math.cos(a) * 60, Math.sin(a) * 60, Math.cos(a + 0.7) * 120, Math.sin(a + 0.7) * 120); g.lineTo(Math.cos(a + 1.15) * 120, Math.sin(a + 1.15) * 120); g.quadraticCurveTo(Math.cos(a + 0.5) * 60, Math.sin(a + 0.5) * 60, 0, 0); g.fill(); } g.restore(); },
  (g) => { disc(g, 98, rad(g, "#d8ff9c", "#5cc93c")); disc(g, 66, "rgba(255,255,255,.2)"); g.fillStyle = "rgba(255,255,255,.8)"; spots(22, (x, y) => g.fillRect(x * 84 - 3, y * 84 - 3, 6, 6)); },
  (g) => { disc(g, 98, rad(g, "#a8683c", "#56290f")); g.strokeStyle = "#fff1dc"; g.lineWidth = 9; g.lineCap = "round"; g.beginPath(); for (let i = -2; i <= 2; i++) { const h = Math.sqrt(1 - (i / 3.1) ** 2) * 66; g.moveTo(i * 28 - 9, -h); g.lineTo(i * 28 + 9, h); } g.stroke(); },
  (g) => { disc(g, 98, "#b98ce8"); wavy(g, 98, 26, 5); g.fillStyle = "#8f5cc9"; g.fill(); disc(g, 84, rad(g, "#ecd6ff", "#bd8ff0", 84)); disc(g, 60, "rgba(255,255,255,.16)"); },
  (g) => { wavy(g, 99, 9, 2.5); g.fillStyle = rad(g, "#f7cd8b", "#cd8740"); g.fill(); spots(11, (x, y, i) => { g.save(); g.translate(x * 74, y * 74); g.rotate(i * 1.7); g.fillStyle = "#5a2d14"; g.beginPath(); g.roundRect(-12, -9, 24, 18, 6); g.fill(); g.fillStyle = "rgba(255,255,255,.22)"; g.fillRect(-7, -5, 9, 4); g.restore(); }); },
  (g) => { disc(g, 98, rad(g, "#fff0b5", "#f6c64c")); disc(g, 70, rad(g, "#a9591f", "#6d300b", 70)); g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = 7; g.lineCap = "round"; g.beginPath(); g.arc(0, 0, 52, 3.5, 4.6); g.stroke(); disc(g, 25, "#fffaf0"); disc(g, 15, "#f23b55", 0, -2); disc(g, 4, "#ffc0ca", -5, -7); },
  (g) => { disc(g, 98, rad(g, "#f5c27a", "#cc833a")); wavy(g, 90, 11, 4); g.fillStyle = rad(g, "#ffb3d2", "#f9649f", 90); g.fill(); const cs = ["#fff", "#ffe35c", "#6fe0ff", "#9dff8a"]; spots(40, (x, y, i) => { const d = Math.hypot(x, y); if (d < 0.5) return; g.save(); g.translate(x * 80, y * 80); g.rotate(i * 2.1); g.fillStyle = cs[i % 4]; g.beginPath(); g.roundRect(-7, -2.4, 14, 4.8, 2.4); g.fill(); g.restore(); }); disc(g, 33, "#b56a2a"); disc(g, 28, "#fff4e8"); },
  (g) => { disc(g, 99, rad(g, "#f2bd72", "#b97630")); disc(g, 86, "#fff6e6"); g.strokeStyle = "#e8a957"; g.lineWidth = 19; g.lineCap = "round"; g.beginPath(); for (let i = 0; i < 90; i++) { const a = i * 0.14, d = 8 + i * 0.74; g.lineTo(Math.cos(a) * d, Math.sin(a) * d); } g.stroke(); berry(g, 38, -32, 1.1, 0.5); },
  (g) => { disc(g, 99, rad(g, "#ffd995", "#cf8634")); disc(g, 85, rad(g, "#f2b265", "#d98e3c", 85)); g.fillStyle = "#a34f12"; g.globalAlpha = 0.75; wavy(g, 64, 5, 10); g.fill(); g.globalAlpha = 1; g.save(); g.rotate(0.25); g.fillStyle = "#ffe98f"; g.beginPath(); g.roundRect(-23, -23, 46, 46, 9); g.fill(); g.fillStyle = "#fff7cf"; g.fillRect(-15, -16, 22, 9); g.restore(); },
  (g) => { wavy(g, 99, 24, 3.5); g.fillStyle = rad(g, "#f3c27c", "#b87129"); g.fill(); disc(g, 80, "#fff0b8"); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; if (i % 2) { disc(g, 20, "#ff9d2e", Math.cos(a) * 55, Math.sin(a) * 55); disc(g, 14, "#ffc45c", Math.cos(a) * 55, Math.sin(a) * 55); } else berry(g, Math.cos(a) * 55, Math.sin(a) * 55, 1.25, a); } for (const [x, y] of [[-12, -8], [12, -6], [0, 13]]) { disc(g, 14, "#4c5fd0", x, y); disc(g, 4, "#a9b6ff", x - 4, y - 4); } },
  (g) => { disc(g, 99, "#ffc7da"); for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; disc(g, 15, "#fff", Math.cos(a) * 83, Math.sin(a) * 83); disc(g, 6, "#ffe3ee", Math.cos(a) * 83 - 3, Math.sin(a) * 83 - 4); } disc(g, 70, rad(g, "#ffffff", "#ffeef4", 70)); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; berry(g, Math.cos(a) * 46, Math.sin(a) * 46, 1.35, a + 1.57); } g.fillStyle = "#ffc93c"; g.beginPath(); for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU - 1.57, d = i % 2 ? 11 : 24; g.lineTo(Math.cos(a) * d, Math.sin(a) * d); } g.fill(); },
];
const sprites = TIERS.map((t, i) => {
  const px = Math.ceil(t.r * 2 * 2.4) + 8, c = document.createElement("canvas"); c.width = c.height = px;
  const g = c.getContext("2d"); g.translate(px / 2, px / 2); g.scale((t.r * 2.4) / 100, (t.r * 2.4) / 100);
  ART[i](g);
  g.lineWidth = 3.5; g.strokeStyle = "rgba(90,40,30,.28)"; g.beginPath(); g.arc(0, 0, 97.5, 0, TAU); g.stroke();
  g.fillStyle = "rgba(255,255,255,.4)"; g.beginPath(); g.ellipse(-44, -58, 24, 11, -0.75, 0, TAU); g.fill();
  return { c, k: px / 2 / 2.4 };
});
export function drawSweet(g, tier, x, y, r, a = 0) { const s = sprites[tier], q = (s.k * r) / TIERS[tier].r; g.save(); g.translate(x, y); g.rotate(a); g.drawImage(s.c, -q, -q, q * 2, q * 2); g.restore(); }

export class DropGame {
  constructor(canvas, ui) {
    this.cv = canvas; this.g = canvas.getContext("2d"); this.ui = ui;
    this.calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.reset();
  }
  reset() { this.sim = new DropSim(); this.x = BOX_W / 2; this.aim = false; this.parts = []; this.pops = []; this.time = 0; this.sh = 0; this.ended = false; this.endT = 0; this.acc = 0; this.orderT = 0; this.drops = 0; this.hud(); }
  resize(w, h, dpr) {
    this.W = w; this.H = h; this.dpr = dpr;
    const top = 178, bot = 112;
    this.k = Math.min((w - 28) / BOX_W, (h - top - bot) / (BOX_H + 40));
    this.ox = (w - BOX_W * this.k) / 2;
    this.oy = top + 40 * this.k + Math.max(0, (h - top - bot - (BOX_H + 40) * this.k) / 2);
  }
  hud() { const s = this.sim; this.ui.hud({ score: s.score, sub: s.chain > 1 ? `${s.chain} れんさ` : "", mult: 0, chain: s.chain, gauge: s.gauge }); }
  toX(cx) { return this.sim.clampX((cx - this.ox) / this.k, this.sim.cur); }
  down(x) { this.aim = true; this.x = this.toX(x); }
  move(x, y, mouse) { if (this.aim || mouse) this.x = this.toX(x); }
  up(x) { if (!this.aim) return; this.aim = false; if (x != null) { this.x = this.toX(x); if (this.sim.drop(this.x)) this.drops++; } }
  skill() { if (this.sim.shake()) { se.shake(); buzz(200); } }

  update(dt) {
    const s = this.sim;
    this.time += dt; this.acc = Math.min(0.1, this.acc + dt);
    while (this.acc >= 1 / 60) { this.acc -= 1 / 60; s.step(1 / 60); }
    for (const e of s.ev) {
      if (e.k === "drop") se.drop();
      else if (e.k === "merge") {
        se.merge(e.tier, e.chain); buzz(8 + e.tier * 2);
        const R = TIERS[Math.min(10, e.tier)].r, cs = ["#ffd14a", "#ff7fb0", "#7fe3ff", "#fff"];
        for (let i = 0; i < 8 + e.tier * 2; i++) { const a = Math.random() * TAU, v = 90 + Math.random() * (140 + e.tier * 26), l = 0.35 + Math.random() * 0.35; this.parts.push({ x: e.x + Math.cos(a) * R * 0.6, y: e.y + Math.sin(a) * R * 0.6, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, l, m: l, c: cs[i % 4], s: 4 + Math.random() * 5 }); }
        this.pops.push({ x: e.x, y: e.y, l: 0.9, m: 0.9, t: `+${e.pts}`, big: e.tier > 5, c: e.chain > 1 ? `${e.chain}れんさ！` : "" });
        if (e.tier > 6) this.sh = 0.2;
        if (e.last) se.big();
      } else if (e.k === "order") { se.order(); this.orderT = 1.6; this.lastOrder = e; }
      else if (e.k === "newtier") { se.big(); this.pops.push({ x: BOX_W / 2, y: 170, l: 1.5, m: 1.5, t: `${TIERS[e.tier].name} 完成！`, big: true, c: "" }); }
      else if (e.k === "ready") se.ready();
      else if (e.k === "over") { se.over(); buzz(90); }
    }
    s.ev.length = 0;
    this.orderT = Math.max(0, this.orderT - dt); this.sh = Math.max(0, this.sh - dt);
    for (const arr of [this.parts, this.pops]) for (let i = arr.length - 1; i >= 0; i--) { const o = arr[i]; o.l -= dt; if (o.l <= 0) { arr.splice(i, 1); continue; } if (arr === this.parts) { o.x += o.vx * dt; o.y += o.vy * dt; o.vy += 420 * dt; } else o.y -= 34 * dt; }
    this.hud();
    if (!s.alive) { this.endT += dt; if (this.endT > 1.1 && !this.ended) { this.ended = true; this.ui.over({ score: s.score, stats: [["最大のおかし", TIERS[s.maxTier].name], ["注文クリア", s.orders], ["最大れんさ", s.maxChain]], reason: "箱からあふれちゃった！" }); } }
  }

  draw() {
    const { g, W, H, dpr, k, sim: s } = this;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, "#ffe1ec"); bg.addColorStop(0.55, "#fff3dc"); bg.addColorStop(1, "#d9f2ff"); g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.fillStyle = "rgba(255,255,255,.55)"; for (let i = 0; i < 26; i++) { const x = (i * 97) % W, y = (((i * 173 + this.time * (8 + (i % 5) * 4)) % (H + 60)) + H + 60) % (H + 60) - 30; g.beginPath(); g.arc(x, y, 5 + (i % 4) * 4, 0, TAU); g.fill(); }
    g.save(); g.translate(this.ox, this.oy); g.scale(k, k);
    const amp = (s.shakeT > 0 ? 7 : this.sh * 16) * (this.calm ? 0 : 1); if (amp) g.translate(Math.sin(this.time * 70) * amp, Math.cos(this.time * 53) * amp * 0.5);
    // 箱
    g.fillStyle = "#e79a5b"; g.beginPath(); g.roundRect(-11, 4, BOX_W + 22, BOX_H + 8, 20); g.fill();
    g.fillStyle = "#fffaf1"; g.beginPath(); g.roundRect(0, 0, BOX_W, BOX_H, 11); g.fill();
    g.save(); g.beginPath(); g.roundRect(0, 0, BOX_W, BOX_H, 11); g.clip(); g.fillStyle = "rgba(255,190,140,.16)"; for (let x = 0; x < BOX_W; x += 50) g.fillRect(x, 0, 25, BOX_H); g.restore();
    const hot = s.danger > 0;
    g.strokeStyle = hot ? `rgba(242,59,85,${0.55 + Math.sin(this.time * 16) * 0.4})` : "rgba(231,154,91,.6)"; g.lineWidth = hot ? 4 : 2; g.setLineDash([11, 9]); g.beginPath(); g.moveTo(5, LINE_Y); g.lineTo(BOX_W - 5, LINE_Y); g.stroke(); g.setLineDash([]);
    // 落とす所
    if (s.alive) {
      const x = s.clampX(this.x, s.cur);
      g.strokeStyle = "rgba(255,111,168,.55)"; g.lineWidth = 3; g.setLineDash([3, 10]); g.lineCap = "round"; g.beginPath(); g.moveTo(x, 24); g.lineTo(x, BOX_H - 4); g.stroke(); g.setLineDash([]);
      g.globalAlpha = s.cool > 0 ? 0.35 : 1; drawSweet(g, s.cur, x, 18 - (s.cool > 0 ? s.cool * 30 : 0), TIERS[s.cur].r, Math.sin(this.time * 3) * 0.08); g.globalAlpha = 1;
      if (!this.drops) { g.textAlign = "center"; g.fillStyle = "#9b5a3a"; g.font = "900 20px system-ui"; g.fillText("指をすべらせて、はなすと落ちる", BOX_W / 2, 250); g.font = "800 16px system-ui"; g.fillText("同じおかしをくっつけよう！", BOX_W / 2, 280); }
    }
    for (const o of s.items) { const q = 1 + Math.sin(o.pop * Math.PI) * 0.13; drawSweet(g, o.tier, o.x, o.y, o.r * q, o.a = o.a + o.w / 60); if (!s.alive) { g.globalAlpha = Math.min(0.45, this.endT * 0.5); g.fillStyle = "#8a7a7a"; g.beginPath(); g.arc(o.x, o.y, o.r, 0, TAU); g.fill(); g.globalAlpha = 1; } }
    for (const o of this.parts) { g.globalAlpha = o.l / o.m; g.fillStyle = o.c; g.beginPath(); g.arc(o.x, o.y, o.s * (o.l / o.m), 0, TAU); g.fill(); } g.globalAlpha = 1;
    g.textAlign = "center"; g.lineJoin = "round";
    for (const o of this.pops) { g.globalAlpha = Math.min(1, o.l * 3); g.font = `900 ${o.big ? 34 : 23}px system-ui`; g.lineWidth = 7; g.strokeStyle = "#fff"; g.strokeText(o.t, o.x, o.y); g.fillStyle = "#e0457b"; g.fillText(o.t, o.x, o.y); if (o.c) { g.font = "900 18px system-ui"; g.strokeText(o.c, o.x, o.y - 27); g.fillStyle = "#f08a1d"; g.fillText(o.c, o.x, o.y - 27); } } g.globalAlpha = 1;
    g.restore();

    // 注文と次のおかし
    const card = (x, w, title) => { g.fillStyle = "rgba(255,255,255,.88)"; g.beginPath(); g.roundRect(x, 104, w, 62, 18); g.fill(); g.fillStyle = "#b07a5e"; g.font = "800 11px system-ui"; g.textAlign = "left"; g.fillText(title, x + 64, 125); };
    const cw = Math.min(W - 28, BOX_W * k + 22), x0 = (W - cw) / 2, w1 = cw - 118;
    const done = this.orderT > 0 ? this.lastOrder : null, tier = done ? done.tier : s.order.tier;
    card(x0, w1, done ? "注文クリア！" : "お客さんの注文"); drawSweet(g, tier, x0 + 33, 135, 23);
    g.fillStyle = done ? "#1fa56b" : "#5b2d1c"; g.font = "900 17px system-ui"; g.fillText(done ? `+${done.bonus}点` : TIERS[tier].name, x0 + 64, 145); if (!done) { g.fillStyle = "#f08a1d"; g.font = "800 11px system-ui"; g.fillText(`+${s.order.bonus}点`, x0 + 64, 159); }
    card(x0 + w1 + 8, 110, "つぎ"); drawSweet(g, s.next, x0 + w1 + 41, 135, 11 + s.next * 3.2);
  }
}
