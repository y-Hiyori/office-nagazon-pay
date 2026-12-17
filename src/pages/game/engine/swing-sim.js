// ネオンスイングの中身（描画なし）。自動プレイでの難しさ確認にも使う
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export const UNIT = 50; // 50 = 1m
export const FLOOR = 1090;
export const NET_Y = 960;
export const NET_END = 7500; // ここまでは落ちてもネットで跳ね返る（150m）
const RANGE = 430;

/** 景色は 150m ごとに変わる。出てくる障害物の種類も変わる */
export const ZONE = 7500;
export const SCENES = [
  { name: "昼の街", kinds: ["drone", "balloon"] },
  { name: "夕焼けの海", kinds: ["bird", "balloon", "drone"] },
  { name: "みどりの森", kinds: ["bee", "bird", "cloud"] },
  { name: "花の丘", kinds: ["balloon", "bee", "cloud"] },
  { name: "雪の山", kinds: ["snow", "cloud", "drone"] },
  { name: "空のはて", kinds: ["ufo", "meteor", "snow"] },
];
/** 種類ごとの大きさ（半径）と動き */
const KINDS = {
  drone: { r: [20, 36], move: "bob" },
  balloon: { r: [34, 62], move: "drift" },
  bird: { r: [17, 27], move: "sweep" },
  bee: { r: [16, 30], move: "orbit" },
  cloud: { r: [34, 64], move: "drift" },
  snow: { r: [22, 58], move: "bob" },
  ufo: { r: [26, 46], move: "sweep" },
  meteor: { r: [20, 60], move: "orbit" },
};
const R = 15;

export class SwingSim {
  constructor(rand = Math.random) {
    this.rand = rand;
    this.reset();
  }
  rr(a, b) { return a + (b - a) * this.rand(); }

  reset() {
    this.t = 0;
    this.started = false;
    this.alive = true;
    this.anchors = [{ x: 0, y: 250, used: 0 }];
    this.drones = [];
    this.orbs = [];
    this.nextX = 0;
    const a = -1.05;
    const L = 270;
    this.rope = { a: this.anchors[0], L };
    this.p = { x: Math.sin(a) * L, y: 250 + Math.cos(a) * L, vx: 0, vy: 0, rot: 0, spin: 0 };
    this.startX = this.p.x;
    this.maxX = this.p.x;
    this.chain = 0;
    this.maxChain = 0;
    this.bonus = 0;
    this.perfects = 0;
    this.airRot = 0;
    this.flips = 0;
    this.prevHeld = false;
    this.ev = [];
    this.nets = 0;
    this.generate(2600);
  }

  get diff() { return clamp((this.maxX - 4000) / 32000, 0, 1); }
  get meters() { return Math.max(0, Math.floor((this.maxX - this.startX) / UNIT)); }
  get mult() { return Math.min(5, 1 + Math.floor(this.chain / 2)); }
  get score() { return this.meters * 10 + this.bonus; }

  generate(until) {
    while (this.nextX < until) {
      const d = clamp((this.nextX - 4000) / 32000, 0, 1);
      const prev = this.anchors[this.anchors.length - 1];
      const gap = lerp(265, 350, d) + this.rr(-25, 25);
      const x = prev.x + gap;
      const y = clamp(prev.y + this.rr(-85, 85) * lerp(0.6, 1.2, d), 170, 390);
      this.anchors.push({ x, y, used: 0 });
      const mid = (prev.x + x) / 2;
      // 光の玉：飛びやすい弧に沿って置く
      if (this.rand() < 0.55) {
        const base = (prev.y + y) / 2 + this.rr(90, 190);
        for (let i = -1; i <= 1; i++) this.orbs.push({ x: mid + i * 46, y: base + i * i * 18, got: false });
      }
      if (mid > 4200) this.hazards(mid, clamp((mid - 4200) / 24000, 0, 1));
      this.nextX = x;
    }
    const cut = this.p.x - 1200;
    while (this.anchors.length > 3 && this.anchors[1].x < cut) this.anchors.shift();
    this.drones = this.drones.filter((o) => o.x > cut);
    this.orbs = this.orbs.filter((o) => o.x > cut && !o.got);
  }

