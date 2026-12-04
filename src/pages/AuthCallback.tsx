// src/pages/AuthCallback.tsx
// メール認証リンク・Google ログイン・Google 連携の戻り先。
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { clearOAuthMode, googleErrorMessage, peekOAuthMode, type OAuthMode } from "../lib/googleAuth";

type Mode = OAuthMode | "email";

/** 戻り先 URL（?error=… や #error=…）に付いてきたエラーを読む */
function readUrlError(): string | null {
  const search = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const code = search.get("error_code") || hash.get("error_code");
  const desc = search.get("error_description") || hash.get("error_description");
  const err = search.get("error") || hash.get("error");
  if (!code && !desc && !err) return null;
  return [code, desc, err].filter(Boolean).join(" ");
}

const TITLES: Record<Mode, string> = {
  email: "メール認証",
  login: "Google でログイン",
  link: "Google 連携",
};

function AuthCallback() {
  const navigate = useNavigate();
  // URL は Supabase が読み取ったあと消してしまうので、最初の描画時点で覚えておく
  const [urlError] = useState(readUrlError);
  const [mode] = useState<Mode>(() => peekOAuthMode() ?? "email");
  const [message, setMessage] = useState(
    mode === "email" ? "メール認証を確認しています…" : "Google アカウントを確認しています…"
  );
  const [error, setError] = useState("");
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    clearOAuthMode();

    const fail = (text: string) => {
      setError(text);
      setMessage("");
    };

    const run = async () => {
      if (urlError) {
        console.error("auth callback error:", urlError);
        fail(
          mode === "email"
            ? "認証に失敗しました。リンクの有効期限が切れている可能性があります。もう一度お試しください。"
            : googleErrorMessage(urlError)
        );
        return;
      }

      // ① ログイン中ユーザー取得（リンクから来ていればここに入る）
      const { data, error } = await supabase.auth.getUser();

      if (error || !data.user) {
        console.error(error);
        fail("認証情報が見つかりませんでした。もう一度ログインしてみてください。");
        return;
      }

      const user = data.user;

      // ② メールが確認済みかチェック（Google は Google 側で確認済み）
      if (mode === "email" && !user.email_confirmed_at) {
        fail("メール認証がまだ完了していません。メール内のリンクをもう一度開いてください。");
        return;
      }

      // ③ 名前の候補：メール登録時に入れた name → Google の氏名 → メールの @ より前
      const meta = (user.user_metadata ?? {}) as { name?: string; full_name?: string };
      const nameFromMeta =
        String(meta.name ?? "").trim() ||
        String(meta.full_name ?? "").trim() ||
        String(user.email ?? "").split("@")[0] ||
        null;

      // ④ profiles：なければ作る。すでにある場合は空の項目だけ埋める
      //    （Google 連携やログインのたびに、ご本人が設定した名前を上書きしないため）
      const { data: existing, error: selectError } = await supabase
        .from("profiles_view")
        .select("id, name, email")
        .eq("id", user.id)
        .maybeSingle();

      if (selectError) {
        console.error(selectError);
        fail("プロフィールの確認中にエラーが発生しました。");
        return;
      }

      const row = existing as { name?: string | null; email?: string | null } | null;
      const isNewProfile = !row;
      const payload: { id: string; name?: string | null; email?: string | null } = { id: user.id };
      if (nameFromMeta && !String(row?.name ?? "").trim()) payload.name = nameFromMeta;
      if (user.email && !String(row?.email ?? "").trim()) payload.email = user.email;

      if (isNewProfile || payload.name !== undefined || payload.email !== undefined) {
        const { error: profileError } = await supabase
          .from("profiles")
          .upsert(payload, { onConflict: "id" });

        if (profileError) {
          console.error(profileError);
          fail("プロフィール更新中にエラーが発生しました。");
          return;
        }
      }

      // ⑤ 完了メッセージ → 少し待ってから移動
      setError("");
      if (mode === "link") {
        setMessage("Google アカウントを連携しました。次回から Google でもログインできます。");
        setTimeout(() => navigate("/account-edit", { replace: true }), 1500);
      } else if (mode === "login") {
        setMessage(isNewProfile ? "アカウントを作成しました。ようこそ！" : "ログインしました。");
        setTimeout(() => navigate("/account", { replace: true }), 1200);
      } else {
        setMessage("メール認証が完了しました。ホームに移動します。");
        setTimeout(() => navigate("/", { replace: true }), 1500);
      }
    };

    run();
  }, [mode, navigate, urlError]);

  return (
    <div
      style={{
        minHeight: "100vh",
        padding: "32px 16px",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        fontFamily:
          '"游ゴシック体", "Yu Gothic", YuGothic, "Hiragino Kaku Gothic ProN", "Noto Sans JP", -apple-system, BlinkMacSystemFont, sans-serif',
        background: "#f3f4f6",
        color: "#111827",
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          maxWidth: 420,
          width: "100%",
          background: "#ffffff",
          borderRadius: 16,
          padding: "24px 20px",
          boxShadow: "0 18px 40px rgba(15,23,42,0.15)",
          textAlign: "center",
          boxSizing: "border-box",
        }}
      >
        <h1 style={{ fontSize: 20, fontWeight: 700, marginBottom: 12 }}>{TITLES[mode]}</h1>

        {message && (
          <p style={{ fontSize: 14, color: "#4b5563", marginBottom: 8, lineHeight: 1.7 }}>
            {message}
          </p>
        )}

        {error && (
          <p style={{ fontSize: 13, color: "#b91c1c", marginTop: 8, lineHeight: 1.7 }}>
            {error}
          </p>
        )}

        <button
          type="button"
          style={{
            marginTop: 16,
            padding: "10px 18px",
            borderRadius: 999,
            border: "none",
            cursor: "pointer",
            fontSize: 14,
            fontWeight: 600,
            background: "#8b1e3f",
            color: "#ffffff",
          }}
          onClick={() =>
            navigate(error ? (mode === "link" ? "/account-edit" : "/login") : "/", { replace: true })
          }
        >
          {error ? (mode === "link" ? "アカウント編集へ戻る" : "ログイン画面へ") : "ホームへ戻る"}
        </button>
      </div>
    </div>
  );
}

export default AuthCallback;
