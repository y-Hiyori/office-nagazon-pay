// src/pages/PointCode.tsx
// ポイントコード（シリアルコード）入力画面：入力するとポイントが付与される（1コード1回限り）
import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import SiteHeader from "../components/SiteHeader";
import SiteFooter from "../components/SiteFooter";
import { formatSerial } from "../lib/surveys";
import "./PointCode.css";

const ERR_MSG: Record<string, string> = {
  EMPTY: "コードを入力してください。",
  NOT_FOUND: "コードが見つかりません。入力内容をご確認ください。",
  ALREADY_USED: "このコードはすでに使用されています（1回限り）。",
  LOGIN_REQUIRED: "ログインしてから入力してください。",
};

// 入力中の表示を PT-XXXX-XXXX-XXXX に整える
const toDisplay = (raw: string) => {
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 14);
  if (c.length <= 2) return c;
  const body = c.slice(2).match(/.{1,4}/g) ?? [];
  return [c.slice(0, 2), ...body].join("-");
};

export default function PointCode() {
  const navigate = useNavigate();
  const location = useLocation();
  const initial = (location.state as { code?: string } | null)?.code ?? "";

  const [code, setCode] = useState(() => (initial ? formatSerial(initial) : ""));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ points: number; balance: number } | null>(null);

  const fmt = (n: number) => Number(n || 0).toLocaleString("ja-JP");

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (sending) return;
    setError("");

    const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!clean) {
      setError(ERR_MSG.EMPTY);
      return;
    }

    setSending(true);
    try {
      const { data, error: rpcError } = await supabase.rpc("point_serial_redeem", { p_code: clean });
      if (rpcError || !data) {
        console.error("point_serial_redeem error:", rpcError);
        setError("通信に失敗しました。時間をおいて再度お試しください。");
        return;
      }
      const d = data as { ok: boolean; error?: string; points?: number; balance?: number };
      if (!d.ok) {
        setError(ERR_MSG[d.error ?? ""] ?? "コードを使用できませんでした。");
        return;
      }
      setDone({ points: Number(d.points ?? 0), balance: Number(d.balance ?? 0) });
      setCode("");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="pcode-wrap">
      <SiteHeader />

      <main className="pcode-main">
        <div className="pcode-card">
          {done ? (
            <div className="pcode-done">
              <div className="pcode-done-icon" aria-hidden="true">
                ✓
              </div>
              <h2 className="pcode-title">{fmt(done.points)} pt を受け取りました！</h2>
              <p className="pcode-sub">
                保有ポイント：<b>{fmt(done.balance)} pt</b>
              </p>
              <div className="pcode-actions">
                <button className="pcode-btn" onClick={() => navigate("/account")}>
                  アカウントへ戻る
                </button>
                <button className="pcode-btn is-ghost" onClick={() => setDone(null)}>
                  別のコードを入力
                </button>
              </div>
            </div>
          ) : (
            <>
              <h2 className="pcode-title">ポイントコード入力</h2>
              <p className="pcode-sub">
                アンケートの回答特典などで受け取ったコードを入力すると、ポイントが付与されます。
              </p>

              <form onSubmit={onSubmit} noValidate>
                <label className="pcode-label" htmlFor="pcode-input">
                  コード
                </label>
                <input
                  id="pcode-input"
                  className={`pcode-input ${error ? "is-error" : ""}`}
                  value={code}
                  onChange={(e) => {
                    setCode(toDisplay(e.target.value));
                    if (error) setError("");
                  }}
                  placeholder="PT-XXXX-XXXX-XXXX"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  inputMode="text"
                />
                {error && (
                  <p className="pcode-error" role="alert">
                    {error}
                  </p>
                )}

                <button className="pcode-btn" type="submit" disabled={sending}>
                  {sending ? (
                    <>
                      <span className="btn-spinner" />
                      確認中...
                    </>
                  ) : (
                    "ポイントを受け取る"
                  )}
                </button>
              </form>

              <ul className="pcode-notes">
                <li>1つのコードは1回だけ使えます。</li>
                <li>ハイフンは入れても入れなくても大丈夫です。</li>
                <li>付与されたポイントは決済時に 1pt = 1円 で使えます。</li>
              </ul>

              <Link className="pcode-back" to="/account">
                ← アカウントへ戻る
              </Link>
            </>
          )}
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
