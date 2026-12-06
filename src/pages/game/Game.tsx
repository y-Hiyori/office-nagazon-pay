// src/pages/game/Game.tsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import SiteHeader from "../../components/SiteHeader";
import SiteFooter from "../../components/SiteFooter";
import "./Game.css";

import { supabase } from "../../lib/supabase";

import { getConfig } from "./configs";
import { RULES } from "./configs/rules";

import { drawCell } from "./draw/drawCell";
import ScoreText from "./ui/ScoreText";
import MultiplierText from "./ui/MultiplierText";
import GameRankingMini from "./ui/GameRankingMini";

import { QUIZZES, ensureQuizSuffix, getQuizById } from "./quiz/quizzes";
import {
  getMyDisplayName,
  submitGameScore,
  fetchTopScores,
  type ScoreRow,
} from "./lib/scoreApi";

import type {
  Difficulty,
  Phase,
  Target,
  Obstacle,
  Motion,
  QuizChoice,
  TFQuiz,
} from "./types";

import {
  getOrCreateDeviceId,
  getSavedGuestName,
  setSavedGuestName,
  normalizeGuestName,
} from "./lib/guestName";
import Loading from "../../components/Loading";
import {
  unlockAudio,
  isMuted,
  setMuted,
  seHit,
  seCombo,
  seFever,
  seCorrect,
  seWrong,
  seCount,
  seStart,
  seGameover,
} from "./lib/sfx";

/* =========================
   Utils
========================= */
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const rand = (min: number, max: number) => min + Math.random() * (max - min);

// 日本語はスペースが無いので1文字ずつ折り返す
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const ch of Array.from(text)) {
    if (cur && ctx.measureText(cur + ch).width > maxWidth) {
      lines.push(cur);
      cur = ch;
    } else {
      cur += ch;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function dist2(ax: number, ay: number, bx: number, by: number) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function circleRectHit(
  cx: number,
  cy: number,
  cr: number,
  rx1: number,
  ry1: number,
  rx2: number,
  ry2: number,
) {
  const x = clamp(cx, rx1, rx2);
  const y = clamp(cy, ry1, ry2);
  const dx = cx - x;
  const dy = cy - y;
  return dx * dx + dy * dy <= cr * cr;
}

function resolveCircleRectBounce(
  b: { x: number; y: number; r: number; vx: number; vy: number },
  rx1: number,
  ry1: number,
  rx2: number,
  ry2: number,
) {
  const overlapLeft = Math.abs(b.x - rx1);
  const overlapRight = Math.abs(b.x - rx2);
  const overlapTop = Math.abs(b.y - ry1);
  const overlapBottom = Math.abs(b.y - ry2);

  const minOverlap = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);

  if (minOverlap === overlapLeft) {
    b.x = rx1 - b.r - 0.6;
    b.vx = -Math.abs(b.vx);
  } else if (minOverlap === overlapRight) {
    b.x = rx2 + b.r + 0.6;
    b.vx = Math.abs(b.vx);
  } else if (minOverlap === overlapTop) {
    b.y = ry1 - b.r - 0.6;
    b.vy = -Math.abs(b.vy);
  } else {
    b.y = ry2 + b.r + 0.6;
    b.vy = Math.abs(b.vy);
  }
}

/** ✅ クイズ：×（青） */
function drawBigXTarget(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.save();
  ctx.globalAlpha = 0.98;

  ctx.shadowColor = "rgba(58,134,255,0.55)";
  ctx.shadowBlur = Math.max(10, r * 0.35);

  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = "rgba(58,134,255,0.95)";
  ctx.lineWidth = Math.max(10, r * 0.16);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();

  const s = r * 0.56;
  ctx.strokeStyle = "rgba(58,134,255,0.98)";
  ctx.lineWidth = Math.max(10, r * 0.18);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x - s, y - s);
  ctx.lineTo(x + s, y + s);
  ctx.moveTo(x + s, y - s);
  ctx.lineTo(x - s, y + s);
  ctx.stroke();

  ctx.restore();
}

