// src/pages/RankingPanel.tsx
import ArcadeRanking from "./game/ui/ArcadeRanking";

/** ホームのランキング（ゲームごとの上位10人） */
export default function RankingPanel() {
  return (
    <section className="rankPanel">
      <div className="rankHead">
        <h3 className="rankTitle">ゲームランキング</h3>
      </div>
      <ArcadeRanking limit={10} />
    </section>
  );
}
