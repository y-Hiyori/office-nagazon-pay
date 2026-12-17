// src/pages/AdminGameScores.tsx
import { useEffect, useMemo, useState } from "react";
import AdminHeader from "../components/AdminHeader";
import "./AdminGameScores.css";

import { appDialog } from "../lib/appDialog";

import {
  GAME_KINDS,
  GAME_LABEL,
  adminDeleteArcade,
  adminDeleteArcadeRange,
  adminFetchArcade,
  type AdminArcadeRow,
  type GameKind,
} from "./game/lib/arcadeApi";
import Loading from "../components/Loading";

type GameFilter = "all" | GameKind;

function toJaDateTime(iso: string) {
  try {
    return new Date(iso).toLocaleString("ja-JP");
  } catch {
    return iso;
  }
}

export default function AdminGameScores() {
  const [q, setQ] = useState("");
  const [game, setGame] = useState<GameFilter>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState(200);

  const [rows, setRows] = useState<AdminArcadeRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const canBulkDelete = useMemo(() => Boolean(from && to && from <= to), [from, to]);

  const load = async () => {
    setLoading(true);
    setErr(null);

    const res = await adminFetchArcade({ q, game, from, to, limit });

    if (!res.ok) {
      setErr(res.error);
      setRows([]);
    } else {
      setRows(res.rows);
    }
    setLoading(false);
  };

  useEffect(() => {
    document.body.classList.add("adminScoresBody");
    void load();
    return () => document.body.classList.remove("adminScoresBody");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onDeleteOne = async (target: AdminArcadeRow) => {

    const ok = await appDialog.confirm({
      title: "削除確認",
      message: `このスコアを削除しますか？（元に戻せません）\n\n名前：${target.display_name || "ゲスト"}\nスコア：${target.score}\nゲーム：${GAME_LABEL[target.game]}\n日時：${toJaDateTime(target.updated_at)}`,
      okText: "削除する",
      cancelText: "キャンセル",
    });

    if (!ok) return;

    const res = await adminDeleteArcade(target.player_id, target.game);
    if (!res.ok) {
      await appDialog.alert({
        title: "削除失敗",
        message: `削除に失敗しました。\n\n${res.error}`,
        okText: "OK",
      });
      return;
    }

    setRows((prev) => prev.filter((r) => r !== target));

    await appDialog.alert({
      title: "削除完了",
      message: "削除しました。",
      okText: "OK",
    });
  };

  const onBulkDelete = async () => {
    if (!canBulkDelete) return;

    const gameLabel = game === "all" ? "すべて" : GAME_LABEL[game];

    const ok = await appDialog.confirm({
      title: "期間削除の確認",
      message: `期間削除しますか？（元に戻せません）\n\n期間：${from} 〜 ${to}\nゲーム：${gameLabel}`,
      okText: "削除する",
      cancelText: "キャンセル",
    });

    if (!ok) return;

    const res = await adminDeleteArcadeRange(game, from, to);

    if (!res.ok) {
      await appDialog.alert({
        title: "期間削除失敗",
        message: `期間削除に失敗しました。\n\n${res.error}`,
        okText: "OK",
      });
      return;
    }

    await appDialog.alert({
      title: "期間削除完了",
      message: `${res.count}件を削除しました。再読み込みします。`,
      okText: "OK",
    });

    void load();
  };

  return (
    <div className="adminScoresPage">
      <AdminHeader />

      {/* ✅ AdminHeader（fixed想定）に被らないようにページ側で下げる */}
      <main className="adminScoresMain">
        <div className="adminScoresWrap">
          <div className="adminScoresHead">
            <h1 className="adminScoresTitle">ゲームスコア管理</h1>
            <div className="adminScoresSub">
              ※ 1人につき、ゲームごとに自己ベスト1件だけを記録します。スコアの書き換えはできません（削除のみ）。
            </div>
          </div>

          <section className="adminScoresCard">
            <div className="adminScoresFilters">
              <div className="fRow">
                <label className="fLabel">
                  名前検索
                  <input
                    className="fInput"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="例：ゲスト / 山口 など"
                  />
                </label>

                <label className="fLabel">
                  ゲーム
                  <select
                    className="fSelect"
                    value={game}
                    onChange={(e) => setGame(e.target.value as GameFilter)}
                  >
                    <option value="all">すべて</option>
                    {GAME_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {GAME_LABEL[k]}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="fLabel">
                  表示件数
                  <input
                    className="fInput"
                    type="number"
                    min={20}
                    max={1000}
                    value={limit}
                    onChange={(e) => setLimit(Number(e.target.value || 200))}
                  />
                </label>
              </div>

              <div className="fRow">
                <label className="fLabel">
                  期間（From）
                  <input
                    className="fInput"
                    type="date"
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                  />
                </label>

                <label className="fLabel">
                  期間（To）
                  <input className="fInput" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
                </label>

                <button type="button" className="btnPrimary" onClick={load} disabled={loading}>
                  {loading ? <><span className="btn-spinner" />読み込み中…</> : "検索 / 更新"}
                </button>

                <button
                  type="button"
                  className="btnDanger"
                  onClick={onBulkDelete}
                  disabled={loading || !canBulkDelete}
                  title={!canBulkDelete ? "From と To を正しく入れてください" : ""}
                >
                  期間削除
                </button>
              </div>
            </div>

            {err && <div className="adminScoresErr">取得失敗：{err}</div>}
            {!err && loading && <Loading />}

            {!loading && !err && (
              <div className="adminScoresTableWrap" role="region" aria-label="スコア一覧">
                <table className="adminScoresTable">
                  <thead>
                    <tr>
                      <th>日時</th>
                      <th>名前</th>
                      <th>スコア</th>
                      <th>ゲーム</th>
                      <th>種別</th>
                      <th></th>
                    </tr>
                  </thead>

                  <tbody>
                    {rows.map((r) => (
                      <tr key={`${r.player_id}:${r.game}`}>
                        <td className="tdDate" data-label="日時">
                          {toJaDateTime(r.updated_at)}
                        </td>
                        <td className="tdName" data-label="名前">
                          {r.display_name || "ゲスト"}
                        </td>
                        <td className="tdScore" data-label="スコア">
                          {r.score}
                        </td>
                        <td className="tdDiff" data-label="ゲーム">
                          {GAME_LABEL[r.game]}
                        </td>
                        <td className="tdType" data-label="種別">
                          {r.is_guest ? "GUEST" : "USER"}
                        </td>
                        <td className="tdActions" data-label="操作">
                          <button type="button" className="btnSmallDanger" onClick={() => onDeleteOne(r)}>
                            削除
                          </button>
                        </td>
                      </tr>
                    ))}

                    {rows.length === 0 && (
                      <tr>
                        <td colSpan={6} className="tdEmpty">
                          該当データがありません
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}