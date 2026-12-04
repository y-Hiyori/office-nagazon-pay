// src/lib/surveys.ts
// アンケート（管理画面で作成）の型と共通ヘルパー

export type QuestionType = "single" | "multi" | "text" | "textarea";

export type SurveyQuestion = {
  id: string;
  type: QuestionType;
  label: string;
  help?: string;
  placeholder?: string;
  required: boolean;
  options?: string[];
};

export type RewardType = "none" | "coupon" | "points";

export type SurveyRewardConfig = {
  reward_type: RewardType;
  coupon_discount_type: "yen" | "percent";
  coupon_discount_value: number | null;
  coupon_max_discount_yen: number | null;
  coupon_min_subtotal: number | null;
  coupon_target_scope: "all" | "products";
  coupon_valid_days: number | null;
  reward_points: number | null;
};

export type SurveyRow = SurveyRewardConfig & {
  id: string;
  slug: string;
  title: string;
  description: string;
  thanks_message: string;
  questions: SurveyQuestion[];
  is_active: boolean;
  require_login: boolean;
  coupon_product_ids: number[];
  created_at: string;
  updated_at: string;
};

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  single: "選択（1つ）",
  multi: "選択（複数）",
  text: "記述（1行）",
  textarea: "記述（複数行）",
};

export const isChoice = (t: QuestionType) => t === "single" || t === "multi";

export const newQuestionId = () =>
  "q_" + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);

export const randomSlug = () => {
  const alpha = "abcdefghjkmnpqrstuvwxyz23456789";
  const buf = new Uint8Array(8);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => alpha[b % alpha.length]).join("");
};

export const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,39}$/;

export const surveyUrl = (slug: string) => `${window.location.origin}/survey/${slug}`;

const fmt = (n: number | null | undefined) => Number(n ?? 0).toLocaleString("ja-JP");

/** 報酬の内容を1行で（管理画面・回答ページ共通） */
export function rewardSummary(c: SurveyRewardConfig, productCount = 0): string {
  if (c.reward_type === "points") {
    return c.reward_points ? `${fmt(c.reward_points)} ポイント` : "ポイント（未設定）";
  }
  if (c.reward_type === "coupon") {
    const v = c.coupon_discount_value;
    const parts = [
      v ? (c.coupon_discount_type === "percent" ? `${fmt(v)}%引き` : `${fmt(v)}円引き`) : "割引未設定",
    ];
    if (c.coupon_discount_type === "percent" && c.coupon_max_discount_yen)
      parts.push(`上限${fmt(c.coupon_max_discount_yen)}円`);
    if (c.coupon_min_subtotal) parts.push(`${fmt(c.coupon_min_subtotal)}円以上`);
    if (c.coupon_target_scope === "products") parts.push(`対象商品${productCount ? ` ${productCount}件` : ""}`);
    parts.push(c.coupon_valid_days ? `発行から${fmt(c.coupon_valid_days)}日間有効` : "期限なし");
    return `クーポン（${parts.join("・")}）`;
  }
  return "報酬なし";
}

/** PT + 12文字 → PT-XXXX-XXXX-XXXX（表示用） */
export function formatSerial(code: string): string {
  const c = String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!c.startsWith("PT") || c.length !== 14) return c;
  return `PT-${c.slice(2, 6)}-${c.slice(6, 10)}-${c.slice(10, 14)}`;
}

export const jstDateTime = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}
