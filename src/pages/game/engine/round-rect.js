// 古い iPhone（iOS 15 以前）には角丸を描く命令がないので補う
const P = globalThis.CanvasRenderingContext2D?.prototype;
if (P && !P.roundRect) {
  P.roundRect = function (x, y, w, h, r = 0) {
    const m = Math.min(w, h) / 2;
    const [a, b, c, d] = (Array.isArray(r) ? r : [r, r, r, r]).map((v) => Math.min(v, m));
    this.moveTo(x + a, y);
    this.arcTo(x + w, y, x + w, y + h, b);
    this.arcTo(x + w, y + h, x, y + h, c);
    this.arcTo(x, y + h, x, y, d);
    this.arcTo(x, y, x + w, y, a);
    this.closePath();
  };
}
