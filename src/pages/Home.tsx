// src/pages/Home.tsx
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import SiteHeader from "../components/SiteHeader";
import InstallApp from "../components/InstallApp";
import SiteFooter from "../components/SiteFooter";
import "./Home.css";

import HomeHero from "../components/HomeHero";
import { supabase } from "../lib/supabase";
import { ensureProductImageUrls } from "../lib/productImages";
import { findProductImage } from "../data/products";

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
  price: number;
  stock: number;
  created_at: string;
};

// クイックメニュー（よく使う画面への近道）
const QUICK_LINKS = [
  { to: "/products", icon: "🛍️", label: "商品一覧", sub: "買い物をする" },
  { to: "/orders", icon: "🧾", label: "購入履歴", sub: "注文を確認" },
  { to: "/how-to", icon: "📖", label: "使い方", sub: "はじめての方" },
  { to: "/contact", icon: "✉️", label: "お問い合わせ", sub: "困ったとき" },
] as const;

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
          .select("id,name,price,stock,created_at")
          .eq("is_visible", true)
          .order("created_at", { ascending: false })
          .limit(6);

        if (error) {
          console.error("products load error:", error);
          setNewProducts([]);
        } else {
          await ensureProductImageUrls();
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
        {/* ===== ヒーロー（商品データから自動で作る） ===== */}
        <HomeHero />

        {/* ホーム画面に追加（アプリとして使う）の案内 */}
        <InstallApp variant="banner" />

        {/* ✅ ① ヒーロー直下：クイック4ボタン */}
        <section className="home-quick">
          <nav className="home-quick-grid" aria-label="クイックメニュー">
            {QUICK_LINKS.map((q) => (
              <button key={q.to} type="button" className="home-quick-btn" onClick={() => navigate(q.to)}>
                <span className="home-quick-icon" aria-hidden="true">
                  {q.icon}
                </span>
                <span className="home-quick-text">
                  <span className="home-quick-label">{q.label}</span>
                  <span className="home-quick-sub">{q.sub}</span>
                </span>
                <span className="home-quick-arrow" aria-hidden="true">
                  →
                </span>
              </button>
            ))}
          </nav>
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

          {/* 新着商品（写真・価格つき） */}
          <div className="home-panel">
            <div className="home-panel-head home-panel-head--link">
              <h3 className="home-panel-title">新着商品</h3>
              <button type="button" className="home-panel-more" onClick={() => navigate("/products")}>
                すべて見る<span aria-hidden="true"> ›</span>
              </button>
            </div>

            {newLoading ? (
              <Loading variant="compact" />
            ) : newProducts.length === 0 ? (
              <div className="home-panel-empty">新着はありません</div>
            ) : (
              <div className="home-list">
                {newProducts.map((p) => {
                  const img = findProductImage(Number(p.id));
                  const soldOut = Number(p.stock ?? 0) <= 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className="home-item home-item--product clickable"
                      onClick={() => navigate(`/products/${p.id}`)}
                    >
                      <span className="home-thumb" aria-hidden="true">
                        {img ? <img src={img} alt="" loading="lazy" /> : <span>NO IMAGE</span>}
                      </span>
                      <div className="home-text">
                        <div className="home-item-title">{p.name || "（商品名なし）"}</div>
                        <div className="home-item-sub">
                          {fmtDate(p.created_at)} 発売
                          {soldOut ? <span className="home-soldout">売り切れ</span> : null}
                        </div>
                      </div>
                      <span className="home-price">¥{Number(p.price ?? 0).toLocaleString("ja-JP")}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
