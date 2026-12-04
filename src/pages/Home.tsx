// src/pages/Home.tsx
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import SiteHeader from "../components/SiteHeader";
import InstallApp from "../components/InstallApp";
import SiteFooter from "../components/SiteFooter";
import "./Home.css";

import { HOME_SLIDES } from "../data/homeSlides";
import { supabase } from "../lib/supabase";

// ✅ 追加：ランキング（仕様は変えない）
import RankingPanel from "./RankingPanel";
import Loading from "../components/Loading";

type NoticeRow = {
  id: string;
  title: string;
  body?: string | null;
  link_url?: string | null;
  created_at: string;
};

type NewProductRow = {
  id: number;
  name: string;
  created_at: string;
};

const fmtDate = (iso: string) => {
  try {
    const d = new Date(iso);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}/${m}/${day}`;
  } catch {
    return "";
  }
};

const SOCIALS = [
  {
    key: "youtube",
    label: "YouTube",
    href: "https://www.youtube.com/channel/UCeOK1unnDoj_56lch2ycfCw",
    img: "/assets/social/youtube.png",
  },
  {
    key: "x",
    label: "X",
    href: "https://x.com/nagatachs?ref_src=twsrc%5Egoogle%7Ctwcamp%5Eserp%7Ctwgr%5Eauthor",
    img: "/assets/social/x.png",
  },
  {
    key: "instagram",
    label: "Instagram",
    href: "https://www.instagram.com/nagazon_1/",
    img: "/assets/social/instagram.png",
  },
  {
    key: "facebook",
    label: "Facebook",
    href: "https://www.facebook.com/nagasyo/",
    img: "/assets/social/facebook.png",
  },
  {
    key: "tiktok",
    label: "TikTok",
    href: "https://www.tiktok.com/@nagazon1",
    img: "/assets/social/tiktok.png",
  },
] as const;

export default function Home() {
  const navigate = useNavigate();
  const sliderRef = useRef<HTMLDivElement>(null);

  // ✅ 表示ONだけ & 並び順
  const slides = useMemo(() => {
    return HOME_SLIDES.filter((s) => s.isVisible !== false).sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
    );
  }, []);

  const [index, setIndex] = useState(0);

  // ✅ 自動スクロール（7秒）
  useEffect(() => {
    if (!slides.length) return;
    const timer = window.setInterval(() => {
      const next = (index + 1) % slides.length;
      setIndex(next);
      sliderRef.current?.scrollTo({
        left: sliderRef.current.clientWidth * next,
        behavior: "smooth",
      });
    }, 7000);

    return () => window.clearInterval(timer);
  }, [index, slides.length]);

  // ✅ 手動スクロールでも index 更新
  const onScroll = () => {
    if (!sliderRef.current) return;
    const i = Math.round(
      sliderRef.current.scrollLeft / sliderRef.current.clientWidth
    );
    setIndex(i);
  };

  // ===== お知らせ（Supabase） =====
  const [noticeLoading, setNoticeLoading] = useState(true);
  const [notices, setNotices] = useState<NoticeRow[]>([]);

  // ===== 商品追加情報（productsから新着） =====
  const [newLoading, setNewLoading] = useState(true);
  const [newProducts, setNewProducts] = useState<NewProductRow[]>([]);

  useEffect(() => {
    const load = async () => {
      // お知らせ
      setNoticeLoading(true);
      try {
        const { data, error } = await supabase
          .from("home_notices")
          .select("id,title,body,link_url,created_at")
          .eq("is_visible", true)
          .order("created_at", { ascending: false })
          .limit(10);

        if (error) {
          console.error("home_notices load error:", error);
          setNotices([]);
        } else {
          setNotices((data ?? []) as NoticeRow[]);
        }
      } finally {
        setNoticeLoading(false);
      }

      // 商品追加情報
      setNewLoading(true);
      try {
        const { data, error } = await supabase
          .from("products")
          .select("id,name,created_at")
          .eq("is_visible", true)
          .order("created_at", { ascending: false })
          .limit(10);

        if (error) {
          console.error("products load error:", error);
          setNewProducts([]);
        } else {
          setNewProducts((data ?? []) as NewProductRow[]);
        }
      } finally {
        setNewLoading(false);
      }
    };

    load();
  }, []);

  return (
    <div className="home-page">
      <SiteHeader />

      <main className="home-main">
        {/* ===== ヒーロー ===== */}
        <section className="hero">
          <div className="hero-slider" ref={sliderRef} onScroll={onScroll}>
            {slides.map((s) => (
              <div className="hero-slide" key={s.id}>
                <img src={s.image} alt={s.title} />

                <div className="hero-text">
                  <h2>{s.title}</h2>
                  <p>{s.desc}</p>

                  <button
                    onClick={() =>
                      navigate((s.link || "").trim() || "/products")
                    }
                  >
                    {s.buttonText?.trim() || "詳しく見る"}
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* ドット */}
          <div className="hero-dots">
            {slides.map((_, i) => (
              <button
                key={i}
                type="button"
                className={`dot ${i === index ? "active" : ""}`}
                aria-label={`スライド ${i + 1}`}
                onClick={() => {
                  setIndex(i);
                  sliderRef.current?.scrollTo({
                    left: sliderRef.current!.clientWidth * i,
                    behavior: "smooth",
                  });
                }}
              />
            ))}
          </div>
        </section>

        {/* ホーム画面に追加（アプリとして使う）の案内 */}
        <InstallApp variant="banner" />

        {/* ✅ ① ヒーロー直下：クイック4ボタン */}
        <section className="home-quick">
          <div
            className="home-quick-grid"
            role="navigation"
            aria-label="クイックメニュー"
          >
            <button
              type="button"
              className="home-quick-btn"
              onClick={() => navigate("/products")}
            >
              商品一覧へ <span className="home-quick-arrow">→</span>
            </button>

            <button
              type="button"
              className="home-quick-btn"
              onClick={() => navigate("/contact")}
            >
              お問い合わせ <span className="home-quick-arrow">→</span>
            </button>

            <button
              type="button"
              className="home-quick-btn"
              onClick={() => navigate("/how-to")}
            >
              アプリの使い方 <span className="home-quick-arrow">→</span>
            </button>

            <button
              type="button"
              className="home-quick-btn"
              onClick={() => navigate("/orders")}
            >
              購入履歴 <span className="home-quick-arrow">→</span>
            </button>
          </div>
        </section>

        {/* ✅ ② SNSロゴ（ミニマル） */}
        <section className="home-social">
          <div className="home-social-card">
            <div className="home-social-head">
              <div className="home-social-title">公式SNSもチェック</div>
              <div className="home-social-sub">最新情報はこちら</div>
            </div>

            <div className="home-social-row">
              {SOCIALS.map((s) => (
                <a
                  key={s.key}
                  className="home-social-link"
                  href={s.href}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={s.label}
                  title={s.label}
                >
                  <span className="home-social-icon" aria-hidden="true">
                    <img src={s.img} alt="" />
                  </span>
                </a>
              ))}
            </div>
          </div>
        </section>

        {/* ✅ ③ お知らせ / ランキング / 商品追加情報 */}
        <section className="home-panels">
          {/* お知らせ */}
          <div className="home-panel">
            <div className="home-panel-head">
              <h3 className="home-panel-title">お知らせ</h3>
            </div>

            {noticeLoading ? (
              <Loading variant="compact" />
            ) : notices.length === 0 ? (
              <div className="home-panel-empty">お知らせはありません</div>
            ) : (
              <div className="home-list">
                {notices.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    className="home-item clickable"
                    onClick={() => navigate(`/notice/${n.id}`)}
                  >
                    <div className="home-date">{fmtDate(n.created_at)}</div>
                    <div className="home-text">
                      <div className="home-item-title">
                        {n.title || "（無題）"}
                      </div>
                      <div className="home-item-sub">
                        {(n.body || "").trim() || "—"}
                      </div>
                    </div>
                    <span className="home-arrow" aria-hidden="true">
                      ›
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* ランキング */}
          <div className="home-panel">
            <RankingPanel />
          </div>

          {/* 商品追加情報 */}
          <div className="home-panel">
            <div className="home-panel-head">
              <h3 className="home-panel-title">商品追加情報</h3>
            </div>

            {newLoading ? (
              <Loading variant="compact" />
            ) : newProducts.length === 0 ? (
              <div className="home-panel-empty">新着はありません</div>
            ) : (
              <div className="home-list">
                {newProducts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="home-item clickable"
                    onClick={() => navigate(`/products/${p.id}`)}
                  >
                    <div className="home-date">{fmtDate(p.created_at)}</div>
                    <div className="home-text">
                      <div className="home-item-title">
                        {p.name || "（商品名なし）"} 発売開始
                      </div>
                      <div className="home-item-sub">
                        タップして商品ページへ
                      </div>
                    </div>
                    <span className="home-arrow" aria-hidden="true">
                      ›
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
