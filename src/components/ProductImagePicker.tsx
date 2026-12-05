// src/components/ProductImagePicker.tsx
// 商品画像の選択：AIで探す（候補からAIが自動で選ぶ）／写真を選ぶ／AIで文字を消す／外す
import { useRef, useState } from "react";
import {
  cleanProductImage,
  resizeImage,
  searchProductImages,
  type ImageSearchResult,
} from "../lib/productImageApi";
import "./ProductImagePicker.css";

type Props = {
  /** 検索に使う商品名 */
  name: string;
  /** 今表示している画像（無ければ null） */
  currentSrc: string | null;
  /** 画像が選ばれた（縮小済み data URL）。null は「画像を外す」 */
  onPick: (dataUrl: string | null) => Promise<void> | void;
  /** 「画像を外す」ボタンを出すか */
  canRemove?: boolean;
  disabled?: boolean;
};

export default function ProductImagePicker({ name, currentSrc, onPick, canRemove, disabled }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<ImageSearchResult | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  // AIで文字を消した結果（確認してから保存する）
  const [cleaned, setCleaned] = useState<{ before: string; after: string } | null>(null);

  const run = async (fn: () => Promise<void>) => {
    if (busy || disabled) return;
    setBusy(true);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const choose = (r: ImageSearchResult, i: number) =>
    run(async () => {
      const data = await resizeImage(r.candidates[i].dataUrl);
      await onPick(data);
      setPicked(i);
    });

  const search = () =>
    run(async () => {
      const q = name.trim();
      if (!q) throw new Error("先に商品名を入力してください。");
      setResult(null);
      setPicked(null);
      const r = await searchProductImages(q);
      setResult(r);
      if (!r.candidates.length) {
        setErr("画像が見つかりませんでした。商品名を変えるか、写真を選んでください。");
        return;
      }
      // AIのおすすめを自動で反映（違う場合は候補から選び直せる）
      if (r.best >= 0) {
        const data = await resizeImage(r.candidates[r.best].dataUrl);
        await onPick(data);
        setPicked(r.best);
      } else {
        setErr("AIが一致する画像を見つけられませんでした。候補から選ぶか、写真を選んでください。");
      }
    });

  const cleanText = () =>
    run(async () => {
      if (!currentSrc) return;
      setCleaned(null);
      const before = await resizeImage(currentSrc);
      const out = await cleanProductImage(before);
      setCleaned({ before, after: await resizeImage(out) });
    });

  const acceptCleaned = () =>
    run(async () => {
      if (!cleaned) return;
      await onPick(cleaned.after);
      setCleaned(null);
      setPicked(null);
    });

  const onFile = (file: File | undefined) => {
    if (!file) return;
    run(async () => {
      const data = await resizeImage(file);
      await onPick(data);
      setResult(null);
      setPicked(null);
    });
  };

  return (
    <div className="pip">
      <div className="pip-main">
        <div className="pip-preview">
          {currentSrc ? <img src={currentSrc} alt="" /> : <span>画像なし</span>}
          {busy && <span className="pip-busy"><span className="btn-spinner" /></span>}
        </div>
        <div className="pip-actions">
          <button type="button" className="pip-ai" disabled={busy || disabled} onClick={search}>
            {busy ? "処理中..." : "AIで画像を探す"}
          </button>
          <button
            type="button"
            className="pip-btn"
            disabled={busy || disabled}
            onClick={() => fileRef.current?.click()}
          >
            写真を選ぶ
          </button>
          {currentSrc && (
            <button
              type="button"
              className="pip-btn"
              disabled={busy || disabled}
              onClick={cleanText}
              title="「×20個」などの後から載せた文字をAIで消します（保存前に確認できます）"
            >
              文字を消す
            </button>
          )}
          {canRemove && currentSrc && (
            <button
              type="button"
              className="pip-btn pip-remove"
              disabled={busy || disabled}
              onClick={() =>
                run(async () => {
                  await onPick(null);
                  setPicked(null);
                })
              }
            >
              画像を外す
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              onFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {err && <p className="pip-err">{err}</p>}

      {cleaned && (
        <div className="pip-clean">
          <p className="pip-note">
            AIで文字を消しました。商品の形や色が変わっていないか確認してから使ってください。
          </p>
          <div className="pip-compare">
            <figure>
              <img src={cleaned.before} alt="元の画像" />
              <figcaption>元の画像</figcaption>
            </figure>
            <figure>
              <img src={cleaned.after} alt="文字を消した画像" />
              <figcaption>文字を消した画像</figcaption>
            </figure>
          </div>
          <div className="pip-clean-actions">
            <button type="button" className="pip-ai" disabled={busy || disabled} onClick={acceptCleaned}>
              この画像を使う
            </button>
            <button type="button" className="pip-btn" disabled={busy || disabled} onClick={cleanText}>
              やり直す
            </button>
            <button
              type="button"
              className="pip-btn"
              disabled={busy || disabled}
              onClick={() => setCleaned(null)}
            >
              やめる
            </button>
          </div>
        </div>
      )}

      {result && result.candidates.length > 0 && (
        <div className="pip-results">
          <p className="pip-note">
            {result.ai && result.best >= 0
              ? `AIのおすすめを反映しました${result.reason ? `（${result.reason}）` : ""}。違う場合は下から選び直してください。`
              : "候補から画像を選んでください。"}
          </p>
          <div className="pip-grid">
            {result.candidates.map((c, i) => (
              <button
                key={c.source}
                type="button"
                className={`pip-cand ${picked === i ? "is-picked" : ""}`}
                disabled={busy || disabled}
                title={c.title}
                onClick={() => choose(result, i)}
              >
                <img src={c.dataUrl} alt={c.title} />
                {i === result.best && result.ai && <span className="pip-badge">AIおすすめ</span>}
              </button>
            ))}
          </div>
          <p className="pip-credit">
            <a href="https://developer.yahoo.co.jp/sitemap/" target="_blank" rel="noreferrer">
              Webサービス by Yahoo! JAPAN
            </a>
          </p>
        </div>
      )}
    </div>
  );
}
