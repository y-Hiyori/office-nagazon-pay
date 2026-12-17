import { useEffect, useMemo, useState } from "react";
import AdminHeader from "../components/AdminHeader";
import { supabase } from "../lib/supabase";
import "./AdminCouponRewardsPage.css";
import { appDialog } from "../lib/appDialog";
import Loading from "../components/Loading";
import { GAME_KINDS, GAME_LABEL, REWARD_TARGET_LABEL, type GameKind } from "./game/lib/arcadeApi";

type Reward = {
  id: string;
  is_active: boolean;
  store_name: string;
  store_info: string;
  product_name: string;
  score_threshold: number;
  coupon_title: string;
  description: string;
  valid_from: string | null;
  valid_to: string | null;
  redeem_password_hash: string | null;
  difficulty: string;
  coupon_code: string;
  display_mode: string;
  reward_points: number | null;
  created_at: string;
  updated_at: string;
};

type RewardForm = Omit<Reward, "id" | "created_at" | "updated_at" | "redeem_password_hash"> & {
  redeem_password: string; // UI入力（平文はDBに保存しない）
};

const MODE_LABEL: Record<string, string> = {
  qr: "QRコード",
  code: "割引クーポンのコード",
  points: "ポイントコード",
};

const isGame = (v: string): v is GameKind => (GAME_KINDS as string[]).includes(v);

const emptyForm: RewardForm = {
  is_active: true,
  store_name: "",
  store_info: "",
  product_name: "",
  score_threshold: 1000,
  coupon_title: "クーポン",
  description: "",
  valid_from: null,
  valid_to: null,
  difficulty: "swing",
  coupon_code: "",
  display_mode: "qr",
  reward_points: 10,
  redeem_password: "",
};

