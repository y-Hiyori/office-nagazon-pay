// src/pages/Signup.tsx
import { useRef, useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { useNavigate } from "react-router-dom";
import "./Signup.css";

// ✅ 追加：アプリ内ダイアログ
import { appDialog } from "../lib/appDialog";
import GoogleButton, { OrDivider } from "../components/GoogleButton";
import { signInWithGoogle } from "../lib/googleAuth";
import AuthField from "../components/AuthField";
import { authErrorMessage, isEmailLike, PASSWORD_MIN } from "../lib/authErrors";

type FieldKey = "name" | "email" | "password" | "passwordConfirm";
type FieldErrors = Partial<Record<FieldKey, string>>;
const FIELD_ORDER: FieldKey[] = ["name", "email", "password", "passwordConfirm"];

function Signup() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false); // ★ 連打防止フラグ
  const [googleBusy, setGoogleBusy] = useState(false);
  const [emailTaken, setEmailTaken] = useState(false);

  const refs = {
    name: useRef<HTMLInputElement>(null),
    email: useRef<HTMLInputElement>(null),
    password: useRef<HTMLInputElement>(null),
    passwordConfirm: useRef<HTMLInputElement>(null),
  };
  const errorRef = useRef<HTMLDivElement>(null);

  const clearFieldError = (key: FieldKey) => {
    if (fieldErrors[key]) setFieldErrors((p) => ({ ...p, [key]: undefined }));
  };

  const handleGoogle = async () => {
    if (googleBusy || submitting) return;
    setError("");
    setGoogleBusy(true);
    const err = await signInWithGoogle();
    if (err) {
      setError(err);
      setGoogleBusy(false);
    }
  };

  const validate = (): FieldErrors => {
    const e: FieldErrors = {};
    if (!name.trim()) e.name = "名前を入力してください。";
    if (!email.trim()) e.email = "メールアドレスを入力してください。";
    else if (!isEmailLike(email)) e.email = "メールアドレスの形式が正しくありません（例: taro@example.com）。";
    if (!password) e.password = "パスワードを入力してください。";
    else if (password.length < PASSWORD_MIN)
      e.password = `パスワードは${PASSWORD_MIN}文字以上にしてください（いま${password.length}文字）。`;
    if (!passwordConfirm) e.passwordConfirm = "確認のため、同じパスワードをもう一度入力してください。";
    else if (password && password !== passwordConfirm)
      e.passwordConfirm = "上のパスワードと一致しません。同じものを入力してください。";
    return e;
  };

  const showError = (msg: string, taken = false) => {
    setError(msg);
    setEmailTaken(taken);
    window.setTimeout(() => errorRef.current?.focus(), 0);
  };

  const handleSignup = async (ev?: FormEvent) => {
    ev?.preventDefault();
    // すでに送信中なら何もしない
    if (submitting) return;

    setError("");
    setEmailTaken(false);

    // 入力チェック（欄ごとに理由を表示し、最初の誤りへ移動）
    const fe = validate();
    setFieldErrors(fe);
    const firstBad = FIELD_ORDER.find((k) => fe[k]);
    if (firstBad) {
      refs[firstBad].current?.focus();
      return;
    }

    // ここから本当にサインアップ処理を走らせるのでロック
    setSubmitting(true);
    const trimmedEmail = email.trim();

    // ① Auth 登録（メール認証あり）
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: trimmedEmail,
      password,
      options: {
        // ★ 認証後に戻るURL（コールバック用のページを作る）
        emailRedirectTo: `${window.location.origin}/auth/callback`,
        // ★ 名前を user_metadata に一緒に入れておく
        data: {
          name: name.trim(),
        },
      },
    });

    // ② エラーの場合
    if (signUpError) {
      console.error("signUpError:", signUpError);
      const msg = signUpError.message.toLowerCase();
      const taken = msg.includes("already") || msg.includes("registered");
      showError(authErrorMessage(signUpError.message), taken);
      setSubmitting(false); // ★ エラー時は解除
      return;
    }

    const user = data.user;
    if (!user) {
      showError("アカウントを作成できませんでした。時間をおいて、もう一度お試しください。");
      setSubmitting(false); // ★ これも解除
      return;
    }

    // ★ 既存メールかどうかのチェックはそのまま
    if (Array.isArray(user.identities) && user.identities.length === 0) {
      showError("このメールアドレスはすでに登録されています。ログイン画面からログインしてください。", true);
      setSubmitting(false);
      return;
    }

    // ★ ここでは profiles をいじらない（メール認証後の画面でやる）
    // ✅ alert → アプリ内ダイアログ（挙動は同じ：表示してから遷移）
    await appDialog.alert({
      title: "確認メールを送りました",
      message:
        `${trimmedEmail} に確認メールを送りました。\n` +
        "メール内のリンクを開くと登録が完了します。完了したらログインしてください。\n\n" +
        "届かないときは、迷惑メールフォルダもご確認ください。",
      okText: "ログイン画面へ",
    });

    setSubmitting(false);
    navigate("/login");
  };

  const busy = submitting || googleBusy;

  return (
    <div className="signup-container">
      <button type="button" className="signup-back" onClick={() => navigate("/auth")}>
        ← 戻る
      </button>

      <h1 className="signup-title">アカウント作成</h1>

      <GoogleButton onClick={handleGoogle} busy={googleBusy} disabled={submitting} label="Google で登録" />
      <p className="signup-google-note">名前とメールアドレスは Google アカウントのものを使います（あとから変更できます）。</p>

      <OrDivider />

      <p className="auth-lead">メールアドレスで登録する場合は、下の項目をすべて入力してください。登録後に確認メールが届きます。</p>

      <form className="auth-form" onSubmit={handleSignup} noValidate aria-busy={submitting}>
        <AuthField
          ref={refs.name}
          id="signup-name"
          label="名前"
          requiredMark
          autoComplete="name"
          placeholder="山田 太郎"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            clearFieldError("name");
          }}
          error={fieldErrors.name}
          hint="購入履歴や注文の確認に表示されます。"
          disabled={busy}
        />

        <AuthField
          ref={refs.email}
          id="signup-email"
          label="メールアドレス"
          requiredMark
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="taro@example.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            clearFieldError("email");
          }}
          error={fieldErrors.email}
          hint="確認メールと購入完了メールが届きます。"
          disabled={busy}
        />

        <AuthField
          ref={refs.password}
          id="signup-password"
          label="パスワード"
          requiredMark
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            clearFieldError("password");
          }}
          error={fieldErrors.password}
          hint={`${PASSWORD_MIN}文字以上で入力してください。`}
          disabled={busy}
        />

        <AuthField
          ref={refs.passwordConfirm}
          id="signup-password-confirm"
          label="パスワード（確認）"
          requiredMark
          type="password"
          autoComplete="new-password"
          value={passwordConfirm}
          onChange={(e) => {
            setPasswordConfirm(e.target.value);
            clearFieldError("passwordConfirm");
          }}
          error={fieldErrors.passwordConfirm}
          hint="確認のため、同じパスワードをもう一度入力してください。"
          disabled={busy}
        />

        {error && (
          <div className="auth-alert" role="alert" tabIndex={-1} ref={errorRef}>
            {error}
            {emailTaken && (
              <div className="auth-alert-actions">
                <button type="button" className="auth-inline-btn" onClick={() => navigate("/login")}>
                  ログイン画面へ
                </button>
                <button type="button" className="auth-inline-btn" onClick={() => navigate("/forgot-password")}>
                  パスワードを忘れた
                </button>
              </div>
            )}
          </div>
        )}

        <button type="submit" className="signup-button" disabled={busy}>
          {submitting ? <><span className="btn-spinner" />登録しています…</> : "登録する"}
        </button>
      </form>

      <p className="auth-switch">すでにアカウントをお持ちの方</p>
      <button type="button" className="signup-link" onClick={() => navigate("/login")}>
        ログイン画面へ
      </button>
    </div>
  );
}

export default Signup;
