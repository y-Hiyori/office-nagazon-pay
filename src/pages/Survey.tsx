// src/pages/Survey.tsx
import { useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import SiteHeader from "../components/SiteHeader";
import SiteFooter from "../components/SiteFooter";
import "./Survey.css";

type FieldKey = "grade" | "usage" | "q1" | "q2" | "q3";
type Errors = Partial<Record<FieldKey, string>>;

const GRADES = ["1年", "2年", "3年", "4年"] as const;

const USAGE_OPTIONS = [
  { value: "ほぼ使っていない", label: "ほぼ使っていない" },
  { value: "月に数回", label: "月に数回" },
  { value: "週に1〜2回", label: "週に1〜2回" },
  { value: "週に3〜4回", label: "週に3〜4回" },
  { value: "ほぼ毎日", label: "ほぼ毎日" },
] as const;

export default function Survey() {
  const [grade, setGrade] = useState("");
  const [usage, setUsage] = useState("");
  const [q1, setQ1] = useState("");
  const [q2, setQ2] = useState("");
  const [q3, setQ3] = useState("");

  // honeypot（通常ユーザーは触らない）
  const [hp, setHp] = useState("");

  const [errors, setErrors] = useState<Errors>({});
  const [globalError, setGlobalError] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [done, setDone] = useState(false);

  const validate = (): Errors => {
    const e: Errors = {};
    if (!grade) e.grade = "学年を選んでください。";
    if (!usage) e.usage = "利用頻度を選んでください。";
    if (!q1.trim()) e.q1 = "欲しい商品を入力してください。";
    if (!q2.trim()) e.q2 = "買える価格を入力してください。";
    if (!q3.trim()) e.q3 = "置いてほしいものを入力してください。";
    return e;
  };

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (isSending || done) return;

    setGlobalError("");
    const e = validate();
    setErrors(e);

    if (Object.keys(e).length > 0) {
      window.setTimeout(() => {
        document
          .querySelector(".survey-field.is-error")
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 50);
      return;
    }

    setIsSending(true);
    try {
      const res = await fetch("/api/survey-submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grade,
          usage,
          q1: q1.trim(),
          q2: q2.trim(),
          q3: q3.trim(),
          hp,
        }),
      });

      const json = await res.json().catch(() => null);

      if (!res.ok || !json?.ok) {
        console.error("survey-submit failed:", res.status, json);
        setGlobalError("送信に失敗しました。時間をおいて再度お試しください。");
        return;
      }

      setDone(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      console.error("アンケート送信エラー:", err);
      setGlobalError("送信に失敗しました。ネットワーク状況を確認してください。");
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="survey-page-wrap">
      <SiteHeader />

      <main className="survey-page">
        {done ? (
          <div className="survey-card survey-done">
            <div className="survey-done-icon" aria-hidden="true">
              ✓
            </div>
            <h2 className="survey-title">ご協力ありがとうございました！</h2>
            <p className="survey-sub">
              いただいたご意見は、今後の商品選びに活用させていただきます。
            </p>
            <Link className="survey-primary-btn" to="/products">
              商品一覧へ
            </Link>
          </div>
        ) : (
          <>
            <div className="survey-head">
              <span className="survey-badge">商品リクエスト</span>
              <h1 className="survey-title">欲しい商品を教えてください</h1>
              <p className="survey-sub">
                これから扱う商品づくりの参考にします。はじめに学年と利用頻度を選び、3つの質問にご記入ください。
              </p>
            </div>

            <form className="survey-card" onSubmit={onSubmit} aria-busy={isSending}>
              {/* honeypot（CSSで隠す） */}
              <input
                type="text"
                value={hp}
                onChange={(e) => setHp(e.target.value)}
                autoComplete="off"
                tabIndex={-1}
                className="survey-hp"
                aria-hidden="true"
              />

              {globalError && (
                <div className="survey-alert is-error" role="alert">
                  {globalError}
                </div>
              )}

              <div className={`survey-field ${errors.grade ? "is-error" : ""}`}>
                <label>
                  <span className="survey-num">1</span>
                  学年を教えてください
                  <span className="survey-req">必須</span>
                </label>
                <div className="survey-chips" role="radiogroup" aria-label="学年">
                  {GRADES.map((g) => (
                    <label
                      key={g}
                      className={`survey-chip ${grade === g ? "is-selected" : ""}`}
                    >
                      <input
                        type="radio"
                        name="survey-grade"
                        value={g}
                        checked={grade === g}
                        onChange={() => setGrade(g)}
                      />
                      <span>{g}</span>
                    </label>
                  ))}
                </div>
                {errors.grade && <div className="survey-error">{errors.grade}</div>}
              </div>

              <div className={`survey-field ${errors.usage ? "is-error" : ""}`}>
                <label>
                  <span className="survey-num">2</span>
                  このアプリをどのくらい利用していますか？
                  <span className="survey-req">必須</span>
                </label>
                <div className="survey-chips" role="radiogroup" aria-label="利用頻度">
                  {USAGE_OPTIONS.map((u) => (
                    <label
                      key={u.value}
                      className={`survey-chip ${usage === u.value ? "is-selected" : ""}`}
                    >
                      <input
                        type="radio"
                        name="survey-usage"
                        value={u.value}
                        checked={usage === u.value}
                        onChange={() => setUsage(u.value)}
                      />
                      <span>{u.label}</span>
                    </label>
                  ))}
                </div>
                {errors.usage && <div className="survey-error">{errors.usage}</div>}
              </div>

              <div className={`survey-field ${errors.q1 ? "is-error" : ""}`}>
                <label htmlFor="survey-q1">
                  <span className="survey-num">3</span>
                  お菓子で欲しい商品は？
                  <span className="survey-req">必須</span>
                </label>
                <p className="survey-help">何個でもOK。商品名がわかる範囲で構いません。</p>
                <textarea
                  id="survey-q1"
                  value={q1}
                  onChange={(e) => setQ1(e.target.value)}
                  rows={4}
                  placeholder="例：アルフォート、コアラのマーチ、グミ全般 など"
                />
                {errors.q1 && <div className="survey-error">{errors.q1}</div>}
              </div>

              <div className={`survey-field ${errors.q2 ? "is-error" : ""}`}>
                <label htmlFor="survey-q2">
                  <span className="survey-num">4</span>
                  その商品は1個いくらなら買いますか？
                  <span className="survey-req">必須</span>
                </label>
                <p className="survey-help">商品名と価格をセットで書いてもらえると助かります。</p>
                <textarea
                  id="survey-q2"
                  value={q2}
                  onChange={(e) => setQ2(e.target.value)}
                  rows={4}
                  placeholder="例：アルフォート 100円まで／グミ 80円まで"
                />
                {errors.q2 && <div className="survey-error">{errors.q2}</div>}
              </div>

              <div className={`survey-field ${errors.q3 ? "is-error" : ""}`}>
                <label htmlFor="survey-q3">
                  <span className="survey-num">5</span>
                  お菓子以外で置いてほしいものは？
                  <span className="survey-req">必須</span>
                </label>
                <p className="survey-help">飲料・インスタントご飯系など、何でもどうぞ。</p>
                <textarea
                  id="survey-q3"
                  value={q3}
                  onChange={(e) => setQ3(e.target.value)}
                  rows={4}
                  placeholder="例：缶コーヒー、お茶、カップ麺、カレーメシ、パックご飯 など"
                />
                {errors.q3 && <div className="survey-error">{errors.q3}</div>}
              </div>

              <button className="survey-primary-btn" type="submit" disabled={isSending}>
                {isSending ? (
                  <span className="survey-btn-inline">
                    <span className="survey-spinner" aria-hidden="true" />
                    送信中…
                  </span>
                ) : (
                  "回答を送信する"
                )}
              </button>

              <p className="survey-note">回答は匿名です。商品選びの参考にのみ使用します。</p>
            </form>
          </>
        )}
      </main>

      <SiteFooter />
    </div>
  );
}