function toLocalInput(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes(),
  )}`;
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function isValidPw(pw: string) {
  return pw.trim().length >= 4;
}

function formatYMDHM(iso?: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function AdminCouponRewardsPage() {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<Reward[]>([]);
  const [outLabels, setOutLabels] = useState<Map<string, string>>(new Map());
  const [form, setForm] = useState<RewardForm>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // ✅ 編集時：パスワード変更するかどうかを明示
  const [changePw, setChangePw] = useState<boolean>(true); // 新規は必ずtrue
  const isEditing = useMemo(() => Boolean(editingId), [editingId]);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase.from("coupon_rewards_admin").select("*").order("created_at", { ascending: false });

    if (error) {
      console.error(error);
      setRows([]);
      setLoading(false);
      return;
    }

    setRows((data ?? []) as Reward[]);

    // 期限切れ／開始前をマーク（一覧に表示）
    const now = Date.now();
    const labels = new Map<string, string>();
    for (const r of (data ?? []) as Reward[]) {
      const vt = r.valid_to ? new Date(r.valid_to).getTime() : null;
      const vf = r.valid_from ? new Date(r.valid_from).getTime() : null;
      if (r.is_active && vt !== null && vt < now) labels.set(r.id, "期限切れ");
      else if (r.is_active && vf !== null && vf > now) labels.set(r.id, "開始前");
    }
    setOutLabels(labels);

    setLoading(false);
  };

  useEffect(() => {
    document.body.classList.add("adminRewardsBody");
    void load();
    return () => document.body.classList.remove("adminRewardsBody");
  }, []);

  const reset = () => {
    setForm(emptyForm);
    setEditingId(null);
    setChangePw(true);
  };

  const onEdit = (r: Reward) => {
    setEditingId(r.id);
    setForm({
      is_active: r.is_active,
      store_name: r.store_name,
      store_info: r.store_info,
      product_name: r.product_name,
      score_threshold: r.score_threshold,
      coupon_title: r.coupon_title,
      description: r.description,
      valid_from: r.valid_from,
      valid_to: r.valid_to,
      difficulty: r.difficulty ?? "any",
      coupon_code: r.coupon_code ?? "",
      display_mode: r.display_mode ?? "qr",
      reward_points: r.reward_points ?? 10,
      redeem_password: "",
    });

    // ✅ 編集時は「変更しない」が基本（ミス防止）
    setChangePw(false);

    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const onDelete = async (id: string) => {
    const ok = await appDialog.confirm({
      title: "削除確認",
      message: "このクーポン設定を削除しますか？（元に戻せません）",
      okText: "削除する",
      cancelText: "キャンセル",
    });
    if (!ok) return;

    const { error } = await supabase.from("coupon_rewards").delete().eq("id", id);
    if (error) {
      await appDialog.alert({ title: "削除エラー", message: String(error.message), okText: "OK" });
      return;
    }
    await load();
  };

  const onSave = async () => {
    try {
      setSaving(true);

      if (!form.store_name.trim()) {
        await appDialog.alert({
          title: "入力不足",
          message: "店名は必須です。",
          okText: "OK",
        });
        return;
      }

      // ポイントコードはお店で確認しないので、パスワードは使わない（推測できない値を自動で入れる）
      const isPoints = form.display_mode === "points";
      const wasPoints = rows.find((r) => r.id === editingId)?.display_mode === "points";
      const pw = isPoints ? crypto.randomUUID() : form.redeem_password.trim();

      if (isEditing && wasPoints && !isPoints && !changePw) {
        await appDialog.alert({
          title: "入力不足",
          message: "ポイントコードから変える場合は、店舗用パスワードも設定してください。",
          okText: "OK",
        });
        setChangePw(true);
        return;
      }

      // ✅ 新規は必須 / 編集は changePw=true のときのみ必須
      if (!isEditing) {
        if (!isValidPw(pw)) {
          await appDialog.alert({
            title: "入力不足",
            message: "新規作成は店舗用パスワードが必須です（4文字以上）",
            okText: "OK",
          });
          return;
        }
      } else {
        if (changePw && !isValidPw(pw)) {
          await appDialog.alert({
            title: "入力不足",
            message: "パスワードを変更する場合は4文字以上で入力してください。",
            okText: "OK",
          });
          return;
        }
      }

      // ✅ 表示方法が「コード」なら割引クーポンの選択が必須
      if (form.display_mode === "code" && !form.coupon_code.trim()) {
        await appDialog.alert({
          title: "入力不足",
          message: "表示方法が「割引クーポンのコード」の場合、割引クーポンを選んでください。",
          okText: "OK",
        });
        return;
      }

      if (form.display_mode === "points") {
        const pt = Number(form.reward_points);
        if (!Number.isInteger(pt) || pt < 1 || pt > 10000 || !isGame(form.difficulty)) {
          await appDialog.alert({
            title: "入力不足",
            message: "ポイントコードの場合は、対象のゲームを選び、ポイント数を1〜10000の整数で入力してください。",
            okText: "OK",
          });
          return;
        }
      }

      // ✅ 保存前要約（ミス防止）
      const summary = [
        `状態：${form.is_active ? "ON（配布）" : "OFF（停止）"}`,
        `店名：${form.store_name}`,
        `対象のゲーム：${REWARD_TARGET_LABEL[form.difficulty] ?? form.difficulty}`,
        `しきい値：${form.score_threshold} 点`,
        `表示方法：${MODE_LABEL[form.display_mode] ?? form.display_mode}`,
        ...(form.display_mode === "code"
          ? [`割引クーポン：${form.coupon_code.trim() || "（未設定）"}`]
          : []),
        ...(form.display_mode === "points" ? [`ポイント数：${form.reward_points} pt（1人1回）`] : []),
        `タイトル：${form.coupon_title || "—"}`,
        `期間：${formatYMDHM(form.valid_from)} 〜 ${formatYMDHM(form.valid_to)}`,
        `店舗パスワード：${isPoints ? "使いません" : !isEditing ? "新規設定" : changePw ? "変更する" : "変更しない"}`,
      ].join("\n");

      const ok = await appDialog.confirm({
        title: isEditing ? "更新確認" : "作成確認",
        message: `この内容で保存しますか？\n\n${summary}`,
        okText: "保存する",
        cancelText: "キャンセル",
      });
      if (!ok) return;

      const basePayload = {
        is_active: form.is_active,
        store_name: form.store_name,
        store_info: form.store_info,
        product_name: form.product_name,
        score_threshold: form.score_threshold,
        coupon_title: form.coupon_title,
        description: form.description,
        valid_from: form.valid_from,
        valid_to: form.valid_to,
        difficulty: form.difficulty,
        display_mode: form.display_mode,
        coupon_code: form.display_mode === "code" ? form.coupon_code.trim() : "",
        reward_points: form.display_mode === "points" ? Number(form.reward_points) : null,
      };

      let payload: Record<string, unknown> = basePayload;

      // ✅ パスワード更新は「新規」or「編集で changePw=true」のときだけ
      if (!isEditing || (changePw && !isPoints)) {
        payload = {
          ...basePayload,
          redeem_password_hash: await sha256Hex(pw),
        };
      }

      if (isEditing) {
        const { error } = await supabase.from("coupon_rewards").update(payload).eq("id", editingId!);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("coupon_rewards").insert(payload);
        if (error) throw error;
      }

      await load();
      reset();

      await appDialog.alert({
        title: "保存完了",
        message: "保存しました。",
        okText: "OK",
      });
    } catch (e: unknown) {
      const msg = typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
      await appDialog.alert({
        title: "保存エラー",
        message: msg,
        okText: "OK",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="adminRewardsPageRoot">
      <AdminHeader />
      <div className="adminHeaderSpacer" />

      <main className="adminRewardsMain">
        <div className="adminRewardsWrap">
          <div className="adminRewardsHead">
            <div>
              <h1 className="adminRewardsTitle">クーポン配布設定</h1>
              <p className="adminRewardsSub">
                ゲームスコアに応じて配布されるクーポン報酬（coupon_rewards）を管理します。
                <br />
                店舗用パスワードは <b>報酬ごと</b> に設定され、クーポン受け取り（redeem）時に照合されます。
              </p>
            </div>

            <div className="adminRewardsPill" title="管理者のみ操作可能">
              <span className="dot" />
              管理画面
            </div>
          </div>

          <div className="adminRewardsGrid">
            {/* ===== 左：フォーム ===== */}
            <section className="panel">
              <div className="panelHead">
                <div className="panelHeadLeft">
                  <h2>{isEditing ? "編集" : "新規作成"}</h2>
                  <div className="panelSub">必須：店名 /（新規は店舗パスワード）</div>
                </div>

                {isEditing ? (
                  <div className="panelHeadRight">
                    <span className="pill">編集ID：{editingId}</span>
                  </div>
                ) : null}
              </div>

              <div className="form">
                {/* 有効 */}
                <div className="field">
                  <div className="fieldLabel">配布状態</div>
                  <div className="switchRow">
                    <label className="switch" aria-label="有効/無効">
                      <input
                        type="checkbox"
                        checked={form.is_active}
                        onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
                      />
                      <span className="slider" />
                    </label>
                    <div className="switchText">{form.is_active ? "ON（配布中）" : "OFF（停止中）"}</div>
                  </div>
                </div>

                <div className="formRow">
                  <label className="field">
                    <div className="fieldLabel">
                      店名 <span className="req">必須</span>
                    </div>
                    <input
                      className="input"
                      value={form.store_name}
                      onChange={(e) => setForm((p) => ({ ...p, store_name: e.target.value }))}
                      placeholder="例：NAGAZON 三宮店"
                    />
                  </label>

                  <label className="field">
                    <div className="fieldLabel">配布スコア（以上）</div>
                    <input
                      className="input"
                      type="number"
                      min={0}
                      value={form.score_threshold}
                      onChange={(e) => setForm((p) => ({ ...p, score_threshold: Number(e.target.value || 0) }))}
                    />
                  </label>
                </div>

                <div className="formRow">
                  <label className="field">
                    <div className="fieldLabel">対象のゲーム</div>
                    <select
                      className="input"
                      value={form.difficulty}
                      onChange={(e) => setForm((p) => ({ ...p, difficulty: e.target.value }))}
                    >
                      {GAME_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {GAME_LABEL[k]}
                        </option>
                      ))}
                      {isGame(form.difficulty) ? null : (
                        <option value={form.difficulty}>{REWARD_TARGET_LABEL[form.difficulty] ?? form.difficulty}</option>
                      )}
                    </select>
                  </label>

                  <label className="field">
                    <div className="fieldLabel">お客様への表示方法</div>
                    <select
                      className="input"
                      value={form.display_mode}
                      onChange={(e) => setForm((p) => ({ ...p, display_mode: e.target.value }))}
                    >
                      <option value="qr">QRコード（従来）</option>
                      <option value="code">割引クーポンのコード</option>
                      <option value="points">ポイントコード（会員・1人1回）</option>
                    </select>
                  </label>
                </div>

                {form.display_mode === "qr" ? (
                  <div className="miniNote">
                    ※QRコードを表示します。店舗スタッフが読み取って「受け取り完了」で確定します。
                  </div>
                ) : form.display_mode === "points" ? (
                  <label className="field">
                    <div className="fieldLabel">
                      ポイント数 <span className="req">必須</span>
                    </div>
                    <input
                      className="input"
                      type="number"
                      min={1}
                      max={10000}
                      value={form.reward_points ?? ""}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, reward_points: e.target.value ? Number(e.target.value) : null }))
                      }
                    />
                    <div className="miniNote">
                      ※1人に1つ、1回だけ使えるコードを自動で作って表示します。会員ページの「ポイントコード入力」で入力するとポイントが付きます。受け取りにはログインが必要です。
                    </div>
                  </label>
                ) : (
                  <label className="field">
                    <div className="fieldLabel">
                      割引クーポンのコード <span className="req">必須</span>
                    </div>
                    <input
                      className="input"
                      value={form.coupon_code}
                      onChange={(e) => setForm((p) => ({ ...p, coupon_code: e.target.value }))}
                      placeholder="例：NAGAZON0909"
                    />
                    <div className="miniNote">
                      ※「クーポン管理」で作成したクーポンのコードを入力してください。お客様のクーポン画面にこのコードを表示し、購入時（お会計）に入力すると割引が受けられます。
                    </div>
                  </label>
                )}

                <label className="field">
                  <div className="fieldLabel">店情報</div>
                  <textarea
                    className="textarea"
                    value={form.store_info}
                    onChange={(e) => setForm((p) => ({ ...p, store_info: e.target.value }))}
                    placeholder="住所 / 営業時間 / 注意事項など"
                  />
                </label>

                <label className="field">
                  <div className="fieldLabel">クーポンタイトル</div>
                  <input
                    className="input"
                    value={form.coupon_title}
                    onChange={(e) => setForm((p) => ({ ...p, coupon_title: e.target.value }))}
                    placeholder="例：ドリンク割引クーポン"
                  />
                </label>

                <label className="field">
                  <div className="fieldLabel">説明</div>
                  <textarea
                    className="textarea"
                    value={form.description}
                    onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                    placeholder="例：会計時に提示。1回限り。"
                  />
                </label>

                {/* ✅ パスワード：編集時は「変更する/しない」を明示 */}
                <div className="field" style={form.display_mode === "points" ? { display: "none" } : undefined}>
                  <div className="fieldLabel">
                    店舗用パスワード{" "}
                    {!isEditing ? <span className="req">必須</span> : <span className="hint">（報酬ごとに設定）</span>}
                  </div>

                  {isEditing ? (
                    <div className="pwModeRow">
                      <label className={`pwMode ${!changePw ? "on" : ""}`}>
                        <input
                          type="radio"
                          name="pwMode"
                          checked={!changePw}
                          onChange={() => {
                            setChangePw(false);
                            setForm((p) => ({ ...p, redeem_password: "" }));
                          }}
                        />
                        変更しない
                      </label>

                      <label className={`pwMode ${changePw ? "on" : ""}`}>
                        <input type="radio" name="pwMode" checked={changePw} onChange={() => setChangePw(true)} />
                        変更する
                      </label>
                    </div>
                  ) : null}

                  <input
                    className="input"
                    type="password"
                    value={form.redeem_password}
                    onChange={(e) => setForm((p) => ({ ...p, redeem_password: e.target.value }))}
                    placeholder={!isEditing ? "例：1234（4文字以上）" : changePw ? "新しいパスワード（4文字以上）" : "変更しない場合は入力不要"}
                    autoComplete="new-password"
                    disabled={isEditing && !changePw}
                  />

                  {isEditing && !changePw ? (
                    <div className="miniNote">※「変更しない」を選ぶと、既存のパスワードをそのまま維持します。</div>
                  ) : (
                    <div className="miniNote">※パスワードは平文保存しません（SHA-256でハッシュ化して保存）。</div>
                  )}
                </div>

                <div className="formRow">
                  <label className="field">
                    <div className="fieldLabel">有効開始（任意）</div>
                    <input
                      className="input"
                      type="datetime-local"
                      value={form.valid_from ? toLocalInput(form.valid_from) : ""}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          valid_from: e.target.value ? new Date(e.target.value).toISOString() : null,
                        }))
                      }
                    />
                  </label>

                  <label className="field">
                    <div className="fieldLabel">有効終了（任意）</div>
                    <input
                      className="input"
                      type="datetime-local"
                      value={form.valid_to ? toLocalInput(form.valid_to) : ""}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          valid_to: e.target.value ? new Date(e.target.value).toISOString() : null,
                        }))
                      }
                    />
                  </label>
                </div>

                <div className="actions">
                  <button type="button" className="btn ghost" onClick={reset} disabled={saving}>
                    リセット
                  </button>
                  <button type="button" className="btn primary" onClick={onSave} disabled={saving}>
                    {saving ? <><span className="btn-spinner" />保存中…</> : isEditing ? "更新する" : "作成する"}
                  </button>
                </div>
              </div>
            </section>

            {/* ===== 右：一覧 ===== */}
            <section className="panel">
              <div className="panelHead">
                <div className="panelHeadLeft">
                  <h2>一覧</h2>
                  <div className="panelSub">全 {rows.length} 件</div>
                </div>
              </div>

              <div className="list">
                {loading ? (
                  <Loading />
                ) : rows.length === 0 ? (
                  <div className="empty">まだありません</div>
                ) : (
                  rows.map((r) => (
                    <div className="item" key={r.id}>
                      <div className="itemLeft">
                        <div className="itemTop">
                          <div className="itemTitle" title={`${r.store_name} / ${r.product_name}`}>
                            {r.store_name}
                            <span className="sep">/</span>
                            {r.product_name}
                          </div>
                          <div className={`status ${r.is_active ? "on" : "off"}`}>{r.is_active ? "ON" : "OFF"}</div>
                        </div>

                        <div className="itemMeta">
                          <div className="metaChip">ゲーム：{REWARD_TARGET_LABEL[r.difficulty] ?? r.difficulty}</div>
                          <div className="metaChip">表示：{MODE_LABEL[r.display_mode] ?? "QRコード"}</div>
                          {outLabels.has(r.id) ? (
                            <div className="metaChip ng">{outLabels.get(r.id)}</div>
                          ) : null}
                          <div className="metaChip">しきい値：{r.score_threshold}</div>
                          <div className="metaChip">{r.coupon_title}</div>
                          {r.display_mode === "code" && r.coupon_code ? (
                            <div className="metaChip">コード：{r.coupon_code}</div>
                          ) : null}
                          {r.display_mode === "points" ? <div className="metaChip">{r.reward_points} pt</div> : null}
                          <div className={`metaChip ${r.redeem_password_hash ? "ok" : "ng"}`}>
                            店舗PW：{r.redeem_password_hash ? "設定済み" : "未設定"}
                          </div>
                          <div className="metaChip">
                            期限：{formatYMDHM(r.valid_from)} 〜 {formatYMDHM(r.valid_to)}
                          </div>
                        </div>
                      </div>

                      <div className="itemRight">
                        <button type="button" className="btn small" onClick={() => onEdit(r)}>
                          編集
                        </button>
                        <button type="button" className="btn small danger" onClick={() => onDelete(r.id)}>
                          削除
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="note">
                ※動かない場合：coupon_rewards の RLS が「管理者のみ select/insert/update/delete」になっているか確認。
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}