// src/lib/googleAuth.ts
// Google アカウントでのログイン・新規登録と、既存アカウントへの Google 連携。
// どちらも /auth/callback に戻ってくる。戻り先 URL にクエリを付けると
// Supabase の「リダイレクト許可 URL」と一致しなくなるので、何をしていたかは
// sessionStorage に覚えておく。
import { supabase } from "./supabase";

const MODE_KEY = "nagazon_oauth_mode";

export type OAuthMode = "login" | "link";

function callbackUrl() {
  return `${window.location.origin}/auth/callback`;
}

/** Google でログイン（初めての人はそのままアカウント作成）。成功すると Google の画面へ移動する */
export async function signInWithGoogle(): Promise<string | null> {
  sessionStorage.setItem(MODE_KEY, "login");
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: callbackUrl(),
      queryParams: { prompt: "select_account" },
    },
  });
  if (error) {
    sessionStorage.removeItem(MODE_KEY);
    return googleErrorMessage(error.message);
  }
  return null;
}

/** ログイン中のアカウントに Google を連携する。成功すると Google の画面へ移動する */
export async function linkGoogle(): Promise<string | null> {
  sessionStorage.setItem(MODE_KEY, "link");
  const { error } = await supabase.auth.linkIdentity({
    provider: "google",
    options: {
      redirectTo: callbackUrl(),
      queryParams: { prompt: "select_account" },
    },
  });
  if (error) {
    sessionStorage.removeItem(MODE_KEY);
    return googleErrorMessage(error.message);
  }
  return null;
}

/** コールバック画面で、何をしていたかを読む（消すのは clearOAuthMode） */
export function peekOAuthMode(): OAuthMode | null {
  const v = sessionStorage.getItem(MODE_KEY);
  return v === "login" || v === "link" ? v : null;
}

export function clearOAuthMode() {
  sessionStorage.removeItem(MODE_KEY);
}

/** Supabase / Google から返るエラーを、利用者向けの日本語にする */
export function googleErrorMessage(raw: string | null | undefined): string {
  const msg = String(raw ?? "").toLowerCase();
  if (!msg) return "Google との連携に失敗しました。もう一度お試しください。";
  if (msg.includes("already linked") || msg.includes("identity_already_exists") || msg.includes("already exists")) {
    return "この Google アカウントは、すでに別の NAGAZON アカウントで使われています。";
  }
  if (msg.includes("manual linking") || msg.includes("manual_linking")) {
    return "現在 Google 連携を受け付けていません。時間をおいてお試しください。";
  }
  if (msg.includes("provider is not enabled") || msg.includes("unsupported provider") || msg.includes("not enabled")) {
    return "現在 Google ログインを準備中です。メールアドレスでログインしてください。";
  }
  if (msg.includes("access_denied") || msg.includes("access denied") || msg.includes("cancel")) {
    return "Google でのログインがキャンセルされました。";
  }
  if (msg.includes("single identity") || msg.includes("at least")) {
    return "ログイン方法が 1 つしかないため、連携を解除できません。";
  }
  return "Google との連携に失敗しました。もう一度お試しください。";
}
