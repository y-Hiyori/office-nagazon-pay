// src/components/LoginMethods.tsx
// アカウント編集画面の「ログイン方法」：Google の連携と解除
import { useCallback, useEffect, useState } from "react";
import type { UserIdentity } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { appDialog } from "../lib/appDialog";
import { googleErrorMessage, linkGoogle } from "../lib/googleAuth";
import GoogleButton from "./GoogleButton";
import "./LoginMethods.css";

function identityEmail(identity: UserIdentity | undefined): string {
  const data = (identity?.identity_data ?? {}) as { email?: string };
  return String(data.email ?? "");
}

export default function LoginMethods() {
  const [loading, setLoading] = useState(true);
  const [identities, setIdentities] = useState<UserIdentity[]>([]);
  const [linking, setLinking] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data, error: idError } = await supabase.auth.getUserIdentities();
    if (idError) {
      console.error("getUserIdentities error:", idError);
      setError("ログイン方法を読み込めませんでした。");
    } else {
      setIdentities(data?.identities ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let alive = true;
    supabase.auth.getUserIdentities().then(({ data, error: idError }) => {
      if (!alive) return;
      if (idError) {
        console.error("getUserIdentities error:", idError);
        setError("ログイン方法を読み込めませんでした。");
      } else {
        setIdentities(data?.identities ?? []);
      }
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, []);

  const google = identities.find((i) => i.provider === "google");
  const emailIdentity = identities.find((i) => i.provider === "email");
  const canUnlink = !!google && identities.length >= 2;

  const handleLink = async () => {
    if (linking) return;
    setError("");
    setLinking(true);
    const err = await linkGoogle();
    // 成功時は Google の画面へ移動する
    if (err) {
      setError(err);
      setLinking(false);
    }
  };

  const handleUnlink = async () => {
    if (!google || unlinking) return;
    const ok = await appDialog.confirm({
      title: "Google 連携を解除",
      message: "Google でのログインができなくなります。メールアドレスとパスワードでは引き続きログインできます。解除しますか？",
      okText: "解除する",
      cancelText: "やめる",
    });
    if (!ok) return;

    setError("");
    setUnlinking(true);
    const { error: unlinkError } = await supabase.auth.unlinkIdentity(google);
    setUnlinking(false);

    if (unlinkError) {
      console.error("unlinkIdentity error:", unlinkError);
      setError(googleErrorMessage(unlinkError.message));
      return;
    }
    await supabase.auth.refreshSession();
    await load();
    await appDialog.alert({ title: "解除しました", message: "Google 連携を解除しました。" });
  };

  return (
    <section className="lm" aria-labelledby="lm-title">
      <h2 id="lm-title" className="lm-title">ログイン方法</h2>
      <p className="lm-lead">Google アカウントを連携すると、パスワードを入力せずに Google でログインできます。</p>

      {loading ? (
        <p className="lm-state">読み込み中…</p>
      ) : (
        <ul className="lm-list">
          <li className="lm-item">
            <span className="lm-icon" aria-hidden="true">✉️</span>
            <div className="lm-body">
              <div className="lm-name">メールアドレス＋パスワード</div>
              <div className="lm-sub">{emailIdentity ? identityEmail(emailIdentity) || "設定済み" : "未設定"}</div>
            </div>
            <span className={`lm-badge ${emailIdentity ? "is-on" : ""}`}>{emailIdentity ? "利用中" : "なし"}</span>
          </li>

          <li className="lm-item">
            <span className="lm-icon lm-icon-g" aria-hidden="true">G</span>
            <div className="lm-body">
              <div className="lm-name">Google</div>
              <div className="lm-sub">{google ? identityEmail(google) || "連携済み" : "未連携"}</div>
            </div>
            <span className={`lm-badge ${google ? "is-on" : ""}`}>{google ? "連携済み" : "未連携"}</span>
          </li>
        </ul>
      )}

      {!loading && !google && (
        <div className="lm-action">
          <GoogleButton onClick={handleLink} busy={linking} label="Google アカウントと連携する" />
        </div>
      )}

      {!loading && google && (
        <div className="lm-action">
          {canUnlink ? (
            <button type="button" className="lm-unlink" onClick={handleUnlink} disabled={unlinking}>
              {unlinking ? "解除しています…" : "Google 連携を解除する"}
            </button>
          ) : (
            <p className="lm-note">Google だけでログインしているため、連携は解除できません。</p>
          )}
        </div>
      )}

      {error && <p className="lm-error">{error}</p>}
    </section>
  );
}
