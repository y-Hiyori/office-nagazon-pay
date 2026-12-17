// 効果音と音楽（音声ファイルなし・すべてその場で合成）
const KEY = "nz_arcade_muted";
let ctx = null, master, music, sfx, delay, noiseBuf;
export let muted = (() => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } })();

export function unlock() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    ctx = new C();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 5;
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(comp).connect(ctx.destination);
    music = ctx.createGain(); music.gain.value = 0.5; music.connect(master);
    sfx = ctx.createGain(); sfx.gain.value = 0.9; sfx.connect(master);
    delay = ctx.createDelay(1); delay.delayTime.value = 0.27;
    const fb = ctx.createGain(); fb.gain.value = 0.34;
    const wet = ctx.createGain(); wet.gain.value = 0.4;
    delay.connect(fb).connect(delay); delay.connect(wet).connect(music);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state !== "running") ctx.resume();
}
export function setMuted(v) {
  muted = v;
  try { localStorage.setItem(KEY, v ? "1" : "0"); } catch { /* noop */ }
  if (master) master.gain.setTargetAtTime(v ? 0 : 0.9, ctx.currentTime, 0.02);
}
export const buzz = (ms) => { if (!muted) try { navigator.vibrate?.(ms); } catch { /* noop */ } };

function tone(f, { t = 0, dur = 0.15, type = "sine", g = 0.15, to = 0, out = sfx, cut = 0, send = 0, at } = {}) {
  if (!ctx || ctx.state !== "running") return;
  const t0 = at ?? ctx.currentTime + t;
  const o = ctx.createOscillator(), a = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t0);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  a.gain.setValueAtTime(0.0001, t0);
  a.gain.exponentialRampToValueAtTime(g, t0 + 0.008);
  a.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  let n = o;
  if (cut) { const q = ctx.createBiquadFilter(); q.type = "lowpass"; q.frequency.value = cut; q.Q.value = 4; o.connect(q); n = q; }
  n.connect(a).connect(out);
  if (send) { const s = ctx.createGain(); s.gain.value = send; a.connect(s).connect(delay); }
  o.start(t0); o.stop(t0 + dur + 0.03);
}
function noise({ t = 0, dur = 0.1, g = 0.1, type = "highpass", f = 6000, to = 0, out = sfx, at } = {}) {
  if (!ctx || ctx.state !== "running") return;
  const t0 = at ?? ctx.currentTime + t;
  const s = ctx.createBufferSource(), q = ctx.createBiquadFilter(), a = ctx.createGain();
  s.buffer = noiseBuf; q.type = type; q.frequency.setValueAtTime(f, t0);
  if (to) q.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  a.gain.setValueAtTime(g, t0); a.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(q).connect(a).connect(out);
  s.start(t0, Math.random() * 0.5); s.stop(t0 + dur + 0.02);
}

/* ---------- 効果音 ---------- */
const PENTA = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24];
const semi = (b, n) => b * Math.pow(2, n / 12);
export const se = {
  tap() { tone(620, { dur: 0.07, type: "triangle", g: 0.12, to: 880 }); },
  hook() { tone(900, { dur: 0.09, type: "square", g: 0.05, to: 1500 }); noise({ dur: 0.05, g: 0.08, f: 4000 }); },
  release() { noise({ dur: 0.28, g: 0.12, type: "bandpass", f: 500, to: 2400 }); },
  perfect(n) { const b = semi(440, PENTA[Math.min(n, 10)]); tone(b, { dur: 0.2, type: "triangle", g: 0.2, send: 0.5 }); tone(b * 1.5, { t: 0.05, dur: 0.25, type: "sine", g: 0.14, send: 0.5 }); noise({ dur: 0.35, g: 0.16, type: "bandpass", f: 600, to: 4200 }); },
  orb(n) { tone(semi(880, PENTA[n % 6]), { dur: 0.1, type: "sine", g: 0.13, send: 0.3 }); },
  net() { tone(180, { dur: 0.35, type: "sine", g: 0.3, to: 620 }); },
  flip() { tone(700, { dur: 0.14, type: "triangle", g: 0.12, to: 1400 }); },
  near() { noise({ dur: 0.25, g: 0.2, type: "bandpass", f: 3000, to: 500 }); tone(1200, { dur: 0.12, type: "square", g: 0.05 }); },
  crash() { noise({ dur: 0.7, g: 0.45, type: "lowpass", f: 3000, to: 120 }); tone(220, { dur: 0.7, type: "sawtooth", g: 0.2, to: 40 }); },
  drop() { tone(300, { dur: 0.08, type: "sine", g: 0.16, to: 190 }); },
  merge(tier, chain) { const b = semi(523, [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24][Math.min(10, chain - 1 + (tier >> 2))]); tone(b / 2, { dur: 0.14, type: "sine", g: 0.26, to: b }); tone(b * 2, { t: 0.04, dur: 0.16, type: "triangle", g: 0.12, send: 0.3 }); },
  order() { [0, 4, 7, 12].forEach((s, i) => tone(semi(659, s), { t: i * 0.08, dur: 0.22, type: "triangle", g: 0.16, send: 0.3 })); },
  ready() { [0, 7, 12].forEach((s, i) => tone(semi(784, s), { t: i * 0.06, dur: 0.14, type: "square", g: 0.05 })); },
  shake() { for (let i = 0; i < 8; i++) noise({ t: i * 0.1, dur: 0.07, g: 0.2, f: 3500 }); },
  big() { [0, 4, 7, 11, 14].forEach((s, i) => tone(semi(523, s), { t: i * 0.06, dur: 0.5, type: "triangle", g: 0.13, send: 0.5 })); },
  over() { [0, -3, -7, -12].forEach((s, i) => tone(semi(440, s), { t: i * 0.16, dur: 0.3, type: "triangle", g: 0.17 })); },
  best() { [0, 4, 7, 12, 16].forEach((s, i) => tone(semi(587, s), { t: i * 0.1, dur: i === 4 ? 0.6 : 0.18, type: "triangle", g: 0.17, send: 0.4 })); },
};

