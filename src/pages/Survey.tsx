// src/pages/Survey.tsx
// アンケート回答ページ（管理画面で作成したアンケートを /survey/:slug で表示）
//   /survey だけで開いた場合は、これまでの「商品リクエストアンケート」を表示します。
import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import SiteHeader from "../components/SiteHeader";
import SiteFooter from "../components/SiteFooter";
import Loading from "../components/Loading";
import {
  copyText,
  formatSerial,
  jstDateTime,
  rewardSummary,
  type RewardType,
  type SurveyQuestion,
  type SurveyRewardConfig,
} from "../lib/surveys";
import "./Survey.css";

const DEFAULT_SLUG = "product-request";

type PublicSurvey = SurveyRewardConfig & {
  slug: string;
  title: string;
  description: string;
  thanks_message: string;
  questions: SurveyQuestion[];
  require_login: boolean;
  coupon_product_count: number;
};

type SubmitResult = {
  reward_type: RewardType;
  code?: string;
  points?: number;
  ends_at?: string | null;
  discount_type?: "yen" | "percent";
  discount_value?: number;
  max_discount_yen?: number | null;
  min_subtotal?: number | null;
  target_scope?: "all" | "products";
};

type PageState =
  | { kind: "loading" }
  | { kind: "error"; error: string; title?: string }
  | { kind: "ready"; survey: PublicSurvey; alreadyAnswered: boolean };

type AnswerValue = string | string[];

const storageKey = (slug: string) => `survey_result_${slug}`;

const readStored = (slug: string): SubmitResult | null => {
  try {
    const raw = window.localStorage.getItem(storageKey(slug));
    return raw ? (JSON.parse(raw) as SubmitResult) : null;
  } catch {
    return null;
  }
};

const writeStored = (slug: string, r: SubmitResult) => {
  try {
    window.localStorage.setItem(storageKey(slug), JSON.stringify(r));
  } catch {
    /* 保存できなくても回答は完了している */
  }
};

const fmt = (n: number | null | undefined) => Number(n ?? 0).toLocaleString("ja-JP");

