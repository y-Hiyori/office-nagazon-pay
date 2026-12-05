// src/pages/Login.tsx
import { useRef, useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { useNavigate } from "react-router-dom";
import "./Login.css";

// ✅ 追加：アプリ内ダイアログ
import { appDialog } from "../lib/appDialog";
import GoogleButton, { OrDivider } from "../components/GoogleButton";
import { signInWithGoogle } from "../lib/googleAuth";
import AuthField from "../components/AuthField";
import { authErrorMessage, isEmailLike } from "../lib/authErrors";

type FieldErrors = { email?: string; password?: string };

function Login() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [loggingIn, setLoggingIn] = useState(false); // ★ 連打防止フラグ
  const [googleBusy, setGoogleBusy] = useState(false);
  // 確認メール未完了のとき「確認メールを再送」を出す
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [resending, setResending] = useState(false);
  const [resentMsg, setResentMsg] = useState("");

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);

  const handleGoogle = async () => {
    if (googleBusy || loggingIn) return;
    setError("");
    setGoogleBusy(true);
    const err = await signInWithGoogle();
    // 成功時は Google の画面へ移動するので、ここに戻るのは失敗時だけ
    if (err) {
      setError(err);
      setGoogleBusy(false);
    }
  };

  const validate = (): FieldErrors => {
    const e: FieldErrors = {};
    if (!email.trim()) e.email = "メールアドレスを入力してください。";
    else if (!isEmailLike(email)) e.email = "メールアドレスの形式が正しくありません（例: taro@example.com）。";
    if (!password) e.password = "パスワードを入力してください。";
    return e;
  };

  const handleLogin = async (ev?: FormEvent) => {
    ev?.preventDefault();
    if (loggingIn) return; // すでにログイン処理中なら何もしない

    setError("");
    setNeedsConfirm(false);
    setResentMsg("");

    const fe = validate();
    setFieldErrors(fe);
    if (fe.email) return emailRef.current?.focus();
    if (fe.password) return passwordRef.current?.focus();

    setLoggingIn(true); // ★ ログイン開始

    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (error) {
      setError(authErrorMessage(error.message));
      setNeedsConfirm(error.message.toLowerCase().includes("email not confirmed"));
      setLoggingIn(false); // 失敗したら解除
      // エラーを読み上げ・目視しやすいようにまとめ欄へフォーカス
      window.setTimeout(() => errorRef.current?.focus(), 0);
      return;
    }

    // ✅ alert → アプリ内
    await appDialog.alert({
      title: "ログインしました",
      message: "マイページに移動します。",
    });

    setLoggingIn(false);
    navigate("/account");
  };

  // ★ 確認メールの再送（登録時のメールが見つからない人向け）
  const handleResend = async () => {
    if (resending) return;
    setResending(true);
    setResentMsg("");
    const { error: resendError } = await supabase.auth.resend({
      type: "signup",
      email: email.trim(),
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    setResending(false);
    if (resendError) {
      setResentMsg(authErrorMessage(resendError.message));
      return;
    }
    setResentMsg(`${email.trim()} に確認メールを送り直しました。メール内のリンクを開いてから、もう一度ログインしてください。`);
  };

  // ★ パスワードを忘れた方 → 専用画面へ
  const handleGoForgotPassword = () => {
    if (loggingIn) return; // 一応ここでもガードしておく
    navigate("/forgot-password");
  };

  const busy = loggingIn || googleBusy;

  return (
    <div className="login-container">
      {/* ← 戻る */}
      <button type="button" className="login-back" onClick={() => navigate("/auth")}>
        ← 戻る
      </button>

      <h1 className="login-title">ログイン</h1>

      <GoogleButton onClick={handleGoogle} busy={googleBusy} disabled={loggingIn} />

      <OrDivider />

      <form className="auth-form" onSubmit={handleLogin} noValidate aria-busy={loggingIn}>
        <AuthField
          ref={emailRef}
          id="login-email"
          label="メールアドレス"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="taro@example.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: undefined }));
          }}
          error={fieldErrors.email}
          disabled={busy}
        />

        <AuthField
          ref={passwordRef}
          id="login-password"
          label="パスワード"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: undefined }));
          }}
          error={fieldErrors.password}
          disabled={busy}
        />

        {/* ★ パスワードを忘れた方 */}
        <div className="login-forgot-row">
          <button type="button" className="login-forgot-link" onClick={handleGoForgotPassword}>
            パスワードをお忘れの方
          </button>
        </div>

        {error && (
          <div className="auth-alert" role="alert" tabIndex={-1} ref={errorRef}>
            {error}
            {needsConfirm && (
              <div className="auth-alert-actions">
                <button type="button" className="auth-inline-btn" onClick={handleResend} disabled={resending}>
                  {resending ? <><span className="btn-spinner" />送信中…</> : "確認メールを送り直す"}
                </button>
              </div>
            )}
          </div>
        )}
        {resentMsg && (
          <p className="auth-lead" role="status">
            {resentMsg}
          </p>
        )}

        <button
          type="submit"
          className="login-button"
          disabled={busy} // ★ 処理中は押せない
        >
          {loggingIn ? <><span className="btn-spinner" />ログインしています…</> : "ログイン"}
        </button>
      </form>

      <p className="auth-switch">はじめての方</p>
      <button type="button" className="login-link" onClick={() => navigate("/signup")}>
        新規アカウント作成はこちら
      </button>
    </div>
  );
}

export default Login;
