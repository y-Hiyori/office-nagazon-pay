export type Hud = { score: number; sub: string; mult: number; chain: number; gauge?: number };
export type GameResult = { score: number; stats: [string, string | number][]; reason: string };
export type EngineUi = { hud(d: Hud): void; over(r: GameResult): void };
export interface ArcadeEngine {
  reset(): void;
  resize(w: number, h: number, dpr: number): void;
  update(dt: number): void;
  draw(): void;
  down(x: number, y: number): void;
  move(x: number, y: number, mouse: boolean): void;
  up(x: number | null): void;
  skill?(): void;
}
