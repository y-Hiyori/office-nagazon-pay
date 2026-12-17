// src/pages/game/Game.tsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import SiteHeader from "../../components/SiteHeader";
import SiteFooter from "../../components/SiteFooter";
import "./Game.css";

import { supabase } from "../../lib/supabase";

import { getConfig } from "./configs";
import { RULES } from "./configs/rules";

import { clearCellCache, drawCell } from "./draw/drawCell";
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


/* =========================
   盤面の大きさ（CSS ピクセル）
   ※ 以前は端末の実ピクセルで計算していたため、高精細なスマホでは
     バー・ボール・的が 1/2〜1/3 の大きさになっていた。
========================= */
type BoardSize = { w: number; h: number; dpr: number };

// 速さの基準：盤面の高さ 620px のとき 1（パソコンでの従来の速さ）
const speedUnit = (h: number) => clamp(h / 620, 0.7, 1.25);

type Popup = { x: number; y: number; text: string; color: string; life: number; max: number };
type Particle = { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string };

const NORMAL_COLORS = ["#ff5c8a", "#ffb547", "#4d9fff", "#2fd4b4"];
const ARMOR_COLOR = "#ff7a3d";
const QUIZ_COLOR = "#a46bff";

function SoundIcon({ muted }: { muted: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5 6 9H3v6h3l5 4V5z" fill="currentColor" />
      {muted ? (
        <path d="m22 9-6 6M16 9l6 6" />
      ) : (
        <>
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M18.5 5.5a9 9 0 0 1 0 13" />
        </>
      )}
    </svg>
  );
}