/* ---------- 音楽 ---------- */
let timer = 0, step = 0, nextT = 0, song = null, level = 0;
const CH = {
  neon: [[57, 0, 3, 7, 10], [53, 0, 4, 7, 11], [48, 0, 4, 7, 11], [55, 0, 4, 7, 9]],
  sweets: [[60, 0, 4, 7, 11], [57, 0, 3, 7, 10], [65, 0, 4, 7, 9], [55, 0, 4, 7, 10]],
};
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
function play(s, at) {
  const c = CH[song][Math.floor(s / 16) % 4];
  const i = s % 16;
  if (song === "neon") {
    if (i % 4 === 0) { tone(150, { at, dur: 0.16, g: 0.55, to: 42, out: music }); }
    if (i % 8 === 4 && level > 0) noise({ at, dur: 0.16, g: 0.2, type: "bandpass", f: 1900, out: music });
    if (i % 4 === 2 || (level > 1 && i % 2 === 1)) noise({ at, dur: 0.04, g: 0.07, f: 8000, out: music });
    if (i % 4 !== 0) tone(hz(c[0] - 24 + (i % 8 === 6 ? 12 : 0)), { at, dur: 0.13, type: "sawtooth", g: 0.26, cut: 420 + level * 260, out: music });
    const arp = [1, 3, 2, 4, 3, 1, 4, 2][Math.floor(s / (level > 1 ? 1 : 2)) % 8];
    if (level > 1 || i % 2 === 0) tone(hz(c[0] + 12 + c[arp]), { at, dur: 0.12, type: "square", g: 0.045 + level * 0.008, cut: 2600, out: music, send: 0.5 });
    if (i === 0) for (const k of [1, 2, 3]) tone(hz(c[0] + c[k]), { at, dur: 1.9, type: "sawtooth", g: 0.035, cut: 900, out: music });
    if (level > 2 && i % 4 === 0) tone(hz(c[0] + 24 + c[1 + ((s >> 2) % 4)]), { at, dur: 0.3, type: "triangle", g: 0.1, out: music, send: 0.6 });
  } else {
    if (i === 0 || i === 8 || i === 11) tone(hz(c[0] - 24), { at, dur: 0.22, type: "triangle", g: 0.34, out: music });
    if (i % 4 === 2) noise({ at, dur: 0.03, g: 0.06, f: 7000, out: music });
    const mel = [1, 0, 3, 0, 4, 0, 3, 2, 0, 3, 0, 2, 1, 0, 2, 0][(i + (s >> 6) * 2) % 16];
    if (mel) tone(hz(c[0] + 12 + c[mel]), { at, dur: 0.24, type: "sine", g: 0.16, out: music, send: 0.3 });
    if (i === 4 || i === 12) for (const k of [2, 3, 4]) tone(hz(c[0] + c[k]), { at, dur: 0.14, type: "triangle", g: 0.05, out: music });
  }
}
export const bgm = {
  start(name) {
    this.stop();
    if (!ctx) return;
    song = name; step = 0; level = 0; nextT = ctx.currentTime + 0.06;
    const len = 60 / (name === "neon" ? 122 : 100) / 4;
    delay.delayTime.value = len * 3;
    music.gain.cancelScheduledValues(ctx.currentTime);
    music.gain.setValueAtTime(0.5, ctx.currentTime);
    timer = setInterval(() => {
      if (ctx.state !== "running") return;
      if (nextT < ctx.currentTime - 0.2) nextT = ctx.currentTime + 0.05;
      while (nextT < ctx.currentTime + 0.14) { play(step++, nextT); nextT += len; }
    }, 30);
  },
  level(n) { level = n; },
  stop() { clearInterval(timer); timer = 0; },
  duck(on) { if (ctx) music.gain.setTargetAtTime(on ? 0.14 : 0.5, ctx.currentTime, 0.08); },
};
document.addEventListener("visibilitychange", () => { if (ctx) document.hidden ? ctx.suspend() : ctx.resume(); });