  /** 柱と柱の間に障害物を置く。どの高さにも出るが、通り抜けられるすき間は必ず残す */
  hazards(mid, d) {
    if (this.rand() > lerp(0.2, 0.92, Math.min(1, d * 1.35))) return;
    const gate = this.rand() < lerp(0, 0.55, d); // 上下からはさむ形
    if (gate) {
      const c = this.rr(330, 640);
      const half = lerp(185, 145, d);
      const up = this.hazard(mid, 0, d, 0.5);
      up.by = c - half - up.r - up.ay;
      const lo = this.hazard(mid + this.rr(-25, 25), 0, d, 0.5);
      lo.by = c + half + lo.r + lo.ay;
      this.drones.push(up, lo);
      return;
    }
    // 真ん中を多めに。小さく刻むだけでは進み続けられないようにする
    const band = this.rand();
    const center = lerp(0.3, 0.55, d);
    const y = band < center ? this.rr(380, 610) : band < center + 0.28 ? this.rr(620, 840) : this.rr(60, 300);
    const o = this.hazard(mid, y, d, 1);
    this.drones.push(o);
    // 先へ進むと、離れた高さにもう1つ
    if (this.rand() < lerp(0, 0.5, d)) {
      const y2 = y > 480 ? y - this.rr(380, 480) : y + this.rr(380, 480);
      if (y2 > 40 && y2 < 900) this.drones.push(this.hazard(mid + this.rr(-25, 25), y2, d, 0.5));
    }
  }
  hazard(x, y, d, moveK) {
    const z = Math.floor(Math.max(0, x) / ZONE);
    const kinds = SCENES[z % SCENES.length].kinds;
    const kind = kinds[Math.floor(this.rand() * kinds.length)];
    const K = KINDS[kind];
    // 大きさはばらばら。進むほど大きいものも混ざる
    const r = lerp(K.r[0], lerp(K.r[0], K.r[1], lerp(0.45, 1, d)), this.rand());
    const m = lerp(0.5, 1.25, d) * moveK;
    const mv = { bob: [0, 45], drift: [10, 18], sweep: [48, 12], orbit: [34, 34] }[K.move];
    return { kind, r, bx: x, by: y, x, y, ax: mv[0] * m, ay: mv[1] * m, sp: this.rr(1.2, 2.3) * (K.move === "drift" ? 0.6 : 1), ph: this.rr(0, 6.28), near: false };
  }

  /** いま押したらどこに刺さるか */
  pick() {
    const p = this.p;
    const want = clamp(120 + p.vx * 0.1, 90, 210);
    let best = null;
    let bs = 1e9;
    for (const a of this.anchors) {
      const dx = a.x - p.x;
      const dy = p.y - a.y;
      if (dx < -130 || dy < 20) continue;
      const dist = Math.hypot(dx, dy);
      if (dist > RANGE + Math.max(0, p.y - 620) * 0.8) continue;
      const s = Math.abs(dx - want) + dist * 0.15;
      if (s < bs) { bs = s; best = a; }
    }
    return best;
  }

  /** 進む向き：0 = 真横、プラス = 上向き（度） */
  get upAngle() { return (Math.atan2(-this.p.vy, this.p.vx) * 180) / Math.PI; }
  get sweet() {
    if (!this.rope || !this.started) return false;
    const a = this.upAngle;
    return this.p.vx > 120 && a >= 22 && a <= 60 && Math.hypot(this.p.vx, this.p.vy) > 330;
  }

  step(dt, held) {
    if (!this.alive) return;
    if (!this.started) {
      if (!held) return;
      this.started = true;
      this.prevHeld = true;
      this.ev.push({ k: "hook", x: this.rope.a.x, y: this.rope.a.y });
    }
    dt *= 1 + 0.22 * this.diff;
    this.t += dt;
    const p = this.p;

    if (this.prevHeld && !held && this.rope) this.release();
    if (held && !this.rope) {
      const a = this.pick();
      if (a) this.attach(a);
      else if (!this.prevHeld) this.ev.push({ k: "miss" });
    }
    this.prevHeld = held;

    const n = Math.max(1, Math.ceil(dt / 0.005));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      p.vy += 1350 * h;
      if (this.rope) {
        const sp = Math.hypot(p.vx, p.vy);
        if (p.vx > 0 && sp > 1 && sp < 900) {
          p.vx += (p.vx / sp) * 330 * h;
          p.vy += (p.vy / sp) * 330 * h;
        }
      }
      p.x += p.vx * h;
      p.y += p.vy * h;
      if (this.rope) this.constrain(h);
      const sp = Math.hypot(p.vx, p.vy);
      if (sp > 1150) { p.vx *= 1150 / sp; p.vy *= 1150 / sp; }
    }

