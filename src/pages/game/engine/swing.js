import "./round-rect.js";
import { SwingSim, clamp, lerp, NET_END, NET_Y, SCENES, ZONE } from "./swing-sim.js";
import { INK, PAL, WHY, drawHazard, hasLayer, layer } from "./swing-art.js";
import { se, bgm, buzz } from "./audio.js";

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => { const x = hex(a), y = hex(b); return `rgb(${x.map((v, i) => Math.round(lerp(v, y[i], t))).join(",")})`; };
const rgba = (c, a) => c.replace("rgb(", "rgba(").replace(")", `,${a})`);

function glowSprite(color) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d"), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, color); r.addColorStop(0.25, color + "88"); r.addColorStop(1, color + "00");
  g.fillStyle = r; g.fillRect(0, 0, 128, 128); return c;
}
function cloudSprite() {
  const c = document.createElement("canvas"); c.width = 320; c.height = 150;
  const g = c.getContext("2d"); g.fillStyle = "#fff";
  for (const [x, y, r] of [[80, 98, 38], [130, 70, 52], [190, 78, 46], [240, 102, 34], [160, 104, 40]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  g.globalCompositeOperation = "destination-out"; g.fillRect(0, 124, 320, 40); return c;
}

export class SwingGame {
  constructor(canvas, ui) {
    this.cv = canvas; this.g = canvas.getContext("2d"); this.ui = ui;
    this.layers = [{ k: 0.08, y: 70 }, { k: 0.22, y: 120 }, { k: 0.5, y: 150 }];
    for (let i = 0; i < 3; i++) layer(0, i);
    this.cloud = cloudSprite();
    this.glow = { white: glowSprite("#ffffff"), gold: glowSprite("#ffd23e"), red: glowSprite("#ff7a88") };
    this.calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.reset();
  }
  reset() {
    this.sim = new SwingSim();
    this.held = false; this.parts = []; this.pops = []; this.rings = []; this.trail = [];
    this.cam = { x: this.sim.p.x - 130, y: -70, z: 1 }; this.shake = 0; this.flash = 0; this.slow = 0; this.deadT = 0; this.time = 0; this.orbN = 0; this.ended = false; this.zone = 0; this.banner = 0; this.taught = 0;
    this.hud();
  }
  resize(w, h, dpr) { this.W = w; this.H = h; this.dpr = dpr; }
  down() { this.held = true; }
  up() { this.held = false; }
  move() {}
  hud() { const s = this.sim; this.ui.hud({ score: s.score, sub: `${s.meters}m`, mult: s.mult, chain: s.chain }); }

  burst(x, y, col, n, sp = 320) {
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, v = sp * (0.25 + Math.random()); const l = 0.35 + Math.random() * 0.5; this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, l, m: l, c: col }); }
    if (this.parts.length > 220) this.parts.splice(0, this.parts.length - 220);
  }
  update(dt) {
    const s = this.sim;
    this.time += dt;
    if (this.slow > 0) { this.slow -= dt; dt *= 0.3; }
    // はじめの1回だけ、離すタイミングで時間をゆっくりに
    if (this.taught === 0 && s.sweet) dt *= 0.3;
    if (s.alive) s.step(dt, this.held);
    for (const e of s.ev) this.event(e);
    s.ev.length = 0;

    const p = s.p;
    if (s.started && s.alive) { this.trail.push({ x: p.x, y: p.y, hot: s.chain >= 4 }); if (this.trail.length > 26) this.trail.shift(); }
    const sp = Math.hypot(p.vx, p.vy);
    const z = 1 - clamp((sp - 500) / 600, 0, 1) * 0.1;
    const f = 1 - Math.exp(-dt * 7);
    const vw = this.W / (this.H / 1200);
    this.cam.x += (p.x - vw * 0.3 + clamp(p.vx, 0, 900) * 0.03 - this.cam.x) * (s.started ? f : 1);
    this.cam.y += (Math.min(-70, p.y - 260) - this.cam.y) * f;
    this.cam.z += (z - this.cam.z) * (1 - Math.exp(-dt * 2));
    // 次の景色は、近づいたら1枚ずつ用意する（いっぺんに作ると引っかかるため）
    const zf = Math.max(0, s.maxX) / ZONE, zi = Math.floor(zf), n = SCENES.length;
    if (zf - zi > 0.35) { const i = [0, 1, 2].find((q) => !hasLayer((zi + 1) % n, q)); if (i != null) layer((zi + 1) % n, i); }
    if (zi > this.zone) { this.zone = zi; this.banner = 2.4; se.order(); }
    this.banner = Math.max(0, this.banner - dt);
    this.shake = Math.max(0, this.shake - dt); this.flash = Math.max(0, this.flash - dt * 2.5);
    const step = (arr, fn) => { for (let i = arr.length - 1; i >= 0; i--) { const o = arr[i]; o.l -= dt; if (o.l <= 0) arr.splice(i, 1); else fn(o); } };
    step(this.parts, (o) => { o.x += o.vx * dt; o.y += o.vy * dt; o.vy += 500 * dt; });
    step(this.pops, (o) => { o.y -= 50 * dt; o.x += p.vx * 0.75 * dt; });
    step(this.rings, () => {});
    bgm.level(s.started ? clamp(1 + Math.floor(s.chain / 3), 1, 3) : 0);
    this.hud();
    if (!s.alive) { this.deadT += dt; if (this.deadT > 0.75 && !this.ended) { this.ended = true; this.ui.over({ score: s.score, stats: [["距離", `${s.meters}m`], ["PERFECT", s.perfects], ["最大チェイン", s.maxChain]], reason: WHY[s.why] ?? WHY.fall }); } }
  }
  event(e) {
    const s = this.sim;
    if (e.k === "hook") { se.hook(); this.rings.push({ x: e.x, y: e.y, l: 0.35, m: 0.35, c: "#2f7bff", r: 50 }); }
    else if (e.k === "release") se.release();
    else if (e.k === "perfect") { this.taught = 1; se.perfect(s.chain); buzz(12); this.burst(e.x, e.y, "#ff8a1f", 14); this.rings.push({ x: e.x, y: e.y, l: 0.4, m: 0.4, c: "#ff8a1f", r: 90 }); }
    else if (e.k === "pop") { if (e.text === "FLIP") se.flip(); if (e.text[0] === "ギ") { se.near(); this.slow = 0.16; } this.pops.push({ x: e.x, y: e.y, l: 0.9, m: 0.9, t: e.text, v: e.v }); }
    else if (e.k === "orb") { se.orb(this.orbN++); this.burst(e.x, e.y, "#ffb400", 6, 180); }
    else if (e.k === "net") { se.net(); buzz(20); this.burst(e.x, e.y, "#18b77a", 16); }
    else if (e.k === "die") { se.crash(); buzz(90); bgm.stop(); this.shake = 0.5; this.flash = 1; this.slow = 0.5; this.burst(e.x, e.y, "#ff4fa3", 40, 560); this.burst(e.x, e.y, "#ffc93c", 20, 380); }
  }

  draw() {
    const { g, W, H, dpr, sim: s, cam } = this;
    const k = H / 1200, vw = W / k, p = s.p;
    const n = PAL.length, zf = Math.max(0, s.maxX) / ZONE, zi = Math.floor(zf), zt = clamp((zf - zi - 0.86) / 0.14, 0, 1);
    const A = PAL[zi % n], B = PAL[(zi + 1) % n];
    const c = A.map((v, i) => mix(v, B[i], zt));
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, c[0]); sky.addColorStop(0.72, c[1]); sky.addColorStop(1, c[1]);
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    g.scale(k, k);
    // 太陽
    const mx = vw * 0.74, my = 330 - cam.y * 0.1;
    const halo = g.createRadialGradient(mx, my, 60, mx, my, 400); halo.addColorStop(0, rgba(c[2], 0.95)); halo.addColorStop(0.4, rgba(c[2], 0.4)); halo.addColorStop(1, rgba(c[2], 0));
    g.fillStyle = halo; g.fillRect(mx - 400, my - 400, 800, 800);
    g.fillStyle = c[3]; g.beginPath(); g.arc(mx, my, 92, 0, 7); g.fill();
    g.fillStyle = "rgba(255,255,255,.3)"; g.beginPath(); g.arc(mx, my, 70, 0, 7); g.fill();
    // 雲
    for (let i = 0; i < 6; i++) {
      const sc = 0.7 + (i % 3) * 0.35, span = vw + 500, x = ((((i * 331 - cam.x * (0.05 + (i % 3) * 0.035) - this.time * (5 + i)) % span) + span) % span) - 380;
      g.globalAlpha = 0.65 + (i % 3) * 0.14; g.drawImage(this.cloud, x, 120 + ((i * 197) % 520) - cam.y * 0.15, 320 * sc, 150 * sc);
    }
    g.globalAlpha = 1;
    // 景色（切り替わるところは重ねて、なめらかに変える）
    for (const [q, a] of zt > 0 ? [[zi % n, 1 - zt], [(zi + 1) % n, zt]] : [[zi % n, 1]])
      for (let i = 0; i < 3; i++) { const L = this.layers[i], img = layer(q, i), off = (((cam.x * L.k) % 1200) + 1200) % 1200; g.globalAlpha = zt > 0 ? Math.min(1, a * 1.6) : 1; for (let x = -off; x < vw; x += 1200) g.drawImage(img, x, 300 + L.y - cam.y * L.k * 0.5); }
    g.globalAlpha = 1;
    const haze = g.createLinearGradient(0, 860, 0, 1200); haze.addColorStop(0, "rgba(255,255,255,0)"); haze.addColorStop(1, "rgba(255,255,255,.5)"); g.fillStyle = haze; g.fillRect(0, 860, vw, 340);

    g.save();
    const px = vw * 0.3, py = 600;
    g.translate(px, py); g.scale(cam.z, cam.z); g.translate(-px, -py);
    if (this.shake > 0 && !this.calm) g.translate((Math.random() - 0.5) * this.shake * 50, (Math.random() - 0.5) * this.shake * 50);
    g.translate(-cam.x, -cam.y);
    const L = cam.x - 120, RR = cam.x + vw * 1.15 + 60;
    const spr = (img, x, y, r, a = 1) => { g.globalAlpha = a; g.drawImage(img, x - r, y - r, r * 2, r * 2); g.globalAlpha = 1; };
    const dot = (x, y, r, f) => { g.fillStyle = f; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };

    // ネット
    if (L < NET_END) {
      const end = Math.min(RR, NET_END), y = NET_Y + 18;
      g.strokeStyle = "#fff"; g.lineWidth = 2.5; g.globalAlpha = 0.9; g.beginPath(); for (let x = Math.floor(L / 34) * 34; x < end; x += 34) { g.moveTo(x, y); g.lineTo(x + 34, y + 50); g.moveTo(x + 34, y); g.lineTo(x, y + 50); } g.stroke(); g.globalAlpha = 1;
      for (const [w, f] of [[12, "#fff"], [7, "#18b77a"]]) { g.strokeStyle = f; g.lineWidth = w; g.beginPath(); g.moveTo(L, y); g.lineTo(end, y); g.stroke(); }
      if (RR > NET_END) { g.font = "900 26px system-ui"; g.textAlign = "center"; g.lineJoin = "round"; g.lineWidth = 8; g.strokeStyle = "#fff"; g.strokeText("ここから先はネットなし！", NET_END, y - 26); g.fillStyle = "#e5344f"; g.fillText("ここから先はネットなし！", NET_END, y - 26); }
    }
    // 光の玉
    for (const o of s.orbs) if (!o.got && o.x > L && o.x < RR) { spr(this.glow.white, o.x, o.y, 30, 0.9); const q = 11 + Math.sin(this.time * 6 + o.x) * 1.2; dot(o.x, o.y, q, "#f08a00"); dot(o.x, o.y, q - 3, "#ffd23e"); dot(o.x - 3, o.y - 3, 2.6, "#fff"); }
    // ワイヤーを掛ける所
    const target = s.alive && !s.rope ? s.pick() : null;
    for (const a of s.anchors) {
      if (a.x < L || a.x > RR) continue;
      const on = s.rope?.a === a, tg = target === a;
      const pg = g.createLinearGradient(0, a.y - 420, 0, a.y); pg.addColorStop(0, "rgba(31,42,86,0)"); pg.addColorStop(1, "rgba(31,42,86,.5)");
      g.fillStyle = pg; g.fillRect(a.x - 2, a.y - 420, 4, 420);
      spr(this.glow[on ? "gold" : "white"], a.x, a.y, on || tg ? 62 : 46, 0.9);
      dot(a.x, a.y, 18, INK); dot(a.x, a.y, 14.5, on ? "#ff9f1c" : "#ff4f8b"); dot(a.x, a.y, 6, "#fff");
      if (tg) { g.save(); g.translate(a.x, a.y); g.rotate(this.time * 2); g.strokeStyle = "#2f7bff"; g.lineWidth = 4.5; g.setLineDash([17, 11]); g.beginPath(); g.arc(0, 0, 31 + Math.sin(this.time * 9) * 2, 0, 7); g.stroke(); g.restore(); }
    }
    // 障害物
    for (const d of s.drones) {
      if (d.x < L - 60 || d.x > RR + 60) continue;
      spr(this.glow.red, d.x, d.y, d.r * 1.9, 0.5);
      drawHazard(g, d, this.time);
    }
    // 軌跡（マフラー）
    const T = this.trail;
    if (T.length > 2) { g.lineCap = "round"; for (const pass of [0, 1]) for (let i = 1; i < T.length; i++) { const q = i / T.length; g.globalAlpha = pass ? 0.25 + q * 0.75 : q * 0.8; g.strokeStyle = pass ? (T[i].hot ? "#ff8a1f" : "#ff4f8b") : "#fff"; g.lineWidth = 2 + q * 11 + (pass ? 0 : 6); g.beginPath(); g.moveTo(T[i - 1].x, T[i - 1].y); g.lineTo(T[i].x, T[i].y); g.stroke(); } g.globalAlpha = 1; }
    // ワイヤー
    if (s.rope && s.alive) {
      const a = s.rope.a;
      g.lineCap = "round";
      for (const [w, f] of [[11, "rgba(255,255,255,.9)"], [5, s.sweet ? "#ff8a1f" : "#2f7bff"]]) { g.lineWidth = w; g.strokeStyle = f; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(p.x, p.y); g.stroke(); }
    }
    if (s.alive) this.hero(p, s);
    for (const o of this.rings) { const q = 1 - o.l / o.m; g.globalAlpha = 1 - q; g.strokeStyle = o.c; g.lineWidth = 7 * (1 - q) + 1; g.beginPath(); g.arc(o.x, o.y, 15 + o.r * q, 0, 7); g.stroke(); }
    for (const o of this.parts) { g.globalAlpha = o.l / o.m; dot(o.x, o.y, 4.5 * (o.l / o.m) + 1.5, o.c); }
    g.globalAlpha = 1;
    g.textAlign = "center"; g.lineJoin = "round";
    for (const o of this.pops) { const q = 1 - o.l / o.m, sc = q < 0.12 ? 0.6 + q * 4 : 1.08; g.globalAlpha = Math.min(1, o.l * 3); g.save(); g.translate(o.x, o.y); g.scale(sc, sc); g.strokeStyle = "#fff"; g.lineWidth = 9; g.font = "italic 900 32px system-ui"; g.strokeText(o.t, 0, 0); g.fillStyle = o.t === "PERFECT" ? "#f26a00" : INK; g.fillText(o.t, 0, 0); g.font = "900 22px system-ui"; g.strokeText(`+${o.v}`, 0, 26); g.fillStyle = "#1f62e0"; g.fillText(`+${o.v}`, 0, 26); g.restore(); }
    g.globalAlpha = 1;
    g.restore();

    // スピード線
    const sp = Math.hypot(p.vx, p.vy);
    if (s.alive && sp > 620 && !this.calm) { g.strokeStyle = "#fff"; g.lineWidth = 3; g.globalAlpha = clamp((sp - 620) / 500, 0, 0.75); g.beginPath(); for (let i = 0; i < 12; i++) { const y = (i * 137 + Math.floor(this.time * 24) * 71) % 1200, x = ((i * 211 - this.time * 2600) % (vw + 200) + vw + 200) % (vw + 200) - 100; g.moveTo(x, y); g.lineTo(x + 110, y); } g.stroke(); g.globalAlpha = 1; }
    if (this.flash > 0) { g.globalAlpha = this.flash * 0.6; g.fillStyle = "#fff"; g.fillRect(0, 0, vw, 1200); g.globalAlpha = 1; }
    // 新しい景色の名前
    if (this.banner > 0) {
      const q = 2.4 - this.banner, a = Math.min(1, q * 5, this.banner * 2.5);
      g.globalAlpha = a; g.textAlign = "center"; g.lineJoin = "round"; g.strokeStyle = "#fff"; g.fillStyle = INK;
      g.font = "900 46px system-ui"; g.lineWidth = 12; const y = 250 - (1 - Math.min(1, q * 4)) * 30, name = SCENES[this.zone % SCENES.length].name; g.strokeText(name, vw / 2, y); g.fillText(name, vw / 2, y);
      g.font = "900 24px system-ui"; g.lineWidth = 8; const m = `${Math.round((this.zone * ZONE) / 50)}m 突破！`; g.strokeText(m, vw / 2, y + 38); g.fillStyle = "#f26a00"; g.fillText(m, vw / 2, y + 38); g.globalAlpha = 1;
    }
    // 操作の案内
    let tip = "";
    if (!s.started) tip = "画面を押したままにする";
    else if (this.taught === 0 && s.alive) tip = s.rope ? (s.sweet ? "いま はなす！" : "そのまま 押しつづけて…") : "落ちる前に また押す！";
    if (tip) { const now = tip[0] === "い"; g.textAlign = "center"; g.lineJoin = "round"; g.font = "900 40px system-ui"; g.lineWidth = 12; g.strokeStyle = "#fff"; const q = Math.min(1, (vw - 40) / 480) * (1 + Math.sin(this.time * 7) * (now ? 0.08 : 0.025)); g.save(); g.translate(vw / 2, 905); g.scale(q, q); g.strokeText(tip, 0, 0); g.fillStyle = now ? "#f26a00" : INK; g.fillText(tip, 0, 0); g.restore(); }
  }
  hero(p, s) {
    const g = this.g;
    g.save(); g.translate(p.x, p.y); g.rotate(p.rot);
    g.lineCap = "round"; g.lineJoin = "round";
    const run = Math.sin(this.time * 9) * 0.25, air = !s.rope;
    g.strokeStyle = INK; g.lineWidth = 11; const limbs = () => { g.beginPath(); g.moveTo(0, 12); g.lineTo(air ? -12 : -7 - run * 8, 24); g.lineTo(air ? -3 : -15 - run * 14, air ? 32 : 37); g.moveTo(2, 12); g.lineTo(air ? 11 : 6, 23); g.lineTo(air ? 18 : -1 + run * 10, air ? 17 : 38); g.moveTo(0, -5); if (air) { g.lineTo(15, -13); g.moveTo(0, -5); g.lineTo(-15, -9); } else { g.lineTo(1, -32); g.moveTo(0, -4); g.lineTo(-13, 7); } g.stroke(); };
    limbs();
    g.fillStyle = INK; g.beginPath(); g.roundRect(-11, -13, 22, 31, 10); g.fill(); g.beginPath(); g.arc(3, -20, 13.5, 0, 7); g.fill();
    g.strokeStyle = "#fff"; g.lineWidth = 5; limbs();
    g.fillStyle = "#fff"; g.beginPath(); g.roundRect(-8, -10, 16, 25, 8); g.fill();
    g.fillStyle = "#ff4f8b"; g.beginPath(); g.roundRect(-9, -12, 18, 7, 3.5); g.fill();
    g.fillStyle = "#fff"; g.beginPath(); g.arc(3, -20, 10.5, 0, 7); g.fill();
    g.fillStyle = INK; g.beginPath(); g.roundRect(2, -24.5, 12, 8, 4); g.fill();
    g.fillStyle = "#6fd6ff"; g.beginPath(); g.roundRect(6, -22.5, 7, 3.2, 1.6); g.fill();
    g.restore();
  }
}
