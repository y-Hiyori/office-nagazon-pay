// src/pages/ForgotPassword.tsx
import { useRef, useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { useNavigate } from "react-router-dom";
import "./Login.css"; // ログイン画面と同じデザインを流用
import AuthField from "../components/AuthField";
import { authErrorMessage, isEmailLike } from "../lib/authErrors";

function ForgotPassword() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [error, setError] = useState("");
  const [isSending, setIsSending] = useState(false);
  // 送信が終わったら、その場で次の手順を案内する
  const [sentTo, setSentTo] = useState("");

  const emailRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const successRef = useRef<HTMLDivElement>(null);

  const handleSendResetMail = async (ev?: FormEvent) => {
    ev?.preventDefault();
    if (isSending) return;

    setError("");
    const trimmed = email.trim();
    if (!trimmed) {
      setFieldError("登録したメールアドレスを入力してください。");
      emailRef.current?.focus();
      return;
    }
    if (!isEmailLike(trimmed)) {
      setFieldError("メールアドレスの形式が正しくありません（例: taro@example.com）。");
      emailRef.current?.focus();
      return;
    }

    setFieldError("");
    setIsSending(true);

    const { error } = await supabase.auth.resetPasswordForEmail(trimmed, {
      redirectTo: "https://office-nagazon-pay.vercel.app/reset-password",
    });

    setIsSending(false);

    if (error) {
      setError(authErrorMessage(error.message));
      window.setTimeout(() => errorRef.current?.focus(), 0);
      return;
    }

    setSentTo(trimmed);
    window.setTimeout(() => successRef.current?.focus(), 0);
  };

  return (
    <div className="login-container">
      {/* ← 戻る */}
      <button type="button" className="login-back" onClick={() => navigate("/login")}>
        ← 戻る
      </button>

      <h1 className="login-title">パスワード再設定</h1>

      {sentTo ? (
        <>
          <div className="auth-success" role="status" tabIndex={-1} ref={successRef}>
            <p className="auth-success-title">再設定メールを送りました</p>
            <p style={{ margin: 0 }}>
              <b>{sentTo}</b> 宛てに送信しました。次の手順で進めてください。
            </p>
            <ol>
              <li>メールを開き、本文のリンクを押します。</li>
              <li>開いた画面で新しいパスワードを2回入力します。</li>
              <li>新しいパスワードでログインします。</li>
            </ol>
            <p style={{ margin: "8px 0 0", fontSize: 13 }}>
              数分たっても届かないときは、迷惑メールフォルダを確認するか、メールアドレスを確かめて送り直してください。
            </p>
          </div>

          <button type="button" className="login-button" onClick={() => navigate("/login")}>
            ログイン画面へ戻る
          </button>
          <button
            type="button"
            className="login-link"
            onClick={() => {
              setSentTo("");
              window.setTimeout(() => emailRef.current?.focus(), 0);
            }}
          >
            メールアドレスを変えて送り直す
          </button>
        </>
      ) : (
        <>
          <p className="auth-lead">
            登録したメールアドレスを入力して「再設定メールを送る」を押してください。パスワードを変えるためのリンクをメールでお送りします。
          </p>

          <form className="auth-form" onSubmit={handleSendResetMail} noValidate aria-busy={isSending}>
            <AuthField
              ref={emailRef}
              id="forgot-email"
              label="登録したメールアドレス"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="taro@example.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (fieldError) setFieldError("");
              }}
              error={fieldError}
              disabled={isSending}
            />

            {error && (
              <div className="auth-alert" role="alert" tabIndex={-1} ref={errorRef}>
                {error}
              </div>
            )}

            <button type="submit" className="login-button" disabled={isSending}>
              {isSending ? <><span className="btn-spinner" />送信しています…</> : "再設定メールを送る"}
            </button>
          </form>

          <p className="auth-switch">パスワードを思い出した方</p>
          <button type="button" className="login-link" onClick={() => navigate("/login")}>
            ログイン画面へ
          </button>
        </>
      )}
    </div>
  );
}

export default ForgotPassword;
