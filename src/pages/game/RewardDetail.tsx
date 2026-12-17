// src/pages/game/RewardDetail.tsx
// 報酬の詳細：1枚のチケットとして見せる。上半分が景品、下半分が受け取り。
import { useEffect, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import Loading from "../../components/Loading";
import SiteFooter from "../../components/SiteFooter";
import SiteHeader from "../../components/SiteHeader";
import { supabase } from "../../lib/supabase";
import { formatSerial } from "../../lib/surveys";
import * as audio from "./engine/audio.js";
import { GAME_KINDS, GAME_LABEL, REWARD_TARGET_LABEL, type GameKind } from "./lib/arcadeApi";
import { readBest } from "./lib/best";
import { getMemberName } from "./lib/displayName";
import { getOrCreateDeviceId, getSavedGuestName } from "./lib/guestName";
import { claimCoupon, claimPoints, isEnded, isStarted, type PointClaim, type RewardRow as BaseRow } from "./lib/rewards";
import GameArt from "./ui/GameArt";
import "./RewardDetail.css";

type Reward = BaseRow & { store_info: string | null; product_name: string | null; description: string | null };

type Got =
  | { s: "checking" }
  | { s: "none" }
  | { s: "failed" }
  | { s: "coupon"; token: string; code: string }
  | { s: "points"; res: PointClaim };

const fmt = (n: number) => n.toLocaleString("ja-JP");

function day(s: string) {
  const d = new Date(s);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function period(r: Reward) {
  if (!r.valid_from && !r.valid_to) return "期限なし";
  if (!r.valid_to) return `${day(r.valid_from!)} から`;
  if (!r.valid_from) return `${day(r.valid_to)} まで`;
  return `${day(r.valid_from)} 〜 ${day(r.valid_to)}`;
}

async function checkGot(r: Reward): Promise<Got> {
  const deviceId = getOrCreateDeviceId();
  if (r.display_mode === "points") return { s: "points", res: await claimPoints(r.id, deviceId) };
  try {
    const { data, error } = await supabase.functions.invoke("coupon-issued", {
      body: { reward_id: r.id, device_id: deviceId },
    });
    const o = (data ?? {}) as { ok?: boolean; token?: string | null; coupon_code?: string | null };
    if (error || !o.ok) return { s: "failed" };
    return o.token ? { s: "coupon", token: o.token, code: (o.coupon_code ?? "").trim() } : { s: "none" };
  } catch {
    return { s: "failed" };
  }
}

export default function RewardDetail() {
  const nav = useNavigate();
  const id = (useParams().id ?? "").trim();
  const [reward, setReward] = useState<Reward | "missing" | "failed" | null>(null);
  const [got, setGot] = useState<Got>({ s: "checking" });
  const [tries, setTries] = useState(0);
  const [copied, setCopied] = useState(false);
  const [claim, setClaim] = useState<"" | "busy" | "failed" | "refused">("");

  useEffect(() => {
    let alive = true;
    const run = async () => {
      const { data, error } = await supabase
        .from("coupon_rewards")
        .select(
          "id,store_name,store_info,product_name,score_threshold,coupon_title,description,valid_from,valid_to,difficulty,display_mode,reward_points",
        )
        .eq("id", id)
        .maybeSingle();
      if (!alive) return;
      if (error || !data) return setReward(error ? "failed" : "missing");
      setReward(data as Reward);
      const g = await checkGot(data as Reward);
      if (alive) setGot(g);
    };
    void run();
    return () => {
      alive = false;
    };
  }, [id, tries]);

  const retry = () => {
    setReward(null);
    setGot({ s: "checking" });
    setClaim("");
    setTries((n) => n + 1);
  };

  const take = async (r: Reward, kind: GameKind) => {
    setClaim("busy");
    const name = (await getMemberName().catch(() => null)) ?? getSavedGuestName() ?? "Guest";
    const c = await claimCoupon(r.id, kind, readBest(kind), getOrCreateDeviceId(), name);
    if (typeof c === "object") setGot({ s: "coupon", token: c.token, code: (c.coupon_code ?? "").trim() });
    else if (c === "already") setGot(await checkGot(r));
    setClaim(c === "failed" || c === "refused" ? c : "");
  };

  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // コピーできなくても、コードは画面に出ている
    }
  };

  const stub = (r: Reward): ReactNode => {
    const kind = GAME_KINDS.find((k) => k === r.difficulty) as GameKind | undefined;
    const need = Number(r.score_threshold) || 0;

    if (got.s === "checking") return <Loading variant="compact" />;
    if (got.s === "failed")
      return (
        <>
          <p className="rdNote">受け取り状況を確認できませんでした。</p>
          <button type="button" className="rdGo" onClick={retry}>
            もう一度確認する
          </button>
        </>
      );

    // 受け取り済み
    if (got.s === "coupon") {
      const isCode = r.display_mode === "code" && got.code;
      return (
        <>
          <p className="rdDone">獲得済み</p>
          {isCode ? (
            <>
              <code className="rdCode">{got.code}</code>
              <button type="button" className="rdGo" onClick={() => void copy(got.code)}>
                {copied ? "コピーしました" : "コードをコピー"}
              </button>
              <p className="rdNote">お会計のクーポン欄に入力すると割引になります。</p>
            </>
          ) : (
            <>
              <button
                type="button"
                className="rdGo"
                onClick={() => nav(`/game/coupon?token=${encodeURIComponent(got.token)}`)}
              >
                QRコードを表示する
              </button>
              <p className="rdNote">お店のスタッフに見せて受け取ってください。</p>
            </>
          )}
        </>
      );
    }
    if (got.s === "points" && got.res.ok) {
      const p = got.res;
      return (
        <>
          <p className="rdDone">{p.used ? "使用済み" : "獲得済み"}</p>
          <code className="rdCode">{formatSerial(p.code)}</code>
          {p.used ? (
            <p className="rdNote">{p.points}ポイントを受け取りました。</p>
          ) : (
            <button type="button" className="rdGo" onClick={() => nav("/account/point-code", { state: { code: p.code } })}>
              {p.points}ポイントを受け取る
            </button>
          )}
        </>
      );
    }

    // まだ受け取っていない
    const err = got.s === "points" && !got.res.ok ? got.res.error : "";
    if (err === "OTHER_ACCOUNT")
      return <p className="rdNote">この端末は別のアカウントの記録に使われているため、受け取れません。</p>;
    if (!isStarted(r)) return <p className="rdNote">{day(r.valid_from!)} から受け取れます。</p>;
    if (isEnded(r) || err === "NOT_AVAILABLE" || !kind)
      return <p className="rdNote">この報酬の配布は終わりました。</p>;
    if (err && err !== "LOGIN_REQUIRED" && err !== "NOT_ELIGIBLE")
      return (
        <>
          <p className="rdNote">受け取り状況を確認できませんでした。</p>
          <button type="button" className="rdGo" onClick={retry}>
            もう一度確認する
          </button>
        </>
      );

    const best = readBest(kind);
    const reached = best >= need;
    const login = err === "LOGIN_REQUIRED";
    const canTake = reached && r.display_mode !== "points";
    return (
      <>
        <div className="rdMeter">
          <div className="rdMeterText">
            <span>
              自己ベスト <b>{fmt(best)}</b>
            </span>
            <span>{reached ? "条件クリア" : `あと ${fmt(need - best)}点`}</span>
          </div>
          <div className="rdBar" role="img" aria-label={`必要な${fmt(need)}点のうち${fmt(Math.min(best, need))}点`}>
            <i style={{ width: `${need > 0 ? Math.min(100, (best / need) * 100) : 100}%` }} />
          </div>
        </div>
        {login && reached ? (
          <button type="button" className="rdGo" onClick={() => nav("/login")}>
            ログインして受け取る
          </button>
        ) : canTake ? (
          <button type="button" className="rdGo" disabled={claim === "busy"} onClick={() => void take(r, kind)}>
            {claim === "busy" ? "受け取っています…" : "獲得する"}
          </button>
        ) : (
          <button
            type="button"
            className="rdGo"
            onClick={() => {
              audio.unlock();
              nav("/game", { state: { play: kind } });
            }}
          >
            {GAME_LABEL[kind]}で遊ぶ
          </button>
        )}
        <p className="rdNote" role={claim === "failed" || claim === "refused" ? "alert" : undefined}>
          {claim === "failed"
            ? "受け取れませんでした。電波の良いところで、もう一度押してください。"
            : claim === "refused"
              ? "この報酬は、今は受け取れません。配布が終わった可能性があります。"
              : canTake
                ? "ボタンを押すと受け取れます。"
                : login
                  ? reached
                    ? "この端末の記録は、ログインしても引き継がれます。"
                    : "ポイントの受け取りにはログインが必要です。"
                  : reached
                    ? `もう一度 ${fmt(need)}点以上を出すと受け取れます。`
                    : `1回のゲームで ${fmt(need)}点以上を出すと、その場で受け取れます。`}
        </p>
      </>
    );
  };

  const ready = reward !== null && typeof reward === "object" ? reward : null;
  const kind = ready ? GAME_KINDS.find((k) => k === ready.difficulty) : undefined;
  const rows: [string, string | null | undefined][] = ready
    ? [
        ["商品", ready.product_name],
        ["内容", ready.description],
        ["配布期間", period(ready)],
        ["お店", ready.store_name],
        ["お店の案内", ready.store_info],
      ]
    : [];

  return (
    <div className="rdPage">
      <SiteHeader />
      <main className="rdMain">
        <button type="button" className="rdBack" onClick={() => nav("/game")}>
          <span aria-hidden="true">‹</span> ゲームへ戻る
        </button>

        {reward === null ? <Loading /> : null}
        {reward === "missing" || reward === "failed" ? (
          <div className="rdInfo">
            <p>{reward === "missing" ? "この報酬は見つかりませんでした。" : "報酬を読み込めませんでした。"}</p>
            {reward === "failed" ? (
              <button type="button" className="rdGo" onClick={retry}>
                もう一度読み込む
              </button>
            ) : null}
          </div>
        ) : null}

        {ready ? (
          <>
            <article className={`rdTicket is-${kind ?? "old"}`}>
              <div className="rdTop">
                {kind ? <GameArt kind={kind} /> : null}
                <span className="rdGame">{REWARD_TARGET_LABEL[ready.difficulty ?? "any"] ?? "ゲーム"}</span>
              </div>
              <div className="rdPrize">
                <h1>{ready.coupon_title?.trim() || "報酬"}</h1>
                <p>
                  <b>{fmt(Number(ready.score_threshold) || 0)}点</b>以上で
                  {ready.display_mode === "points"
                    ? `${ready.reward_points ?? 0}ポイント`
                    : ready.display_mode === "code"
                      ? "クーポンコード"
                      : "引き換えQRコード"}
                </p>
              </div>
              <div className="rdStub">{stub(ready)}</div>
            </article>

            <section className="rdInfo" aria-label="報酬の情報">
              <dl>
                {rows
                  .filter(([, v]) => v?.trim())
                  .map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
              </dl>
              <p>受け取りは1人1回です。</p>
            </section>
          </>
        ) : null}
      </main>
      <SiteFooter />
    </div>
  );
}
