// src/pages/AdminSurveyEdit.tsx
// アンケートの作成・編集（質問の組み立て＋回答報酬の設定）
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { appDialog } from "../lib/appDialog";
import AdminHeader from "../components/AdminHeader";
import Loading from "../components/Loading";
import {
  QUESTION_TYPE_LABEL,
  SLUG_RE,
  copyText,
  isChoice,
  newQuestionId,
  randomSlug,
  rewardSummary,
  surveyUrl,
  type QuestionType,
  type RewardType,
  type SurveyQuestion,
  type SurveyRow,
} from "../lib/surveys";
import "./AdminCouponEdit.css";
import "./AdminSurveyEdit.css";

type Props = { mode: "new" | "edit" };

type EditQ = SurveyQuestion & { optionsText: string };

type ProductRow = { id: number; name: string | null; is_visible: boolean | null };

const toIntOrNull = (v: string) => {
  if (v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
};

const blankQuestion = (type: QuestionType = "single"): EditQ => ({
  id: newQuestionId(),
  type,
  label: "",
  help: "",
  placeholder: "",
  required: true,
  options: [],
  optionsText: "",
});

const splitOptions = (t: string) =>
  Array.from(
    new Set(
      t
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );

export default function AdminSurveyEdit({ mode }: Props) {
  const nav = useNavigate();
  const { id: editId = "" } = useParams<{ id: string }>();

  const [loading, setLoading] = useState(mode === "edit");
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState("");
  const [answerCount, setAnswerCount] = useState(0);
  const [copied, setCopied] = useState(false);

  // 基本
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [thanks, setThanks] = useState("");
  const [slug, setSlug] = useState(() => randomSlug());
  const [isActive, setIsActive] = useState(true);
  const [requireLogin, setRequireLogin] = useState(false);

  // 質問
  const [questions, setQuestions] = useState<EditQ[]>(() => [blankQuestion("single")]);

  // 報酬
  const [rewardType, setRewardType] = useState<RewardType>("none");
  const [discountType, setDiscountType] = useState<"yen" | "percent">("yen");
  const [discountValue, setDiscountValue] = useState("");
  const [maxDiscountYen, setMaxDiscountYen] = useState("");
  const [minSubtotal, setMinSubtotal] = useState("");
  const [targetScope, setTargetScope] = useState<"all" | "products">("all");
  const [targetIds, setTargetIds] = useState<number[]>([]);
  const [validDays, setValidDays] = useState("30");
  const [rewardPoints, setRewardPoints] = useState("");

  const [products, setProducts] = useState<ProductRow[]>([]);
  const [prodSearch, setProdSearch] = useState("");

  useEffect(() => {
    const run = async () => {
      const { data: prodData } = await supabase
        .from("products")
        .select("id,name,is_visible")
        .order("id", { ascending: true });
      setProducts((prodData ?? []) as ProductRow[]);

      if (mode !== "edit") return;

      setLoading(true);
      const { data, error } = await supabase.from("surveys").select("*").eq("id", editId).single();
      if (error || !data) {
        console.error(error);
        await appDialog.alert({ message: "読み込みに失敗しました" });
        nav("/admin-surveys");
        return;
      }
      const r = data as SurveyRow;
      setTitle(r.title ?? "");
      setDescription(r.description ?? "");
      setThanks(r.thanks_message ?? "");
      setSlug(r.slug);
      setIsActive(!!r.is_active);
      setRequireLogin(!!r.require_login);
      setQuestions(
        (r.questions ?? []).map((q) => ({
          ...q,
          help: q.help ?? "",
          placeholder: q.placeholder ?? "",
          optionsText: (q.options ?? []).join("\n"),
        }))
      );
      setRewardType(r.reward_type ?? "none");
      setDiscountType(r.coupon_discount_type ?? "yen");
      setDiscountValue(r.coupon_discount_value == null ? "" : String(r.coupon_discount_value));
      setMaxDiscountYen(r.coupon_max_discount_yen == null ? "" : String(r.coupon_max_discount_yen));
      setMinSubtotal(r.coupon_min_subtotal == null ? "" : String(r.coupon_min_subtotal));
      setTargetScope(r.coupon_target_scope ?? "all");
      setTargetIds((r.coupon_product_ids ?? []).map(Number));
      setValidDays(r.coupon_valid_days == null ? "" : String(r.coupon_valid_days));
      setRewardPoints(r.reward_points == null ? "" : String(r.reward_points));

      const { count } = await supabase
        .from("survey_answers")
        .select("id", { count: "exact", head: true })
        .eq("survey_id", editId);
      setAnswerCount(count ?? 0);
      setLoading(false);
    };
    void run();
  }, [mode, editId, nav]);

  // ---------- 質問の操作 ----------
  const updateQ = (idx: number, patch: Partial<EditQ>) =>
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)));

  const moveQ = (idx: number, dir: -1 | 1) =>
    setQuestions((prev) => {
      const j = idx + dir;
      if (j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[j]] = [next[j], next[idx]];
      return next;
    });

  const removeQ = async (idx: number) => {
    const q = questions[idx];
    if (mode === "edit" && answerCount > 0) {
      const ok = await appDialog.confirm({
        title: "質問を削除",
        message: `「${q.label || "（無題の質問）"}」を削除すると、この質問への回答は結果画面に表示されなくなります。よろしいですか？`,
        okText: "削除する",
        cancelText: "戻る",
      });
      if (!ok) return;
    }
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
  };

  const duplicateQ = (idx: number) =>
    setQuestions((prev) => {
      const copy = { ...prev[idx], id: newQuestionId() };
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });

  const addQ = (type: QuestionType) => setQuestions((prev) => [...prev, blankQuestion(type)]);

  // ---------- 対象商品 ----------
  const shownProducts = useMemo(() => {
    const s = prodSearch.trim().toLowerCase();
    if (!s) return products;
    return products.filter(
      (p) => String(p.id).includes(s) || String(p.name ?? "").toLowerCase().includes(s)
    );
  }, [products, prodSearch]);

  const toggleTarget = (pid: number) =>
    setTargetIds((prev) => (prev.includes(pid) ? prev.filter((x) => x !== pid) : [...prev, pid]));

  // ---------- 検証・保存 ----------
  const rewardCfg = {
    reward_type: rewardType,
    coupon_discount_type: discountType,
    coupon_discount_value: toIntOrNull(discountValue),
    coupon_max_discount_yen: discountType === "percent" ? toIntOrNull(maxDiscountYen) : null,
    coupon_min_subtotal: toIntOrNull(minSubtotal),
    coupon_target_scope: targetScope,
    coupon_valid_days: (toIntOrNull(validDays) ?? 0) > 0 ? toIntOrNull(validDays) : null,
    reward_points: toIntOrNull(rewardPoints),
  };

  const preview = useMemo(() => {
    const parts = [
      title.trim() || "（タイトル未入力）",
      `質問 ${questions.length}問`,
      rewardSummary(rewardCfg, targetIds.length),
      requireLogin ? "ログイン必須" : "ログイン不要",
      isActive ? "公開" : "停止",
    ];
    return parts.join(" ／ ");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, questions.length, rewardType, discountType, discountValue, maxDiscountYen, minSubtotal, targetScope, targetIds.length, validDays, rewardPoints, requireLogin, isActive]);

  const validate = (): string | null => {
    if (!title.trim()) return "タイトルを入力してください";
    if (!SLUG_RE.test(slug)) return "リンクの末尾は 半角英小文字・数字・ハイフン で3〜40文字にしてください";
    if (questions.length === 0) return "質問を1つ以上追加してください";
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (!q.label.trim()) return `質問${i + 1}の文章を入力してください`;
      if (isChoice(q.type) && splitOptions(q.optionsText).length < 2)
        return `質問${i + 1}の選択肢を2つ以上入力してください（1行に1つ）`;
    }
    if (rewardType === "coupon") {
      const v = Number(discountValue);
      if (!Number.isFinite(v) || v <= 0) return "クーポンの割引値を入力してください（1以上）";
      if (discountType === "percent" && v > 100) return "％割引は 1〜100 の範囲にしてください";
      if (validDays.trim() !== "") {
        const d = Number(validDays);
        if (!Number.isInteger(d) || d < 1 || d > 3650) return "有効日数は 1〜3650 の整数で入力してください（空欄なら期限なし）";
      }
      if (targetScope === "products" && targetIds.length === 0) return "対象商品を1つ以上選んでください";
    }
    if (rewardType === "points") {
      const p = Number(rewardPoints);
      if (!Number.isInteger(p) || p <= 0) return "配布するポイント数を入力してください（1以上の整数）";
    }
    return null;
  };

  const save = async () => {
    const err = validate();
    if (err) {
      setErrMsg(err);
      await appDialog.alert({ message: err });
      return;
    }
    setErrMsg("");
    setSaving(true);

    const cleanQuestions: SurveyQuestion[] = questions.map((q) => {
      const base: SurveyQuestion = {
        id: q.id,
        type: q.type,
        label: q.label.trim(),
        required: !!q.required,
      };
      if (q.help?.trim()) base.help = q.help.trim();
      if (!isChoice(q.type) && q.placeholder?.trim()) base.placeholder = q.placeholder.trim();
      if (isChoice(q.type)) base.options = splitOptions(q.optionsText);
      return base;
    });

    const payload = {
      title: title.trim(),
      description: description.trim(),
      thanks_message: thanks.trim(),
      slug,
      is_active: isActive,
      require_login: requireLogin,
      questions: cleanQuestions,
      ...rewardCfg,
      coupon_product_ids: targetScope === "products" ? targetIds : [],
      updated_at: new Date().toISOString(),
    };

    const res =
      mode === "new"
        ? await supabase.from("surveys").insert(payload).select("id").single()
        : await supabase.from("surveys").update(payload).eq("id", editId).select("id").single();

    setSaving(false);

    if (res.error) {
      console.error(res.error);
      const msg =
        res.error.code === "23505"
          ? "このリンク（末尾）は既に使われています。別のものにしてください。"
          : "保存に失敗しました：" + res.error.message;
      setErrMsg(msg);
      await appDialog.alert({ message: msg });
      return;
    }

    await appDialog.alert({
      title: mode === "new" ? "アンケートを作成しました" : "変更を保存しました",
      message: `回答ページのリンク：\n${surveyUrl(slug)}\n\n一覧画面でコピー・QR表示ができます。`,
    });
    nav("/admin-surveys");
  };

  const deleteSurvey = async () => {
    const ok = await appDialog.confirm({
      title: "削除確認",
      message:
        `「${title}」を削除しますか？\n回答 ${answerCount}件も一緒に削除され、元に戻せません。\n` +
        "（発行済みのクーポン・ポイントコードはそのまま使えます）",
      okText: "削除する",
      cancelText: "キャンセル",
    });
    if (!ok) return;
    const { error } = await supabase.from("surveys").delete().eq("id", editId);
    if (error) {
      await appDialog.alert({ message: "削除に失敗しました: " + error.message });
      return;
    }
    nav("/admin-surveys");
  };

  const copyLink = async () => {
    if (await copyText(surveyUrl(slug))) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  if (loading) {
    return (
      <>
        <AdminHeader />
        <Loading />
      </>
    );
  }

  return (
    <>
      <AdminHeader />

      <div className="admin-coupon-edit admin-survey-edit">
        <div className="ce-head">
          <div>
            <h2 className="ce-title">{mode === "new" ? "アンケートを作成" : "アンケートを編集"}</h2>
            <p className="ce-lead">
              質問と回答後の報酬を設定して保存すると、回答ページのリンクが使えるようになります。
            </p>
          </div>
          <button className="btn ghost" onClick={() => nav("/admin-surveys")}>
            一覧へ戻る
          </button>
        </div>

        {mode === "edit" && answerCount > 0 && (
          <div className="se-warn">
            すでに <b>{answerCount}件</b> の回答があります。質問の文章や選択肢を変えると、結果画面の集計に影響します。
          </div>
        )}

        <div className="ce-preview">
          <span className="ce-preview-label">この内容で保存</span>
          <span className="ce-preview-text">{preview}</span>
        </div>

        {/* ---------- 1. 基本 ---------- */}
        <section className="ce-card">
          <h3 className="ce-card-title">
            <span className="ce-no">1</span>基本設定
          </h3>

          <label className="ce-field">
            <span className="lab">
              タイトル<span className="req">必須</span>
            </span>
            <input
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例：新商品についてのアンケート"
              maxLength={120}
            />
          </label>

          <label className="ce-field se-gap">
            <span className="lab">説明文（任意）</span>
            <textarea
              className="input se-textarea"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="回答ページの上部に表示されます"
            />
          </label>

          <label className="ce-field se-gap">
            <span className="lab">回答後のメッセージ（任意）</span>
            <textarea
              className="input se-textarea"
              rows={2}
              value={thanks}
              onChange={(e) => setThanks(e.target.value)}
              placeholder="例：いただいたご意見は今後の商品選びに活用します。"
            />
          </label>

          <div className="ce-field se-gap">
            <span className="lab">回答ページのリンク</span>
            <div className="se-slug">
              <span className="se-slug-base">{window.location.origin}/survey/</span>
              <input
                className="input mono se-slug-input"
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                maxLength={40}
              />
            </div>
            <div className="se-slug-actions">
              <button className="btn tiny" type="button" onClick={copyLink}>
                {copied ? "コピーしました ✓" : "リンクをコピー"}
              </button>
              {mode === "new" && (
                <button className="btn tiny ghost" type="button" onClick={() => setSlug(randomSlug())}>
                  ランダムに作り直す
                </button>
              )}
            </div>
            <span className="hint">
              末尾は自由に変えられます（半角英小文字・数字・ハイフン）。
              {mode === "edit" && " 変えると、これまで配ったリンクは開けなくなります。"}
            </span>
          </div>

          <div className="ce-grid se-gap">
            <div className="ce-field">
              <span className="lab">公開・停止</span>
              <label className="check">
                <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
                <span>{isActive ? "公開中（回答を受け付けます）" : "停止中（回答できません）"}</span>
              </label>
            </div>
            <div className="ce-field">
              <span className="lab">回答できる人</span>
              <label className="check">
                <input
                  type="checkbox"
                  checked={requireLogin}
                  onChange={(e) => setRequireLogin(e.target.checked)}
                />
                <span>ログインした会員のみ（1人1回）</span>
              </label>
              <span className="hint">
                オフの場合はゲストも回答できます（ログイン中の会員はオフでも1人1回）。
                {rewardType !== "none" && !requireLogin && " 報酬つきで誰でも回答できると、同じ人が何度も回答して報酬を受け取れます。"}
              </span>
            </div>
          </div>
        </section>

        {/* ---------- 2. 質問 ---------- */}
        <section className="ce-card">
          <h3 className="ce-card-title">
            <span className="ce-no">2</span>質問（{questions.length}問）
          </h3>

          <div className="se-questions">
            {questions.map((q, i) => (
              <div className="se-q" key={q.id}>
                <div className="se-q-head">
                  <span className="se-q-no">Q{i + 1}</span>
                  <select
                    className="input se-q-type"
                    value={q.type}
                    onChange={(e) => updateQ(i, { type: e.target.value as QuestionType })}
                  >
                    {(Object.keys(QUESTION_TYPE_LABEL) as QuestionType[]).map((t) => (
                      <option key={t} value={t}>
                        {QUESTION_TYPE_LABEL[t]}
                      </option>
                    ))}
                  </select>
                  <label className="check se-q-req">
                    <input
                      type="checkbox"
                      checked={q.required}
                      onChange={(e) => updateQ(i, { required: e.target.checked })}
                    />
                    <span>必須</span>
                  </label>
                  <div className="se-q-tools">
                    <button type="button" className="se-icon" onClick={() => moveQ(i, -1)} disabled={i === 0} aria-label="上へ">
                      ↑
                    </button>
                    <button
                      type="button"
                      className="se-icon"
                      onClick={() => moveQ(i, 1)}
                      disabled={i === questions.length - 1}
                      aria-label="下へ"
                    >
                      ↓
                    </button>
                    <button type="button" className="se-icon" onClick={() => duplicateQ(i)} aria-label="複製">
                      ⧉
                    </button>
                    <button type="button" className="se-icon is-danger" onClick={() => removeQ(i)} aria-label="削除">
                      ✕
                    </button>
                  </div>
                </div>

                <input
                  className="input"
                  value={q.label}
                  onChange={(e) => updateQ(i, { label: e.target.value })}
                  placeholder="質問文（例：よく買うお菓子のジャンルは？）"
                />
                <input
                  className="input se-sub-input"
                  value={q.help ?? ""}
                  onChange={(e) => updateQ(i, { help: e.target.value })}
                  placeholder="補足説明（任意）"
                />

                {isChoice(q.type) ? (
                  <>
                    <textarea
                      className="input se-textarea"
                      rows={Math.max(3, q.optionsText.split("\n").length + 1)}
                      value={q.optionsText}
                      onChange={(e) => updateQ(i, { optionsText: e.target.value })}
                      placeholder={"選択肢を1行に1つずつ\n例：\nチョコ\nグミ\nスナック"}
                    />
                    <span className="hint">
                      選択肢 {splitOptions(q.optionsText).length}個（1行に1つ・同じものは1つにまとめます）
                    </span>
                  </>
                ) : (
                  <input
                    className="input se-sub-input"
                    value={q.placeholder ?? ""}
                    onChange={(e) => updateQ(i, { placeholder: e.target.value })}
                    placeholder="入力欄の例文（任意）"
                  />
                )}
              </div>
            ))}
          </div>

          <div className="se-add">
            <span className="lab">質問を追加</span>
            <div className="ce-quick">
              {(Object.keys(QUESTION_TYPE_LABEL) as QuestionType[]).map((t) => (
                <button key={t} type="button" className="btn tiny" onClick={() => addQ(t)}>
                  ＋ {QUESTION_TYPE_LABEL[t]}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* ---------- 3. 報酬 ---------- */}
        <section className="ce-card">
          <h3 className="ce-card-title">
            <span className="ce-no">3</span>回答後の報酬
          </h3>

          <div className="ce-radios">
            <label className={`ce-radio ${rewardType === "none" ? "is-on" : ""}`}>
              <input type="radio" checked={rewardType === "none"} onChange={() => setRewardType("none")} />
              <span className="ce-radio-body">
                <b>報酬なし</b>
                <i>回答だけを集めます</i>
              </span>
            </label>
            <label className={`ce-radio ${rewardType === "coupon" ? "is-on" : ""}`}>
              <input type="radio" checked={rewardType === "coupon"} onChange={() => setRewardType("coupon")} />
              <span className="ce-radio-body">
                <b>クーポンコード</b>
                <i>回答完了時にその人専用のコードを発行</i>
              </span>
            </label>
            <label className={`ce-radio ${rewardType === "points" ? "is-on" : ""}`}>
              <input type="radio" checked={rewardType === "points"} onChange={() => setRewardType("points")} />
              <span className="ce-radio-body">
                <b>ポイント</b>
                <i>シリアルコードを発行。アカウント画面で入力すると付与</i>
              </span>
            </label>
          </div>

          {rewardType === "coupon" && (
            <div className="se-reward">
              <div className="se-fixed">
                <span className="se-fixed-label">固定の条件</span>
                <span className="se-chip">1つのコードにつき1回限り</span>
                <span className="se-chip">ゲストも使用可</span>
                <span className="se-chip">クーポン管理に自動で追加</span>
              </div>

              <div className="ce-grid">
                <label className="ce-field">
                  <span className="lab">
                    割引タイプ<span className="req">必須</span>
                  </span>
                  <select
                    className="input"
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value as "yen" | "percent")}
                  >
                    <option value="yen">円（◯円引き）</option>
                    <option value="percent">％（◯%引き）</option>
                  </select>
                </label>
                <label className="ce-field">
                  <span className="lab">
                    割引値<span className="req">必須</span>
                  </span>
                  <input
                    className="input"
                    inputMode="numeric"
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    placeholder={discountType === "percent" ? "例：10" : "例：50"}
                  />
                  <span className="hint">{discountType === "percent" ? "10 → 10%オフ" : "50 → 50円引き"}</span>
                </label>
                {discountType === "percent" && (
                  <label className="ce-field">
                    <span className="lab">割引上限（任意）</span>
                    <input
                      className="input"
                      inputMode="numeric"
                      value={maxDiscountYen}
                      onChange={(e) => setMaxDiscountYen(e.target.value)}
                      placeholder="例：200"
                    />
                  </label>
                )}
                <label className="ce-field">
                  <span className="lab">最低小計（任意）</span>
                  <input
                    className="input"
                    inputMode="numeric"
                    value={minSubtotal}
                    onChange={(e) => setMinSubtotal(e.target.value)}
                    placeholder="例：300"
                  />
                  <span className="hint">この金額以上でないと使えません。</span>
                </label>
              </div>

              <div className="ce-field se-gap">
                <span className="lab">有効期間（発行から何日間）</span>
                <div className="ce-quick">
                  {[7, 14, 30, 90].map((d) => (
                    <button key={d} type="button" className="btn tiny" onClick={() => setValidDays(String(d))}>
                      {d}日間
                    </button>
                  ))}
                  <button type="button" className="btn tiny ghost" onClick={() => setValidDays("")}>
                    期限なし
                  </button>
                </div>
                <div className="se-days">
                  <input
                    className="input"
                    inputMode="numeric"
                    value={validDays}
                    onChange={(e) => setValidDays(e.target.value.replace(/[^0-9]/g, ""))}
                    placeholder="空欄なら期限なし"
                  />
                  <span>日間</span>
                </div>
                <span className="hint">
                  {validDays.trim()
                    ? `発行日を1日目として ${validDays}日目の 23:59 まで使えます（日本時間）。`
                    : "期限なしで発行します。"}
                </span>
              </div>

              <div className="ce-field se-gap">
                <span className="lab">対象商品</span>
                <div className="ce-radios is-inline">
                  <label className={`ce-radio ${targetScope === "all" ? "is-on" : ""}`}>
                    <input type="radio" checked={targetScope === "all"} onChange={() => setTargetScope("all")} />
                    <span className="ce-radio-body">
                      <b>全商品（ALL）</b>
                      <i>カートの小計すべてに適用</i>
                    </span>
                  </label>
                  <label className={`ce-radio ${targetScope === "products" ? "is-on" : ""}`}>
                    <input
                      type="radio"
                      checked={targetScope === "products"}
                      onChange={() => setTargetScope("products")}
                    />
                    <span className="ce-radio-body">
                      <b>対象商品を選ぶ</b>
                      <i>選んだ商品の小計にだけ適用</i>
                    </span>
                  </label>
                </div>

                {targetScope === "products" && (
                  <div className="ce-target">
                    <div className="ce-target-bar">
                      <input
                        className="input"
                        value={prodSearch}
                        onChange={(e) => setProdSearch(e.target.value)}
                        placeholder="🔍 商品名・商品IDで検索"
                      />
                      <button className="btn tiny" type="button" onClick={() => setTargetIds(shownProducts.map((p) => p.id))}>
                        表示中を全選択
                      </button>
                      <button className="btn tiny ghost" type="button" onClick={() => setTargetIds([])}>
                        選択解除
                      </button>
                      <span className="ce-target-count">選択中 {targetIds.length}商品</span>
                    </div>
                    <div className="ce-target-list">
                      {shownProducts.map((p) => (
                        <label key={p.id} className={`ce-target-row ${targetIds.includes(p.id) ? "is-on" : ""}`}>
                          <input
                            type="checkbox"
                            checked={targetIds.includes(p.id)}
                            onChange={() => toggleTarget(p.id)}
                          />
                          <span className="ce-target-id">ID {p.id}</span>
                          <span className="ce-target-name">{p.name || "(名前なし)"}</span>
                          {p.is_visible === false && <span className="ce-target-off">非表示</span>}
                        </label>
                      ))}
                      {shownProducts.length === 0 && <p className="hint">該当する商品がありません</p>}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {rewardType === "points" && (
            <div className="se-reward">
              <div className="se-fixed">
                <span className="se-fixed-label">固定の条件</span>
                <span className="se-chip">1つのコードにつき1回限り</span>
                <span className="se-chip">アカウント画面「ポイントコード入力」で受け取り</span>
              </div>
              <div className="ce-grid">
                <label className="ce-field">
                  <span className="lab">
                    配布するポイント<span className="req">必須</span>
                  </span>
                  <div className="se-days">
                    <input
                      className="input"
                      inputMode="numeric"
                      value={rewardPoints}
                      onChange={(e) => setRewardPoints(e.target.value.replace(/[^0-9]/g, ""))}
                      placeholder="例：50"
                    />
                    <span>pt</span>
                  </div>
                  <span className="hint">1pt = 1円。ゲストが回答した場合も、後で会員登録してコードを入力すれば受け取れます。</span>
                </label>
              </div>
            </div>
          )}
        </section>

        {errMsg && <p className="ce-err">{errMsg}</p>}

        <div className="ce-savebar">
          <span className="ce-savebar-text">{preview}</span>
          <div className="ce-savebar-actions">
            {mode === "edit" && (
              <>
                <button className="btn" onClick={() => nav(`/admin-survey-results/${editId}`)} disabled={saving}>
                  回答結果
                </button>
                <button className="btn danger" onClick={deleteSurvey} disabled={saving}>
                  削除
                </button>
              </>
            )}
            <button className="btn ghost" onClick={() => nav("/admin-surveys")} disabled={saving}>
              キャンセル
            </button>
            <button className="btn primary" onClick={save} disabled={saving}>
              {saving ? (
                <>
                  <span className="btn-spinner" />
                  保存中...
                </>
              ) : mode === "new" ? (
                "作成する"
              ) : (
                "変更を保存"
              )}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