export default function Survey() {
  const { slug: slugParam } = useParams<{ slug: string }>();
  const slug = (slugParam || DEFAULT_SLUG).toLowerCase();

  const [state, setState] = useState<PageState>({ kind: "loading" });
  const [loggedIn, setLoggedIn] = useState(false);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [hp, setHp] = useState(""); // honeypot（通常ユーザーは触らない）
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [globalError, setGlobalError] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    const run = async () => {
      setState({ kind: "loading" });
      setResult(null);
      setAnswers({});
      setErrors({});

      const { data: sess } = await supabase.auth.getSession();
      if (!alive) return;
      setLoggedIn(!!sess.session);

      const { data, error } = await supabase.rpc("survey_get_public", { p_slug: slug });
      if (!alive) return;
      if (error || !data) {
        console.error("survey_get_public error:", error);
        setState({ kind: "error", error: "LOAD_FAILED" });
        return;
      }
      const d = data as { ok: boolean; error?: string; title?: string; survey?: PublicSurvey; already_answered?: boolean };
      if (!d.ok || !d.survey) {
        setState({ kind: "error", error: d.error ?? "NOT_FOUND", title: d.title });
        return;
      }

      // この端末で回答済みなら、そのときのコードをもう一度表示
      const stored = readStored(slug);
      if (stored) setResult(stored);

      setState({ kind: "ready", survey: d.survey, alreadyAnswered: !!d.already_answered });
    };
    void run();
    return () => {
      alive = false;
    };
  }, [slug]);

  const survey = state.kind === "ready" ? state.survey : null;

  const rewardText = useMemo(
    () => (survey ? rewardSummary(survey, survey.coupon_product_count) : ""),
    [survey]
  );

  const setAnswer = (qid: string, v: AnswerValue) => {
    setAnswers((prev) => ({ ...prev, [qid]: v }));
    if (errors[qid]) setErrors((prev) => ({ ...prev, [qid]: "" }));
  };

  const toggleMulti = (qid: string, opt: string) => {
    const cur = Array.isArray(answers[qid]) ? (answers[qid] as string[]) : [];
    setAnswer(qid, cur.includes(opt) ? cur.filter((x) => x !== opt) : [...cur, opt]);
  };

  const validate = (qs: SurveyQuestion[]) => {
    const e: Record<string, string> = {};
    for (const q of qs) {
      if (!q.required) continue;
      const v = answers[q.id];
      const empty = Array.isArray(v) ? v.length === 0 : !String(v ?? "").trim();
      if (empty) {
        e[q.id] = q.type === "single" || q.type === "multi" ? "選択してください。" : "入力してください。";
      }
    }
    return e;
  };

  const scrollToError = () =>
    window.setTimeout(() => {
      document.querySelector(".survey-field.is-error")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (!survey || isSending || result) return;

    setGlobalError("");
    const e = validate(survey.questions);
    setErrors(e);
    if (Object.values(e).some(Boolean)) {
      scrollToError();
      return;
    }

    // ボット対策：honeypot に何か入っていたら送らずに完了扱い
    if (hp.trim()) {
      setResult({ reward_type: "none" });
      return;
    }

    setIsSending(true);
    try {
      const payload: Record<string, AnswerValue> = {};
      for (const q of survey.questions) {
        const v = answers[q.id];
        if (v == null) continue;
        payload[q.id] = Array.isArray(v) ? v : String(v).trim();
      }

      const { data, error } = await supabase.rpc("survey_submit", {
        p_slug: survey.slug,
        p_answers: payload,
        p_user_agent: navigator.userAgent,
      });

      if (error || !data) {
        console.error("survey_submit error:", error);
        setGlobalError("送信に失敗しました。時間をおいて再度お試しください。");
        return;
      }

      const d = data as { ok: boolean; error?: string; question_id?: string } & SubmitResult;
      if (!d.ok) {
        if (d.error === "MISSING" && d.question_id) {
          setErrors({ [d.question_id]: "回答してください。" });
          scrollToError();
          return;
        }
        const msg: Record<string, string> = {
          CLOSED: "このアンケートは受付を終了しました。",
          NOT_FOUND: "アンケートが見つかりませんでした。",
          LOGIN_REQUIRED: "このアンケートはログインした方のみ回答できます。",
          ALREADY_ANSWERED: "このアンケートには回答済みです。ご協力ありがとうございました。",
        };
        setGlobalError(msg[d.error ?? ""] ?? "送信に失敗しました。時間をおいて再度お試しください。");
        return;
      }

      const r: SubmitResult = {
        reward_type: d.reward_type,
        code: d.code,
        points: d.points,
        ends_at: d.ends_at ?? null,
        discount_type: d.discount_type,
        discount_value: d.discount_value,
        max_discount_yen: d.max_discount_yen ?? null,
        min_subtotal: d.min_subtotal ?? null,
        target_scope: d.target_scope,
      };
      writeStored(survey.slug, r);
      setResult(r);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      console.error("アンケート送信エラー:", err);
      setGlobalError("送信に失敗しました。ネットワーク状況を確認してください。");
    } finally {
      setIsSending(false);
    }
  };

  const onCopy = async (text: string) => {
    if (await copyText(text)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  // ---------- 画面 ----------
  const renderBody = () => {
    if (state.kind === "loading") return <Loading />;

    if (state.kind === "error") {
      const closed = state.error === "CLOSED";
      return (
        <div className="survey-card survey-done">
          <div className="survey-done-icon is-muted" aria-hidden="true">
            {closed ? "⏸" : "?"}
          </div>
          <h2 className="survey-title">
            {closed ? "このアンケートは受付を終了しました" : "アンケートが見つかりませんでした"}
          </h2>
          <p className="survey-sub">
            {closed
              ? `${state.title ? `「${state.title}」は` : ""}現在回答を受け付けていません。`
              : "リンクが正しいかご確認ください。"}
          </p>
          <Link className="survey-primary-btn" to="/products">
            商品一覧へ
          </Link>
        </div>
      );
    }

    const sv = state.survey;

    if (result) return renderDone(sv, result);

    if (state.alreadyAnswered) {
      return (
        <div className="survey-card survey-done">
          <div className="survey-done-icon" aria-hidden="true">
            ✓
          </div>
          <h2 className="survey-title">回答済みです</h2>
          <p className="survey-sub">「{sv.title}」にはすでに回答いただいています。ご協力ありがとうございました。</p>
          <Link className="survey-primary-btn" to="/products">
            商品一覧へ
          </Link>
        </div>
      );
    }

    if (sv.require_login && !loggedIn) {
      return (
        <div className="survey-card survey-done">
          <div className="survey-done-icon" aria-hidden="true">
            🔒
          </div>
          <h2 className="survey-title">{sv.title}</h2>
          <p className="survey-sub">このアンケートはログインした会員の方のみ回答できます（1人1回）。</p>
          <Link className="survey-primary-btn" to="/auth">
            ログイン・会員登録
          </Link>
        </div>
      );
    }

    return (
      <>
        <div className="survey-head">
          <span className="survey-badge">アンケート</span>
          <h1 className="survey-title">{sv.title}</h1>
          {sv.description && <p className="survey-sub survey-pre">{sv.description}</p>}
        </div>

        {sv.reward_type !== "none" && (
          <div className="survey-reward-banner">
            <span className="survey-reward-icon" aria-hidden="true">
              🎁
            </span>
            <div>
              <b>回答すると {sv.reward_type === "points" ? `${fmt(sv.reward_points)}ポイント` : "クーポン"} がもらえます</b>
              <span>{rewardText}</span>
            </div>
          </div>
        )}

        <form className="survey-card" onSubmit={onSubmit} aria-busy={isSending} noValidate>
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

          {sv.questions.map((q, i) => {
            const err = errors[q.id];
            const v = answers[q.id];
            const inputId = `survey-${q.id}`;
            return (
              <div className={`survey-field ${err ? "is-error" : ""}`} key={q.id}>
                <label htmlFor={q.type === "text" || q.type === "textarea" ? inputId : undefined}>
                  <span className="survey-num">{i + 1}</span>
                  {q.label}
                  {q.required ? (
                    <span className="survey-req">必須</span>
                  ) : (
                    <span className="survey-opt">任意</span>
                  )}
                  {q.type === "multi" && <span className="survey-opt">複数選択可</span>}
                </label>
                {q.help && <p className="survey-help">{q.help}</p>}

                {q.type === "single" && (
                  <div className="survey-chips" role="radiogroup" aria-label={q.label}>
                    {(q.options ?? []).map((o) => (
                      <label key={o} className={`survey-chip ${v === o ? "is-selected" : ""}`}>
                        <input
                          type="radio"
                          name={inputId}
                          value={o}
                          checked={v === o}
                          onChange={() => setAnswer(q.id, o)}
                        />
                        <span>{o}</span>
                      </label>
                    ))}
                  </div>
                )}

                {q.type === "multi" && (
                  <div className="survey-chips" role="group" aria-label={q.label}>
                    {(q.options ?? []).map((o) => {
                      const on = Array.isArray(v) && v.includes(o);
                      return (
                        <label key={o} className={`survey-chip ${on ? "is-selected" : ""}`}>
                          <input
                            type="checkbox"
                            name={inputId}
                            value={o}
                            checked={on}
                            onChange={() => toggleMulti(q.id, o)}
                          />
                          <span>
                            {on ? "✓ " : ""}
                            {o}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}

                {q.type === "text" && (
                  <input
                    id={inputId}
                    className="survey-input"
                    type="text"
                    value={typeof v === "string" ? v : ""}
                    onChange={(e) => setAnswer(q.id, e.target.value)}
                    placeholder={q.placeholder}
                    maxLength={300}
                  />
                )}

                {q.type === "textarea" && (
                  <textarea
                    id={inputId}
                    value={typeof v === "string" ? v : ""}
                    onChange={(e) => setAnswer(q.id, e.target.value)}
                    rows={4}
                    placeholder={q.placeholder}
                    maxLength={4000}
                  />
                )}

                {err && <div className="survey-error">{err}</div>}
              </div>
            );
          })}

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

          <p className="survey-note">
            {loggedIn ? "回答はアカウントと紐づけて保存されます（1人1回）。" : "回答は匿名で保存されます。"}
          </p>
        </form>
      </>
    );
  };

  const renderDone = (sv: PublicSurvey, r: SubmitResult) => {
    const isPoints = r.reward_type === "points" && r.code;
    const isCoupon = r.reward_type === "coupon" && r.code;
    const shownCode = isPoints ? formatSerial(r.code!) : r.code ?? "";

    return (
      <div className="survey-card survey-done">
        <div className="survey-done-icon" aria-hidden="true">
          ✓
        </div>
        <h2 className="survey-title">ご協力ありがとうございました！</h2>
        <p className="survey-sub survey-pre">
          {sv.thanks_message || "いただいたご意見は、今後のサービス向上に活用させていただきます。"}
        </p>

        {(isCoupon || isPoints) && (
          <div className="survey-code-box">
            <span className="survey-code-label">
              {isCoupon ? "🎟 回答特典のクーポンコード" : `💰 ${fmt(r.points)}ポイントのコード`}
            </span>
            <code className="survey-code">{shownCode}</code>
            <button type="button" className="survey-copy-btn" onClick={() => onCopy(isPoints ? shownCode : r.code!)}>
              {copied ? "コピーしました ✓" : "コードをコピー"}
            </button>

            {isCoupon && (
              <ul className="survey-code-terms">
                <li>
                  {r.discount_type === "percent"
                    ? `${fmt(r.discount_value)}%引き${r.max_discount_yen ? `（上限${fmt(r.max_discount_yen)}円）` : ""}`
                    : `${fmt(r.discount_value)}円引き`}
                </li>
                {r.min_subtotal ? <li>{fmt(r.min_subtotal)}円以上の購入で使えます</li> : null}
                {r.target_scope === "products" && <li>対象商品のみ</li>}
                <li>{r.ends_at ? `${jstDateTime(r.ends_at)} まで有効` : "有効期限なし"}</li>
                <li>1回限り・ゲスト購入でも使えます</li>
                <li>購入画面の「クーポンコード」欄に入力してください</li>
              </ul>
            )}

            {isPoints && (
              <ul className="survey-code-terms">
                <li>アカウント画面の「ポイントコード入力」で入力すると {fmt(r.points)}pt が付与されます</li>
                <li>1回限り有効です</li>
                {!loggedIn && <li>会員登録（無料）・ログインしてから入力してください</li>}
              </ul>
            )}

            <p className="survey-code-warn">
              ⚠ このコードはスクリーンショットやコピーで保存してください。
            </p>
          </div>
        )}

        {isPoints ? (
          <Link
            className="survey-primary-btn"
            to={loggedIn ? "/account/point-code" : "/auth"}
            state={loggedIn ? { code: r.code } : undefined}
          >
            {loggedIn ? "今すぐポイントを受け取る" : "ログインして受け取る"}
          </Link>
        ) : isCoupon ? (
          <Link className="survey-primary-btn" to="/products">
            お買い物でクーポンを使う
          </Link>
        ) : (
          <Link className="survey-primary-btn" to="/products">
            商品一覧へ
          </Link>
        )}
      </div>
    );
  };

  return (
    <div className="survey-page-wrap">
      <SiteHeader />
      <main className="survey-page">{renderBody()}</main>
      <SiteFooter />
    </div>
  );
}
