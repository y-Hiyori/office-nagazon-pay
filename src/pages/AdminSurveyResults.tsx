// src/pages/AdminSurveyResults.tsx
// アンケートの回答結果（集計・個別回答・報酬の使用状況・CSV出力）
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { appDialog } from "../lib/appDialog";
import AdminHeader from "../components/AdminHeader";
import Loading from "../components/Loading";
import {
  copyText,
  formatSerial,
  isChoice,
  jstDateTime,
  rewardSummary,
  surveyUrl,
  type SurveyQuestion,
  type SurveyRow,
} from "../lib/surveys";
import "./AdminSurveys.css";

type AnswerRow = {
  id: string;
  user_id: string | null;
  answers: Record<string, unknown>;
  reward_type: string;
  reward_code: string | null;
  reward_points: number | null;
  created_at: string;
};

type Tab = "summary" | "list";

const asText = (v: unknown): string => {
  if (v == null) return "";
  if (Array.isArray(v)) return v.map(String).join("、");
  return String(v);
};

export default function AdminSurveyResults() {
  const nav = useNavigate();
  const { id = "" } = useParams<{ id: string }>();

  const [loading, setLoading] = useState(true);
  const [survey, setSurvey] = useState<SurveyRow | null>(null);
  const [answers, setAnswers] = useState<AnswerRow[]>([]);
  // 報酬コード → 使用済みか
  const [usedMap, setUsedMap] = useState<Record<string, boolean>>({});
  const [tab, setTab] = useState<Tab>("summary");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const run = async () => {
      setLoading(true);
      const { data: s, error } = await supabase.from("surveys").select("*").eq("id", id).single();
      if (error || !s) {
        await appDialog.alert({ message: "アンケートが見つかりませんでした" });
        nav("/admin-surveys");
        return;
      }
      const sv = s as SurveyRow;
      setSurvey(sv);

      const { data: a } = await supabase
        .from("survey_answers")
        .select("id,user_id,answers,reward_type,reward_code,reward_points,created_at")
        .eq("survey_id", id)
        .order("created_at", { ascending: false });
      setAnswers((a ?? []) as AnswerRow[]);

      const used: Record<string, boolean> = {};
      const { data: cps } = await supabase
        .from("coupons")
        .select("code,used_count")
        .eq("source_survey_id", id);
      for (const c of (cps ?? []) as { code: string; used_count: number | null }[])
        used[c.code] = Number(c.used_count ?? 0) > 0;
      const { data: sers } = await supabase
        .from("point_serials")
        .select("code,redeemed_at")
        .eq("survey_id", id);
      for (const p of (sers ?? []) as { code: string; redeemed_at: string | null }[])
        used[p.code] = !!p.redeemed_at;
      setUsedMap(used);

      setLoading(false);
    };
    void run();
  }, [id, nav]);

  const questions: SurveyQuestion[] = useMemo(() => survey?.questions ?? [], [survey]);

  const rewardStats = useMemo(() => {
    const issued = answers.filter((a) => a.reward_code).length;
    const used = answers.filter((a) => a.reward_code && usedMap[a.reward_code]).length;
    return { issued, used };
  }, [answers, usedMap]);

  // 選択式の集計（定義にない過去の選択肢も末尾に出す）
  const choiceCounts = (q: SurveyQuestion) => {
    const counts = new Map<string, number>();
    for (const o of q.options ?? []) counts.set(o, 0);
    let answered = 0;
    for (const a of answers) {
      const v = a.answers?.[q.id];
      const vals = Array.isArray(v) ? v.map(String) : v != null && v !== "" ? [String(v)] : [];
      if (vals.length) answered++;
      for (const x of vals) counts.set(x, (counts.get(x) ?? 0) + 1);
    }
    return { rows: Array.from(counts.entries()), answered };
  };

  const textAnswers = (q: SurveyQuestion) =>
    answers
      .map((a) => ({ t: asText(a.answers?.[q.id]).trim(), at: a.created_at, id: a.id }))
      .filter((x) => x.t);

  const exportCsv = () => {
    if (!survey) return;
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const header = ["回答日時", "回答者", ...questions.map((q) => q.label)];
    if (survey.reward_type !== "none" || rewardStats.issued > 0) header.push("報酬コード", "使用状況");
    const lines = [header.map(esc).join(",")];
    for (const a of [...answers].reverse()) {
      const row = [jstDateTime(a.created_at), a.user_id ? "会員" : "ゲスト", ...questions.map((q) => asText(a.answers?.[q.id]))];
      if (header.length > questions.length + 2) {
        row.push(
          a.reward_code ? (a.reward_type === "points" ? formatSerial(a.reward_code) : a.reward_code) : "",
          a.reward_code ? (usedMap[a.reward_code] ? "使用済み" : "未使用") : ""
        );
      }
      lines.push(row.map(esc).join(","));
    }
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `survey_${survey.slug}_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const copyLink = async () => {
    if (survey && (await copyText(surveyUrl(survey.slug)))) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  if (loading || !survey) {
    return (
      <>
        <AdminHeader />
        <Loading />
      </>
    );
  }

  const url = surveyUrl(survey.slug);
  const hasReward = survey.reward_type !== "none" || rewardStats.issued > 0;

  return (
    <>
      <AdminHeader />

      <div className="admin-surveys-page">
        <div className="as-head">
          <div>
            <h2 className="as-title">{survey.title}</h2>
            <p className="as-lead">
              {survey.is_active ? "公開中" : "停止中"} ／ {rewardSummary(survey, survey.coupon_product_ids?.length ?? 0)}
            </p>
          </div>
          <div className="as-head-actions">
            <button className="btn ghost" onClick={() => nav("/admin-surveys")}>
              一覧へ戻る
            </button>
            <button className="btn" onClick={() => nav(`/admin-survey-edit/${survey.id}`)}>
              編集
            </button>
            <button className="btn primary" onClick={exportCsv} disabled={answers.length === 0}>
              CSVダウンロード
            </button>
          </div>
        </div>

        <div className="as-link">
          <a className="as-link-url" href={url} target="_blank" rel="noreferrer">
            {url}
          </a>
          <div className="as-link-actions">
            <button className="btn tiny" onClick={copyLink}>
              {copied ? "コピーしました ✓" : "リンクをコピー"}
            </button>
          </div>
        </div>

        <div className="as-stats">
          <div className="as-stat">
            <span className="as-stat-label">回答数</span>
            <span className="as-stat-value">{answers.length}</span>
          </div>
          <div className="as-stat">
            <span className="as-stat-label">{hasReward ? "報酬の発行数" : "会員の回答"}</span>
            <span className="as-stat-value">
              {hasReward ? rewardStats.issued : answers.filter((a) => a.user_id).length}
            </span>
          </div>
          <div className="as-stat is-on">
            <span className="as-stat-label">{hasReward ? "報酬の使用済み" : "ゲストの回答"}</span>
            <span className="as-stat-value">
              {hasReward ? rewardStats.used : answers.filter((a) => !a.user_id).length}
            </span>
          </div>
        </div>

        <div className="asr-tabs">
          <button className={`asr-tab ${tab === "summary" ? "active" : ""}`} onClick={() => setTab("summary")}>
            質問ごとの集計
          </button>
          <button className={`asr-tab ${tab === "list" ? "active" : ""}`} onClick={() => setTab("list")}>
            個別の回答（{answers.length}）
          </button>
        </div>

        {answers.length === 0 ? (
          <div className="as-empty">
            <p>まだ回答がありません。上のリンクを配って回答を集めましょう。</p>
          </div>
        ) : tab === "summary" ? (
          questions.map((q, i) => {
            if (isChoice(q.type)) {
              const { rows, answered } = choiceCounts(q);
              const base = q.type === "multi" ? answered : rows.reduce((s, [, n]) => s + n, 0);
              return (
                <section className="asr-q" key={q.id}>
                  <div className="asr-q-head">
                    <span className="asr-q-no">{i + 1}</span>
                    <h3 className="asr-q-label">{q.label}</h3>
                    <span className="asr-q-sub">
                      {q.type === "multi" ? "複数選択" : "単一選択"}・回答 {answered}件
                    </span>
                  </div>
                  <div className="asr-bars">
                    {rows.map(([opt, n]) => {
                      const pct = base > 0 ? Math.round((n / base) * 100) : 0;
                      return (
                        <div className="asr-bar-row" key={opt}>
                          <span className="asr-bar-label">{opt}</span>
                          <span className="asr-bar">
                            <span className="asr-bar-fill" style={{ width: `${pct}%` }} />
                          </span>
                          <span className="asr-bar-num">
                            {n}件・{pct}%
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            }
            const texts = textAnswers(q);
            return (
              <section className="asr-q" key={q.id}>
                <div className="asr-q-head">
                  <span className="asr-q-no">{i + 1}</span>
                  <h3 className="asr-q-label">{q.label}</h3>
                  <span className="asr-q-sub">記述・回答 {texts.length}件</span>
                </div>
                {texts.length === 0 ? (
                  <p className="asr-none">回答はありません</p>
                ) : (
                  <ul className="asr-texts">
                    {texts.map((x) => (
                      <li key={x.id}>
                        {x.t}
                        <time>{jstDateTime(x.at)}</time>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })
        ) : (
          answers.map((a, idx) => (
            <div className="asr-resp" key={a.id}>
              <div className="asr-resp-head">
                <b>#{answers.length - idx}</b>
                <span>{jstDateTime(a.created_at)}</span>
                <span>{a.user_id ? "会員" : "ゲスト"}</span>
                {a.reward_code && (
                  <span className={`asr-reward ${usedMap[a.reward_code] ? "used" : ""}`}>
                    {a.reward_type === "points" ? `${a.reward_points ?? ""}pt` : "クーポン"}
                    <code>{a.reward_type === "points" ? formatSerial(a.reward_code) : a.reward_code}</code>
                    {usedMap[a.reward_code] ? "使用済み" : "未使用"}
                  </span>
                )}
              </div>
              <dl>
                {questions.map((q) => (
                  <div key={q.id}>
                    <dt>{q.label}</dt>
                    <dd>{asText(a.answers?.[q.id]) || "—"}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))
        )}
      </div>
    </>
  );
}
