// おかしドロップの中身（描画なし）
export const BOX_W = 400;
export const BOX_H = 540;
export const LINE_Y = 62; // ここを越えたまま止まると終了
export const TIERS = [
  { name: "あめ", r: 17 },
  { name: "グミ", r: 24 },
  { name: "チョコ", r: 31 },
  { name: "マカロン", r: 39 },
  { name: "クッキー", r: 48 },
  { name: "プリン", r: 58 },
  { name: "ドーナツ", r: 69 },
  { name: "ロールケーキ", r: 81 },
  { name: "パンケーキ", r: 94 },
  { name: "タルト", r: 108 },
  { name: "ホールケーキ", r: 124 },
];
const G = 1900;
const SUB = 8;
let uid = 1;

export class DropSim {
  constructor(rand = Math.random) {
    this.rand = rand;
    this.reset();
  }
  reset() {
    this.items = [];
    this.t = 0;
    this.alive = true;
    this.score = 0;
    this.chain = 0;
    this.chainT = 0;
    this.maxChain = 0;
    this.maxTier = 0;
    this.gauge = 0;
    this.shakeT = 0;
    this.cool = 0;
    this.danger = 0;
    this.orders = 0;
    this.cur = this.roll();
    this.next = this.roll();
    this.ev = [];
    this.newOrder();
  }
  roll() {
    const w = [30, 28, 22, 13, 7];
    let n = this.rand() * 100;
    for (let i = 0; i < w.length; i++) if ((n -= w[i]) < 0) return i;
    return 0;
  }
  newOrder() {
    const top = Math.min(8, 3 + Math.floor(this.orders / 2));
    let t;
    do t = Math.max(2, top - Math.floor(this.rand() * 3)); while (t === this.order?.tier && top > 3);
    this.order = { tier: t, bonus: (t + 1) * 100 };
  }
  clampX(x, tier) {
    const r = TIERS[tier].r;
    return Math.max(r + 1, Math.min(BOX_W - r - 1, x));
  }
  drop(x) {
    if (!this.alive || this.cool > 0) return false;
    const tier = this.cur;
    this.items.push(this.make(tier, this.clampX(x, tier) + (this.rand() - 0.5) * 0.6, 18));
    this.cur = this.next;
    this.next = this.roll();
    this.cool = 0.42;
    this.ev.push({ k: "drop", tier });
    return true;
  }
  make(tier, x, y, small = false) {
    const R = TIERS[tier].r;
    return { id: uid++, tier, x, y, vx: 0, vy: 0, a: (this.rand() - 0.5) * 0.6, w: 0, r: small ? R * 0.72 : R, R, age: 0, over: 0, dead: false, pop: small ? 1 : 0 };
  }
  shake() {
    if (!this.alive || this.gauge < 100) return false;
    this.gauge = 0;
    this.shakeT = 0.9;
    this.ev.push({ k: "shake" });
    return true;
  }

  step(dt) {
    if (!this.alive) return;
    this.t += dt;
    this.cool = Math.max(0, this.cool - dt);
    if (this.chainT > 0 && (this.chainT -= dt) <= 0) this.chain = 0;
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const ph = Math.sin(this.t * 34);
      for (const o of this.items) {
        o.vx += ph * 2600 * dt + (this.rand() - 0.5) * 900 * dt * 6;
        if (o.y > LINE_Y + o.r + 70) o.vy -= (this.rand() * 3300) * dt;
        o.w += (this.rand() - 0.5) * 20 * dt;
      }
    }
    const h = dt / SUB;
    for (let s = 0; s < SUB; s++) this.sub(h);

