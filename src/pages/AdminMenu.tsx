import { useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import AdminHeader from "../components/AdminHeader";
import { ADMIN_NAV } from "../lib/adminNav";
import "./AdminMenu.css";

function AdminMenu() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const query = q.trim().toLowerCase();
  const groups = ADMIN_NAV.map((g) => ({
    ...g,
    items: query
      ? g.items.filter((it) => (it.label + it.desc + g.title).toLowerCase().includes(query))
      : g.items,
  })).filter((g) => g.items.length > 0);

  useEffect(() => {
    document.body.classList.add("adminmenu-whitebg");
    return () => document.body.classList.remove("adminmenu-whitebg");
  }, []);

  return (
    <>
      <AdminHeader />

      <div className="admin-menu-page">
        <div className="admin-menu-container">
          <h2 className="admin-menu-title">管理者メニュー</h2>

          <div className="admin-menu-search">
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="やりたいことで探す（例：クーポン、在庫、返金）"
              aria-label="メニューを検索"
            />
          </div>

          {groups.length === 0 && <p className="admin-menu-noresult">「{q}」に合うメニューはありません</p>}

          {groups.map((g) => (
            <section className="admin-menu-group" key={g.title}>
              <h3 className="admin-menu-group-title">
                {g.title}
                {g.note && <span className="admin-menu-group-note">{g.note}</span>}
              </h3>

              <div className="admin-menu-buttons">
                {g.items.map((it) => (
                  <button
                    key={it.path}
                    className={`admin-menu-btn ${it.tone ? "is-" + it.tone : ""}`}
                    onClick={() => navigate(it.path)}
                    type="button"
                  >
                    <span className="admin-menu-icon" aria-hidden="true">{it.icon}</span>
                    <span className="admin-menu-text">
                      <span className="admin-menu-label">{it.label}</span>
                      <span className="admin-menu-desc">{it.desc}</span>
                    </span>
                    <span className="admin-menu-chev" aria-hidden="true">›</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}

export default AdminMenu;
