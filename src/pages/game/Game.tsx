// src/pages/game/Game.tsx
// ゲームの入口：名前を決めて、2つのゲームから選ぶ。報酬とランキングもここで見る。
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Loading from "../../components/Loading";
import SiteFooter from "../../components/SiteFooter";
import SiteHeader from "../../components/SiteHeader";
import * as audio from "./engine/audio.js";
import { GAME_KINDS, GAME_LABEL, type GameKind } from "./lib/arcadeApi";
import { readBest } from "./lib/best";
import { getMemberName } from "./lib/displayName";
import { getSavedGuestName } from "./lib/guestName";
import { reserveGuestName } from "./lib/guestNameApi";
import { fetchRewards, isStarted, rewardsFor, type RewardRow } from "./lib/rewards";
import GamePlayer from "./play/GamePlayer";
import ArcadeRanking from "./ui/ArcadeRanking";
import GameArt from "./ui/GameArt";
import "./Game.css";

const MODE_LABEL: Record<string, string> = { qr: "QRコード", code: "クーポンコード", points: "ポイントコード" };

const CATCH: Record<GameKind, string> = {
  swing: "押してつかまり、はなして飛ぶ",
  drop: "同じおかしをくっつけて大きく",
};

export default function Game() {
  const nav = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);

  // 報酬の詳細の「このゲームで遊ぶ」から来たときは、そのゲームを始める
  const wanted = (useLocation().state as { play?: GameKind } | null)?.play ?? null;
  const [playing, setPlaying] = useState<GameKind | null>(() => (getSavedGuestName() ? wanted : null));
  const [member, setMember] = useState<string | null>(null); // ログイン中の表示名
  const [guest, setGuest] = useState(() => getSavedGuestName() ?? "");
  const [draft, setDraft] = useState(guest);
  const [editing, setEditing] = useState(!guest);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const [rewards, setRewards] = useState<RewardRow[] | null>(null);
  const [rewardErr, setRewardErr] = useState(false);
  const [rewardTry, setRewardTry] = useState(0);
  const [rankKey, setRankKey] = useState(0);

  useEffect(() => {
    let alive = true;
    void getMemberName().then((name) => alive && setMember(name));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void fetchRewards().then((r) => {
      if (!alive) return;
      setRewardErr(!r.ok);
      setRewards(r.ok ? r.rows : []);
    });
    return () => {
      alive = false;
    };
  }, [rewardTry]);

  const saveName = async () => {
    setBusy(true);
    setMsg("");
    const r = await reserveGuestName(draft);
    setBusy(false);
    if (!r.ok) return setMsg(draft.trim() ? "登録できませんでした。通信を確認して、もう一度お試しください。" : "名前を入力してください");
    if (!r.available) return setMsg("この名前はすでに使われています。別の名前にしてください。");
    setGuest(r.name);
    setDraft(r.name);
    setEditing(false);
  };

  const start = (k: GameKind) => {
    if (!member && !guest) {
      setMsg("先にニックネームを決めてください");
      inputRef.current?.focus();
      inputRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    audio.unlock(); // iPhone はタップの直後でないと音を出せない
    audio.se.tap();
    setPlaying(k);
  };

  const onRecorded = useCallback(() => setRankKey((n) => n + 1), []);

  return (
    <div className="gamePage">
      <SiteHeader />

      <main className="gameMain">
        <div className="gTitle">
          <h1>NAGAZON ARCADE</h1>
          <p>遊びたいゲームを選んでください</p>
        </div>

        <section className="gName" aria-label="プレイヤー名">
          {member ? (
            <p>
              <span>プレイヤー</span>
              <b>{member}</b>
            </p>
          ) : !editing ? (
            <p>
              <span>ニックネーム</span>
              <b>{guest}</b>
              <button type="button" onClick={() => setEditing(true)}>
                変更
              </button>
            </p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void saveName();
              }}
            >
              <label htmlFor="gNick">ランキングにのせるニックネーム</label>
              <div>
                <input
                  id="gNick"
                  ref={inputRef}
                  value={draft}
                  maxLength={12}
                  placeholder="1〜12文字"
                  autoComplete="off"
                  onChange={(e) => setDraft(e.target.value)}
                />
                <button type="submit" disabled={busy}>
                  {busy ? <span className="btn-spinner" /> : "決定"}
                </button>
              </div>
            </form>
          )}
          {msg ? <p className="gNameErr" role="alert">{msg}</p> : null}
        </section>

        <div className="gCards">
          {GAME_KINDS.map((k) => {
            const best = readBest(k);
            return (
              <button key={k} type="button" className={`gCard is-${k}`} onClick={() => start(k)}>
                <GameArt kind={k} />
                <span className="gcText">
                  <span>
                    <b>{GAME_LABEL[k]}</b>
                    <small>{CATCH[k]}</small>
                  </span>
                  <em>{best > 0 ? `ベスト ${best.toLocaleString("ja-JP")}` : "あそぶ"}</em>
                </span>
              </button>
            );
          })}
        </div>

        <section className="gPanel">
          <div className="gPanelHead">
            <h2>スコアで報酬ゲット</h2>
            <button type="button" onClick={() => nav("/game/coupons")}>
              獲得クーポン
            </button>
          </div>
          {rewards === null ? (
            <Loading variant="compact" />
          ) : rewardErr ? (
            <p className="gInfo" role="alert">
              報酬を読み込めませんでした。
              <button type="button" onClick={() => setRewardTry((n) => n + 1)}>
                もう一度読み込む
              </button>
            </p>
          ) : (
            GAME_KINDS.map((k) => {
              const list = rewardsFor(rewards, k);
              return (
                <div key={k} className="gRewards">
                  <h3>{GAME_LABEL[k]}</h3>
                  {list.length === 0 ? <p className="gInfo">今、配布中の報酬はありません。</p> : null}
                  {list.map((r) => (
                    <button key={r.id} type="button" className="gReward" onClick={() => nav(`/game/reward/${r.id}`)}>
                      <b>{Number(r.score_threshold).toLocaleString("ja-JP")}点</b>
                      <span>
                        {r.coupon_title || "報酬"}
                        <small>
                          {r.display_mode === "points" ? `${r.reward_points}pt・` : ""}
                          {MODE_LABEL[r.display_mode ?? "qr"] ?? "QRコード"}
                          {isStarted(r) ? "" : "・開始前"}
                        </small>
                      </span>
                      <i aria-hidden="true">›</i>
                    </button>
                  ))}
                </div>
              );
            })
          )}
        </section>

        <section className="gPanel">
          <div className="gPanelHead">
            <h2>ランキング</h2>
          </div>
          <ArcadeRanking limit={50} refreshKey={rankKey} />
          <p className="gFoot">記録は1人につき、ゲームごとに自己ベスト1件だけです。同じ端末では、名前を変えても1人として数えます。</p>
        </section>
      </main>

      <SiteFooter />

      {playing ? (
        <GamePlayer
          kind={playing}
          playerName={member ?? guest}
          rewards={rewards ?? []}
          onClose={() => {
            setPlaying(null);
            if (wanted) nav("/game", { replace: true }); // 再読み込みで、また始まらないように
          }}
          onRecorded={onRecorded}
        />
      ) : null}
    </div>
  );
}
