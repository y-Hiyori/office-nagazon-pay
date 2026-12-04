import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { appDialog } from "../lib/appDialog";
import AdminHeader from "../components/AdminHeader";
import "./AdminUsers.css";
import Loading from "../components/Loading";

type Profile = {
  id: string;
  name: string | null;
  email: string | null;
  is_admin: boolean | null;
  created_at?: string | null;
};

const formatJoined = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" });
};

function AdminUsers() {
  const navigate = useNavigate();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  // ✅ 名前・メールで絞り込み
  const [q, setQ] = useState("");
  // ✅ 複数選んでお知らせを送る
  const [selectMode, setSelectMode] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const togglePick = (uid: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });

  useEffect(() => {
    const loadProfiles = async () => {
      setLoading(true);

      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) {
        await appDialog.alert({ message: "管理者としてログインしてください。" });
        navigate("/login");
        return;
      }

      const loginUser = authData.user;

      const { data: me, error: meError } = await supabase
        .from("profiles_view")
        .select("is_admin")
        .eq("id", loginUser.id)
        .single();

      if (meError || !me?.is_admin) {
        await appDialog.alert({ message: "このページは管理者専用です。" });
        navigate("/");
        return;
      }

      const { data, error } = await supabase
        .from("profiles_view")
        .select("id, name, email, is_admin, created_at")
        .order("created_at", { ascending: true });

      if (error) {
        console.error("profiles 読み込みエラー:", error);
      } else {
        setProfiles((data || []) as Profile[]);
      }

      setLoading(false);
    };

    loadProfiles();
  }, [navigate]);

  if (loading) return <Loading />;

  const sorted = [...profiles].sort((a, b) => {
    const aAdmin = a.is_admin ? 1 : 0;
    const bAdmin = b.is_admin ? 1 : 0;
    if (aAdmin !== bAdmin) return bAdmin - aAdmin;
    const aName = a.name || "";
    const bName = b.name || "";
    return aName.localeCompare(bName, "ja");
  });
  const kw = q.trim().toLowerCase();
  const shown = kw
    ? sorted.filter((u) => `${u.name ?? ""} ${u.email ?? ""}`.toLowerCase().includes(kw))
    : sorted;
  const allShownPicked = shown.length > 0 && shown.every((u) => picked.has(u.id));
  const toggleAllShown = () =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (allShownPicked) shown.forEach((u) => next.delete(u.id));
      else shown.forEach((u) => next.add(u.id));
      return next;
    });

  return (
    <>
      <AdminHeader />

      <div className="admin-users-page" style={{ paddingTop: 80 }}>
        <div className="admin-users-titlebar">
          <div>
            <h2 className="admin-users-title">アカウント管理</h2>
            <p className="admin-users-lead">会員をタップすると、ポイント・購入履歴・権限の確認ができます。</p>
          </div>
          <button
            type="button"
            className={`admin-users-select-toggle ${selectMode ? "on" : ""}`}
            onClick={() => {
              setSelectMode((v) => !v);
              setPicked(new Set());
            }}
          >
            {selectMode ? "選択をやめる" : "選んでお知らせ"}
          </button>
        </div>

        <div className="admin-users-tools">
          <input
            className="admin-users-search"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="🔍 名前・メールで検索"
            aria-label="会員を検索"
          />
          <span className="admin-users-count">
            {kw ? `${shown.length} / ${sorted.length}人` : `全${sorted.length}人`}
          </span>
          {selectMode && shown.length > 0 ? (
            <button type="button" className="admin-users-pickall" onClick={toggleAllShown}>
              {allShownPicked ? "表示中の選択を外す" : `表示中の${shown.length}人を選ぶ`}
            </button>
          ) : null}
        </div>

        <div className="admin-users-list">
          {sorted.length === 0 ? (
            <p>登録されているアカウントがありません。</p>
          ) : shown.length === 0 ? (
            <p className="admin-users-empty">「{q}」に合う会員はいません。</p>
          ) : (
            shown.map((u) => {
              const isAdmin = !!u.is_admin;

              return (
                <div
                  key={u.id}
                  className={`admin-users-item ${selectMode && picked.has(u.id) ? "is-picked" : ""}`}
                  onClick={() =>
                    selectMode ? togglePick(u.id) : navigate(`/admin-user-detail/${u.id}`)
                  }
                >
                  {selectMode ? (
                    <input
                      type="checkbox"
                      className="admin-users-check"
                      checked={picked.has(u.id)}
                      onChange={() => togglePick(u.id)}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`${u.name || "名前なし"}を選ぶ`}
                    />
                  ) : null}
                  <div className={`admin-users-icon ${isAdmin ? "admin" : "normal"}`}>
                    👤
                  </div>

                  <div className="admin-users-info">
                    <p className="admin-users-name">
                      {u.name || "(名前なし)"}
                      {isAdmin && <span className="admin-users-role-badge">管理者</span>}
                    </p>
                    <p className="admin-users-sub">
                      {u.email || "メール未登録"}
                      {formatJoined(u.created_at) ? ` ・ 登録 ${formatJoined(u.created_at)}` : ""}
                    </p>
                  </div>

                  {!selectMode ? <div className="admin-users-arrow">＞</div> : null}
                </div>
              );
            })
          )}
        </div>

        {selectMode ? (
          <div className="admin-users-sendbar">
            <span>{picked.size}人を選択中</span>
            <button
              type="button"
              disabled={picked.size === 0}
              onClick={() => navigate(`/admin-user-notice?to=${[...picked].join(",")}`)}
            >
              お知らせを作成
            </button>
          </div>
        ) : null}
      </div>
    </>
  );
}

export default AdminUsers;