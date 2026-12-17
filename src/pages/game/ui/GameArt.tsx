import { useEffect, useRef } from "react";
import { drawSweet } from "../engine/drop.js";
import type { GameKind } from "../lib/arcadeApi";

function SwingArt() {
  return (
    <svg className="gcArt" viewBox="0 0 300 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <circle cx="236" cy="52" r="46" fill="#fff3b8" opacity=".7" />
      <circle cx="236" cy="52" r="26" fill="#ffd84a" />
      <g fill="#fff" opacity=".9">
        <circle cx="40" cy="38" r="11" />
        <circle cx="55" cy="32" r="15" />
        <circle cx="72" cy="39" r="10" />
        <circle cx="178" cy="76" r="8" />
        <circle cx="190" cy="71" r="12" />
        <circle cx="203" cy="77" r="8" />
      </g>
      <path d="M0 180v-74h34V88h30v34h26V82h36v44h30V96h32v36h26V84h36v42h30V98h20v82z" fill="#cfeafc" />
      <rect x="8" y="122" width="38" height="60" rx="5" fill="#ffb9cf" />
      <rect x="72" y="114" width="34" height="68" rx="5" fill="#ffd98a" />
      <rect x="168" y="122" width="40" height="60" rx="5" fill="#a8e6c4" />
      <rect x="246" y="112" width="40" height="70" rx="5" fill="#c3b5ff" />
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M36 62q48 48 100 26" stroke="#fff" strokeWidth="9" />
        <path d="M36 62q48 48 100 26" stroke="#ff4f8b" strokeWidth="5" />
        <path d="M96 22 138 86" stroke="#fff" strokeWidth="6" />
        <path d="M96 22 138 86" stroke="#2f7bff" strokeWidth="3" />
        <path d="M139 92l7 12-8 10M146 104l9 6" stroke="#1f2a56" strokeWidth="7" />
        <path d="M139 92l7 12-8 10M146 104l9 6" stroke="#fff" strokeWidth="3.4" />
      </g>
      <circle cx="96" cy="22" r="8" fill="#1f2a56" />
      <circle cx="96" cy="22" r="6" fill="#ff4f8b" />
      <circle cx="139" cy="88" r="6.5" fill="#fff" stroke="#1f2a56" strokeWidth="2" />
    </svg>
  );
}

function DropArt() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ref.current?.getContext("2d");
    if (!g) return;
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, 300, 180);
    const items = [
      [0, 24, 92, 14], [6, 222, 66, 42], [4, 150, 84, 27], [2, 110, 100, 17], [10, 60, 62, 40],
      [1, 190, 28, 15], [5, 130, 38, 23], [3, 268, 30, 18], [0, 285, 100, 12],
    ];
    for (const [t, x, y, r] of items) drawSweet(g, t, x, y, r, t);
  }, []);
  return <canvas ref={ref} className="gcArt" width={600} height={360} aria-hidden="true" />;
}

/** ゲームの絵（選択カードと報酬の詳細で使う） */
export default function GameArt({ kind }: { kind: GameKind }) {
  return kind === "swing" ? <SwingArt /> : <DropArt />;
}