    let worst = 0;
    for (const o of this.items) {
      o.age += dt;
      if (o.pop > 0) o.pop = Math.max(0, o.pop - dt * 4);
      if (o.age > 1 && o.y - o.r < LINE_Y && this.shakeT <= 0) o.over += dt;
      else o.over = Math.max(0, o.over - dt * 2);
      worst = Math.max(worst, o.over);
    }
    this.danger = Math.min(1, worst / 2);
    if (worst >= 2) {
      this.alive = false;
      this.ev.push({ k: "over" });
    }
  }

  sub(h) {
    const it = this.items;
    for (const o of it) {
      if (o.r < o.R) o.r = Math.min(o.R, o.r + o.R * 2.4 * h);
      o.vy += G * h;
      o.px = o.x;
      o.py = o.y;
      o.x += o.vx * h;
      o.y += o.vy * h;
    }
    const contacts = [];
    const merges = [];
    for (let k = 0; k < 2; k++) {
      for (let i = 0; i < it.length; i++) {
        const a = it[i];
        for (let j = i + 1; j < it.length; j++) {
          const b = it[j];
          const dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r;
          const d2 = dx * dx + dy * dy;
          if (d2 >= rr * rr) continue;
          const d = Math.sqrt(d2) || 0.01;
          const nx = dx / d, ny = dy / d;
          if (k === 0) {
            if (a.tier === b.tier && !a.dead && !b.dead && a.tier < TIERS.length && a.age + b.age > 0.12) {
              a.dead = b.dead = true;
              merges.push([a, b]);
              continue;
            }
            contacts.push([a, b, nx, ny]);
          }
          if (a.dead || b.dead) continue;
          const ma = a.R * a.R, mb = b.R * b.R;
          const c = Math.min(rr - d, 3) * 0.9;
          const ka = (c * mb) / (ma + mb), kb = (c * ma) / (ma + mb);
          a.x -= nx * ka; a.y -= ny * ka;
          b.x += nx * kb; b.y += ny * kb;
        }
      }
      for (const o of it) {
        if (o.x < o.r) { o.x = o.r; if (!k) contacts.push([o, null, -1, 0]); }
        if (o.x > BOX_W - o.r) { o.x = BOX_W - o.r; if (!k) contacts.push([o, null, 1, 0]); }
        if (o.y > BOX_H - o.r) { o.y = BOX_H - o.r; if (!k) contacts.push([o, null, 0, 1]); }
      }
    }
    for (const o of it) {
      o.vx = ((o.x - o.px) / h) * 0.9995;
      o.vy = ((o.y - o.py) / h) * 0.9995;
      const sp = Math.hypot(o.vx, o.vy);
      if (sp > 1300) { o.vx *= 1300 / sp; o.vy *= 1300 / sp; }
      o.w *= 0.998;
    }
    // まさつ：すべりを減らして転がす
    for (const [a, b, nx, ny] of contacts) {
      const tx = -ny, ty = nx;
      const vt = (a.vx - (b ? b.vx : 0)) * tx + (a.vy - (b ? b.vy : 0)) * ty + a.w * a.r + (b ? b.w * b.r : 0);
      const ma = a.R * a.R, mb = b ? b.R * b.R : Infinity;
      const j = Math.max(-26, Math.min(26, vt * 0.16));
      const fa = b ? mb / (ma + mb) : 1, fb = b ? ma / (ma + mb) : 0;
      a.vx -= tx * j * fa; a.vy -= ty * j * fa; a.w -= (j * fa * 1.6) / a.r;
      if (b) { b.vx += tx * j * fb; b.vy += ty * j * fb; b.w -= (j * fb * 1.6) / b.r; }
    }
    for (const [a, b] of merges) this.merge(a, b);
    if (merges.length) this.items = this.items.filter((o) => !o.dead);
  }

  merge(a, b) {
    this.chain = this.chainT > 0 ? this.chain + 1 : 1;
    this.chainT = 1.1;
    this.maxChain = Math.max(this.maxChain, this.chain);
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
    const nt = a.tier + 1;
    const mul = Math.min(5, 1 + (this.chain - 1) * 0.5);
    const last = nt >= TIERS.length; // ホールケーキ同士は消えて大ボーナス
    const pts = Math.round((last ? 3000 : (nt * (nt + 1)) * 5) * mul);
    this.score += pts;
    const was = this.gauge;
    this.gauge = Math.min(100, this.gauge + 3 + nt * 1.2);
    if (was < 100 && this.gauge >= 100) this.ev.push({ k: "ready" });
    this.ev.push({ k: "merge", tier: nt, x, y, pts, chain: this.chain, last });
    if (last) return;
    const o = this.make(nt, x, y, true);
    o.vx = (a.vx + b.vx) / 2;
    o.vy = (a.vy + b.vy) / 2 - 30;
    o.w = (a.w + b.w) / 2;
    this.items.push(o);
    if (nt > this.maxTier) { this.maxTier = nt; if (nt >= 5) this.ev.push({ k: "newtier", tier: nt, x, y }); }
    if (nt === this.order.tier) {
      const bonus = this.order.bonus;
      this.score += bonus;
      this.orders++;
      this.ev.push({ k: "order", tier: nt, bonus, x, y });
      this.newOrder();
    }
  }
}
