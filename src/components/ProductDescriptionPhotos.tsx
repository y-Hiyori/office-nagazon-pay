// src/components/ProductDescriptionPhotos.tsx
// 管理画面：商品説明の写真を追加・並べ替え・削除する（保存するとすぐ商品ページに反映）
import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { appDialog } from "../lib/appDialog";
import { addDescriptionImage, resizeImageKeepRatio, setDescriptionImages } from "../lib/productImageApi";
import "./ProductDescriptionEditor.css";

const MAX_IMAGES = 10;

type Props = {
  productId: number;
  productName: string;
  disabled?: boolean;
  onChanged?: (message: string) => void;
};

export default function ProductDescriptionPhotos({ productId, productName, disabled, onChanged }: Props) {
  const [images, setImages] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string>(""); // 処理中の内容（空なら待機中）
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setErr("");
    setMsg("");
    supabase
      .from("products_admin")
      .select("id,description_images")
      .eq("id", productId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) {
          console.error("description_images load error:", error);
          setErr(
            error.message.includes("description_images")
              ? "説明の写真の保存場所がまだありません。Supabase で SQL（supabase_v56_description_images.sql）を実行してください。"
              : "説明の写真を読み込めませんでした。"
          );
        } else {
          const list = (data as { description_images?: string[] | null } | null)?.description_images;
          setImages(Array.isArray(list) ? list : []);
        }
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [productId]);

  const done = (text: string) => {
    setMsg(text);
    onChanged?.(`「${productName || productId}」の${text}`);
  };

  const onFiles = async (files: FileList | null) => {
    if (!files || !files.length) return;
    const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (!list.length) {
      setErr("画像ファイルを選んでください。");
      return;
    }
    const room = MAX_IMAGES - images.length;
    if (room <= 0) {
      setErr(`説明の写真は1商品${MAX_IMAGES}枚までです。`);
      return;
    }
    setErr("");
    setMsg("");
    let current = images;
    try {
      for (let i = 0; i < Math.min(room, list.length); i++) {
        setBusy(`写真を追加しています…（${i + 1} / ${Math.min(room, list.length)}）`);
        const data = await resizeImageKeepRatio(list[i], 1200);
        current = await addDescriptionImage(productId, data);
        setImages(current);
      }
      done(list.length > room ? `説明の写真を${room}枚追加しました（上限${MAX_IMAGES}枚）` : "説明の写真を追加しました");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "写真を追加できませんでした。");
    } finally {
      setBusy("");
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const save = async (next: string[], label: string, text: string) => {
    setBusy(label);
    setErr("");
    setMsg("");
    try {
      setImages(await setDescriptionImages(productId, next));
      done(text);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "保存できませんでした。");
    } finally {
      setBusy("");
    }
  };

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= images.length) return;
    const next = [...images];
    [next[i], next[j]] = [next[j], next[i]];
    save(next, "並べ替えています…", "説明の写真を並べ替えました");
  };

  const remove = async (i: number) => {
    const ok = await appDialog.confirm({
      title: "写真を外す",
      message: `${i + 1}枚目の写真を説明から外します。外した写真は削除されます。よろしいですか？`,
      okText: "外す",
      cancelText: "やめる",
    });
    if (!ok) return;
    save(images.filter((_, k) => k !== i), "写真を外しています…", "説明の写真を外しました");
  };

  const locked = disabled || loading || !!busy;
  const fileId = `pdp-file-${productId}`;

  return (
    <div className="pde pdp">
      <div className="pde-label">説明の写真（{images.length} / {MAX_IMAGES}枚）</div>
      <p className="pde-hint">
        使い方の写真や成分表示などを貼れます。説明の文章の下に、ここの順番で表示されます。
      </p>

      {images.length > 0 && (
        <ol className="pdp-list">
          {images.map((u, i) => (
            <li className="pdp-item" key={u}>
              <img src={u} alt={`説明の写真 ${i + 1}枚目`} className="pdp-thumb" />
              <div className="pdp-tools">
                <span className="pdp-no">{i + 1}</span>
                <button
                  type="button"
                  className="pdp-tool"
                  onClick={() => move(i, -1)}
                  disabled={locked || i === 0}
                  aria-label={`${i + 1}枚目を前へ`}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="pdp-tool"
                  onClick={() => move(i, 1)}
                  disabled={locked || i === images.length - 1}
                  aria-label={`${i + 1}枚目を後ろへ`}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="pdp-tool is-danger"
                  onClick={() => remove(i)}
                  disabled={locked}
                  aria-label={`${i + 1}枚目を外す`}
                >
                  外す
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}

      <input
        ref={fileRef}
        id={fileId}
        type="file"
        accept="image/*"
        multiple
        className="pdp-file"
        onChange={(e) => onFiles(e.target.files)}
        disabled={locked || images.length >= MAX_IMAGES}
      />
      <label
        htmlFor={fileId}
        className={`pde-btn pde-btn-main pdp-add ${locked || images.length >= MAX_IMAGES ? "is-disabled" : ""}`}
        aria-disabled={locked || images.length >= MAX_IMAGES}
      >
        {busy ? (
          <>
            <span className="btn-spinner" />
            {busy}
          </>
        ) : (
          "＋ 写真を追加"
        )}
      </label>

      <div aria-live="polite">
        {loading && <p className="pde-msg">読み込み中…</p>}
        {msg && <p className="pde-msg is-ok">✓ {msg}。商品ページにすぐ反映されます。</p>}
        {err && <p className="pde-msg is-error">⚠ {err}</p>}
      </div>
    </div>
  );
}
