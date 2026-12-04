// src/pages/AuthSelect.tsx
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import GoogleButton, { OrDivider } from "../components/GoogleButton";
import { signInWithGoogle } from "../lib/googleAuth";
import "./AuthSelect.css";

function AuthSelect() {
  const navigate = useNavigate();
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState("");

  const handleGoogle = async () => {
    if (googleBusy) return;
    setError("");
    setGoogleBusy(true);
    const err = await signInWithGoogle();
    if (err) {
      setError(err);
      setGoogleBusy(false);
    }
  };

  return (
    <div className="auth-container">
      {/* 戻るボタン（テキストは「戻る」だけ！） */}
      <button
        className="auth-back"
        onClick={() => navigate("/")}
      >
        戻る
      </button>

      {/* タイトル */}
      <h2 className="auth-title">アカウント</h2>

      {/* Google（初めての人はそのまま登録） */}
      <GoogleButton onClick={handleGoogle} busy={googleBusy} />
      <p className="auth-google-note">初めての方は、そのままアカウントが作られます。</p>
      {error && <p className="auth-google-error">{error}</p>}

      <OrDivider />

      {/* ログイン */}
      <button
        className="auth-btn login"
        onClick={() => navigate("/login")}
      >
        ログイン
      </button>

      {/* 新規アカウント作成 */}
      <button
        className="auth-btn signup"
        onClick={() => navigate("/signup")}
      >
        新規アカウント作成
      </button>
    </div>
  );
}

export default AuthSelect;