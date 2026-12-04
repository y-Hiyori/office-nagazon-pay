import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import AdminHeader from "../components/AdminHeader";
import "./AdminSalesProductDetail.css";
import Loading from "../components/Loading";

type OrderBaseRow = {
  id: string;
  user_id: string | null;
  created_at: string | null;
  total: number | null;
  status?: string | null;

  subtotal: number | null;
  discount_amount: number | null;
  coupon_code: string | null;
  points_used: number | null;
  points_applied: number | null;
  email?: string | null;
  name?: string | null;
};

type ItemRow = {
  order_id: string;
  product_name: string | null;
  quantity: number | null;
  price: number | null;
};

type ProfileRow = {
  id: string;
  name: string | null;
  email: string | null;
};

type OrderViewRow = {
  orderId: string;
  createdAt: string;

  userId: string;
  userName: string;
  userEmail: string;

  qty: number;

  // この商品（割引前）
  lineSubtotalRaw: number;

  // この商品（割引後：按分）
  lineSubtotalAfterDiscount: number;

  // この商品に乗った割引額（按分）
  lineDiscountShare: number;

  // 注文全体
  orderSubtotal: number;
  orderTotal: number;
  orderDiscountTotal: number;

  // 表示用（任意）
  couponCode: string;
  pointsUsed: number;
};

type LocationState = {
  startIso?: string;
  endIso?: string;
  rangeLabel?: string;
};

const toNumber = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const formatPrice = (v: unknown) => (Number(v) || 0).toLocaleString("ja-JP");

const formatDateJST = (iso: string) =>
  new Date(iso).toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

