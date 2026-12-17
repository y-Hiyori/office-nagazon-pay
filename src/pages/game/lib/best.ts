import type { GameKind } from "./arcadeApi";

// この端末での自己ベスト（表示用）
const key = (k: GameKind) => `nz_arcade_best_${k}`;

export function readBest(k: GameKind): number {
  try {
    return Number(localStorage.getItem(key(k))) || 0;
  } catch {
    return 0;
  }
}
export function saveBest(k: GameKind, score: number) {
  try {
    localStorage.setItem(key(k), String(score));
  } catch {
    // 保存できない設定でも遊べる
  }
}
