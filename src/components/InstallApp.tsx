// src/components/InstallApp.tsx — 「アプリとして使う」案内
//   variant="banner"：ホーム画面のお知らせカード（閉じると30日出さない）
//   variant="menu"  ：アカウント画面のメニュー行
import { useEffect, useState, useSyncExternalStore } from "react";
import { canPromptInstall, isIos, isStandalone, promptInstall, subscribeInstall } from "../lib/pwa";
import "./InstallApp.css";

const DISMISS_KEY = "nagazon_install_banner_closed_at";
const DISMISS_DAYS = 30;

function recentlyDismissed() {
  const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
  return at > 0 && Date.now() - at < DISMISS_DAYS * 86400000;
}

function IosGuide({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="ia-overlay" role="dialog" aria-modal="true" aria-labelledby="ia-guide-title" onClick={onClose}>
      <div className="ia-sheet" onClick={(e) => e.stopPropagation()}>
        <h2 id="ia-guide-title" className="ia-sheet-title">ホーム画面に追加する</h2>
        <ol className="ia-steps">
          <li>
            Safari の下（または上）にある <b>共有ボタン</b>
            <span className="ia-share" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M12 2l4 4-1.4 1.4L13 5.8V15h-2V5.8L9.4 7.4 8 6l4-4zm-7 9h3v2H6v7h12v-7h-2v-2h3a1 1 0 011 1v9a1 1 0 01-1 1H5a1 1 0 01-1-1v-9a1 1 0 011-1z" /></svg>
            </span>
            をタップ
          </li>
          <li>メニューを下にスクロールして <b>「ホーム画面に追加」</b> をタップ</li>
          <li>右上の <b>「追加」</b> をタップ</li>
        </ol>
        <p className="ia-note">Safari 以外のアプリ（LINE や Instagram の中のブラウザなど）では追加できません。Safari で開き直してください。</p>
        <button type="button" className="ia-primary" onClick={onClose}>わかりました</button>
      </div>
    </div>
  );
}

export default function InstallApp({ variant }: { variant: "banner" | "menu" }) {
  const canPrompt = useSyncExternalStore(subscribeInstall, canPromptInstall, () => false);
  const [standalone] = useState(isStandalone);
  const [ios] = useState(isIos);
  const [hidden, setHidden] = useState(() => variant === "banner" && recentlyDismissed());
  const [guideOpen, setGuideOpen] = useState(false);

  // すでにアプリとして開いている / 追加の方法がない端末では出さない
  if (standalone || hidden || (!canPrompt && !ios)) return null;

  const handleInstall = async () => {
    if (ios) {
      setGuideOpen(true);
      return;
    }
    const ok = await promptInstall();
    if (ok) setHidden(true);
  };

  const close = () => {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    setHidden(true);
  };

  return (
    <>
      {variant === "banner" ? (
        <section className="ia-banner" aria-label="アプリとして使う">
          <img className="ia-icon" src="/icons/icon-192.png" alt="" width={48} height={48} />
          <div className="ia-text">
            <div className="ia-title">アプリとして使えます</div>
            <div className="ia-sub">ホーム画面に追加すると、すぐに開けます</div>
          </div>
          <button type="button" className="ia-add" onClick={handleInstall}>
            {ios ? "追加方法" : "追加"}
          </button>
          <button type="button" className="ia-close" onClick={close} aria-label="閉じる">
            ×
          </button>
        </section>
      ) : (
        <button type="button" className="acc-btn" onClick={handleInstall}>
          ホーム画面に追加（アプリとして使う）
        </button>
      )}

      {guideOpen && <IosGuide onClose={() => setGuideOpen(false)} />}
    </>
  );
}
