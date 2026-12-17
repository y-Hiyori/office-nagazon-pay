// src/pages/game/lib/rewards.ts
// ゲームの景品（クーポン）。発行できるかどうかの最終判定はサーバー側（issue-coupon）。
import { supabase } from "../../../lib/supabase";
import type { GameKind } from "./arcadeApi";

export type RewardRow = {
  id: string;
  store_name: string | null;
  score_threshold: number;
  coupon_title: string | null;
  valid_from: string | null;
  valid_to: string | null;
  difficulty: string | null;
  display_mode: string | null;
  reward_points: number | null;
};

export type IssuedCoupon = {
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

const KEY_ONE = "game_last_coupon_v1";
const KEY_LIST = "game_last_coupons_v1";

export async function fetchRewards(): Promise<{ ok: true; rows: RewardRow[] } | { ok: false }> {
  const { data, error } = await supabase
    .from("coupon_rewards")
    .select("id,store_name,score_threshold,coupon_title,valid_from,valid_to,difficulty,display_mode,reward_points")
    .eq("is_active", true)
    .order("score_threshold", { ascending: true });
  if (error) return { ok: false };
  return {
    ok: true,
    rows: ((data ?? []) as RewardRow[]).filter((r) => !isEnded(r)),
  };
}

/**
 * そのゲーム専用に設定された景品だけを対象にする。
 * 以前のゲーム用（any / easy / normal / hard）は点数の基準が違うので、新しいゲームでは配らない。
 */
export const rewardsFor = (rows: RewardRow[], kind: GameKind) => rows.filter((r) => r.difficulty === kind);

export const isStarted = (r: RewardRow) => !r.valid_from || new Date(r.valid_from).getTime() <= Date.now();

export const isEnded = (r: RewardRow) => !!r.valid_to && new Date(r.valid_to).getTime() < Date.now();

export const nextReward = (rows: RewardRow[], kind: GameKind, score: number) =>
  rewardsFor(rows, kind).find((r) => isStarted(r) && Number(r.score_threshold) > score) ?? null;

const str = (v: unknown) => (typeof v === "string" ? v : null);

export type PointClaim =
  | { ok: true; code: string; points: number; already: boolean; used: boolean }
  | { ok: false; error: string };

/** ポイントコードを受け取る（会員だけ・1人1回。判定はデータベース側） */
export async function claimPoints(rewardId: string, deviceId: string): Promise<PointClaim> {
  try {
    const { data, error } = await supabase.rpc("arcade_claim_points", { p_reward_id: rewardId, p_device_id: deviceId });
    // ログインしていない人は、データベース側で呼び出し自体が断られる（42501）
    if (error) return { ok: false, error: error.code === "42501" ? "LOGIN_REQUIRED" : error.message };
    return (data as PointClaim | null) ?? { ok: false, error: "no data" };
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** クーポンを1枚発行する。"refused" は、配布終了などで対象外だったとき */
async function issueCoupon(
  rewardId: string,
  kind: GameKind,
  score: number,
  deviceId: string,
  name: string,
): Promise<IssuedCoupon | "already" | "refused" | "failed"> {
  try {
    const { data, error } = await supabase.functions.invoke("issue-coupon", {
      body: { score, difficulty: kind, device_id: deviceId, display_name: name, reward_id: rewardId },
    });
    const o = (data ?? null) as Record<string, unknown> | null;
    if (error || o?.ok !== true) return "failed";
    if (o.issued !== true || typeof o.token !== "string") return o.reason === "already_issued" ? "already" : "refused";
    const w = (o.reward ?? {}) as Record<string, unknown>;
    return {
      token: o.token,
      redeem_url: str(o.redeem_url) ?? "",
      qr_png_base64: str(o.qr_png_base64),
      qr_svg: str(o.qr_svg),
      expires_at: str(o.expires_at),
      coupon_title: str(w.coupon_title),
      store_name: str(w.store_name),
      product_name: str(w.product_name),
      description: str(w.description),
      score_threshold: typeof w.score_threshold === "number" ? w.score_threshold : null,
      coupon_code: str(w.coupon_code),
      display_mode: str(w.display_mode),
    };
  } catch {
    return "failed";
  }
}

/** 条件をクリア済みのクーポンを、報酬詳細の「獲得する」から受け取る */
export async function claimCoupon(rewardId: string, kind: GameKind, best: number, deviceId: string, name: string) {
  const c = await issueCoupon(rewardId, kind, best, deviceId, name);
  if (typeof c === "object") remember([c]);
  return c;
}

export type ClaimSummary = {
  issued: IssuedCoupon[];
  points: { title: string; code: string; points: number }[];
  needLogin: number;
  already: number;
  failed: number;
};

/** 条件を満たした景品をすべて受け取る（スコアの登録が終わってから呼ぶ） */
export async function claimRewards(
  rows: RewardRow[],
  kind: GameKind,
  score: number,
  deviceId: string,
  name: string,
): Promise<ClaimSummary> {
  const out: ClaimSummary = { issued: [], points: [], needLogin: 0, already: 0, failed: 0 };
  const targets = rewardsFor(rows, kind).filter((r) => isStarted(r) && Number(r.score_threshold) <= score);

  for (const r of targets) {
    if (r.display_mode === "points") {
      const p = await claimPoints(r.id, deviceId);
      if (p.ok && !p.already) out.points.push({ title: r.coupon_title ?? "", code: p.code, points: p.points });
      else if (p.ok) out.already++;
      else if (p.error === "LOGIN_REQUIRED") out.needLogin++;
      else out.failed++;
      continue;
    }
    const c = await issueCoupon(r.id, kind, score, deviceId, name);
    if (typeof c === "object") out.issued.push(c);
    else if (c === "already") out.already++;
    else if (c === "failed") out.failed++;
  }
  if (out.issued.length > 0) remember(out.issued);
  return out;
}

function readJson(key: string): unknown {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}
const hasToken = (v: unknown): v is Partial<IssuedCoupon> & { token: string } =>
  !!v && typeof (v as { token?: unknown }).token === "string";

/** 獲得クーポンの一覧（新しい順） */
export function readCoupons() {
  const list = readJson(KEY_LIST);
  const rows = (Array.isArray(list) ? list : []).filter(hasToken);
  return rows.length > 0 ? rows : [readJson(KEY_ONE)].filter(hasToken);
}

/** 獲得クーポン一覧に追記する（前に獲得した分は消さない） */
function remember(issued: IssuedCoupon[]) {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(KEY_LIST) ?? "[]");
    const prev = (Array.isArray(raw) ? raw : []) as IssuedCoupon[];
    const tokens = new Set(issued.map((c) => c.token));
    sessionStorage.setItem(KEY_LIST, JSON.stringify([...issued, ...prev.filter((c) => c?.token && !tokens.has(c.token))]));
    sessionStorage.setItem(KEY_ONE, JSON.stringify(issued[issued.length - 1]));
  } catch {
    // 保存できない設定でも、画面の表示は続ける
  }
}
