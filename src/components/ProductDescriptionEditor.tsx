// src/components/ProductDescriptionEditor.tsx
// 管理画面：商品説明を入力して保存する（保存するとすぐ商品ページに反映。デプロイ不要）
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import "./ProductDescriptionEditor.css";

export const DESCRIPTION_MAX = 2000;

type Props = {
  productId: number;
  productName: string;
  disabled?: boolean;
  onSaved?: (text: string | null) => void;
};

export default function ProductDescriptionEditor({ productId, productName, disabled, onSaved }: Props) {
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState(""); // 保存済みの内容
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setMsg("");
    setErr("");
    supabase
      .from("products_admin")
      .select("id,description")
      .eq("id", productId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) {
          console.error("description load error:", error);
          setErr(
            error.message.includes("description")
              ? "商品説明の保存場所がまだありません。Supabase で SQL（supabase_v55_product_description.sql）を実行してください。"
              : "商品説明を読み込めませんでした。"
          );
        } else {
          const v = String((data as { description?: string | null } | null)?.description ?? "");
          setSaved(v);
          setText(v);
        }
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [productId]);

  const changed = text.trim() !== saved.trim();
  const over = text.length > DESCRIPTION_MAX;

  const save = async () => {
    if (busy || !changed || over) return;
    setBusy(true);
    setMsg("");
    setErr("");
    const value = text.trim() === "" ? null : text.trim();
    const { error } = await supabase.from("products").update({ description: value }).eq("id", productId);
    setBusy(false);
    if (error) {
      console.error("description save error:", error);
      setErr(
        error.message.includes("description")
          ? "商品説明の保存場所がまだありません。Supabase で SQL（supabase_v55_product_description.sql）を実行してください。"
          : "保存できませんでした: " + error.message
      );
      return;
    }
    setSaved(value ?? "");
    setText(value ?? "");
    setMsg(value ? "保存しました。商品ページにすぐ反映されます。" : "説明を消しました。");
    onSaved?.(value);
  };

  const fieldId = `pde-${productId}`;

  return (
    <div className="pde">
      <label htmlFor={fieldId} className="pde-label">
        「{productName || `ID ${productId}`}」の説明
      </label>
      <p className="pde-hint" id={`${fieldId}-hint`}>
        味・量・アレルギー・おすすめの食べ方などを書いてください。改行はそのまま表示されます。空にして保存すると説明なしになります。
      </p>
      <textarea
        id={fieldId}
        className={`pde-textarea ${over ? "is-error" : ""}`}
        rows={7}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setMsg("");
        }}
        placeholder={"例）\nサクサク食感のチョコレート菓子です。\n内容量：12枚\nアレルギー：小麦・乳成分・大豆"}
        disabled={disabled || loading || busy}
        aria-describedby={`${fieldId}-hint ${fieldId}-count`}
        aria-invalid={over || undefined}
      />
      <div className="pde-row">
        <span className={`pde-count ${over ? "is-error" : ""}`} id={`${fieldId}-count`}>
          {text.length.toLocaleString("ja-JP")} / {DESCRIPTION_MAX.toLocaleString("ja-JP")} 文字
        </span>
        <div className="pde-actions">
          {changed && !busy && (
            <button type="button" className="pde-btn pde-btn-sub" onClick={() => setText(saved)}>
              元に戻す
            </button>
          )}
          <button
            type="button"
            className="pde-btn pde-btn-main"
            onClick={save}
            disabled={disabled || loading || busy || !changed || over}
          >
            {busy ? <><span className="btn-spinner" />保存しています…</> : changed ? "説明を保存" : "保存済み"}
          </button>
        </div>
      </div>
      <div aria-live="polite">
        {loading && <p className="pde-msg">読み込み中…</p>}
        {msg && <p className="pde-msg is-ok">✓ {msg}</p>}
        {err && <p className="pde-msg is-error">⚠ {err}</p>}
        {over && <p className="pde-msg is-error">⚠ {DESCRIPTION_MAX.toLocaleString("ja-JP")}文字以内にしてください。</p>}
      </div>
    </div>
  );
}
