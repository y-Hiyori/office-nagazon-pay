// src/components/HomeHero.tsx
// ホームのヒーロー。スライドは商品データから自動で作る（src/lib/homeHero.ts）。
// 画像に文字を焼き込まず、商品写真＋文字＋価格をこの画面で組み立てる。
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { buildHeroSlides, fallbackHeroSlides, type HeroSlide } from "../lib/homeHero";
import SaleCountdown from "./SaleCountdown";
import { getImageTheme, type ImageTheme } from "../lib/imageTheme";
import "./HomeHero.css";

const AUTO_MS = 6000;
const yen = (n: number) => `¥${(Number(n) || 0).toLocaleString("ja-JP")}`;

export default function HomeHero() {
  const navigate = useNavigate();
  const sliderRef = useRef<HTMLDivElement>(null);
  const [slides, setSlides] = useState<HeroSlide[] | null>(null);
  const [index, setIndex] = useState(0);
  // 触っている間・フォーカス中は自動で進めない
  const [paused, setPaused] = useState(false);
  // 商品ごとの配色（商品画像の色から自動で作る）
  const [themes, setThemes] = useState<Record<string, ImageTheme>>({});

  useEffect(() => {
    let alive = true;
    buildHeroSlides()
      .then((s) => alive && setSlides(s.length ? s : fallbackHeroSlides()))
      .catch((e) => {
        console.error("hero build error:", e);
        if (alive) setSlides(fallbackHeroSlides());
      });
    return () => {
      alive = false;
    };
  }, []);

  // スライドが決まったら、商品画像から配色を作る（できたものから順に反映）
  useEffect(() => {
    if (!slides) return;
    let alive = true;
    slides.forEach((s) => {
      if (!s.image) return;
      getImageTheme(s.image).then((t) => {
        if (alive && t) setThemes((prev) => ({ ...prev, [s.id]: t }));
      });
    });
    return () => {
      alive = false;
    };
  }, [slides]);

  const count = slides?.length ?? 0;
  const activeTheme = slides ? themes[slides[index]?.id ?? ""] : undefined;

  const goTo = useCallback((i: number) => {
    const el = sliderRef.current;
    if (!el) return;
    setIndex(i);
    el.scrollTo({ left: el.clientWidth * i, behavior: "smooth" });
  }, []);

  // 自動で次へ（動きを減らす設定の人には自動再生しない）
  useEffect(() => {
    if (count <= 1 || paused) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setTimeout(() => goTo((index + 1) % count), AUTO_MS);
    return () => window.clearTimeout(t);
  }, [index, count, paused, goTo]);

  const onScroll = () => {
    const el = sliderRef.current;
    if (!el || !el.clientWidth) return;
    const i = Math.round(el.scrollLeft / el.clientWidth);
    if (i !== index) setIndex(i);
  };

  if (!slides) {
    return (
      <section className="hh" aria-label="おすすめ">
        <div className="hh-skeleton" aria-busy="true">
          <span className="hh-sr-only">読み込み中</span>
        </div>
      </section>
    );
  }

  return (
    <section
      className={`hh ${activeTheme?.tone === "light" ? "is-light" : ""}`}
      aria-roledescription="カルーセル"
      aria-label="おすすめ"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onTouchStart={() => setPaused(true)}
      onTouchEnd={() => window.setTimeout(() => setPaused(false), 4000)}
    >
      <div className="hh-slider" ref={sliderRef} onScroll={onScroll}>
        {slides.map((s, i) => {
          const t = themes[s.id];
          const style = t
            ? ({
                "--hh-bg1": t.bg1,
                "--hh-bg2": t.bg2,
                "--hh-fg": t.fg,
                "--hh-sub": t.sub,
                "--hh-btn-bg": t.btnBg,
                "--hh-btn-fg": t.btnFg,
                "--hh-tag-bg": t.tagBg,
                "--hh-tag-fg": t.tagFg,
              } as CSSProperties)
            : undefined;
          return (
          <div
            className={`hh-slide hh-${s.kind} ${t ? `has-theme tone-${t.tone}` : ""}`}
            style={style}
            key={s.id}
            role="group"
            aria-roledescription="スライド"
            aria-label={`${i + 1} / ${count}：${s.title}`}
            aria-hidden={i !== index}
          >
            <div className="hh-body">
              <span className="hh-tag">{s.tag}</span>
              <h2 className="hh-title">{s.title}</h2>

              {s.price != null && (
                <div className="hh-price">
                  <span className="hh-price-now">{s.price === 0 ? "無料" : yen(s.price)}</span>
                  {s.wasPrice != null && <s className="hh-price-was">{yen(s.wasPrice)}</s>}
                  {s.offRate ? <span className="hh-off">{s.offRate}%OFF</span> : null}
                </div>
              )}

              <p className="hh-desc">{s.desc}</p>
              {s.kind === "sale" && s.saleEndsAt ? (
                <SaleCountdown endsAt={s.saleEndsAt} className="hh-countdown" />
              ) : null}

              <button
                type="button"
                className="hh-btn"
                tabIndex={i === index ? 0 : -1}
                onClick={() => navigate(s.link)}
              >
                {s.buttonText}
                <span aria-hidden="true"> →</span>
              </button>
            </div>

            <div className="hh-visual" aria-hidden="true">
              {s.image ? (
                <img src={s.image} alt="" loading={i === 0 ? "eager" : "lazy"} />
              ) : s.icon ? (
                <span className="hh-icon">{s.icon}</span>
              ) : (
                <span className="hh-icon">🛍️</span>
              )}
            </div>
          </div>
          );
        })}
      </div>

      {count > 1 && (
        <div className="hh-dots">
          {slides.map((s, i) => (
            <button
              key={s.id}
              type="button"
              className={`hh-dot ${i === index ? "is-active" : ""}`}
              aria-label={`${i + 1}枚目（${s.title}）を表示`}
              aria-current={i === index ? "true" : undefined}
              onClick={() => goTo(i)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
