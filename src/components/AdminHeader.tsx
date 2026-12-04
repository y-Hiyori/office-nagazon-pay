import { Link, useLocation, useNavigate } from "react-router-dom";
import { useState, useEffect } from "react";
import "./AdminHeader.css";
import { lockScroll, unlockScroll } from "../lib/scrollLock";
import { ADMIN_NAV, adminPageInfo, isAdminNavCurrent } from "../lib/adminNav";

export default function AdminHeader() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const loc = useLocation();
  const page = adminPageInfo(loc.pathname);
  const onMenu = loc.pathname === "/admin-menu";

  const go = (to: string) => {
    setOpen(false);
    navigate(to);
  };

  useEffect(() => {
    const key = "admin-header-drawer";
    if (open) lockScroll(key);
    else unlockScroll(key);

    return () => {
      unlockScroll(key);
    };
  }, [open]);

  // ✅ Esc でメニューを閉じる
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // ✅ ブラウザのタブにもページ名を出す
  const pageTitle = page?.title;
  useEffect(() => {
    if (!pageTitle) return;
    const prev = document.title;
    document.title = `${pageTitle}｜NAGAZON 管理`;
    return () => {
      document.title = prev;
    };
  }, [pageTitle]);

  return (
    <>
      <header className="admin-header">
        <div className="admin-header-row">
          <div className="admin-header-inner">
            <div className="admin-header-grid">
              <div className="admin-header-left">
                <button
                  type="button"
                  className="admin-header-burger"
                  aria-label="管理メニューを開く"
                  aria-expanded={open}
                  onClick={() => setOpen(true)}
                >
                  <span className="admin-header-burger-lines" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                  <span className="admin-header-burger-text">メニュー</span>
                </button>

                {page && (
                  <div className="admin-header-where">
                    {page.parent && (
                      <Link to={page.parent.path} className="admin-header-parent">
                        ‹ {page.parent.label}
                      </Link>
                    )}
                    <span className="admin-header-title" title={page.title}>
                      {page.title}
                    </span>
                  </div>
                )}
              </div>

              {/* ✅ 写真(ロゴ)押したらお店のホームへ */}
              <Link to="/" className="admin-header-brand" aria-label="お店のホームへ">
                <img src="/assets/logo.png" alt="NAGAZON" className="admin-header-logoimg" />
              </Link>

              <div className="admin-header-right">
                {!onMenu && (
                  <Link to="/admin-menu" className="admin-header-home" aria-label="管理者メニューへ">
                    <span aria-hidden="true">🏠</span>
                    <span className="admin-header-home-text">管理メニュー</span>
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      </header>

      {open && (
        <div className="admin-drawer-overlay" onClick={() => setOpen(false)}>
          <div className="admin-drawer-shell" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="admin-drawer-close"
              onClick={() => setOpen(false)}
              aria-label="閉じる"
            >
              ×
            </button>

            <aside className="admin-drawer" role="dialog" aria-modal="true" aria-label="管理メニュー">
              <div className="admin-drawer-title">管理メニュー</div>
              <nav className="admin-drawer-nav">
                <button
                  type="button"
                  className={`admin-drawer-item ${onMenu ? "is-current" : ""}`}
                  onClick={() => go("/admin-menu")}
                >
                  <span className="admin-drawer-icon" aria-hidden="true">🏠</span>
                  管理者メニュー
                </button>
                {ADMIN_NAV.map((g) => (
                  <div className="admin-drawer-group" key={g.title}>
                    <div className="admin-drawer-group-title">{g.title}</div>
                    {g.items.map((item) => {
                      const current = isAdminNavCurrent(loc.pathname, item.path);
                      return (
                        <button
                          key={item.path}
                          type="button"
                          className={`admin-drawer-item ${current ? "is-current" : ""} ${
                            item.tone ? "is-" + item.tone : ""
                          }`}
                          aria-current={current ? "page" : undefined}
                          onClick={() => go(item.path)}
                        >
                          <span className="admin-drawer-icon" aria-hidden="true">{item.icon}</span>
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                ))}
                <button type="button" className="admin-drawer-item is-home" onClick={() => go("/")}>
                  <span className="admin-drawer-icon" aria-hidden="true">↩</span>
                  お店の画面へ戻る
                </button>
              </nav>
            </aside>
          </div>
        </div>
      )}
    </>
  );
}