export default function Game() {
  const nav = useNavigate();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);
  const sizeRef = useRef<BoardSize>({ w: 360, h: 520, dpr: 1 });

  const [difficulty, setDifficulty] = useState<Difficulty>("easy");
  const params = useMemo(() => getConfig(difficulty), [difficulty]);
  const rules = useMemo(() => RULES[difficulty], [difficulty]);

  const quizPoolSafe = useMemo(() => {
    const from = Math.max(0, Math.min(QUIZZES.length - 1, rules.quizIndexFrom));
    const to = Math.max(0, Math.min(QUIZZES.length - 1, rules.quizIndexTo));
    const a = Math.min(from, to);
    const b = Math.max(from, to);
    const sliced = QUIZZES.slice(a, b + 1);
    return sliced.length > 0 ? sliced : QUIZZES;
  }, [rules]);

  const [phase, setPhaseState] = useState<Phase>("idle");
  const phaseRef = useRef<Phase>("idle");
  const setPhase = (p: Phase) => {
    phaseRef.current = p;
    setPhaseState(p);
  };

  const [countdown, setCountdown] = useState(3);

  const [score, setScore] = useState(0);
  const scoreRef = useRef(0);

  const multiplierRef = useRef<number>(rules.startMultiplier);
  const [multiplierUi, setMultiplierUi] = useState<number>(rules.startMultiplier);

  const [timeLeft, setTimeLeft] = useState<number>(rules.timeSec);
  const timeRef = useRef<number>(rules.timeSec);
  const timeShownRef = useRef<number>(rules.timeSec);

  // コンボ＆フィーバー
  const comboRef = useRef(0);
  const [comboUi, setComboUi] = useState(0);
  const feverTRef = useRef(0);
  const [feverOn, setFeverOn] = useState(false);
  const FEVER_AT = 6; // このコンボ数でフィーバー突入
  const FEVER_SEC = 6; // フィーバー継続秒
  const FEVER_MULT = 2; // フィーバー中の得点倍率
  const obTRef = useRef(0);
  const clockRef = useRef(0); // 演出用の経過時間

  // 演出
  const particlesRef = useRef<Particle[]>([]);
  const popupsRef = useRef<Popup[]>([]);
  const trailRef = useRef<{ x: number; y: number }[]>([]);
  const shakeRef = useRef(0);
  const hintTRef = useRef(0); // 操作ヒントを出す残り秒

  const spawnBurst = (x: number, y: number, color: string, n = 10) => {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2);
      const sp = rand(60, 260);
      const max = rand(0.35, 0.75);
      particlesRef.current.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: max, max, color });
    }
    if (particlesRef.current.length > 240) particlesRef.current.splice(0, particlesRef.current.length - 240);
  };
  const spawnPopup = (x: number, y: number, text: string, color = "#ffffff") => {
    popupsRef.current.push({ x, y, text, color, life: 0.9, max: 0.9 });
    if (popupsRef.current.length > 24) popupsRef.current.shift();
  };

  // サウンド ON/OFF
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

  useEffect(() => {
    multiplierRef.current = rules.startMultiplier;
    setMultiplierUi(rules.startMultiplier);
    timeRef.current = rules.timeSec;
    timeShownRef.current = rules.timeSec;
    setTimeLeft(rules.timeSec);
  }, [rules]);

  const [activeQuiz, setActiveQuiz] = useState<TFQuiz | null>(null);
  const activeQuizRef = useRef<TFQuiz | null>(null);
  useEffect(() => {
    activeQuizRef.current = activeQuiz;
  }, [activeQuiz]);

  const [quizResult, setQuizResult] = useState<null | { correct: boolean; delta: number; answer: "O" | "X" }>(null);
  const quizTimerRef = useRef<number | null>(null);

  const paddleRef = useRef({ x: 0, y: 0, w: 120, h: 14 });
  const ballRef = useRef({ x: 0, y: 0, r: 9, vx: 0, vy: 0, released: false });

  const targetsRef = useRef<Target[]>([]);
  const obstaclesRef = useRef<Obstacle[]>([]);

  const keysRef = useRef({ left: false, right: false });
  // タッチ：指を置いた位置からの「移動量」でバーを動かす（指でバーが隠れない）
  // マウス：カーソルの位置にバーがついてくる
  const pointerRef = useRef<{ active: boolean; id: number; startX: number; paddleX: number; mouseX: number | null }>({
    active: false,
    id: -1,
    startX: 0,
    paddleX: 0,
    mouseX: null,
  });

  const lastTsRef = useRef(0);
  const bgRef = useRef<{ key: string; canvas: HTMLCanvasElement } | null>(null);

  const scoreSentRef = useRef(false);
  const couponTriedRef = useRef(false);
  const [couponUi, setCouponUi] = useState<CouponUiState>({ status: "idle" });

  const [rewardRows, setRewardRows] = useState<CouponRewardRow[]>([]);
  const [rewardHideIds, setRewardHideIds] = useState<Set<string>>(new Set());
  const [rewardSoonIds, setRewardSoonIds] = useState<Set<string>>(new Set());
  const [rewardLoading, setRewardLoading] = useState(true);
  const [rewardErr, setRewardErr] = useState<string | null>(null);
  const [rewardReloadKey, setRewardReloadKey] = useState(0);

  // 端末ID（クーポン・名前に使う）
  const deviceIdRef = useRef<string>("");
  useEffect(() => {
    deviceIdRef.current = getOrCreateDeviceId();
  }, []);

  // ログイン名（ログイン時）
  const displayNameRef = useRef("ゲスト");
  const userIdRef = useRef<string | null>(null);
  const isGuestRef = useRef(true);

  // ゲスト名UI
  const [guestName, setGuestName] = useState<string>(() => getSavedGuestName() ?? "");
  const [guestEditing, setGuestEditing] = useState<boolean>(() => !getSavedGuestName());
  const [guestMsg, setGuestMsg] = useState<string | null>(null);
  const [guestBusy, setGuestBusy] = useState(false);
  const [, forceRender] = useState(0);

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
      forceRender((n) => n + 1);
    });
  }, []);

  // rewards 読み込み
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

  // カウントダウン（重複起動しない）
  const countdownTokenRef = useRef(0);
  const countdownIntervalRef = useRef<number | null>(null);

  const stopCountdown = () => {
    countdownTokenRef.current++;
    if (countdownIntervalRef.current !== null) {
      window.clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopCountdown();
      if (quizTimerRef.current !== null) window.clearTimeout(quizTimerRef.current);
    };
  }, []);

  const isControlLocked = (p: Phase) => p === "countdown" || p === "serve_auto" || p === "quiz_countdown";

  /* =========================
     ゲスト名確定（予約）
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
     的・障害物
  ========================= */
  const playArea = (w: number, h: number) => ({
    left: clamp(w * 0.04, 12, 28),
    right: w - clamp(w * 0.04, 12, 28),
    top: clamp(h * 0.06, 24, 48),
    bottom: Math.floor(h * (w < 520 ? 0.5 : 0.48)),
  });

  const makeTargets = (w: number, h: number) => {
    const area = playArea(w, h);
    const baseR = clamp(Math.min(w, h) * (w < 520 ? 0.058 : 0.06), params.baseR.min * 0.8, params.baseR.max);
    const U = speedUnit(h);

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
      // 一部の的は2回当てないと壊れない（EASY以外）
      const armored = !isQuiz && difficulty !== "easy" && idx % 6 === 3;
      const quiz = isQuiz ? quizPoolSafe[idx % quizPoolSafe.length] : null;

      let placed: Target | null = null;

      for (let attempt = 0; attempt < 60 && !placed; attempt++) {
        const fallback = attempt === 59;
        const r = fallback ? baseR * 0.94 : baseR * rand(0.88, 1.06) * (armored ? 1.14 : 1);
        const x = rand(area.left + r, area.right - r);
        const y = rand(area.top + r, area.bottom - r);

        const spBase = rand(params.motionSpd[0], params.motionSpd[1]);
        const pxPerSec =
          clamp(spBase * 220, 120, 340) * U * (difficulty === "hard" ? 1.15 : difficulty === "normal" ? 1.05 : 0.95);
        const ang = rand(0, Math.PI * 2);

        const t: Target = {
          id: `t_${idx}_${Math.random().toString(16).slice(2)}`,
          x,
          y,
          r,
          baseX: x,
          baseY: y,
          color: isQuiz ? QUIZ_COLOR : armored && !fallback ? ARMOR_COLOR : NORMAL_COLORS[idx % NORMAL_COLORS.length],
          hp: armored && !fallback ? 2 : 1,
          isQuiz,
          quizId: isQuiz && quiz ? quiz.id : undefined,
          seed: Math.floor(rand(0, 9999)),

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

        if (fallback || canPlace(t)) placed = t;
      }

      if (placed) list.push(placed);
    }

    targetsRef.current = list;
  };

  const makeObstacles = (w: number, h: number) => {
    const U = speedUnit(h);
    const list: Obstacle[] = [];
    for (let i = 0; i < params.obstacleCount; i++) {
      const ww = clamp(w * rand(0.2, 0.3), 90, 260);
      const hh = 12;
      const baseY = clamp(h * (0.6 + i * 0.1), h * 0.55, h * 0.72);
      const vx = rand(150, 260) * U * (Math.random() < 0.5 ? -1 : 1);
      const sway = i % 2 === 1;
      const amp = sway ? clamp(h * 0.035, 10, 30) : 0;

      list.push({
        id: `o_${i}_${Math.random().toString(16).slice(2)}`,
        x: rand(ww / 2 + 14, w - ww / 2 - 14),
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
     リセット
  ========================= */
  const resetGame = (keepPhaseIdle = false) => {
    const { w, h } = sizeRef.current;

    stopCountdown();
    if (quizTimerRef.current !== null) {
      window.clearTimeout(quizTimerRef.current);
      quizTimerRef.current = null;
    }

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
    popupsRef.current = [];
    trailRef.current = [];
    shakeRef.current = 0;

    multiplierRef.current = rules.startMultiplier;
    setMultiplierUi(rules.startMultiplier);

    timeRef.current = rules.timeSec;
    timeShownRef.current = rules.timeSec;
    setTimeLeft(rules.timeSec);

    setActiveQuiz(null);
    setQuizResult(null);

    pointerRef.current.active = false;
    keysRef.current.left = false;
    keysRef.current.right = false;

    const pw = clamp(w * 0.26, 92, 168);
    paddleRef.current = { x: w / 2, y: h - clamp(h * 0.09, 40, 60), w: pw, h: 14 };

    ballRef.current = {
      x: w / 2,
      y: paddleRef.current.y - 24,
      r: clamp(w * 0.022, 8, 11),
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
     サイズ（CSS ピクセルで計算し、描画だけ高解像度にする）
     iOS：スクロールでアドレスバーが出入りしても高さは計算し直さない
  ========================= */
  const baseHRef = useRef<number | null>(null);
  const lastWRef = useRef(0);
  const lastDprRef = useRef(1);

  useEffect(() => {
    const apply = (force = false) => {
      const canvas = canvasRef.current;
      const board = boardRef.current;
      if (!canvas || !board) return;

      const cssW = Math.max(1, Math.floor(board.getBoundingClientRect().width));
      const dpr = clamp(window.devicePixelRatio || 1, 1, 2.5);

      const widthChanged = Math.abs(cssW - lastWRef.current) > 1;
      const dprChanged = dpr !== lastDprRef.current;
      if (!force && baseHRef.current != null && !widthChanged && !dprChanged) return;

      const narrow = cssW <= 700;
      const vh = window.innerHeight;
      // スマホ：ヘッダー＋HUD を除いた高さにおさめる／パソコン：見やすい縦横比
      const cssH = Math.round(
        narrow ? clamp(vh - 150, 400, Math.max(400, cssW * 1.6)) : clamp(Math.min(vh * 0.7, cssW * 0.78), 460, 640),
      );

      baseHRef.current = cssH;
      lastWRef.current = cssW;
      lastDprRef.current = dpr;
      sizeRef.current = { w: cssW, h: cssH, dpr };
      bgRef.current = null;
      clearCellCache();

      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);

      // プレイ中にサイズが変わったら最初の画面に戻す（盤面がずれるため）
      const p = phaseRef.current;
      resetGame(p === "idle" || p === "gameover" || p === "timeup");
      if (p === "gameover" || p === "timeup") setPhase(p);
    };

    apply(true);

    const onResize = () => apply(false);
    const onOrientation = () => {
      baseHRef.current = null;
      window.setTimeout(() => apply(true), 250);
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
     クイズ
  ========================= */
  const resolveQuiz = (ans: QuizChoice) => {
    if (phaseRef.current !== "quiz_prompt") return;
    const q = activeQuizRef.current;
    if (!q) return;

    const correct = ans === q.correct;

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

    setQuizResult({ correct, delta, answer: ans });
    setPhase("quiz_result");

    quizTimerRef.current = window.setTimeout(() => {
      quizTimerRef.current = null;
      setQuizResult(null);
      setActiveQuiz(null);
      runCountdown("playing", true);
    }, 1500);
  };

  /* =========================
     キーボード
  ========================= */
  const resolveQuizRef = useRef(resolveQuiz);
  useEffect(() => {
    resolveQuizRef.current = resolveQuiz;
  });

  useEffect(() => {
    const isTyping = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
    };
    const onDown = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      const p = phaseRef.current;
      const k = e.key;

      if (p === "quiz_prompt") {
        if (k === "ArrowLeft" || k === "x" || k === "X") {
          e.preventDefault();
          resolveQuizRef.current("X");
        } else if (k === "ArrowRight" || k === "o" || k === "O") {
          e.preventDefault();
          resolveQuizRef.current("O");
        }
        return;
      }

      const playingish = p !== "idle" && p !== "gameover" && p !== "timeup";
      if (playingish && ["ArrowLeft", "ArrowRight", " "].includes(k)) e.preventDefault();
      if (k === "ArrowLeft" || k === "a" || k === "A") keysRef.current.left = true;
      if (k === "ArrowRight" || k === "d" || k === "D") keysRef.current.right = true;
    };

    const onUp = (e: KeyboardEvent) => {
      const k = e.key;
      if (k === "ArrowLeft" || k === "a" || k === "A") keysRef.current.left = false;
      if (k === "ArrowRight" || k === "d" || k === "D") keysRef.current.right = false;
    };

    window.addEventListener("keydown", onDown, { passive: false });
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, []);

  /* =========================
     タッチ・マウス
  ========================= */
  const toBoardX = (clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return clientX;
    const rect = canvas.getBoundingClientRect();
    return ((clientX - rect.left) / (rect.width || 1)) * sizeRef.current.w;
  };

  const canSteer = () => {
    const p = phaseRef.current;
    return p === "playing";
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") {
      pointerRef.current.mouseX = toBoardX(e.clientX);
      return;
    }
    if (!canSteer() && !isControlLocked(phaseRef.current)) return;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    pointerRef.current.active = true;
    pointerRef.current.id = e.pointerId;
    pointerRef.current.startX = toBoardX(e.clientX);
    pointerRef.current.paddleX = paddleRef.current.x;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") {
      pointerRef.current.mouseX = toBoardX(e.clientX);
      return;
    }
    const pr = pointerRef.current;
    if (!pr.active || pr.id !== e.pointerId) return;
    // 指の移動量 × 1.25（少ない動きでバーを端まで動かせる）
    const x = toBoardX(e.clientX);
    const target = pr.paddleX + (x - pr.startX) * 1.25;
    const { w } = sizeRef.current;
    const half = paddleRef.current.w / 2 + 10;
    const clamped = clamp(target, half, w - half);
    // 端に当たったら基準点を更新（戻すときにすぐ反応するように）
    if (clamped !== target) {
      pr.startX = x;
      pr.paddleX = clamped;
    }
    pr.mouseX = null;
    pointerTargetRef.current = clamped;
  };
  const pointerTargetRef = useRef<number | null>(null);

  const onPointerUp = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") return;
    if (pointerRef.current.id !== e.pointerId) return;
    pointerRef.current.active = false;
  };

  const onPointerLeave = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") pointerRef.current.mouseX = null;
  };

  /* =========================
     カウントダウン
  ========================= */
  const runCountdown = (nextPhase: Phase, serveAfter: boolean) => {
    stopCountdown();
    const token = ++countdownTokenRef.current;
    let c = 3;

    setCountdown(3);
    setPhase(serveAfter ? "serve_auto" : "countdown");

    countdownIntervalRef.current = window.setInterval(() => {
      if (token !== countdownTokenRef.current) return;
      seCount();
      c -= 1;
      if (c <= 0) {
        stopCountdown();
        setCountdown(0);
        if (serveAfter) doAutoServe(nextPhase);
        else setPhase(nextPhase);
        return;
      }
      setCountdown(c);
    }, 600);
  };

  const doAutoServe = (next: Phase) => {
    const { w, h } = sizeRef.current;

    keysRef.current.left = false;
    keysRef.current.right = false;

    const p = paddleRef.current;
    const b = ballRef.current;

    // バーの位置はそのまま（指を置いたまま続けられる）。ボールはバーの上から打ち出す
    p.x = clamp(p.x, p.w / 2 + 10, w - p.w / 2 - 10);
    b.x = p.x;
    b.y = p.y - p.h / 2 - b.r - 6;
    const sp = 460 * speedUnit(h);
    const ang = rand(-0.22, 0.22);
    b.vx = Math.sin(ang) * sp;
    b.vy = -Math.cos(ang) * sp;
    b.released = true;
    trailRef.current = [];

    setPhase(next);
  };

  const scrollToStage = () => {
    window.requestAnimationFrame(() => {
      stageRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  };

  const startGameFlow = async () => {
    if (isGuestRef.current) {
      const ok = await confirmGuestName();
      if (!ok) return;
    }

    resetGame(true);
    unlockAudio();
    seStart();
    hintTRef.current = 3.2;
    scrollToStage();
    runCountdown("playing", true);
  };

  const quizText = useMemo(() => {
    if (!activeQuiz) return "";
    return ensureQuizSuffix(activeQuiz.statement);
  }, [activeQuiz]);

  /* =========================
     GAME OVER / TIME UP（スコア送信・クーポン発行は従来どおり）
  ========================= */
  useEffect(() => {
    if (phase !== "gameover" && phase !== "timeup") return;

    const nameNow = isGuestRef.current ? getSavedGuestName() ?? displayNameRef.current : displayNameRef.current;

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
        if (lastReason === "already_issued") setCouponUi({ status: "already" });
        else if (failed && rewardRows.length > 0) setCouponUi({ status: "error" });
        else setCouponUi({ status: "idle" });
        return;
      }

      try {
        sessionStorage.setItem(COUPON_STORAGE_KEY, JSON.stringify(issuedCoupons[issuedCoupons.length - 1]));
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
     ゲームループ
  ========================= */
  useEffect(() => {
    let raf = 0;

    const getBg = (w: number, h: number, dpr: number) => {
      const key = `${w}x${h}@${dpr}`;
      if (bgRef.current?.key === key) return bgRef.current.canvas;
      const c = document.createElement("canvas");
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      const g = c.getContext("2d");
      if (g) {
        g.scale(dpr, dpr);
        const lin = g.createLinearGradient(0, 0, 0, h);
        lin.addColorStop(0, "#14122b");
        lin.addColorStop(1, "#0a0c1a");
        g.fillStyle = lin;
        g.fillRect(0, 0, w, h);

        const glow = g.createRadialGradient(w * 0.5, h * 0.18, 0, w * 0.5, h * 0.18, Math.max(w, h) * 0.75);
        glow.addColorStop(0, "rgba(255,92,138,0.16)");
        glow.addColorStop(1, "rgba(255,92,138,0)");
        g.fillStyle = glow;
        g.fillRect(0, 0, w, h);

        // ドットの格子
        g.fillStyle = "rgba(255,255,255,0.06)";
        const step = 26;
        for (let y = step / 2; y < h; y += step) {
          for (let x = step / 2; x < w; x += step) {
            g.beginPath();
            g.arc(x, y, 1, 0, Math.PI * 2);
            g.fill();
          }
        }

        // 下のふち（ここに落とすと終了）
        const danger = g.createLinearGradient(0, h - 36, 0, h);
        danger.addColorStop(0, "rgba(255,77,109,0)");
        danger.addColorStop(1, "rgba(255,77,109,0.22)");
        g.fillStyle = danger;
        g.fillRect(0, h - 36, w, 36);
      }
      bgRef.current = { key, canvas: c };
      return c;
    };

    const loop = (ts: number) => {
      raf = requestAnimationFrame(loop);

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const { w, h, dpr } = sizeRef.current;
      const U = speedUnit(h);

      const dtRaw = (ts - (lastTsRef.current || ts)) / 1000;
      const dt = Math.min(0.033, Math.max(0.001, dtRaw));
      lastTsRef.current = ts;
      clockRef.current += dt;

      const pNow = phaseRef.current;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.drawImage(getBg(w, h, dpr), 0, 0, w, h);

      // 画面のゆれ（ボールを落としたとき）
      if (shakeRef.current > 0) {
        shakeRef.current = Math.max(0, shakeRef.current - dt);
        const s = shakeRef.current * 18;
        ctx.translate(rand(-s, s), rand(-s, s));
      }

      // フィーバー中の背景
      if (feverTRef.current > 0) {
        const pulse = 0.12 + Math.sin(clockRef.current * 8) * 0.05;
        ctx.fillStyle = `rgba(255,120,60,${pulse})`;
        ctx.fillRect(0, 0, w, h);
      }

      // 時間
      if (pNow === "playing") {
        timeRef.current -= dt;
        if (hintTRef.current > 0) hintTRef.current -= dt;
        if (feverTRef.current > 0) {
          feverTRef.current -= dt;
          if (feverTRef.current <= 0) {
            feverTRef.current = 0;
            setFeverOn(false);
          }
        }
        if (timeRef.current <= 0) {
          timeRef.current = 0;
          timeShownRef.current = 0;
          setTimeLeft(0);
          seGameover();
          setPhase("timeup");
        } else {
          const show = Math.ceil(timeRef.current);
          if (show !== timeShownRef.current) {
            timeShownRef.current = show;
            setTimeLeft(show);
          }
        }
      }

      const area = playArea(w, h);

      // 的の移動
      if (pNow === "playing") {
        for (const t of targetsRef.current) {
          if (t.hp <= 0) continue;

          t.steerT -= dt;
          if (t.steerT <= 0) {
            t.steerT = rand(0.35, 1.05);

            const spBase = rand(params.motionSpd[0], params.motionSpd[1]);
            const pxPerSec =
              clamp(spBase * 240, 140, 380) * U * (difficulty === "hard" ? 1.25 : difficulty === "normal" ? 1.12 : 1.0);

            const a = rand(0, Math.PI * 2);
            const bias =
              t.motion === "circle" ? 1.05 : t.motion === "zigzag" ? 1.12 : t.motion === "drift" ? 1.18 : 1.0;

            const nx = Math.cos(a) * pxPerSec * bias;
            const ny = Math.sin(a) * pxPerSec * 0.75 * bias;

            t.vx = t.vx * 0.55 + nx * 0.45;
            t.vy = t.vy * 0.55 + ny * 0.45;
          }

          t.x += t.vx * dt;
          t.y += t.vy * dt;

          if (t.x - t.r < area.left) {
            t.x = area.left + t.r;
            t.vx = Math.abs(t.vx) * 0.92;
          }
          if (t.x + t.r > area.right) {
            t.x = area.right - t.r;
            t.vx = -Math.abs(t.vx) * 0.92;
          }
          if (t.y - t.r < area.top) {
            t.y = area.top + t.r;
            t.vy = Math.abs(t.vy) * 0.92;
          }
          if (t.y + t.r > area.bottom) {
            t.y = area.bottom - t.r;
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

      // 障害物の移動
      if (pNow === "playing") {
        obTRef.current += dt;
        for (const o of obstaclesRef.current) {
          o.x += o.vx * dt;
          if (o.x - o.w / 2 < 12) {
            o.x = 12 + o.w / 2;
            o.vx *= -1;
          }
          if (o.x + o.w / 2 > w - 12) {
            o.x = w - 12 - o.w / 2;
            o.vx *= -1;
          }
          if (o.amp && o.baseY != null) {
            o.y = clamp(o.baseY + Math.sin(obTRef.current * (o.spd ?? 1) + (o.phase ?? 0)) * o.amp, h * 0.52, h * 0.76);
          }
        }
      }

      // バー（カウントダウン中も動かせる）
      const p = paddleRef.current;
      const half = p.w / 2 + 10;
      if (pNow === "playing" || isControlLocked(pNow)) {
        const pr = pointerRef.current;
        let goal: number | null = null;
        if (pr.active && pointerTargetRef.current != null) goal = pointerTargetRef.current;
        else if (pr.mouseX != null) goal = pr.mouseX;

        if (goal != null) {
          // 少しだけなめらかに追従（ガタつき防止・遅れはほぼなし）
          p.x += (goal - p.x) * Math.min(1, dt * 30);
        } else {
          const speed = 820 * U;
          let vx = 0;
          if (keysRef.current.left) vx -= speed;
          if (keysRef.current.right) vx += speed;
          p.x += vx * dt;
        }
        p.x = clamp(p.x, half, w - half);
      } else if (pNow === "idle") {
        p.x = w / 2;
        pointerTargetRef.current = null;
      }
      if (!pointerRef.current.active) pointerTargetRef.current = null;

      // ボール
      const b = ballRef.current;
      if (!b.released || isControlLocked(pNow)) {
        b.x = p.x;
        b.y = p.y - p.h / 2 - b.r - 6;
      }

      if (pNow === "playing" && b.released) {
        const minSp = 380 * U;
        const maxSp = 700 * U;

        const speed = Math.hypot(b.vx, b.vy);
        const stepDist = clamp(b.r * 0.45, 3, 9);
        const steps = clamp(Math.ceil((speed * dt) / stepDist), 1, 12);
        const stepDt = dt / steps;

        for (let si = 0; si < steps; si++) {
          b.x += b.vx * stepDt;
          b.y += b.vy * stepDt;

          if (b.x - b.r < 6) {
            b.x = 6 + b.r;
            b.vx = Math.abs(b.vx);
          }
          if (b.x + b.r > w - 6) {
            b.x = w - 6 - b.r;
            b.vx = -Math.abs(b.vx);
          }
          if (b.y - b.r < 6) {
            b.y = 6 + b.r;
            b.vy = Math.abs(b.vy);
          }

          // バーとの当たり（少し広めに判定して打ち返しやすく）
          const grace = 4;
          const px1 = p.x - p.w / 2 - grace;
          const px2 = p.x + p.w / 2 + grace;
          const py1 = p.y - p.h / 2;
          const py2 = p.y + p.h / 2;

          if (b.vy > 0 && circleRectHit(b.x, b.y, b.r, px1, py1, px2, py2)) {
            b.y = py1 - b.r - 1;

            // 当たった位置で角度が決まる（端ほど斜め）
            const hit = clamp((b.x - p.x) / (p.w / 2), -1, 1);
            const sp = clamp(Math.hypot(b.vx, b.vy), minSp, maxSp);
            const ang = hit * 1.05; // 最大 約60°
            b.vx = Math.sin(ang) * sp;
            b.vy = -Math.cos(ang) * sp;
            spawnBurst(b.x, py1, "#ffd1df", 4);
          }

          // 障害物
          for (const o of obstaclesRef.current) {
            const ox1 = o.x - o.w / 2;
            const ox2 = o.x + o.w / 2;
            const oy1 = o.y - o.h / 2;
            const oy2 = o.y + o.h / 2;

            if (circleRectHit(b.x, b.y, b.r, ox1, oy1, ox2, oy2)) {
              resolveCircleRectBounce(b, ox1, oy1, ox2, oy2);
            }
          }

          // 的に当たったとき
          for (const t of targetsRef.current) {
            if (t.hp <= 0) continue;

            const rr = b.r + t.r;
            if (dist2(b.x, b.y, t.x, t.y) <= rr * rr) {
              b.vy *= -1;
              t.hp -= 1;
              seHit();

              if (t.hp <= 0) {
                spawnBurst(t.x, t.y, t.color, t.isQuiz ? 16 : 12);
                if (!t.isQuiz) {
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
                  spawnPopup(t.x, t.y - t.r * 0.4, `+${add}`, fever ? "#ffc65c" : "#ffffff");

                  if (!fever && comboRef.current >= FEVER_AT) {
                    feverTRef.current = FEVER_SEC;
                    setFeverOn(true);
                    seFever();
                  }
                } else {
                  const q = getQuizById(t.quizId);
                  setActiveQuiz(q);
                  activeQuizRef.current = q;
                  b.released = false;
                  keysRef.current.left = false;
                  keysRef.current.right = false;
                  pointerRef.current.active = false;
                  setPhase("quiz_prompt");
                }
              } else {
                spawnBurst(b.x, b.y, "#ffffff", 5);
              }
              b.y += b.vy * 0.01;
              break;
            }
          }

          if (phaseRef.current !== "playing") break;

          const remain = targetsRef.current.filter((x) => x.hp > 0).length;
          if (remain === 0) {
            scoreRef.current += rules.clearBonus;
            setScore(scoreRef.current);
            spawnPopup(w / 2, h * 0.3, `ALL CLEAR +${rules.clearBonus}`, "#7cffb2");
            makeTargets(w, h);
          }

          // ボールを落とした
          if (b.y - b.r > h + 20) {
            comboRef.current = 0;
            setComboUi(0);
            feverTRef.current = 0;
            setFeverOn(false);
            shakeRef.current = 0.35;
            seGameover();
            setPhase("gameover");
            break;
          }
        }

        // 軌跡
        trailRef.current.push({ x: b.x, y: b.y });
        if (trailRef.current.length > 10) trailRef.current.shift();
      }

      /* ---------- 描画 ---------- */

      // 障害物
      if (pNow !== "idle") {
        for (const o of obstaclesRef.current) {
          ctx.save();
          ctx.fillStyle = "rgba(180,190,255,0.16)";
          ctx.strokeStyle = "rgba(200,210,255,0.45)";
          ctx.lineWidth = 1.5;
          roundRect(ctx, o.x - o.w / 2, o.y - o.h / 2, o.w, o.h, o.h / 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      // 的
      if (pNow !== "quiz_prompt" && pNow !== "quiz_result") {
        const tNow = clockRef.current;
        for (const t of targetsRef.current) {
          if (t.hp <= 0) continue;
          drawCell(ctx, t.x, t.y, t.r, t.color, t.seed, dpr);

          if (t.hp > 1) {
            // 2回当てる的：回る点線の輪
            ctx.save();
            ctx.strokeStyle = "rgba(255,255,255,0.9)";
            ctx.lineWidth = 2.5;
            ctx.setLineDash([6, 5]);
            ctx.lineDashOffset = -tNow * 20;
            ctx.beginPath();
            ctx.arc(t.x, t.y, t.r + 6, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          if (t.isQuiz) {
            ctx.save();
            const pulse = 1 + Math.sin(tNow * 5) * 0.06;
            ctx.strokeStyle = "rgba(214,186,255,0.8)";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(t.x, t.y, (t.r + 6) * pulse, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = "#ffffff";
            ctx.shadowColor = "rgba(0,0,0,0.45)";
            ctx.shadowBlur = 6;
            ctx.font = `900 ${Math.max(14, t.r * 1.05)}px system-ui, sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("?", t.x, t.y + 1);
            ctx.restore();
          }
        }
      }

      // ボールの軌跡
      if (pNow === "playing" && trailRef.current.length > 1) {
        const tr = trailRef.current;
        for (let i = 0; i < tr.length - 1; i++) {
          const k = (i + 1) / tr.length;
          ctx.globalAlpha = k * 0.35;
          ctx.fillStyle = feverTRef.current > 0 ? "#ffb547" : "#ff8fb1";
          ctx.beginPath();
          ctx.arc(tr[i].x, tr[i].y, b.r * k * 0.9, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // バー
      if (pNow !== "idle" && pNow !== "gameover" && pNow !== "timeup") {
        ctx.save();
        ctx.shadowColor = feverTRef.current > 0 ? "rgba(255,181,71,0.85)" : "rgba(255,92,138,0.75)";
        ctx.shadowBlur = 18;
        const pg = ctx.createLinearGradient(0, p.y - p.h / 2, 0, p.y + p.h / 2);
        pg.addColorStop(0, "#ffffff");
        pg.addColorStop(1, feverTRef.current > 0 ? "#ffd38a" : "#ffc2d4");
        ctx.fillStyle = pg;
        roundRect(ctx, p.x - p.w / 2, p.y - p.h / 2, p.w, p.h, p.h / 2);
        ctx.fill();
        ctx.restore();
      }

      // ボール
      if (pNow !== "idle" && pNow !== "quiz_prompt" && pNow !== "quiz_result") {
        ctx.save();
        ctx.shadowColor = "rgba(255,255,255,0.9)";
        ctx.shadowBlur = 14;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // パーティクル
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
          pt.vx *= 0.98;
          pt.vy += 380 * dt;
          const a = Math.max(0, pt.life / pt.max);
          ctx.globalAlpha = a;
          ctx.fillStyle = pt.color;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 3.2 * a + 0.8, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // 得点のポップアップ
      if (popupsRef.current.length) {
        const ps = popupsRef.current;
        ctx.save();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (let i = ps.length - 1; i >= 0; i--) {
          const pp = ps[i];
          pp.life -= dt;
          if (pp.life <= 0) {
            ps.splice(i, 1);
            continue;
          }
          const k = pp.life / pp.max;
          pp.y -= 42 * dt;
          ctx.globalAlpha = Math.min(1, k * 1.6);
          const fs = 15 + (1 - k) * 3;
          ctx.font = `900 ${fs}px system-ui, sans-serif`;
          ctx.lineWidth = 4;
          ctx.strokeStyle = "rgba(10,12,26,0.75)";
          ctx.strokeText(pp.text, pp.x, pp.y);
          ctx.fillStyle = pp.color;
          ctx.fillText(pp.text, pp.x, pp.y);
        }
        ctx.restore();
        ctx.globalAlpha = 1;
      }

      // 操作ヒント（スタート直後だけ）
      if ((pNow === "playing" || pNow === "serve_auto") && hintTRef.current > 0) {
        const a = Math.min(1, hintTRef.current);
        ctx.save();
        ctx.globalAlpha = a * 0.85;
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 13px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        const isTouch = window.matchMedia?.("(pointer: coarse)").matches;
        ctx.fillText(
          isTouch ? "◀  画面のどこでも 左右にスライド  ▶" : "◀  マウス または ← → キーで操作  ▶",
          w / 2,
          p.y + p.h / 2 + 10,
        );
        ctx.restore();
      }
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [difficulty, params, rules, quizPoolSafe]);

  const gameTitle = "がん細胞をたおして、乳がんについて学ぼう！";
  const lockEndButtons = couponUi.status === "issuing" || couponUi.status === "issued";

  const isGuest = isGuestRef.current;
  const savedGuest = (getSavedGuestName() ?? "").trim();
  const needGuestName = isGuest && (guestEditing || !savedGuest);

  // この難易度で表示する報酬（期限切れは非表示）
  const visibleRewards = rewardRows
    .filter((r) => !rewardHideIds.has(r.id) && rewardDifficultyMatches(r, difficulty))
    .slice()
    .sort((a, b) => Number(a.score_threshold) - Number(b.score_threshold));

  const isOver = phase === "gameover" || phase === "timeup";
  const isMenu = phase === "idle" || isOver;
  const nextReward = isOver ? pickNextReward(rewardRows, score, difficulty) : null;
  const timeLow = phase === "playing" && timeLeft <= 10;
  const timePct = clamp(timeLeft / (rules.timeSec || 60), 0, 1) * 100;
  const showCountdown = (phase === "countdown" || phase === "serve_auto" || phase === "quiz_countdown") && countdown > 0;

  return (
    <div className="gamePage">
      <SiteHeader />

      <main className="gameMain">
        <div className="gameWrap">
          <section
            ref={stageRef}
            className={`gStage${isMenu ? " is-menu" : ""}${feverOn ? " is-fever" : ""}`}
            aria-label="ゲーム"
          >
            {/* ---------- HUD ---------- */}
            <div className="gHud" aria-hidden={isMenu}>
              <div className={`gHudTime${timeLow ? " is-low" : ""}`} aria-label={`残り時間 ${timeLeft}秒`}>
                <span className="gHudTimeNum">{timeLeft}</span>
                <span className="gHudTimeUnit">秒</span>
              </div>

              <div className="gHudScore" aria-label={`スコア ${score}点`}>
                <span className="gHudLabel">SCORE</span>
                <span className="gHudScoreNum" key={score}>
                  {score.toLocaleString("ja-JP")}
                </span>
              </div>

              <div className="gHudMult" title="得点倍率（クイズ正解で上がる）">
                <span className="gHudLabel">倍率</span>
                <span className="gHudMultNum">×{multiplierUi.toFixed(1)}</span>
              </div>

              <button
                type="button"
                className="gIconBtn"
                onClick={toggleMute}
                aria-label={mutedUi ? "サウンドをONにする" : "サウンドをOFFにする"}
                title={mutedUi ? "サウンド：OFF" : "サウンド：ON"}
              >
                <SoundIcon muted={mutedUi} />
              </button>

              <div className="gTimeBar" aria-hidden="true">
                <i className={timeLow ? "is-low" : ""} style={{ width: `${timePct}%` }} />
              </div>
            </div>

            {/* ---------- 盤面 ---------- */}
            <div className="gBoard" ref={boardRef}>
              <canvas
                ref={canvasRef}
                className="gameCanvas"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onPointerLeave={onPointerLeave}
              />

              {/* コンボ／フィーバー */}
              {phase === "playing" && comboUi >= 2 && (
                <div className={`gCombo${feverOn ? " is-fever" : ""}`} key={feverOn ? "fever" : comboUi}>
                  {feverOn ? (
                    <>
                      <b>FEVER</b> 得点×{FEVER_MULT}
                    </>
                  ) : (
                    <>
                      <b>{comboUi}</b> COMBO
                    </>
                  )}
                </div>
              )}

              {/* カウントダウン */}
              {showCountdown && (
                <div className="gCountdown" aria-live="polite">
                  <span key={countdown}>{countdown}</span>
                  <small>バーを動かして準備！</small>
                </div>
              )}

              {/* ○×クイズ：ボタンを押すだけで回答 */}
              {(phase === "quiz_prompt" || phase === "quiz_result") && activeQuiz && (
                <div className="gQuiz" role="dialog" aria-label="○×クイズ">
                  <div className="gQuizCard">
                    <div className="gQuizTag">○×クイズ</div>
                    <div className="gQuizQ">{quizText}</div>

                    <div className="gQuizBtns">
                      <button
                        type="button"
                        className={`gQuizBtn is-x${quizResult?.answer === "X" ? " is-picked" : ""}`}
                        onClick={() => resolveQuiz("X")}
                        disabled={phase !== "quiz_prompt"}
                      >
                        <span className="mark">✕</span>
                        <span className="lbl">ちがう</span>
                      </button>
                      <button
                        type="button"
                        className={`gQuizBtn is-o${quizResult?.answer === "O" ? " is-picked" : ""}`}
                        onClick={() => resolveQuiz("O")}
                        disabled={phase !== "quiz_prompt"}
                      >
                        <span className="mark">◯</span>
                        <span className="lbl">正しい</span>
                      </button>
                    </div>

                    {quizResult ? (
                      <div className={`gQuizResult${quizResult.correct ? " ok" : " ng"}`} role="status">
                        <b>{quizResult.correct ? "正解！" : "不正解…"}</b>
                        <span>
                          {quizResult.delta >= 0 ? `+${quizResult.delta}` : quizResult.delta}点 ／ 倍率 ×
                          {multiplierUi.toFixed(1)}
                        </span>
                      </div>
                    ) : (
                      <div className="gQuizRule">
                        正解 <b>+{Math.round(rules.quizCorrectBase * multiplierUi)}点</b>・倍率アップ
                        不正解 <b>-{Math.abs(rules.quizWrongPenalty)}点</b>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ---------- スタート画面 ---------- */}
              {phase === "idle" && (
                <div className="gMenu">
                  <div className="gMenuCard">
                    <div className="gMenuTop">
                      <div className="gBadge">🎀 ミニゲーム</div>
                      <button
                        type="button"
                        className="gIconBtn"
                        onClick={toggleMute}
                        aria-label={mutedUi ? "サウンドをONにする" : "サウンドをOFFにする"}
                      >
                        <SoundIcon muted={mutedUi} />
                      </button>
                    </div>
                    <h1 className="gTitle">{gameTitle}</h1>

                    <ul className="gRules">
                      <li>
                        <span className="ico">↔</span>
                        <span>
                          <b>バーで打ち返す</b>
                          <small>画面を左右にスライド</small>
                        </span>
                      </li>
                      <li>
                        <span className="ico is-q">?</span>
                        <span>
                          <b>「?」はクイズ</b>
                          <small>正解で倍率アップ</small>
                        </span>
                      </li>
                      <li>
                        <span className="ico">⏱</span>
                        <span>
                          <b>{rules.timeSec}秒勝負</b>
                          <small>落とすと終了</small>
                        </span>
                      </li>
                    </ul>

                    {/* 名前 */}
                    <div className="gField">
                      <div className="gFieldLabel">
                        {isGuest ? "ニックネーム" : "プレイヤー"}
                        <span>ランキングに表示されます</span>
                      </div>

                      {!isGuest ? (
                        <div className="gNameRow">
                          <div className="gNameValue">{displayNameRef.current}</div>
                          <span className="gChip ok">ログイン中</span>
                        </div>
                      ) : !guestEditing ? (
                        <div className="gNameRow">
                          <div className="gNameValue">{savedGuest || guestName || "ゲスト"}</div>
                          <button
                            type="button"
                            className="gGhostBtn"
                            onClick={() => {
                              setGuestEditing(true);
                              setGuestMsg(null);
                            }}
                          >
                            変更
                          </button>
                        </div>
                      ) : (
                        <div className="gNameEdit">
                          <input
                            className="gInput"
                            value={guestName}
                            onChange={(e) => {
                              setGuestName(e.target.value);
                              setGuestMsg(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && !guestBusy) void confirmGuestName();
                            }}
                            placeholder="1〜12文字"
                            maxLength={24}
                            aria-label="ニックネーム"
                          />
                          <button
                            type="button"
                            className="gPrimaryBtn"
                            disabled={guestBusy}
                            onClick={() => void confirmGuestName()}
                          >
                            {guestBusy ? <span className="btn-spinner" /> : "決定"}
                          </button>
                          {savedGuest ? (
                            <button
                              type="button"
                              className="gGhostBtn"
                              onClick={() => {
                                setGuestName(savedGuest);
                                setGuestEditing(false);
                                setGuestMsg(null);
                              }}
                            >
                              戻す
                            </button>
                          ) : null}
                        </div>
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

                    {/* 難易度 */}
                    <div className="gField">
                      <div className="gFieldLabel">難易度</div>
                      <div className="gSeg" role="radiogroup" aria-label="難易度">
                        {(["easy", "normal", "hard"] as Difficulty[]).map((d) => (
                          <button
                            key={d}
                            type="button"
                            role="radio"
                            aria-checked={difficulty === d}
                            className={`gSegBtn diff-${d}${difficulty === d ? " on" : ""}`}
                            onClick={() => setDifficulty(d)}
                          >
                            <b>{DIFF_LABEL_JA[d]}</b>
                            <small>{d.toUpperCase()}</small>
                          </button>
                        ))}
                      </div>
                      <div className="gDiffDesc">{DIFF_DESC[difficulty]}</div>
                    </div>

                    <button
                      type="button"
                      className="gStartBtn"
                      onClick={() => void startGameFlow()}
                      disabled={needGuestName || guestBusy}
                    >
                      <span className="play">▶</span> スタート
                    </button>
                    {needGuestName ? <div className="gHint warn">先にニックネームを決めてください</div> : null}
                  </div>

                  <div className="gMenuSide">
                    <GameRankingMini limit={3} difficulty="all" />
                  </div>
                </div>
              )}

              {/* ---------- 結果画面 ---------- */}
              {isOver && (
                <div className="gMenu is-result">
                  <div className="gMenuCard gResult">
                    <div className="gResultReason">{phase === "gameover" ? "ボールを落としました" : "時間切れ！"}</div>
                    <div className="gResultTitle">{phase === "gameover" ? "GAME OVER" : "TIME UP"}</div>

                    <div className="gResultScore">
                      <small>
                        スコア（{DIFF_LABEL_JA[difficulty]}）
                      </small>
                      <b>{score.toLocaleString("ja-JP")}</b>
                    </div>

                    {couponUi.status === "issuing" && (
                      <div className="gNote" role="status">
                        <span className="btn-spinner" />
                        クーポンを発行しています…
                      </div>
                    )}

                    {couponUi.status === "already" && (
                      <div className="gNote">
                        この報酬は、この端末ですでに受け取り済みです。
                        <button type="button" className="gLinkBtn" onClick={() => nav("/game/coupons")}>
                          獲得クーポンを見る
                        </button>
                      </div>
                    )}

                    {couponUi.status === "error" && (
                      <div className="gNote ng" role="alert">
                        クーポンを発行できませんでした。お手数ですが、この画面のままお店のスタッフにお知らせください。
                      </div>
                    )}

                    {couponUi.status === "issued" ? (
                      <div className="gGot">
                        <div className="gGotTitle">🎉 クーポン獲得！</div>
                        {couponUi.coupon.coupon_title?.trim() ? (
                          <div className="gGotName">{couponUi.coupon.coupon_title.trim()}</div>
                        ) : null}
                        {couponUi.coupon.display_mode === "code" && couponUi.coupon.coupon_code ? (
                          <div className="gGotCode">
                            <small>割引クーポンコード</small>
                            <b>{couponUi.coupon.coupon_code}</b>
                            <button
                              type="button"
                              className="gGhostBtn"
                              onClick={() => void copyGotCode(couponUi.coupon.coupon_code ?? "")}
                            >
                              {codeCopied ? "コピーしました ✓" : "コードをコピー"}
                            </button>
                            <small>お会計のクーポン欄に入力すると割引が受けられます</small>
                          </div>
                        ) : (
                          <div className="gGotHint">獲得クーポン一覧からQRコードを表示できます</div>
                        )}
                        <button type="button" className="gStartBtn" onClick={() => nav("/game/coupons")}>
                          獲得クーポン一覧を見る
                        </button>
                      </div>
                    ) : null}

                    {couponUi.status !== "issuing" && nextReward ? (
                      <div className="gNext">
                        <div className="gNextHead">
                          次の報酬まで あと{" "}
                          <b>{(Number(nextReward.score_threshold) - score).toLocaleString("ja-JP")}点</b>
                        </div>
                        <div className="gNextBar">
                          <i
                            style={{
                              width: `${clamp((score / Math.max(1, Number(nextReward.score_threshold))) * 100, 2, 100)}%`,
                            }}
                          />
                        </div>
                        <div className="gNextName">
                          {Number(nextReward.score_threshold).toLocaleString("ja-JP")}点で「
                          {nextReward.coupon_title || "報酬"}」
                        </div>
                      </div>
                    ) : null}

                    {!lockEndButtons && (
                      <div className="gResultBtns">
                        <button type="button" className="gStartBtn" onClick={() => void startGameFlow()}>
                          <span className="play">↻</span> もう一度あそぶ
                        </button>
                        <button type="button" className="gGhostBtn wide" onClick={() => resetGame(false)}>
                          難易度を変える
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* ---------- 下セクション ---------- */}
          <div className="gBelow">
            <div className="gSectionCard">
              <div className="gSectionHead">
                <div className="gSectionTitle">スコア達成で報酬ゲット</div>
                <div className="gSectionSub">{DIFF_LABEL_JA[difficulty]}でもらえる報酬・報酬ごとに1端末1回</div>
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
                      <button type="button" className="gRewardItemBtn" onClick={() => nav(`/game/reward/${r.id}`)}>
                        <span className="gRewardPts">
                          <b>{Number(r.score_threshold).toLocaleString("ja-JP")}</b>点
                        </span>
                        <span className="gRewardBody">
                          <span className="gRewardTitle">{r.coupon_title || "（タイトル未設定）"}</span>
                          <span className="gRewardMeta">
                            <span className="gRewardDiff">{rewardDiffLabel(r.difficulty)}</span>
                            {rewardSoonIds.has(r.id) ? <span className="gRewardDiff gRewardOut">開始前</span> : null}
                            {r.store_name ? <span className="gRewardStore">{r.store_name}</span> : null}
                          </span>
                        </span>
                        <span className="gRewardArrow" aria-hidden="true">
                          ›
                        </span>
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
                    スマホは画面のどこでも指を左右にスライド（指でバーが隠れません）。パソコンはマウスか ← → キー。ボールを下に落とすと終了です。
                  </div>
                </div>
                <div className="step">
                  <div className="n">2</div>
                  <div className="t">
                    <b>的（がん細胞）に当てる</b>
                    当てるたびに得点。点線の輪がついたオレンジの的（ふつう・むずかしい）は2回当てると壊れます。全部壊すとボーナス！バーの端で打つほど斜めに飛びます。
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
                    「✕ ちがう」か「◯ 正しい」のボタンを押して回答（パソコンは ← → キーでもOK）。正解すると倍率が上がり、その後の得点が増えます。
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