/** ✅ クイズ：○（赤） */
function drawBigOTarget(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.save();
  ctx.globalAlpha = 0.98;

  ctx.shadowColor = "rgba(255,77,109,0.55)";
  ctx.shadowBlur = Math.max(10, r * 0.35);

  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = "rgba(255,77,109,0.96)";
  ctx.lineWidth = Math.max(12, r * 0.2);
  ctx.beginPath();
  ctx.arc(x, y, r * 0.72, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

/* =========================
   Rewards / Coupon
========================= */

type CouponRewardRow = {
  id: string;
  is_active: boolean;
  store_name: string;
  store_info: string | null;
  product_name: string;
  score_threshold: number;
  coupon_title: string;
  description: string | null;
  valid_from?: string | null;
  valid_to?: string | null;
  difficulty?: string | null; // any / easy / normal / hard
  coupon_code?: string | null;
};

type IssuedCouponView = {
  token: string;
  redeem_url: string;
  qr_png_base64: string | null;
  qr_svg: string | null;
  expires_at: string | null;

  coupon_title: string | null;
  store_name: string | null;
  product_name: string | null;
  description: string | null;
  score_threshold: number | null;
  coupon_code: string | null;
  display_mode: string | null;
};

type CouponUiState =
  | { status: "idle" }
  | { status: "issuing" }
  | { status: "issued"; coupon: IssuedCouponView }
  // ✅ 表示のためだけの状態（発行の判定はサーバー側のまま）
  | { status: "already" } // この端末で受け取り済み
  | { status: "error" }; // 通信などで発行できなかった

const COUPON_STORAGE_KEY = "game_last_coupon_v1";
const COUPON_STORAGE_KEY_ARRAY = "game_last_coupons_v1";

const REWARD_DIFF_LABEL: Record<string, string> = {
  any: "全難易度",
  easy: "EASY",
  normal: "NORMAL",
  hard: "HARD",
};
const rewardDiffLabel = (d?: string | null) => REWARD_DIFF_LABEL[String(d ?? "any").toLowerCase()] ?? "全難易度";

const DIFF_DESC: Record<string, string> = {
  easy: "やさしい：的が少なくゆっくり。まずはここから。",
  normal: "ふつう：的が増えて動く。バランス重視。",
  hard: "上級：的が多く速い。高得点＆高難度。",
};

const DIFF_LABEL_JA: Record<Difficulty, string> = {
  easy: "やさしい",
  normal: "ふつう",
  hard: "むずかしい",
};

// ✅ お客さん向けの読み込み失敗メッセージ（技術的なエラー文はそのまま出さない）
const LOAD_ERR_TEXT = "読み込めませんでした。通信状況を確認して、もう一度お試しください。";

// ✅ 次に狙える報酬（表示用。発行の判定はサーバー側）
function pickNextReward(
  rewards: CouponRewardRow[],
  score: number,
  difficulty: Difficulty,
): CouponRewardRow | null {
  const now = new Date();
  const next = rewards
    .filter((r) => r.is_active)
    .filter((r) => rewardDifficultyMatches(r, difficulty))
    .filter((r) => isInValidWindow(r, now))
    .filter((r) => Number(r.score_threshold) > score)
    .sort((a, b) => Number(a.score_threshold) - Number(b.score_threshold));
  return next[0] ?? null;
}

/* ✅ クーポン（報酬ごと1回） */
function isInValidWindow(r: CouponRewardRow, now = new Date()): boolean {
  const fromOk = !r.valid_from || now >= new Date(r.valid_from);
  const toOk = !r.valid_to || now <= new Date(r.valid_to);
  return fromOk && toOk;
}

async function fetchActiveRewards(): Promise<
  | { ok: true; rows: CouponRewardRow[] }
  | { ok: false; error: string }
> {
  const { data, error } = await supabase
    .from("coupon_rewards")
    .select(
      "id,is_active,store_name,store_info,product_name,score_threshold,coupon_title,description,valid_from,valid_to,difficulty",
    )
    .eq("is_active", true)
    .order("score_threshold", { ascending: true });

  if (error) return { ok: false, error: error.message };
  return { ok: true, rows: (data ?? []) as CouponRewardRow[] };
}

// 景品の難易度がプレイした難易度に合うか（any/未設定は共通）
function rewardDifficultyMatches(r: CouponRewardRow, difficulty: Difficulty): boolean {
  const d = String(r.difficulty ?? "any").trim().toLowerCase();
  if (!d || d === "any") return true;
  return d === difficulty;
}

function pickEligibleReward(
  rewards: CouponRewardRow[],
  score: number,
  difficulty: Difficulty,
): CouponRewardRow | null {
  const now = new Date();
  const eligible = rewards
    .filter((r) => r.is_active)
    .filter((r) => rewardDifficultyMatches(r, difficulty))
    .filter((r) => Number(r.score_threshold) <= score)
    .filter((r) => isInValidWindow(r, now));

  if (eligible.length === 0) return null;
  return eligible[eligible.length - 1] ?? null;
}

/* ✅ guest-name: 全体一意チェック＆予約 */
async function reserveGuestName(
  name: string,
  deviceId: string,
): Promise<
  | { ok: true; available: true }
  | { ok: true; available: false; reason: "taken" }
  | { ok: false; error: string }
> {
  try {
    const { data, error } = await supabase.functions.invoke("guest-name", {
      body: { name, device_id: deviceId },
    });
    if (error) return { ok: false, error: error.message };

    const obj = (data ?? null) as Record<string, unknown> | null;
    const ok = obj?.ok === true;
    if (!ok) return { ok: false, error: String(obj?.error ?? "guest-name failed") };

    const available = obj?.available === true;
    if (!available) return { ok: true, available: false, reason: "taken" };

    return { ok: true, available: true };
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * ✅ issue-coupon: Edge Function返却に合わせる
 */
async function issueCouponByEdge(args: {
  score: number;
  difficulty: Difficulty;
  deviceId: string;
  displayName: string;
}): Promise<
  | { ok: true; issued: boolean; coupon?: IssuedCouponView; reason?: string }
  | { ok: false; error: string }
> {
  try {
    const { data, error } = await supabase.functions.invoke("issue-coupon", {
      body: {
        score: args.score,
        difficulty: args.difficulty,
        device_id: args.deviceId,
        display_name: args.displayName,
      },
    });

    if (error) return { ok: false, error: error.message };

    const obj = data as Record<string, unknown> | null;
    const ok = obj?.ok === true;
    if (!ok) return { ok: false, error: String(obj?.error ?? "issue-coupon failed") };

    const issued = obj?.issued === true;
    const reason = typeof obj?.reason === "string" ? obj.reason : undefined;

    if (!issued) return { ok: true, issued: false, reason };

    const token = typeof obj?.token === "string" ? obj.token : "";
    const redeem_url = typeof obj?.redeem_url === "string" ? obj.redeem_url : "";
    const qr_png_base64 = typeof obj?.qr_png_base64 === "string" ? obj.qr_png_base64 : null;
    const qr_svg = typeof obj?.qr_svg === "string" ? obj.qr_svg : null;
    const expires_at = typeof obj?.expires_at === "string" ? obj.expires_at : null;

    const reward = (obj?.reward ?? null) as Record<string, unknown> | null;

    const coupon: IssuedCouponView = {
      token,
      redeem_url,
      qr_png_base64,
      qr_svg,
      expires_at,

      coupon_title: typeof reward?.coupon_title === "string" ? (reward.coupon_title as string) : null,
      store_name: typeof reward?.store_name === "string" ? (reward.store_name as string) : null,
      product_name: typeof reward?.product_name === "string" ? (reward.product_name as string) : null,
      description: typeof reward?.description === "string" ? (reward.description as string) : null,
      score_threshold: typeof reward?.score_threshold === "number" ? (reward.score_threshold as number) : null,
      coupon_code: typeof reward?.coupon_code === "string" ? (reward.coupon_code as string) : null,
      display_mode: typeof reward?.display_mode === "string" ? (reward.display_mode as string) : null,
    };

    return { ok: true, issued: true, coupon };
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/* =========================
   読み込み失敗の表示（再読み込みボタン付き）
========================= */
function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="gLoadErr" role="alert">
      <div className="gLoadErrText">{LOAD_ERR_TEXT}</div>
      <button type="button" className="gRetryBtn" onClick={onRetry}>
        もう一度読み込む
      </button>
    </div>
  );
}

/* =========================
   Top50 Ranking (inline)
========================= */
function RankTop50({ difficulty }: { difficulty: "all" | Difficulty }) {
  const [rows, setRows] = useState<ScoreRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let mounted = true;
    const run = async () => {
      setLoading(true);
      setErr(null);
      const res = await fetchTopScores({ difficulty, limit: 50 });
      if (!mounted) return;

      if (!res.ok) {
        setErr(res.error);
        setRows([]);
      } else {
        setRows(res.rows.slice(0, 50));
      }
      setLoading(false);
    };
    void run();
    return () => {
      mounted = false;
    };
  }, [difficulty, reloadKey]);

  return (
    <div className="gSectionCard">
      <div className="gSectionHead">
        <div className="gSectionTitle">ランキング（TOP50）</div>
        <div className="gSectionSub">{difficulty === "all" ? "全難易度" : difficulty.toUpperCase()}</div>
      </div>

      {loading && <Loading variant="compact" />}
      {err && <LoadError onRetry={() => setReloadKey((k) => k + 1)} />}

      {!loading && !err && (
        <>
          {rows.length === 0 ? (
            <div className="gSectionInfo">まだ記録がありません</div>
          ) : (
            <div className="gRank50Wrap">
              <table className="gRank50Table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>名前</th>
                    <th>スコア</th>
                    <th>難易度</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={r.id}>
                      <td className="num">{i + 1}</td>
                      <td className="name">{(r.display_name ?? "").trim() || "ゲスト"}</td>
                      <td className="score">{r.score}</td>
                      <td className="diff">{String(r.difficulty).toUpperCase()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function Game() {
  const nav = useNavigate();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  // ✅ difficulty → params / rules を必ず先に作る
  const [difficulty, setDifficulty] = useState<Difficulty>("easy");
  const params = useMemo(() => getConfig(difficulty), [difficulty]);
  const rules = useMemo(() => RULES[difficulty], [difficulty]);

  // ✅ rulesのクイズ範囲からプールを作る（makeTargetsで毎回sliceしない）
  const quizPoolSafe = useMemo(() => {
    const from = Math.max(0, Math.min(QUIZZES.length - 1, rules.quizIndexFrom));
    const to = Math.max(0, Math.min(QUIZZES.length - 1, rules.quizIndexTo));
    const a = Math.min(from, to);
    const b = Math.max(from, to);
    const sliced = QUIZZES.slice(a, b + 1);
    return sliced.length > 0 ? sliced : QUIZZES;
  }, [rules]);

  const [phase, setPhase] = useState<Phase>("idle");
  const phaseRef = useRef<Phase>("idle");
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const [countdown, setCountdown] = useState(3);

  const [score, setScore] = useState(0);
  const scoreRef = useRef(0);

  // ✅ 初期値も rules 連動
  const multiplierRef = useRef<number>(rules.startMultiplier);
  const [multiplierUi, setMultiplierUi] = useState<number>(rules.startMultiplier);

  const [timeLeft, setTimeLeft] = useState<number>(rules.timeSec);
  const timeRef = useRef<number>(rules.timeSec);

  // ✅ コンボ＆フィーバー
  const comboRef = useRef(0);
  const [comboUi, setComboUi] = useState(0);
  const feverTRef = useRef(0); // フィーバー残り秒
  const [feverOn, setFeverOn] = useState(false);
  const FEVER_AT = 6; // このコンボ数でフィーバー突入
  const FEVER_SEC = 6; // フィーバー継続秒
  const FEVER_MULT = 2; // フィーバー中の得点倍率
  const obTRef = useRef(0); // 障害物の上下ゆれ用の経過時間

  // ✅ 演出：ヒット時のパーティクル
  const particlesRef = useRef<{ x: number; y: number; vx: number; vy: number; life: number; max: number; color: string }[]>([]);
  const spawnBurst = (x: number, y: number, color: string, n = 9) => {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2);
      const sp = rand(40, 220);
      const max = rand(0.35, 0.7);
      particlesRef.current.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: max, max, color });
    }
    if (particlesRef.current.length > 220) particlesRef.current.splice(0, particlesRef.current.length - 220);
  };

  // ✅ サウンド ON/OFF
  const [mutedUi, setMutedUi] = useState(isMuted());
  const [codeCopied, setCodeCopied] = useState(false);
  const copyGotCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCodeCopied(true);
      window.setTimeout(() => setCodeCopied(false), 1500);
    } catch {
      // ignore
    }
  };
  const toggleMute = () => {
    unlockAudio();
    const next = !mutedUi;
    setMuted(next);
    setMutedUi(next);
  };

  // ✅ 難易度を切り替えた瞬間に rules の値へ同期（easy固定を消す）
  useEffect(() => {
    multiplierRef.current = rules.startMultiplier;
    setMultiplierUi(rules.startMultiplier);

    timeRef.current = rules.timeSec;
    setTimeLeft(rules.timeSec);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rules]);

  const [activeQuiz, setActiveQuiz] = useState<TFQuiz | null>(null);
  const activeQuizRef = useRef<TFQuiz | null>(null);
  useEffect(() => {
    activeQuizRef.current = activeQuiz;
  }, [activeQuiz]);

  const [quizResult, setQuizResult] = useState<null | { correct: boolean; delta: number }>(null);

  const paddleRef = useRef({ x: 0, y: 0, w: 150, h: 16 });
  const ballRef = useRef({ x: 0, y: 0, r: 12, vx: 0, vy: 0, released: false });

  const targetsRef = useRef<Target[]>([]);
  const obstaclesRef = useRef<Obstacle[]>([]);

  const keysRef = useRef({ left: false, right: false });
  const pointerRef = useRef<{ active: boolean; x: number }>({ active: false, x: 0 });

  const lastTsRef = useRef(0);
  const feverGradRef = useRef<{ key: string; grad: CanvasGradient } | null>(null);

  const scoreSentRef = useRef(false);
  const couponTriedRef = useRef(false);
  const [couponUi, setCouponUi] = useState<CouponUiState>({ status: "idle" });

  const [rewardRows, setRewardRows] = useState<CouponRewardRow[]>([]);
  const [rewardHideIds, setRewardHideIds] = useState<Set<string>>(new Set()); // 期限切れ（非表示）
  const [rewardSoonIds, setRewardSoonIds] = useState<Set<string>>(new Set()); // 開始前
  const [rewardLoading, setRewardLoading] = useState(true);
  const [rewardErr, setRewardErr] = useState<string | null>(null);
  const [rewardReloadKey, setRewardReloadKey] = useState(0);

  // ✅ 端末ID（クーポン・名前に使う）
  const deviceIdRef = useRef<string>("");
  useEffect(() => {
    deviceIdRef.current = getOrCreateDeviceId();
  }, []);

  // ✅ ログイン名（ログイン時）
  const displayNameRef = useRef("ゲスト");
  const userIdRef = useRef<string | null>(null);
  const isGuestRef = useRef(true);

  // ✅ ゲスト名UI
  const [guestName, setGuestName] = useState<string>(() => getSavedGuestName() ?? "");
  const [guestEditing, setGuestEditing] = useState<boolean>(() => !getSavedGuestName());
  const [guestMsg, setGuestMsg] = useState<string | null>(null);
  const [guestBusy, setGuestBusy] = useState(false);

  useEffect(() => {
    getMyDisplayName().then((v) => {
      displayNameRef.current = v.displayName;
      userIdRef.current = v.userId;
      isGuestRef.current = v.isGuest;

      if (!v.isGuest) {
        setGuestEditing(false);
        setGuestMsg(null);
      } else {
        const saved = getSavedGuestName();
        if (saved) {
          displayNameRef.current = saved;
          setGuestName(saved);
          setGuestEditing(false);
        } else {
          displayNameRef.current = "ゲスト";
          setGuestEditing(true);
        }
      }
    });
  }, []);

  // ✅ rewards 読み込み
  useEffect(() => {
    let mounted = true;
    const run = async () => {
      setRewardLoading(true);
      setRewardErr(null);
      const res = await fetchActiveRewards();
      if (!mounted) return;

      if (!res.ok) {
        setRewardRows([]);
        setRewardHideIds(new Set());
        setRewardSoonIds(new Set());
        setRewardErr(res.error);
      } else {
        setRewardRows(res.rows);
        const now = Date.now();
        const hide = new Set<string>();
        const soon = new Set<string>();
        for (const r of res.rows) {
          const vt = r.valid_to ? new Date(r.valid_to).getTime() : null;
          const vf = r.valid_from ? new Date(r.valid_from).getTime() : null;
          if (vt !== null && vt < now) hide.add(r.id); // 期限切れは非表示
          else if (vf !== null && vf > now) soon.add(r.id); // 開始前
        }
        setRewardHideIds(hide);
        setRewardSoonIds(soon);
      }
      setRewardLoading(false);
    };
    void run();
    return () => {
      mounted = false;
    };
  }, [rewardReloadKey]);

  // countdown duplication safe
  const countdownTokenRef = useRef(0);
  const countdownIntervalRef = useRef<number | null>(null);
  const countdownTimeoutRef = useRef<number | null>(null);

  const stopCountdown = () => {
    countdownTokenRef.current++;
    if (countdownIntervalRef.current !== null) {
      window.clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
    if (countdownTimeoutRef.current !== null) {
      window.clearTimeout(countdownTimeoutRef.current);
      countdownTimeoutRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopCountdown();
  }, []);

  const isControlLocked = (p: Phase) =>
    p === "countdown" || p === "serve_auto" || p === "quiz_countdown";

  /* =========================
     ✅ ゲスト名確定（予約）
  ========================= */
  const confirmGuestName = async () => {
    if (!isGuestRef.current) return true;

    setGuestMsg(null);

    const name = normalizeGuestName(guestName);
    if (!name) {
      setGuestMsg("名前を入力してください（1〜12文字）");
      return false;
    }

    const deviceId = deviceIdRef.current || getOrCreateDeviceId();
    setGuestBusy(true);

    const res = await reserveGuestName(name, deviceId);

    setGuestBusy(false);

    if (!res.ok) {
      setGuestMsg(`登録できませんでした：${res.error}`);
      return false;
    }
    if (res.available === false) {
      setGuestMsg("この名前は使用できません（すでに使われています）");
      return false;
    }

    setSavedGuestName(name);
    setGuestName(name);
    displayNameRef.current = name;

    setGuestEditing(false);
    setGuestMsg("OK！この名前でプレイします");
    window.setTimeout(() => setGuestMsg(null), 1200);
    return true;
  };

  /* =========================
     Targets / Obstacles
  ========================= */
  const makeTargets = (w: number, h: number) => {
    const marginX = clamp(w * 0.05, 16, 34);
    const marginTop = clamp(h * 0.12, 86, 170);
    const areaBottom = Math.floor(h * 0.48);

    const baseR = clamp(Math.min(w, h) * 0.06, params.baseR.min, params.baseR.max);

    const areaLeft = marginX;
    const areaRight = w - marginX;
    const areaTop = marginTop;

    const normalColors = ["#ff4d6d", "#ffb703", "#3a86ff", "#2ec4b6"];
    const quizColor = "#b14dff";

    const total = params.rows * params.cols;

    const quizIdx = new Set<number>();
    while (quizIdx.size < Math.min(params.quizCount, total)) {
      quizIdx.add(Math.floor(rand(0, total)));
    }

    const list: Target[] = [];
    const minMul = 1.22;

    const canPlace = (t: Target) => {
      for (const ex of list) {
        if (ex.hp <= 0) continue;
        const rr = (t.r + ex.r) * minMul;
        if (dist2(t.x, t.y, ex.x, ex.y) <= rr * rr) return false;
      }
      return true;
    };

    for (let idx = 0; idx < total; idx++) {
      const isQuiz = quizIdx.has(idx);
      const motion = params.moveSet[idx % params.moveSet.length] as Motion;
      // ✅ バリエーション：一部の的は2回当てないと壊れない（EASY以外）
      const armored = !isQuiz && difficulty !== "easy" && idx % 6 === 3;

      let placed: Target | null = null;

      for (let attempt = 0; attempt < 60; attempt++) {
        const r = baseR * rand(0.88, 1.06) * (armored ? 1.14 : 1);
        const x = rand(areaLeft + r, areaRight - r);
        const y = rand(areaTop + r, areaBottom - r);

        const spBase = rand(params.motionSpd[0], params.motionSpd[1]);
        const pxPerSec =
          clamp(spBase * 220, 120, 340) *
          (difficulty === "hard" ? 1.15 : difficulty === "normal" ? 1.05 : 0.95);

        const ang = rand(0, Math.PI * 2);
        const vx = Math.cos(ang) * pxPerSec;
        const vy = Math.sin(ang) * pxPerSec * 0.75;

        const quiz = isQuiz ? quizPoolSafe[idx % quizPoolSafe.length] : null;

        const t: Target = {
          id: `t_${idx}_${Math.random().toString(16).slice(2)}`,
          x,
          y,
          r,
          baseX: x,
          baseY: y,
          color: isQuiz ? quizColor : armored ? "#f97316" : normalColors[idx % normalColors.length],
          hp: armored ? 2 : 1,
          isQuiz,
          quizId: isQuiz && quiz ? quiz.id : undefined,

          motion,
          t: rand(0, 100),
          amp: baseR * rand(0.45, 0.95),
          spd: spBase,

          dx: rand(-1, 1),
          dy: rand(-1, 1),
          driftSpd: rand(0.12, 0.28),

          vx,
          vy,
          steerT: rand(0.2, 0.9),
        };

        if (canPlace(t)) {
          placed = t;
          break;
        }
      }

      if (!placed) {
        const r = baseR * 0.94;
        const x = rand(areaLeft + r, areaRight - r);
        const y = rand(areaTop + r, areaBottom - r);
        const spBase = rand(params.motionSpd[0], params.motionSpd[1]);
        const pxPerSec = clamp(spBase * 200, 120, 320);
        const ang = rand(0, Math.PI * 2);

        const quiz = isQuiz ? quizPoolSafe[idx % quizPoolSafe.length] : null;

        placed = {
          id: `t_${idx}_${Math.random().toString(16).slice(2)}`,
          x,
          y,
          r,
          baseX: x,
          baseY: y,
          color: isQuiz ? quizColor : normalColors[idx % normalColors.length],
          hp: 1,
          isQuiz,
          quizId: isQuiz && quiz ? quiz.id : undefined,

          motion,
          t: rand(0, 100),
          amp: baseR * rand(0.45, 0.95),
          spd: spBase,

          dx: rand(-1, 1),
          dy: rand(-1, 1),
          driftSpd: rand(0.12, 0.28),

          vx: Math.cos(ang) * pxPerSec,
          vy: Math.sin(ang) * pxPerSec * 0.75,
          steerT: rand(0.2, 0.9),
        };
      }

      list.push(placed);
    }

    targetsRef.current = list;
  };

  const makeObstacles = (w: number, h: number) => {
    const list: Obstacle[] = [];
    for (let i = 0; i < params.obstacleCount; i++) {
      const ww = clamp(w * rand(0.2, 0.34), 130, 340);
      const hh = rand(0, 1) < 0.35 ? 14 : 18;
      const baseY = clamp(h * (0.6 + i * 0.1), Math.floor(h * 0.55), h - 200);
      const vx = rand(150, 260) * (Math.random() < 0.5 ? -1 : 1);
      const sway = i % 2 === 1; // 1本おきに上下ゆれ（バリエーション）
      const amp = sway ? clamp(h * 0.035, 10, 34) : 0;

      list.push({
        id: `o_${i}_${Math.random().toString(16).slice(2)}`,
        x: rand(ww / 2 + 18, w - ww / 2 - 18),
        y: baseY,
        w: ww,
        h: hh,
        vx,
        baseY,
        amp,
        phase: rand(0, Math.PI * 2),
        spd: rand(0.8, 1.6),
      });
    }
    obstaclesRef.current = list;
  };

  /* =========================
     Reset
  ========================= */
  const resetGame = (keepPhaseIdle = false) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const w = canvas.width;
    const h = canvas.height;

    stopCountdown();

    scoreSentRef.current = false;
    couponTriedRef.current = false;
    setCouponUi({ status: "idle" });

    try {
      sessionStorage.removeItem(COUPON_STORAGE_KEY);
    } catch {
      // noop
    }

    scoreRef.current = 0;
    setScore(0);

    comboRef.current = 0;
    setComboUi(0);
    feverTRef.current = 0;
    setFeverOn(false);
    obTRef.current = 0;
    particlesRef.current = [];

    // ✅ rules連動
    multiplierRef.current = rules.startMultiplier;
    setMultiplierUi(rules.startMultiplier);

    timeRef.current = rules.timeSec;
    setTimeLeft(rules.timeSec);

    setActiveQuiz(null);
    setQuizResult(null);

    pointerRef.current.active = false;
    keysRef.current.left = false;
    keysRef.current.right = false;

    paddleRef.current = { x: w / 2, y: h - 64, w: clamp(w * 0.24, 110, 190), h: 16 };

    ballRef.current = {
      x: w / 2,
      y: h - 96,
      r: clamp(w * 0.022, 10, 14),
      vx: 0,
      vy: 0,
      released: false,
    };

    makeTargets(w, h);
    makeObstacles(w, h);

    lastTsRef.current = performance.now();

    if (!keepPhaseIdle) setPhase("idle");
  };

  /* =========================
     Resize / DPR  ✅ iOS対策：スクロールで高さが変わっても再計算しない
  ========================= */
  const baseCanvasCssHRef = useRef<number | null>(null);
  const lastCssWRef = useRef<number>(0);
  const lastDprRef = useRef<number>(1);
  const narrowModeRef = useRef<boolean | null>(null);

  useEffect(() => {
    const apply = (force = false) => {
      const canvas = canvasRef.current;
      const wrap = wrapRef.current;
      if (!canvas || !wrap) return;

      // ✅ 幅は「canvasの実際の親（canvasShell）」で測る。
      //    gameWrap は左右パディングを含むので、その幅を渡すと canvas が
      //    親より広くなり、右端が切れて横方向に潰れて描画されていた。
      const shell = canvas.parentElement;
      const rect = (shell ?? wrap).getBoundingClientRect();
      const cssW = Math.max(1, rect.width);

      const dpr = Math.max(1, Math.floor(window.devicePixelRatio || 1));

      // ✅ スマホ幅では HUD が canvas の上に並ぶ（重ねない）ぶん、
      //    プレイ領域の高さを少しだけ詰めて 1画面に収める
      const narrow = cssW <= 700;
      if (narrowModeRef.current !== narrow) {
        narrowModeRef.current = narrow;
        baseCanvasCssHRef.current = null;
      }

      const widthChanged = Math.abs(cssW - lastCssWRef.current) > 1;
      const dprChanged = dpr !== lastDprRef.current;

      if (force || baseCanvasCssHRef.current == null || widthChanged || dprChanged) {
        const baseH =
          baseCanvasCssHRef.current ??
          Math.min(window.innerHeight * (narrow ? 0.62 : 0.72), 760);

        baseCanvasCssHRef.current = baseH;
        lastCssWRef.current = cssW;
        lastDprRef.current = dpr;

        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${baseH}px`;
        canvas.width = Math.floor(cssW * dpr);
        canvas.height = Math.floor(baseH * dpr);

        resetGame(true);
        return;
      }

      const currentW = parseFloat(canvas.style.width || "0");
      if (Math.abs(currentW - cssW) > 1) {
        canvas.style.width = `${cssW}px`;
      }
    };

    apply(true);

    const onResize = () => apply(false);
    const onOrientation = () => {
      baseCanvasCssHRef.current = null;
      apply(true);
    };

    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onOrientation);

    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onOrientation);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [difficulty, rules.timeSec]);

  /* =========================
     Keyboard
  ========================= */
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (["ArrowLeft", "ArrowRight", " "].includes(e.key)) e.preventDefault();
      if (e.key === "ArrowLeft") keysRef.current.left = true;
      if (e.key === "ArrowRight") keysRef.current.right = true;

      if (phaseRef.current === "quiz_prompt") {
        if (e.key === " ") onQuizConfirm();
      }
    };

    const onUp = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") keysRef.current.left = false;
      if (e.key === "ArrowRight") keysRef.current.right = false;
    };

    window.addEventListener("keydown", onDown, { passive: false });
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown as unknown as EventListener);
      window.removeEventListener("keyup", onUp as unknown as EventListener);
    };
  }, []);

  /* =========================
     Pointer
  ========================= */
  const toCanvasX = (clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return clientX;
    const rect = canvas.getBoundingClientRect();
    const xCss = clientX - rect.left;
    const dpr = canvas.width / rect.width;
    return xCss * dpr;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const pNow = phaseRef.current;
    if (
      isControlLocked(pNow) ||
      pNow === "quiz_prompt" ||
      pNow === "quiz_result" ||
      pNow === "gameover" ||
      pNow === "timeup"
    ) {
      return;
    }

    // ✅ ○×クイズは「タップで選択のみ」。左半分＝ちがう(×)、右半分＝正しい(○)
    if (pNow === "quiz_play") {
      const canvas = canvasRef.current;
      if (canvas) {
        const w = canvas.width;
        const x = toCanvasX(e.clientX);
        resolveQuiz(x < w / 2 ? "X" : "O");
        return;
      }
    }

    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointerRef.current.active = true;
    pointerRef.current.x = toCanvasX(e.clientX);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointerRef.current.active) return;
    pointerRef.current.x = toCanvasX(e.clientX);
  };

  const onPointerUp = () => {
    pointerRef.current.active = false;
  };

  /* =========================
     Countdown
  ========================= */
  const runCountdown = (nextPhase: Phase, serveAfter: boolean) => {
    stopCountdown();
    const token = ++countdownTokenRef.current;

    setCountdown(3);
    if (serveAfter && nextPhase === "quiz_play") setPhase("quiz_countdown");
    else setPhase(serveAfter ? "serve_auto" : "countdown");

    countdownIntervalRef.current = window.setInterval(() => {
      if (token !== countdownTokenRef.current) {
        stopCountdown();
        return;
      }

      seCount();

      setCountdown((c) => {
        if (token !== countdownTokenRef.current) return c;

        if (c <= 1) {
          stopCountdown();
          if (serveAfter) doAutoServe(nextPhase);
          else setPhase(nextPhase);
          return 0;
        }
        return c - 1;
      });
    }, 650);

    countdownTimeoutRef.current = window.setTimeout(() => {
      if (token === countdownTokenRef.current) stopCountdown();
    }, 5000);
  };

  const doAutoServe = (next: Phase) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const w = canvas.width;

    paddleRef.current.x = w / 2;
    pointerRef.current.active = false;
    keysRef.current.left = false;
    keysRef.current.right = false;

    const p = paddleRef.current;
    const b = ballRef.current;

    b.released = false;
    b.x = p.x;
    b.y = p.y - p.h / 2 - b.r - 8;

    const base = 460;
    b.vx = 0;
    b.vy = -base;
    b.released = true;

    setPhase(next);
  };

  const startGameFlow = async () => {
    if (isGuestRef.current) {
      const ok = await confirmGuestName();
      if (!ok) return;
    }

    // ✅ resetGameの中で time/mul を rules でセット済み → 二重セットしない
    resetGame(true);
    unlockAudio();
    seStart();
    // ✅ スマホでスタート画面を下までスクロールしていても、盤面が見える位置に戻す
    window.requestAnimationFrame(() => {
      canvasRef.current?.parentElement?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    runCountdown("playing", true);
  };

  /* =========================
     Quiz
  ========================= */
  const onQuizConfirm = () => {
    if (phaseRef.current !== "quiz_prompt") return;
    // ✅ ○×クイズはタップ選択のみ（ボールは使わない）
    setPhase("quiz_play");
  };

  const resolveQuiz = (ans: QuizChoice) => {
    const q = activeQuizRef.current;
    if (!q) return;

    const correct =
      (ans === "O" && q.correct === "O") || (ans === "X" && q.correct === "X");

    let delta = 0;

    if (correct) {
      delta = Math.round(rules.quizCorrectBase * multiplierRef.current);
      scoreRef.current += delta;

      multiplierRef.current = clamp(
        Number((multiplierRef.current + rules.quizMulUp).toFixed(1)),
        rules.startMultiplier,
        rules.maxMultiplier,
      );
    } else {
      delta = -Math.abs(rules.quizWrongPenalty);
      scoreRef.current += delta;

      multiplierRef.current = clamp(
        Number((multiplierRef.current - rules.quizMulDown).toFixed(1)),
        rules.startMultiplier,
        rules.maxMultiplier,
      );
    }

    setScore(scoreRef.current);
    setMultiplierUi(multiplierRef.current);

    if (correct) seCorrect();
    else seWrong();

    setQuizResult({ correct, delta });
    setPhase("quiz_result");

    window.setTimeout(() => {
      setQuizResult(null);
      setActiveQuiz(null);
      runCountdown("playing", true);
    }, 1200);
  };

  const quizText = useMemo(() => {
    if (!activeQuiz) return "";
    return ensureQuizSuffix(activeQuiz.statement);
  }, [activeQuiz]);

  /* =========================
     ✅ GAME OVER / TIME UP
  ========================= */
  useEffect(() => {
    if (phase !== "gameover" && phase !== "timeup") return;

    const nameNow = isGuestRef.current
      ? getSavedGuestName() ?? displayNameRef.current
      : displayNameRef.current;

    if (!scoreSentRef.current) {
      scoreSentRef.current = true;

      submitGameScore({
        score: scoreRef.current,
        difficulty,
        displayNameOverride: nameNow,
      }).then((res) => {
        if (!res.ok) console.warn("score submit failed:", res.error);
      });
    }

    if (couponTriedRef.current) return;
    couponTriedRef.current = true;

    (async () => {
      if (rewardRows.length > 0) {
        const eligible = pickEligibleReward(rewardRows, scoreRef.current, difficulty);
        if (!eligible) return;
        setCouponUi({ status: "issuing" });
      }

      const deviceId = deviceIdRef.current || getOrCreateDeviceId();

      const issuedCoupons: IssuedCouponView[] = [];
      const MAX_LOOP = 6;
      let lastReason: string | undefined;
      let failed = false;

      for (let i = 0; i < MAX_LOOP; i++) {
        const res = await issueCouponByEdge({
          score: scoreRef.current,
          difficulty,
          deviceId,
          displayName: nameNow || "ゲスト",
        });

        if (!res.ok) {
          console.warn("coupon issue failed:", res.error);
          failed = true;
          break;
        }
        if (!res.issued || !res.coupon) {
          lastReason = res.reason;
          break;
        }

        issuedCoupons.push(res.coupon);
      }

      if (issuedCoupons.length === 0) {
        // ✅ 表示だけ：受け取り済み／失敗をお客さんに伝える（報酬対象のときだけ）
        if (lastReason === "already_issued") setCouponUi({ status: "already" });
        else if (failed && rewardRows.length > 0) setCouponUi({ status: "error" });
        else setCouponUi({ status: "idle" });
        return;
      }

      try {
        sessionStorage.setItem(
          COUPON_STORAGE_KEY,
          JSON.stringify(issuedCoupons[issuedCoupons.length - 1]),
        );
      } catch {
        // noop
      }

      try {
        sessionStorage.setItem(COUPON_STORAGE_KEY_ARRAY, JSON.stringify(issuedCoupons));
      } catch {
        // noop
      }

      setCouponUi({ status: "issued", coupon: issuedCoupons[0] });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, difficulty]);

  /* =========================
     Game loop
  ========================= */
  useEffect(() => {
    let raf = 0;

    const loop = (ts: number) => {
      raf = requestAnimationFrame(loop);

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;

      const dtRaw = (ts - (lastTsRef.current || ts)) / 1000;
      const dt = Math.min(0.033, Math.max(0.001, dtRaw));
      lastTsRef.current = ts;

      const pNow = phaseRef.current;

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "#0b0f19";
      ctx.fillRect(0, 0, w, h);

      ctx.globalAlpha = 0.1;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.strokeRect(10, 10, w - 20, h - 20);
      ctx.globalAlpha = 1;

      // ✅ フィーバー中の背景演出（グラデはサイズごとにキャッシュ）
      if (feverTRef.current > 0) {
        const key = `${w}x${h}`;
        if (!feverGradRef.current || feverGradRef.current.key !== key) {
          const g = ctx.createLinearGradient(0, 0, 0, h);
          g.addColorStop(0, "rgba(255,80,120,0.20)");
          g.addColorStop(1, "rgba(255,170,0,0.10)");
          feverGradRef.current = { key, grad: g };
        }
        ctx.fillStyle = feverGradRef.current.grad;
        ctx.fillRect(0, 0, w, h);
      }

      // ✅ time (rules.timeSec 連動)
      if (pNow === "playing") {
        timeRef.current -= dt;
        if (feverTRef.current > 0) {
          feverTRef.current -= dt;
          if (feverTRef.current <= 0) {
            feverTRef.current = 0;
            setFeverOn(false);
          }
        }
        if (timeRef.current <= 0) {
          timeRef.current = 0;
          setTimeLeft(0);
          setPhase("timeup");
        } else {
          const show = Math.ceil(timeRef.current);
          if (show !== timeLeft) setTimeLeft(show);
        }
      }

      // targets movement
      if (pNow === "playing") {
        const top = clamp(h * 0.12, 86, 170);
        const bottom = Math.floor(h * 0.48);
        const left = clamp(w * 0.05, 16, 34);
        const right = w - left;

        for (const t of targetsRef.current) {
          if (t.hp <= 0) continue;

          t.steerT -= dt;
          if (t.steerT <= 0) {
            t.steerT = rand(0.35, 1.05);

            const spBase = rand(params.motionSpd[0], params.motionSpd[1]);
            const pxPerSec =
              clamp(spBase * 240, 140, 380) *
              (difficulty === "hard"
                ? 1.25
                : difficulty === "normal"
                  ? 1.12
                  : 1.0);

            const a = rand(0, Math.PI * 2);
            const bias =
              t.motion === "circle"
                ? 1.05
                : t.motion === "zigzag"
                  ? 1.12
                  : t.motion === "drift"
                    ? 1.18
                    : 1.0;

            const nx = Math.cos(a) * pxPerSec * bias;
            const ny = Math.sin(a) * pxPerSec * 0.75 * bias;

            t.vx = t.vx * 0.55 + nx * 0.45;
            t.vy = t.vy * 0.55 + ny * 0.45;
          }

          t.x += t.vx * dt;
          t.y += t.vy * dt;

          if (t.x - t.r < left) {
            t.x = left + t.r;
            t.vx = Math.abs(t.vx) * 0.92;
          }
          if (t.x + t.r > right) {
            t.x = right - t.r;
            t.vx = -Math.abs(t.vx) * 0.92;
          }
          if (t.y - t.r < top) {
            t.y = top + t.r;
            t.vy = Math.abs(t.vy) * 0.92;
          }
          if (t.y + t.r > bottom) {
            t.y = bottom - t.r;
            t.vy = -Math.abs(t.vy) * 0.92;
          }
        }

        const list = targetsRef.current;
        for (let i = 0; i < list.length; i++) {
          const a = list[i];
          if (a.hp <= 0) continue;
          for (let j = i + 1; j < list.length; j++) {
            const b2 = list[j];
            if (b2.hp <= 0) continue;

            const rr = (a.r + b2.r) * 1.04;
            const dx = a.x - b2.x;
            const dy = a.y - b2.y;
            const d2 = dx * dx + dy * dy;

            if (d2 > 0 && d2 < rr * rr) {
              const d = Math.sqrt(d2);
              const push = (rr - d) * 0.52;
              const nx = dx / d;
              const ny = dy / d;

              a.x += nx * push;
              a.y += ny * push;
              b2.x -= nx * push;
              b2.y -= ny * push;

              a.vx += nx * push * 8;
              a.vy += ny * push * 8;
              b2.vx -= nx * push * 8;
              b2.vy -= ny * push * 8;
            }
          }
        }
      }

      // obstacles movement
      if (pNow === "playing") {
        obTRef.current += dt;
        const oyMin = Math.floor(h * 0.52);
        const oyMax = h - 150;
        for (const o of obstaclesRef.current) {
          o.x += o.vx * dt;
          if (o.x - o.w / 2 < 18) {
            o.x = 18 + o.w / 2;
            o.vx *= -1;
          }
          if (o.x + o.w / 2 > w - 18) {
            o.x = w - 18 - o.w / 2;
            o.vx *= -1;
          }
          if (o.amp && o.baseY != null) {
            o.y = clamp(
              o.baseY + Math.sin(obTRef.current * (o.spd ?? 1) + (o.phase ?? 0)) * o.amp,
              oyMin,
              oyMax,
            );
          }
        }
      }

      // paddle
      const p = paddleRef.current;
      if (
        isControlLocked(pNow) ||
        pNow === "quiz_prompt" ||
        pNow === "quiz_result" ||
        pNow === "gameover" ||
        pNow === "timeup"
      ) {
        pointerRef.current.active = false;
        keysRef.current.left = false;
        keysRef.current.right = false;
        p.x = w / 2;
      } else if (pNow === "playing" || pNow === "quiz_play") {
        if (pointerRef.current.active) {
          p.x = pointerRef.current.x;
        } else {
          const speed = 860;
          let vx = 0;
          if (keysRef.current.left) vx -= speed;
          if (keysRef.current.right) vx += speed;
          p.x += vx * dt;
        }
        p.x = clamp(p.x, p.w / 2 + 14, w - p.w / 2 - 14);
      }

      // ball
      const b = ballRef.current;
      if (!b.released) {
        b.x = p.x;
        b.y = p.y - p.h / 2 - b.r - 8;
        b.vx = 0;
        b.vy = 0;
      }

      if ((pNow === "playing" || pNow === "quiz_play") && b.released) {
        const minSp = 380;
        const maxSp = 700;

        const speed = Math.hypot(b.vx, b.vy);
        const stepDist = clamp(b.r * 0.45, 3, 9);
        const steps = clamp(Math.ceil((speed * dt) / stepDist), 1, 10);
        const stepDt = dt / steps;

        for (let si = 0; si < steps; si++) {
          b.x += b.vx * stepDt;
          b.y += b.vy * stepDt;

          if (b.x - b.r < 14) {
            b.x = 14 + b.r;
            b.vx = Math.abs(b.vx);
          }
          if (b.x + b.r > w - 14) {
            b.x = w - 14 - b.r;
            b.vx = -Math.abs(b.vx);
          }
          if (b.y - b.r < 14) {
            b.y = 14 + b.r;
            b.vy = Math.abs(b.vy);
          }

          // paddle collision
          const px1 = p.x - p.w / 2;
          const px2 = p.x + p.w / 2;
          const py1 = p.y - p.h / 2;
          const py2 = p.y + p.h / 2;

          if (circleRectHit(b.x, b.y, b.r, px1, py1, px2, py2) && b.vy > 0) {
            b.y = py1 - b.r - 1;

            const hit = (b.x - p.x) / (p.w / 2);
            b.vy = -Math.abs(b.vy);
            b.vx += hit * 320;

            const sp = Math.hypot(b.vx, b.vy);
            const targetSp = clamp(sp, minSp, maxSp);
            const k = targetSp / (sp || 1);
            b.vx *= k;
            b.vy *= k;
          }

          // obstacles collision
          if (pNow === "playing") {
            for (const o of obstaclesRef.current) {
              const ox1 = o.x - o.w / 2;
              const ox2 = o.x + o.w / 2;
              const oy1 = o.y - o.h / 2;
              const oy2 = o.y + o.h / 2;

              if (circleRectHit(b.x, b.y, b.r, ox1, oy1, ox2, oy2)) {
                resolveCircleRectBounce(b, ox1, oy1, ox2, oy2);
              }
            }
          }

          // quiz arena collision
          if (pNow === "quiz_play") {
            const barW = clamp(Math.min(w, h) * 0.6, 220, 440);
            const barH = 16;
            const barX = w / 2;
            const barY = h * 0.52;

            const hx1 = barX - barW / 2;
            const hx2 = barX + barW / 2;
            const hy1 = barY - barH / 2;
            const hy2 = barY + barH / 2;

            const vW = 16;
            const vx1 = barX - vW / 2;
            const vx2 = barX + vW / 2;

            const vy2 = hy1;
            const vy1 = 14;

            let hit = false;

            if (circleRectHit(b.x, b.y, b.r, hx1, hy1, hx2, hy2)) {
              resolveCircleRectBounce(b, hx1, hy1, hx2, hy2);
              hit = true;
            }
            if (circleRectHit(b.x, b.y, b.r, vx1, vy1, vx2, vy2)) {
              resolveCircleRectBounce(b, vx1, vy1, vx2, vy2);
              hit = true;
            }

            if (hit) {
              const sp = Math.hypot(b.vx, b.vy);
              const targetSp = clamp(sp, minSp, maxSp);
              const k = targetSp / (sp || 1);
              b.vx *= k;
              b.vy *= k;
            }
          }

          // target hits / scoring
          if (pNow === "playing") {
            for (const t of targetsRef.current) {
              if (t.hp <= 0) continue;

              const rr = b.r + t.r;
              if (dist2(b.x, b.y, t.x, t.y) <= rr * rr) {
                b.vy *= -1;
                t.hp -= 1;
                seHit();

                if (t.hp <= 0) {
                  spawnBurst(t.x, t.y, t.color, t.isQuiz ? 14 : 9);
                  if (!t.isQuiz) {
                    // ✅ コンボ＆フィーバー
                    comboRef.current += 1;
                    setComboUi(comboRef.current);
                    seCombo(comboRef.current);

                    const fever = feverTRef.current > 0;
                    const comboBonus = 1 + Math.min(comboRef.current - 1, 10) * 0.1;
                    const add = Math.round(
                      rules.hitBaseScore * multiplierRef.current * (fever ? FEVER_MULT : 1) * comboBonus,
                    );
                    scoreRef.current += add;
                    setScore(scoreRef.current);

                    if (!fever && comboRef.current >= FEVER_AT) {
                      feverTRef.current = FEVER_SEC;
                      setFeverOn(true);
                      seFever();
                    }
                  } else {
                    const q = getQuizById(t.quizId);
                    setActiveQuiz(q);
                    b.released = false;
                    setPhase("quiz_prompt");
                  }
                }
                b.y += b.vy * 0.01;
                break;
              }
            }

            const remain = targetsRef.current.filter((x) => x.hp > 0).length;
            if (remain === 0) {
              // ✅ rules.ts のボーナス
              scoreRef.current += rules.clearBonus;
              setScore(scoreRef.current);
              makeTargets(w, h);
            }
          }

          // ball lost
          if (b.y - b.r > h + 28) {
            if (pNow === "playing") {
              comboRef.current = 0;
              setComboUi(0);
              feverTRef.current = 0;
              setFeverOn(false);
              seGameover();
              setPhase("gameover");
            } else if (pNow === "quiz_play") {
              b.released = false;
              runCountdown("quiz_play", true);
            }
            break;
          }
        }
      }

      // draw obstacles
      if (pNow === "playing") {
        for (const o of obstaclesRef.current) {
          ctx.save();
          ctx.globalAlpha = 0.75;
          ctx.fillStyle = "rgba(255,255,255,0.18)";
          roundRect(ctx, o.x - o.w / 2, o.y - o.h / 2, o.w, o.h, 10);
          ctx.fill();
          ctx.restore();
        }
      }

      // draw targets
      if (pNow === "playing" || pNow === "idle" || pNow === "countdown" || pNow === "serve_auto") {
        for (const t of targetsRef.current) {
          if (t.hp <= 0) continue;
          drawCell(ctx, t.x, t.y, t.r, t.color);

          if (t.hp > 1) {
            ctx.save();
            ctx.strokeStyle = "rgba(255,255,255,0.9)";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(t.x, t.y, t.r - 3, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          if (t.isQuiz) {
            ctx.save();
            ctx.fillStyle = "rgba(255,255,255,0.9)";
            ctx.font = `900 ${Math.max(12, t.r)}px system-ui`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("?", t.x, t.y + 1);
            ctx.restore();
          }
        }
      }

      // draw quiz stage（○×＝タップで選択のみ）
      if (pNow === "quiz_play") {
        const rBig = clamp(Math.min(w, h) * 0.1 * 1.65, 78, 150);
        const yBig = h * 0.34;

        drawBigXTarget(ctx, w * 0.32, yBig, rBig);
        drawBigOTarget(ctx, w * 0.68, yBig, rBig);

        // ✅ スマホでも読める大きさに（devicePixelRatio を考慮）
        const dprNow = Math.max(1, w / (canvas.getBoundingClientRect().width || w));
        const labelFs = Math.max(17 * dprNow, Math.min(w, h) * 0.04);
        ctx.save();
        ctx.fillStyle = "rgba(255,255,255,0.95)";
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.font = `800 ${labelFs}px system-ui`;
        ctx.fillText("✕ ちがう", w * 0.32, yBig + rBig + 12);
        ctx.fillText("◯ 正しい", w * 0.68, yBig + rBig + 12);
        ctx.restore();

        // 問題文
        const q = activeQuizRef.current;
        if (q) {
          const txt = ensureQuizSuffix(q.statement);
          const fs = Math.max(16 * dprNow, Math.min(w, h) * 0.036);
          ctx.save();
          ctx.font = `900 ${fs}px system-ui`;
          const maxW = w * 0.86;
          const lines = wrapText(ctx, txt, maxW).slice(0, 3);
          const boxH = lines.length * (fs + 4) + 16;
          ctx.fillStyle = "rgba(10,14,24,0.78)";
          roundRect(ctx, w / 2 - maxW / 2 - 8, 12, maxW + 16, boxH, 12);
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          lines.forEach((ln, i) => ctx.fillText(ln, w / 2, 20 + i * (fs + 4)));
          ctx.restore();
        }

        // タップ案内
        ctx.save();
        ctx.fillStyle = "rgba(255,255,255,0.8)";
        ctx.font = `800 ${labelFs}px system-ui`;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillText("左＝ちがう／右＝正しい をタップ", w / 2, h - 18);
        ctx.restore();
      }

      // draw paddle（○×クイズ中は非表示）
      if (pNow !== "quiz_play") {
        ctx.save();
        ctx.globalAlpha = 0.88;
        ctx.fillStyle = "#e6e6e6";
        roundRect(ctx, p.x - p.w / 2, p.y - p.h / 2, p.w, p.h, 12);
        ctx.fill();
        ctx.restore();
      }

      // draw ball（○×クイズ中は非表示）
      if (pNow !== "quiz_play") {
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();

        ctx.beginPath();
        ctx.arc(b.x - b.r * 0.25, b.y - b.r * 0.25, b.r * 0.35, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(0,0,0,0.12)";
        ctx.fill();
      }

      // ✅ パーティクル（ヒット演出）
      if (particlesRef.current.length) {
        const ps = particlesRef.current;
        for (let i = ps.length - 1; i >= 0; i--) {
          const pt = ps[i];
          pt.life -= dt;
          if (pt.life <= 0) {
            ps.splice(i, 1);
            continue;
          }
          pt.x += pt.vx * dt;
          pt.y += pt.vy * dt;
          pt.vy += 420 * dt;
          const a = Math.max(0, pt.life / pt.max);
          ctx.globalAlpha = a;
          ctx.fillStyle = pt.color;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 3 * a + 1, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // countdown overlay
      if (pNow === "countdown" || pNow === "serve_auto" || pNow === "quiz_countdown") {
        ctx.save();
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.fillRect(0, 0, w, h);

        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `900 ${Math.max(52, Math.min(w, h) * 0.12)}px system-ui`;
        ctx.fillText(String(countdown), w / 2, h / 2 - 10);

        ctx.font = `800 ${Math.max(14, Math.min(w, h) * 0.028)}px system-ui`;
        ctx.fillStyle = "rgba(255,255,255,0.8)";
        const sub = pNow === "quiz_countdown" ? "クイズ開始…" : "スタート…";
        ctx.fillText(sub, w / 2, h / 2 + 44);
        ctx.restore();
      }

      // quiz result overlay
      if (pNow === "quiz_result" && quizResult) {
        ctx.save();
        ctx.fillStyle = "rgba(0,0,0,0.45)";
        ctx.fillRect(0, 0, w, h);

        ctx.fillStyle = "rgba(12,16,28,0.96)";
        roundRect(ctx, w * 0.18, h * 0.38, w * 0.64, h * 0.18, 18);
        ctx.fill();

        ctx.fillStyle = quizResult.correct ? "#7cffb2" : "#ff8fa3";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `900 ${Math.max(26, Math.min(w, h) * 0.055)}px system-ui`;
        ctx.fillText(quizResult.correct ? "正解！" : "不正解…", w / 2, h * 0.44);

        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.font = "800 16px system-ui";
        const s = quizResult.delta >= 0 ? `+${quizResult.delta}` : `${quizResult.delta}`;
        ctx.fillText(`${s} / x${multiplierRef.current.toFixed(1)}`, w / 2, h * 0.5);
        ctx.restore();
      }
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [difficulty, timeLeft, countdown, quizResult, params, rules, quizPoolSafe]);

  useEffect(() => {
    const t = window.setTimeout(() => resetGame(true), 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [difficulty, rules.timeSec]);

  const gameTitle = "がん細胞をたおして、乳がんについて学ぼう！";
  const lockEndButtons = couponUi.status === "issuing" || couponUi.status === "issued";

  const isGuest = isGuestRef.current;
  const savedGuest = (getSavedGuestName() ?? "").trim();
  const needGuestName = isGuest && (guestEditing || !savedGuest);

  // ✅ この難易度で表示する報酬（期限切れは非表示）
  const visibleRewards = rewardRows
    .filter((r) => !rewardHideIds.has(r.id) && rewardDifficultyMatches(r, difficulty))
    .slice()
    .sort((a, b) => Number(a.score_threshold) - Number(b.score_threshold));

  const isOver = phase === "gameover" || phase === "timeup";
  const nextReward = isOver ? pickNextReward(rewardRows, score, difficulty) : null;
  const timeLow = phase === "playing" && timeLeft <= 10;

  return (
    <div className="gamePage">
      <SiteHeader />

      <main className="gameMain">
        <div className="gameWrap" ref={wrapRef}>
          <div className={`canvasShell${phase === "idle" || isOver ? " is-flow" : ""}`}>
            <div className="hudBar">
              <div className="hudItem hudDiff" title="難易度">{difficulty.toUpperCase()}</div>
              <div
                className={`hudItem hudTime${timeLow ? " is-low" : ""}`}
                aria-label={`残り時間 ${timeLeft}秒`}
              >
                <span className="hudLabel">残り</span>
                {timeLeft}
                <span className="hudUnit">秒</span>
              </div>
              <div className="hudItem hudScore">
                <ScoreText score={score} />
              </div>
              <div className="hudItem hudMult" title="得点倍率（クイズ正解で上がる）">
                <span className="hudLabel">倍率</span>
                <MultiplierText multiplier={multiplierUi} />
              </div>
              {comboUi >= 2 && (
                <div className={`hudItem hudCombo${feverOn ? " is-fever" : ""}`}>
                  {feverOn ? "🔥FEVER ×2" : `${comboUi}コンボ`}
                </div>
              )}
              <button
                type="button"
                className="hudItem hudMute"
                onClick={toggleMute}
                aria-label={mutedUi ? "サウンドをONにする" : "サウンドをOFFにする"}
                title={mutedUi ? "サウンド：OFF" : "サウンド：ON"}
              >
                {mutedUi ? "🔇" : "🔊"}
              </button>
            </div>

            <canvas
              ref={canvasRef}
              className="gameCanvas"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            />

            {phase === "idle" && (
              <div className="overlay is-flow">
                <div className="overlayCard">
                  <div className="gStartGrid">
                    <div className="gStartLeft">
                      <div className="overlayTitle">{gameTitle}</div>

                      {/* ✅ 遊び方（ひと目で分かる3行） */}
                      <ul className="gQuickRules">
                        <li>
                          <span className="ico" aria-hidden="true">↔</span>
                          バーを左右に動かして、ボールを打ち返そう
                        </li>
                        <li>
                          <span className="ico" aria-hidden="true">●</span>
                          的に当てると得点。「?」の的は○×クイズ
                        </li>
                        <li>
                          <span className="ico" aria-hidden="true">⏱</span>
                          ボールを落とすか、{rules.timeSec}秒で終了
                        </li>
                      </ul>

                      {/* ① 名前 */}
                      <div className={`gStep${needGuestName ? " is-current" : " is-done"}`}>
                        <div className="gStepHead">
                          <span className="gStepNum">1</span>
                          <span className="gStepTitle">
                            {isGuest ? "名前を決める" : "プレイヤー"}
                          </span>
                          <span className="gStepNote">ランキングに表示されます</span>
                        </div>

                        {!isGuest ? (
                          <div className="gNameRow">
                            <div className="gNameValue">{displayNameRef.current}</div>
                            <span className="gStepOk">ログイン中</span>
                          </div>
                        ) : !guestEditing ? (
                          <div className="gNameRow">
                            <div className="gNameValue">{savedGuest || guestName || "ゲスト"}</div>
                            <button
                              type="button"
                              className="gSmallBtn"
                              onClick={() => {
                                setGuestEditing(true);
                                setGuestMsg(null);
                              }}
                            >
                              変更
                            </button>
                          </div>
                        ) : (
                          <>
                            <input
                              className="gameNameInput"
                              value={guestName}
                              onChange={(e) => {
                                setGuestName(e.target.value);
                                setGuestMsg(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" && !guestBusy) void confirmGuestName();
                              }}
                              placeholder="ニックネーム（1〜12文字）"
                              maxLength={24}
                              aria-label="ニックネーム"
                            />
                            <div className="gNameBtns">
                              <button
                                type="button"
                                className="gPrimaryBtn"
                                disabled={guestBusy}
                                onClick={() => void confirmGuestName()}
                              >
                                {guestBusy ? (
                                  <>
                                    <span className="btn-spinner" />
                                    確認中…
                                  </>
                                ) : (
                                  "この名前で決定"
                                )}
                              </button>
                              {savedGuest ? (
                                <button
                                  type="button"
                                  className="gSmallBtn"
                                  onClick={() => {
                                    setGuestName(savedGuest);
                                    setGuestEditing(false);
                                    setGuestMsg(null);
                                  }}
                                >
                                  キャンセル
                                </button>
                              ) : null}
                            </div>
                          </>
                        )}

                        {guestMsg ? (
                          <div
                            className={`gNameMsg${guestMsg.startsWith("OK") ? " ok" : " ng"}`}
                            role={guestMsg.startsWith("OK") ? "status" : "alert"}
                          >
                            {guestMsg}
                          </div>
                        ) : null}
                      </div>

                      {/* ② 難易度 */}
                      <div className="gStep">
                        <div className="gStepHead">
                          <span className="gStepNum">2</span>
                          <span className="gStepTitle">難易度を選ぶ</span>
                        </div>
                        <div className="gDiffRow" role="radiogroup" aria-label="難易度">
                          {(["easy", "normal", "hard"] as Difficulty[]).map((d) => (
                            <button
                              key={d}
                              type="button"
                              role="radio"
                              aria-checked={difficulty === d}
                              className={`diffBtn diff-${d}${difficulty === d ? " on" : ""}`}
                              onClick={() => setDifficulty(d)}
                            >
                              <span className="diffEn">{d.toUpperCase()}</span>
                              <span className="diffJa">{DIFF_LABEL_JA[d]}</span>
                            </button>
                          ))}
                        </div>
                        <div className="diffDesc">{DIFF_DESC[difficulty]}</div>
                      </div>

                      {/* ③ START */}
                      <button
                        type="button"
                        className="gStartBtn"
                        onClick={() => void startGameFlow()}
                        disabled={needGuestName}
                      >
                        ▶ START
                      </button>

                      {needGuestName ? (
                        <div className="overlayHint warn">先に ① の名前を決めてください</div>
                      ) : (
                        <div className="overlayHint">
                          操作：スマホは画面をスワイプ／パソコンは ← → キー
                        </div>
                      )}
                    </div>

                    <div className="gStartRight">
                      <GameRankingMini limit={8} difficulty="all" />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {phase === "quiz_prompt" && activeQuiz && (
              <div className="overlay">
                <div className="overlayCard gQuizCard">
                  <div className="overlayTitle">○×クイズ</div>
                  <div className="overlayText quizQuestion">{quizText}</div>
                  <div className="quizLegend">
                    <span className="quizLegendX">✕ ちがう（左をタップ）</span>
                    <span className="quizLegendO">◯ 正しい（右をタップ）</span>
                  </div>
                  <div className="gQuizRule">
                    正解：<b>+{Math.round(rules.quizCorrectBase * multiplierUi)}点</b>・倍率アップ／
                    不正解：<b>-{Math.abs(rules.quizWrongPenalty)}点</b>
                  </div>
                  <button type="button" className="gStartBtn" onClick={onQuizConfirm}>
                    答える
                  </button>
                </div>
              </div>
            )}

            {isOver && (
              <div className="overlay is-flow">
                <div className="overlayCard gResultCard">
                  <div className="gResultReason">
                    {phase === "gameover" ? "ボールを落としました" : "時間切れ！"}
                  </div>
                  <div className="overlayTitle">{phase === "gameover" ? "GAME OVER" : "TIME UP"}</div>

                  <div className="gResultScore">
                    <div className="gResultScoreLabel">
                      スコア（{difficulty.toUpperCase()}）
                    </div>
                    <div className="gResultScoreValue">{score.toLocaleString("ja-JP")}</div>
                  </div>

                  {couponUi.status === "issuing" && (
                    <div className="gResultNote" role="status">
                      <span className="btn-spinner" />
                      クーポンを発行しています…
                    </div>
                  )}

                  {couponUi.status === "already" && (
                    <div className="gResultNote">
                      この報酬は、この端末ですでに受け取り済みです。
                      <button type="button" className="gLinkBtn" onClick={() => nav("/game/coupons")}>
                        獲得クーポンを見る
                      </button>
                    </div>
                  )}

                  {couponUi.status === "error" && (
                    <div className="gResultNote ng" role="alert">
                      クーポンを発行できませんでした。お手数ですが、この画面のままお店のスタッフにお知らせください。
                    </div>
                  )}

                  {couponUi.status === "issued" ? (
                    <div className="gGotWrap">
                      <div className="gGotTitle">🎉 クーポン獲得！</div>
                      {couponUi.coupon.coupon_title?.trim() ? (
                        <div className="gGotName">{couponUi.coupon.coupon_title.trim()}</div>
                      ) : null}
                      {couponUi.coupon.display_mode === "code" && couponUi.coupon.coupon_code ? (
                        <div className="gGotCode">
                          <div className="gGotCodeLabel">割引クーポンコード</div>
                          <div className="gGotCodeValue">{couponUi.coupon.coupon_code}</div>
                          <button
                            type="button"
                            className="gSmallBtn"
                            onClick={() => void copyGotCode(couponUi.coupon.coupon_code ?? "")}
                          >
                            {codeCopied ? "コピーしました ✓" : "コードをコピー"}
                          </button>
                          <div className="gGotCodeHint">お会計のクーポン欄に入力すると割引が受けられます</div>
                        </div>
                      ) : (
                        <div className="gGotCodeHint">獲得クーポン一覧からQRコードを表示できます</div>
                      )}
                      <button type="button" className="gStartBtn" onClick={() => nav("/game/coupons")}>
                        獲得クーポン一覧を見る
                      </button>
                    </div>
                  ) : null}

                  {/* ✅ 次の報酬まであと何点か */}
                  {couponUi.status !== "issuing" && nextReward ? (
                    <div className="gNextReward">
                      次の報酬まで あと <b>{(Number(nextReward.score_threshold) - score).toLocaleString("ja-JP")}点</b>
                      <div className="gNextRewardName">
                        {nextReward.score_threshold}点で「{nextReward.coupon_title || "報酬"}」
                      </div>
                    </div>
                  ) : null}

                  {!lockEndButtons && (
                    <div className="gResultBtns">
                      <button type="button" className="gStartBtn" onClick={() => void startGameFlow()}>
                        もう一度あそぶ
                      </button>
                      <button type="button" className="gSmallBtn wide" onClick={() => resetGame(false)}>
                        最初の画面へ（難易度を変える）
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 下セクション */}
          <div className="gBelow">
            <div className="gSectionCard">
              <div className="gSectionHead">
                <div className="gSectionTitle">スコア達成で報酬ゲット</div>
                <div className="gSectionSub">
                  {difficulty.toUpperCase()}（{DIFF_LABEL_JA[difficulty]}）でもらえる報酬・報酬ごとに1端末1回
                </div>
              </div>

              {rewardLoading ? (
                <Loading variant="compact" />
              ) : rewardErr ? (
                <LoadError onRetry={() => setRewardReloadKey((k) => k + 1)} />
              ) : visibleRewards.length === 0 ? (
                <div className="gSectionInfo">この難易度で配布中の報酬は、今はありません。</div>
              ) : (
                <ul className="gRewardList">
                  {visibleRewards.map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        className="gRewardItemBtn"
                        onClick={() => nav(`/game/reward/${r.id}`)}
                      >
                        <span className="gRewardPts">
                          <b>{Number(r.score_threshold).toLocaleString("ja-JP")}</b>点〜
                        </span>
                        <span className="gRewardBody">
                          <span className="gRewardTitle">{r.coupon_title || "（タイトル未設定）"}</span>
                          <span className="gRewardMeta">
                            <span className="gRewardDiff">{rewardDiffLabel(r.difficulty)}</span>
                            {rewardSoonIds.has(r.id) ? (
                              <span className="gRewardDiff gRewardOut">開始前</span>
                            ) : null}
                            {r.store_name ? <span className="gRewardStore">{r.store_name}</span> : null}
                          </span>
                        </span>
                        <span className="gRewardArrow" aria-hidden="true">›</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="gSectionCard">
              <div className="gSectionHead">
                <div className="gSectionTitle">遊び方</div>
                <div className="gSectionSub">1回 {rules.timeSec}秒</div>
              </div>

              <div className="gHowto">
                <div className="step">
                  <div className="n">1</div>
                  <div className="t">
                    <b>バーを動かす</b>
                    スマホは画面を左右にスワイプ、パソコンは ← → キー。ボールを下に落とすと終了です。
                  </div>
                </div>
                <div className="step">
                  <div className="n">2</div>
                  <div className="t">
                    <b>的（がん細胞）に当てる</b>
                    当てるたびに得点。白い輪つきのオレンジの的（NORMAL・HARD）は2回当てると壊れます。全部壊すとボーナス！
                  </div>
                </div>
                <div className="step">
                  <div className="n">3</div>
                  <div className="t">
                    <b>コンボでFEVER</b>
                    ボールを落とさず{FEVER_AT}個続けて壊すと{FEVER_SEC}秒間「FEVER」で得点が{FEVER_MULT}倍。
                  </div>
                </div>
                <div className="step">
                  <div className="n">4</div>
                  <div className="t">
                    <b>「?」の的は○×クイズ</b>
                    画面の左（✕ ちがう）か右（◯ 正しい）をタップして回答。正解すると倍率が上がり、その後の得点が増えます。
                  </div>
                </div>
                <div className="step">
                  <div className="n">5</div>
                  <div className="t">
                    <b>スコアで報酬ゲット</b>
                    条件の点数を超えると、終了画面でクーポンがもらえます。「獲得クーポン一覧」からいつでも確認できます。
                  </div>
                </div>
              </div>
            </div>

            <RankTop50 difficulty="all" />
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
