import { useEffect, useState } from "react";
import Loading from "../../../components/Loading";
import { GAME_KINDS, GAME_LABEL, fetchArcadeRanking, type GameKind, type RankRow } from "../lib/arcadeApi";
import "./ArcadeRanking.css";

type State = { key: string; rows: RankRow[]; error: boolean };

/** ゲームごとに切り替えて見るランキング */
export default function ArcadeRanking({ limit, refreshKey = 0 }: { limit: number; refreshKey?: number }) {
  const [game, setGame] = useState<GameKind>("swing");
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<State | null>(null);
  const key = `${game}:${limit}:${refreshKey}:${retry}`;

  useEffect(() => {
    let alive = true;
    void fetchArcadeRanking(game, limit).then((res) => {
      if (alive) setState({ key, rows: res.ok ? res.rows : [], error: !res.ok });
    });
    return () => {
      alive = false;
    };
  }, [game, limit, key]);

  const ready = state?.key === key ? state : null;

  return (
    <div className="aRank">
      <div className="aRankTabs" role="group" aria-label="ゲームを選ぶ">
        {GAME_KINDS.map((k) => (
          <button key={k} type="button" aria-pressed={game === k} onClick={() => setGame(k)}>
            {GAME_LABEL[k]}
          </button>
        ))}
      </div>

      {!ready ? (
        <Loading variant="compact" />
      ) : ready.error ? (
        <div className="aRankInfo" role="alert">
          ランキングを読み込めませんでした。
          <button type="button" className="aRankRetry" onClick={() => setRetry((n) => n + 1)}>
            もう一度読み込む
          </button>
        </div>
      ) : ready.rows.length === 0 ? (
        <div className="aRankInfo">まだ記録がありません。最初の1位を目指そう！</div>
      ) : (
        <ol className="aRankList">
          {ready.rows.map((r, i) => (
            <li key={i} className={`${r.mine ? "is-mine" : ""}${r.place <= 3 ? ` is-top${r.place}` : ""}`}>
              <span className="pl">{r.place}</span>
              <span className="nm">
                {r.display_name || "ゲスト"}
                {r.mine ? <em>あなた</em> : null}
              </span>
              <b>{Number(r.score).toLocaleString("ja-JP")}</b>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
