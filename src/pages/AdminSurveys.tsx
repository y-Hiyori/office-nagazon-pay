// src/pages/AdminSurveys.tsx
// アンケート管理：一覧（リンクの確認・コピー・QR、回答数、公開/停止）
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import QRCode from "react-qr-code";
import { supabase } from "../lib/supabase";
import { appDialog } from "../lib/appDialog";
import AdminHeader from "../components/AdminHeader";
import Loading from "../components/Loading";
import {
  copyText,
  jstDateTime,
  rewardSummary,
  surveyUrl,
  type SurveyRow,
} from "../lib/surveys";
import "./AdminSurveys.css";

export default function AdminSurveys() {
  const nav = useNavigate();
  const [rows, setRows] = useState<SurveyRow[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [qrFor, setQrFor] = useState<SurveyRow | null>(null);

  // 一覧と回答数を取得（stateは呼び出し側で更新）
  const fetchAll = async () => {
    const { data, error } = await supabase
      .from("surveys")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error(error);
      await appDialog.alert({
        title: "読み込みに失敗しました",
        message:
          "アンケートを読み込めませんでした。\nSupabase で supabase_v53_dynamic_surveys.sql を実行済みか確認してください。",
      });
      return null;
    }

    const { data: ans } = await supabase.from("survey_answers").select("survey_id");
    const c: Record<string, number> = {};
    for (const a of (ans ?? []) as { survey_id: string }[]) c[a.survey_id] = (c[a.survey_id] ?? 0) + 1;
    return { rows: (data ?? []) as SurveyRow[], counts: c };
  };

  const apply = (r: Awaited<ReturnType<typeof fetchAll>>) => {
    if (r) {
      setRows(r.rows);
      setCounts(r.counts);
    }
    setLoading(false);
  };

  const load = async () => {
    setLoading(true);
    apply(await fetchAll());
  };

  useEffect(() => {
    let alive = true;
    fetchAll().then((r) => {
      if (alive) apply(r);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stats = useMemo(() => {
    const active = rows.filter((r) => r.is_active).length;
    const answers = Object.values(counts).reduce((a, b) => a + b, 0);
    return { total: rows.length, active, answers };
  }, [rows, counts]);

  const copyLink = async (r: SurveyRow) => {
    const ok = await copyText(surveyUrl(r.slug));
    if (ok) {
      setCopiedId(r.id);
      window.setTimeout(() => setCopiedId((v) => (v === r.id ? null : v)), 1600);
    } else {
      await appDialog.alert({ message: "コピーできませんでした。リンクを長押ししてコピーしてください。" });
    }
  };

  const toggleActive = async (r: SurveyRow) => {
    setBusyId(r.id);
    const next = !r.is_active;
    const { error } = await supabase
      .from("surveys")
      .update({ is_active: next, updated_at: new Date().toISOString() })
      .eq("id", r.id);
    setBusyId(null);
    if (error) {
      await appDialog.alert({ message: "更新に失敗しました: " + error.message });
      return;
    }
    setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, is_active: next } : x)));
  };

  const remove = async (r: SurveyRow) => {
    const n = counts[r.id] ?? 0;
    const ok = await appDialog.confirm({
      title: "削除確認",
      message:
        `「${r.title}」を削除しますか？\n` +
        `回答 ${n}件も一緒に削除され、元に戻せません。\n` +
        "（発行済みのクーポン・ポイントコードはそのまま使えます）\n" +
        "回答を残したい場合は「停止する」を使ってください。",
      okText: "削除する",
      cancelText: "キャンセル",
    });
    if (!ok) return;
    setBusyId(r.id);
    const { error } = await supabase.from("surveys").delete().eq("id", r.id);
    setBusyId(null);
    if (error) {
      await appDialog.alert({ message: "削除に失敗しました: " + error.message });
      return;
    }
    setRows((prev) => prev.filter((x) => x.id !== r.id));
  };

  return (
    <>
      <AdminHeader />

      <div className="admin-surveys-page">
        <div className="as-head">
          <div>
            <h2 className="as-title">アンケート管理</h2>
            <p className="as-lead">
              アンケートを作成すると回答ページのリンクが発行されます。回答結果の確認、回答後の報酬（クーポン／ポイント）もここで設定します。
            </p>
          </div>
          <div className="as-head-actions">
            <button className="btn primary" onClick={() => nav("/admin-survey-new")}>
              ＋ アンケートを作成
            </button>
            <button className="btn ghost" onClick={() => void load()}>
              更新
            </button>
          </div>
        </div>

        <div className="as-stats">
          <div className="as-stat">
            <span className="as-stat-label">アンケート数</span>
            <span className="as-stat-value">{stats.total}</span>
          </div>
          <div className="as-stat is-on">
            <span className="as-stat-label">公開中</span>
            <span className="as-stat-value">{stats.active}</span>
          </div>
          <div className="as-stat">
            <span className="as-stat-label">のべ回答数</span>
            <span className="as-stat-value">{stats.answers}</span>
          </div>
        </div>

        {loading ? (
          <Loading />
        ) : rows.length === 0 ? (
          <div className="as-empty">
            <p>まだアンケートがありません。</p>
            <button className="btn primary" onClick={() => nav("/admin-survey-new")}>
              ＋ 最初のアンケートを作成
            </button>
          </div>
        ) : (
          <div className="as-list">
            {rows.map((r) => {
              const url = surveyUrl(r.slug);
              const n = counts[r.id] ?? 0;
              return (
                <div className="as-card" key={r.id}>
                  <div className="as-card-top">
                    <span className={`as-pill ${r.is_active ? "on" : "off"}`}>
                      {r.is_active ? "公開中" : "停止中"}
                    </span>
                    <span className={`as-tag reward-${r.reward_type}`}>
                      {r.reward_type === "coupon" ? "🎟 クーポン" : r.reward_type === "points" ? "💰 ポイント" : "報酬なし"}
                    </span>
                    {r.require_login && <span className="as-tag">ログイン必須</span>}
                    <span className="as-count">
                      回答 <b>{n}</b>件
                    </span>
                  </div>

                  <h3 className="as-card-title">{r.title}</h3>
                  <p className="as-card-meta">
                    質問 {r.questions?.length ?? 0}問 ／ {rewardSummary(r, r.coupon_product_ids?.length ?? 0)}
                    <br />
                    作成 {jstDateTime(r.created_at)}
                  </p>

                  <div className="as-link">
                    <a className="as-link-url" href={url} target="_blank" rel="noreferrer">
                      {url}
                    </a>
                    <div className="as-link-actions">
                      <button className="btn tiny" onClick={() => copyLink(r)}>
                        {copiedId === r.id ? "コピーしました ✓" : "リンクをコピー"}
                      </button>
                      <button className="btn tiny ghost" onClick={() => setQrFor(r)}>
                        QR
                      </button>
                    </div>
                  </div>

                  <div className="as-card-actions">
                    <button className="btn tiny primary" onClick={() => nav(`/admin-survey-results/${r.id}`)}>
                      回答結果を見る
                    </button>
                    <button className="btn tiny" onClick={() => nav(`/admin-survey-edit/${r.id}`)}>
                      編集
                    </button>
                    <button className="btn tiny" disabled={busyId === r.id} onClick={() => toggleActive(r)}>
                      {r.is_active ? "停止する" : "公開する"}
                    </button>
                    <button className="btn tiny danger" disabled={busyId === r.id} onClick={() => remove(r)}>
                      削除
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {qrFor && (
        <div className="as-qr-overlay" onClick={() => setQrFor(null)} role="presentation">
          <div className="as-qr-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h3 className="as-qr-title">{qrFor.title}</h3>
            <div className="as-qr-code">
              <QRCode value={surveyUrl(qrFor.slug)} size={220} />
            </div>
            <p className="as-qr-url">{surveyUrl(qrFor.slug)}</p>
            <button className="btn primary" onClick={() => setQrFor(null)}>
              閉じる
            </button>
          </div>
        </div>
      )}
    </>
  );
}
