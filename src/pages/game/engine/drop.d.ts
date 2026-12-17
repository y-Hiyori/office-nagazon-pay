import type { ArcadeEngine, EngineUi } from "./types";
export const DropGame: new (canvas: HTMLCanvasElement, ui: EngineUi) => ArcadeEngine;
export function drawSweet(g: CanvasRenderingContext2D, tier: number, x: number, y: number, r: number, a?: number): void;
