// src/components/AuthField.tsx
// ログイン・登録・パスワード再設定で使う入力欄（ラベル・説明・エラー・パスワード表示切替つき）
import { forwardRef, useState, type InputHTMLAttributes } from "react";
import "./AuthField.css";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "id"> & {
  id: string;
  label: string;
  /** 入力の目安（例: 6文字以上） */
  hint?: string;
  /** この欄のエラー（あれば赤く表示し、読み上げにも伝える） */
  error?: string;
  /** 必須マークを出す */
  requiredMark?: boolean;
};

const AuthField = forwardRef<HTMLInputElement, Props>(function AuthField(
  { id, label, hint, error, requiredMark, type = "text", className, ...rest },
  ref
) {
  const isPassword = type === "password";
  const [show, setShow] = useState(false);

  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={`af ${error ? "is-error" : ""}`}>
      <label className="af-label" htmlFor={id}>
        {label}
        {requiredMark && <span className="af-req">必須</span>}
      </label>

      <div className={`af-control ${isPassword ? "has-toggle" : ""}`}>
        <input
          {...rest}
          ref={ref}
          id={id}
          type={isPassword && show ? "text" : type}
          className={`af-input ${className ?? ""}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        />
        {isPassword && (
          <button
            type="button"
            className="af-toggle"
            onClick={() => setShow((v) => !v)}
            aria-pressed={show}
            aria-controls={id}
            aria-label={show ? "パスワードを隠す" : "パスワードを表示する"}
          >
            {show ? "隠す" : "表示"}
          </button>
        )}
      </div>

      {error && (
        <p className="af-error" id={errorId}>
          <span aria-hidden="true">⚠ </span>
          {error}
        </p>
      )}
      {hint && (
        <p className="af-hint" id={hintId}>
          {hint}
        </p>
      )}
    </div>
  );
});

export default AuthField;