    if (this.rope) {
      const a = this.rope.a;
      p.rot = Math.atan2(p.x - a.x, a.y - p.y) + Math.PI;
      this.airRot = 0;
    } else {
      p.rot += p.spin * dt;
      this.airRot += Math.abs(p.spin) * dt;
      if (this.airRot > Math.PI * 2) {
        this.airRot -= Math.PI * 2;
        this.flips++;
        this.add(60, "FLIP", p.x, p.y - 40);
      }
    }

    this.maxX = Math.max(this.maxX, p.x);
    this.generate(p.x + 2600);

    for (const o of this.orbs) {
      if (o.got) continue;
      const dx = o.x - p.x, dy = o.y - p.y;
      if (dx * dx + dy * dy < 46 * 46) {
        o.got = true;
        this.bonus += 20 * this.mult;
        this.ev.push({ k: "orb", x: o.x, y: o.y });
      }
    }
    for (const d of this.drones) {
      d.x = d.bx + Math.cos(this.t * d.sp + d.ph) * d.ax;
      d.y = d.by + Math.sin(this.t * d.sp + d.ph) * d.ay;
      const dist = Math.hypot(d.x - p.x, d.y - p.y);
      if (dist < d.r * 0.92 + R * 0.8) return this.die(d.kind);
      if (dist < d.r + 58) d.close = true;
      if (d.close && !d.near && p.x > d.x + d.r) {
        d.near = true;
        this.chain++;
        this.add(150, "ギリギリ！", p.x, p.y - 46);
      }
    }
    if (p.x < NET_END && p.y > NET_Y && p.vy > 0) {
      p.y = NET_Y;
      p.vy = -980;
      p.vx = Math.max(p.vx, 430);
      p.spin = 5;
      this.rope = null;
      this.nets++;
      this.breakChain();
      this.ev.push({ k: "net", x: p.x, y: NET_Y });
    } else if (p.y > FLOOR) this.die("fall");
  }

  constrain(h) {
    const p = this.p;
    const { a } = this.rope;
    const maxL = 800 - a.y; // 床につかない長さまで巻き取る
    const reel = this.rope.L > maxL ? 620 : this.rope.L > 170 ? 45 : 0;
    this.rope.L -= reel * h;
    const dx = p.x - a.x, dy = p.y - a.y;
    const dist = Math.hypot(dx, dy) || 1;
    if (dist > this.rope.L) {
      const nx = dx / dist, ny = dy / dist;
      p.x = a.x + nx * this.rope.L;
      p.y = a.y + ny * this.rope.L;
      const vr = p.vx * nx + p.vy * ny;
      if (vr > 0) { p.vx -= vr * nx; p.vy -= vr * ny; }
    }
  }

  attach(a) {
    const p = this.p;
    const dx = p.x - a.x, dy = p.y - a.y;
    const L = Math.max(90, Math.hypot(dx, dy));
    this.rope = { a, L };
    a.used = 1;
    // 勢いを殺さず、振り子の向きに変える（気持ちよさ優先）
    const nx = dx / L, ny = dy / L;
    const vr = p.vx * nx + p.vy * ny;
    if (vr > 0) {
      const sp = Math.hypot(p.vx, p.vy) * 0.95;
      const tx = ny, ty = -nx; // 下にいるとき右向き
      const s = p.vx * tx + p.vy * ty >= -60 ? 1 : -1;
      p.vx = tx * s * sp;
      p.vy = ty * s * sp;
    }
    this.ev.push({ k: "hook", x: a.x, y: a.y });
  }

  release() {
    const p = this.p;
    const sweet = this.sweet;
    this.rope = null;
    this.airRot = 0;
    p.spin = clamp(p.vx / 95, -9, 9);
    if (sweet) {
      p.vx = p.vx * 1.08 + 45;
      p.vy = p.vy * 1.06 - 70;
      this.perfects++;
      this.chain++;
      this.add(50, "PERFECT", p.x, p.y - 40);
      this.ev.push({ k: "perfect", x: p.x, y: p.y });
    } else {
      p.vy -= 40;
      if (this.upAngle < -5 || p.vx < 0) this.breakChain();
      this.ev.push({ k: "release", x: p.x, y: p.y });
    }
  }

  breakChain() {
    if (this.chain >= 2) this.ev.push({ k: "break" });
    this.chain = 0;
  }
  add(n, text, x, y) {
    const v = n * this.mult;
    this.maxChain = Math.max(this.maxChain, this.chain);
    this.bonus += v;
    this.ev.push({ k: "pop", text, v, x, y });
  }
  die(why) {
    this.alive = false;
    this.why = why;
    this.rope = null;
    this.ev.push({ k: "die", why, x: this.p.x, y: this.p.y });
  }
}
