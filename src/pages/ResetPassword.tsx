// src/pages/ResetPassword.tsx
import { useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { appDialog } from "../lib/appDialog";
import "./Login.css";
import AuthField from "../components/AuthField";
import { authErrorMessage, PASSWORD_MIN } from "../lib/authErrors";

type FieldErrors = { password?: string; passwordConfirm?: string };

function ResetPassword() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [error, setError] = useState("");
  const [linkExpired, setLinkExpired] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [isUpdating, setIsUpdating] = useState(false);

  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);

  const handleUpdatePassword = async (ev?: FormEvent) => {
    ev?.preventDefault();
    if (isUpdating) return;

    setError("");
    setLinkExpired(false);

    const fe: FieldErrors = {};
    if (!password) fe.password = "新しいパスワードを入力してください。";
    else if (password.length < PASSWORD_MIN)
      fe.password = `パスワードは${PASSWORD_MIN}文字以上にしてください（いま${password.length}文字）。`;
    if (!passwordConfirm) fe.passwordConfirm = "確認のため、同じパスワードをもう一度入力してください。";
    else if (password && password !== passwordConfirm)
      fe.passwordConfirm = "上のパスワードと一致しません。同じものを入力してください。";

    setFieldErrors(fe);
    if (fe.password) return passwordRef.current?.focus();
    if (fe.passwordConfirm) return confirmRef.current?.focus();

    setIsUpdating(true);

    const { error } = await supabase.auth.updateUser({
      password,
    });

    if (error) {
      const m = error.message.toLowerCase();
      setLinkExpired(m.includes("session") || m.includes("jwt"));
      setError(authErrorMessage(error.message));
      setIsUpdating(false);
      window.setTimeout(() => errorRef.current?.focus(), 0);
      return;
    }

    await appDialog.alert({
      title: "パスワードを変更しました",
      message: "新しいパスワードでログインしてください。",
      okText: "ログイン画面へ",
    });
    setIsUpdating(false);
    navigate("/login");
  };

  return (
    <div className="login-container">
      {/* ← 戻る */}
      <button type="button" className="login-back" onClick={() => navigate("/login")}>
        ← 戻る
      </button>

      <h1 className="login-title">新しいパスワードの設定</h1>

      <p className="auth-lead">
        メールのリンクから開いた画面です。新しいパスワードを2回入力して「パスワードを変更する」を押してください。
      </p>

      <form className="auth-form" onSubmit={handleUpdatePassword} noValidate aria-busy={isUpdating}>
        <AuthField
          ref={passwordRef}
          id="reset-password"
          label="新しいパスワード"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: undefined }));
          }}
          error={fieldErrors.password}
          hint={`${PASSWORD_MIN}文字以上で入力してください。`}
          disabled={isUpdating}
        />

        <AuthField
          ref={confirmRef}
          id="reset-password-confirm"
          label="新しいパスワード（確認）"
          type="password"
          autoComplete="new-password"
          value={passwordConfirm}
          onChange={(e) => {
            setPasswordConfirm(e.target.value);
            if (fieldErrors.passwordConfirm) setFieldErrors((p) => ({ ...p, passwordConfirm: undefined }));
          }}
          error={fieldErrors.passwordConfirm}
          disabled={isUpdating}
        />

        {error && (
          <div className="auth-alert" role="alert" tabIndex={-1} ref={errorRef}>
            {error}
            {linkExpired && (
              <div className="auth-alert-actions">
                <button type="button" className="auth-inline-btn" onClick={() => navigate("/forgot-password")}>
                  再設定メールを送り直す
                </button>
              </div>
            )}
          </div>
        )}

        <button type="submit" className="login-button" disabled={isUpdating}>
          {isUpdating ? <><span className="btn-spinner" />変更しています…</> : "パスワードを変更する"}
        </button>
      </form>
    </div>
  );
}

export default ResetPassword;