const formatRangeEndJST = (iso: string) => {
  const d = new Date(iso);
  d.setMilliseconds(d.getMilliseconds() - 1);
  return d.toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

// ✅ 按分（割合配分）して「この商品割引後小計」を作る
const calcDiscountedLineSubtotal = (args: {
  lineSubtotalRaw: number;
  orderSubtotal: number;
  orderTotal: number;
}) => {
  const { lineSubtotalRaw, orderSubtotal, orderTotal } = args;

  const sub = Math.max(0, Math.round(orderSubtotal));
  const tot = Math.max(0, Math.round(orderTotal));
  const raw = Math.max(0, Math.round(lineSubtotalRaw));

  if (sub <= 0) {
    return { after: raw, share: 0, orderDiscountTotal: Math.max(0, sub - tot) };
  }

  // 注文全体の総割引（クーポン/ポイント/その他込み）
  const orderDiscountTotal = Math.max(0, sub - tot);

  const ratio = Math.min(1, Math.max(0, raw / sub));
  const share = Math.min(raw, Math.round(orderDiscountTotal * ratio));
  const after = Math.max(0, raw - share);

  return { after, share, orderDiscountTotal };
};

export default function AdminSalesProductDetail() {
  const navigate = useNavigate();
  const { name } = useParams<{ name: string }>();
  const location = useLocation();
  const state = (location.state || {}) as LocationState;

  const productName = name ? decodeURIComponent(name) : "";

  const [rows, setRows] = useState<OrderViewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // ✅ 検索（注文ID / user_id / 名前 / メール）
  const [query, setQuery] = useState("");

  useEffect(() => {
    const load = async () => {
      if (!productName) {
        setError("商品名が不明です");
        setLoading(false);
        return;
      }

      setLoading(true);
      setError("");
      setRows([]);

      try {
        // 1) 対象期間の orders を取得（売上＝支払い完了のみ）
        let q = supabase
          .from("orders_view")
          .select(
            "id,user_id,created_at,total,status,subtotal,discount_amount,coupon_code,points_used,points_applied,email,name"
          )
          .eq("status", "paid");

        if (state.startIso && state.endIso) {
          q = q.gte("created_at", state.startIso).lt("created_at", state.endIso);
        }

        const { data: orders, error: ordersError } = await q.order("created_at", {
          ascending: false,
        });

        if (ordersError) {
          console.error(ordersError);
          setError("注文の取得に失敗しました");
          setLoading(false);
          return;
        }
        if (!orders || orders.length === 0) {
          setRows([]);
          setLoading(false);
          return;
        }

        const orderIds = (orders as OrderBaseRow[]).map((o) => o.id);
        const orderMap = new Map<string, OrderBaseRow>(
          (orders as OrderBaseRow[]).map((o) => [o.id, o])
        );

        // 2) その orders の中で、この商品だけの order_items を取得
        const { data: items, error: itemsError } = await supabase
          .from("order_items")
          .select("order_id, product_name, quantity, price")
          .in("order_id", orderIds)
          .eq("product_name", productName);

        if (itemsError) {
          console.error(itemsError);
          setError("注文商品の取得に失敗しました");
          setLoading(false);
          return;
        }
        if (!items || items.length === 0) {
          setRows([]);
          setLoading(false);
          return;
        }

        // 3) プロフィール（名前/メール）
        const userIds = Array.from(
          new Set((orders as OrderBaseRow[]).map((o) => o.user_id).filter(Boolean))
        ) as string[];

        let profileMap = new Map<string, ProfileRow>();
        if (userIds.length > 0) {
          const { data: profiles, error: profError } = await supabase
            .from("profiles_view")
            .select("id, name, email")
            .in("id", userIds);

          if (profError) {
            console.error(profError);
            setError("ユーザー情報の取得に失敗しました");
            setLoading(false);
            return;
          }
          profileMap = new Map(((profiles || []) as ProfileRow[]).map((p) => [p.id, p] as const));
        }

        // 4) 注文IDごとに集計（同一注文に同商品が複数行あっても合算）
        const byOrder = new Map<string, { qty: number; sub: number }>();
        for (const it of items as ItemRow[]) {
          const oid = it.order_id;
          if (!oid) continue;

          const qty = toNumber(it.quantity);
          const price = toNumber(it.price);
          const sub = qty * price;

          if (!byOrder.has(oid)) byOrder.set(oid, { qty: 0, sub: 0 });
          const cur = byOrder.get(oid)!;
          cur.qty += qty;
          cur.sub += sub;
        }

        // 5) 画面用配列
        const list: OrderViewRow[] = [];

        for (const [orderId, agg] of byOrder.entries()) {
          const o = orderMap.get(orderId);
          if (!o) continue;

          const userId = String(o.user_id || "");
          const prof = profileMap.get(userId);

          const orderSubtotal = toNumber(o.subtotal);
          const orderTotal = toNumber(o.total);

          const { after, share, orderDiscountTotal } = calcDiscountedLineSubtotal({
            lineSubtotalRaw: agg.sub,
            orderSubtotal,
            orderTotal,
          });

          list.push({
            orderId,
            createdAt: String(o.created_at || ""),

            userId,
            userName: prof?.name || String(o.name || "").trim() || "(名前未設定)",
            userEmail: prof?.email || String(o.email || "").trim(),

            qty: agg.qty,

            lineSubtotalRaw: Math.round(agg.sub),
            lineSubtotalAfterDiscount: after,
            lineDiscountShare: share,

            orderSubtotal: Math.round(orderSubtotal),
            orderTotal: Math.round(orderTotal),
            orderDiscountTotal,

            couponCode: String(o.coupon_code || "").trim(),
            pointsUsed: Math.floor(toNumber(o.points_used)),
          });
        }

        list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setRows(list);
      } catch (e) {
        console.error(e);
        setError("予期せぬエラーが発生しました");
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [productName, state.startIso, state.endIso]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => {
      return (
        (r.orderId || "").toLowerCase().includes(q) ||
        (r.userId || "").toLowerCase().includes(q) ||
        (r.userName || "").toLowerCase().includes(q) ||
        (r.userEmail || "").toLowerCase().includes(q)
      );
    });
  }, [rows, query]);

  const totals = useMemo(() => {
    let qty = 0;
    let raw = 0;
    let after = 0;
    let discounted = 0;
    for (const r of rows) {
      qty += r.qty;
      raw += r.lineSubtotalRaw;
      after += r.lineSubtotalAfterDiscount;
      if (r.orderDiscountTotal > 0) discounted++;
    }
    return { qty, raw, after, discounted };
  }, [rows]);

  if (!productName) return <p style={{ padding: 20 }}>商品名が不明です。</p>;

  const openOrder = (orderId: string) => navigate(`/admin-order-detail/${orderId}`);

  return (
    <>
      <AdminHeader />

      <div className="sales-prod">
        <button type="button" className="sp-back" onClick={() => navigate(-1)} aria-label="売上状況に戻る">
          ‹ 売上状況に戻る
        </button>

        <header className="sp-head">
          <p className="sp-kicker">商品別の注文一覧</p>
          <h2 className="sp-title">{productName}</h2>
          {state.startIso && state.endIso ? (
            <p className="sp-range">
              {state.rangeLabel && <b>{state.rangeLabel}</b>}
              <span>
                {formatDateJST(state.startIso)} ～ {formatRangeEndJST(state.endIso)}
              </span>
            </p>
          ) : (
            <p className="sp-range">
              <b>全期間</b>
            </p>
          )}
        </header>

        {!loading && !error && rows.length > 0 && (
          <section className="sp-kpis">
            <div className="sp-kpi">
              <div className="sp-kpi-label">注文数</div>
              <div className="sp-kpi-value">
                {rows.length.toLocaleString("ja-JP")}
                <small>件</small>
              </div>
            </div>
            <div className="sp-kpi">
              <div className="sp-kpi-label">販売個数</div>
              <div className="sp-kpi-value">
                {totals.qty.toLocaleString("ja-JP")}
                <small>個</small>
              </div>
            </div>
            <div className="sp-kpi is-main">
              <div className="sp-kpi-label">売上（割引後）</div>
              <div className="sp-kpi-value">
                {formatPrice(totals.after)}
                <small>円</small>
              </div>
            </div>
            <div className="sp-kpi">
              <div className="sp-kpi-label">割引前</div>
              <div className="sp-kpi-value">
                {formatPrice(totals.raw)}
                <small>円</small>
              </div>
              <div className="sp-kpi-sub">割引あり {totals.discounted}件</div>
            </div>
          </section>
        )}

        {/* ✅ 検索 */}
        <div className="sp-search">
          <span className="sp-search-box">
          <input
            className="sp-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="注文ID・名前・メールで検索"
            inputMode="search"
            autoComplete="off"
            aria-label="注文を検索"
          />
          {query.trim() && (
            <button type="button" className="sp-search-clear" onClick={() => setQuery("")} aria-label="検索をクリア">
              ×
            </button>
          )}
          </span>
          {!loading && (
            <span className="sp-count">
              {query.trim() ? `${filtered.length}件ヒット` : `全${rows.length}件・新しい順`}
            </span>
          )}
        </div>

        {loading ? (
          <Loading />
        ) : error ? (
          <p className="sp-state is-error">{error}</p>
        ) : filtered.length === 0 ? (
          <p className="sp-state">
            {query.trim() ? "該当する注文がありません" : "この期間にこの商品が含まれる注文はありません"}
          </p>
        ) : (
          <div className="sp-list">
            {filtered.map((r) => (
              <div
                key={r.orderId}
                className="sp-item"
                role="button"
                tabIndex={0}
                onClick={() => openOrder(r.orderId)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") openOrder(r.orderId);
                }}
              >
                <div className="sp-item-main">
                  <div className="sp-item-date">{r.createdAt ? formatDateJST(r.createdAt) : "-"}</div>
                  <div className="sp-item-user">
                    <span className="sp-item-name">{r.userName}</span>
                    {!r.userId && <span className="sp-badge is-guest">ゲスト</span>}
                    {r.couponCode && <span className="sp-badge is-coupon">クーポン</span>}
                    {r.pointsUsed > 0 && <span className="sp-badge is-points">ポイント</span>}
                  </div>
                  <div className="sp-item-email">{r.userEmail || "メール未設定"}</div>
                  <div className="sp-item-id">注文ID {r.orderId}</div>
                </div>

                <div className="sp-item-nums">
                  <div className="sp-item-qty">
                    {r.qty.toLocaleString("ja-JP")}
                    <small>個</small>
                  </div>
                  <div className="sp-item-sub">
                    {formatPrice(r.lineSubtotalAfterDiscount)}
                    <small>円</small>
                  </div>
                  {r.lineDiscountShare > 0 && (
                    <div className="sp-item-note">割引前 {formatPrice(r.lineSubtotalRaw)}円</div>
                  )}
                  <div className="sp-item-note">注文合計 {formatPrice(r.orderTotal)}円</div>
                </div>
                <span className="sp-item-go" aria-hidden="true">
                  ›
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
