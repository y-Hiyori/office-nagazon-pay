// src/pages/game/lib/arcadeApi.ts
// 新しいゲームのスコアとランキング。「1端末1人・ゲームごとに1件」はデータベース側の関数で守る。
import { supabase } from "../../../lib/supabase";
import { getOrCreateDeviceId } from "./guestName";

export type GameKind = "swing" | "drop";
export const GAME_KINDS: GameKind[] = ["swing", "drop"];
export const GAME_LABEL: Record<GameKind, string> = { swing: "ネオンスイング", drop: "おかしドロップ" };

/** 景品の「対象」の表示名（以前のゲームの設定も読めるように残す） */
export const REWARD_TARGET_LABEL: Record<string, string> = {
  ...GAME_LABEL,
  any: "以前のゲーム（全難易度）",
  easy: "以前のゲーム（EASY）",
  normal: "以前のゲーム（NORMAL）",
  hard: "以前のゲーム（HARD）",
};

export type RankRow = { place: number; display_name: string; score: number; mine: boolean };

export type SubmitResult =
  | { ok: true; recorded: true; updated: boolean; best: number; rank: number }
  | { ok: true; recorded: false; reason: string }
  | { ok: false; error: string };

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function submitArcadeScore(game: GameKind, score: number, name: string): Promise<SubmitResult> {
  const deviceId = getOrCreateDeviceId();
  // 端末を覚えられない設定（保存の禁止など）では、記録が増え続けるので登録しない
  if (deviceId.startsWith("dev_mem_")) return { ok: true, recorded: false, reason: "no_storage" };
  try {
    const { data, error } = await supabase.rpc("arcade_submit_score", {
      p_game: game,
      p_score: Math.max(0, Math.floor(score)),
      p_device_id: deviceId,
      p_name: name,
    });
    if (error) return { ok: false, error: error.message };
    const r = data as SubmitResult | null;
    return r ?? { ok: false, error: "no data" };
  } catch (e: unknown) {
    return { ok: false, error: errText(e) };
  }
}

export async function fetchArcadeRanking(
  game: GameKind,
  limit: number,
): Promise<{ ok: true; rows: RankRow[] } | { ok: false; error: string }> {
  try {
    const { data, error } = await supabase.rpc("arcade_ranking", {
      p_game: game,
      p_limit: limit,
      p_device_id: getOrCreateDeviceId(),
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true, rows: (data ?? []) as RankRow[] };
  } catch (e: unknown) {
    return { ok: false, error: errText(e) };
  }
}

/* ---------- 管理者用 ---------- */
export type AdminArcadeRow = {
  player_id: string;
  game: GameKind;
  display_name: string;
  score: number;
  is_guest: boolean;
  updated_at: string;
};

export async function adminFetchArcade(args: {
  game: "all" | GameKind;
  q: string;
  from: string;
  to: string;
  limit: number;
}): Promise<{ ok: true; rows: AdminArcadeRow[] } | { ok: false; error: string }> {
  const { data, error } = await supabase.rpc("arcade_admin_scores", {
    p_game: args.game === "all" ? null : args.game,
    p_q: args.q.trim() || null,
    p_from: args.from || null,
    p_to: args.to || null,
    p_limit: args.limit,
  });
  return error ? { ok: false, error: error.message } : { ok: true, rows: (data ?? []) as AdminArcadeRow[] };
}

export async function adminDeleteArcade(playerId: string, game: GameKind) {
  const { error } = await supabase.rpc("arcade_admin_delete", { p_player: playerId, p_game: game });
  return error ? { ok: false as const, error: error.message } : { ok: true as const };
}

export async function adminDeleteArcadeRange(game: "all" | GameKind, from: string, to: string) {
  const { data, error } = await supabase.rpc("arcade_admin_delete_range", {
    p_game: game === "all" ? null : game,
    p_from: from,
    p_to: to,
  });
  return error ? { ok: false as const, error: error.message } : { ok: true as const, count: Number(data ?? 0) };
}
