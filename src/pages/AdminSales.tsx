// src/pages/AdminSales.tsx
// ✅ 安定化版：Supabase RPC「admin_sales_summary」でまとめて取得
// ✅ 商品別に クーポン円/ポイント円 を按分集計
// ✅ 期間比較（前日/前週/前月/前年）データを取得してExcelへ
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { fetchOrderLotCosts } from "../lib/lots";
import AdminHeader from "../components/AdminHeader";
import { exportSalesXlsx, type PrevData } from "../lib/excelExport";
import "./AdminSales.css";
import Loading from "../components/Loading";

type SalesItem = {
  product_name: string;
  quantity: number;
  avg_unit_price: number;
  subtotal_raw: number;
  subtotal_after_discount: number;
  coupon_orders_count: number;
  points_orders_count: number;
  couponYen: number;
  pointsYen: number;
  cost_unit: number;
  cost_total: number;
  profit: number;
};

type RangeMode = "day" | "week" | "month" | "year";

type OrderRow = {
  id: string;
  total: number | null;
  created_at: string | null;
  status?: string | null;

  subtotal: number | null;
  discount_amount: number | null;
  coupon_code: string | null;
  points_used: number | null;
  points_applied: number | boolean | null;

  // ✅ Excel（注文一覧）用
  email?: string | null;
  name?: string | null;
  payment_method?: string | null;
};

type OrderItemRow = {
  order_id: string;
  product_id: number | null;
  product_name: string | null;
  quantity: number | null;
  price: number | null;
};

type Summary = {
  cashSales: number; // 利益（入金売上）
  orderCount: number;
  grossSubtotal: number; // 商品売上（割引前）
  couponDiscount: number; // クーポン割引額
  pointsTotal: number; // ポイント充当額（売上に含めない）
  couponOrderCount: number;
  pointsOrderCount: number;
  costTotal: number;
  profitTotal: number;
  disposalCost: number; // 廃棄ロス（処分した原価）
  disposalQty: number; // 処分した個数
  guestCount: number; // ゲスト購入の件数
};

type DisposalRow = {
  id: string;
  created_at: string | null;
  product_id: number;
  product_name: string;
  quantity: number;
  cost: number;
  cost_total: number;
  reason: string;
  memo: string;
  lot_label: string;
};

const REASON_LABEL: Record<string, string> = {
  discard: "廃棄（傷み・破損）",
  expired: "期限切れ廃棄",
  return: "返品・返却",
  sample: "試食・サンプル提供",
  other: "その他",
};
type SummaryRpc = { orders?: unknown; items?: unknown };
type ProductCostRow = { id: number | null; name: string | null; cost?: number | null };
type AdjRow = {
  id: string;
  created_at: string | null;
  product_id: number;
  qty: number | null;
  reason: string | null;
  memo: string | null;
  cost: number | null;
  lot_label: string | null;
};

const reasonLabelOf = (v: string) => REASON_LABEL[v] ?? v;

const weekdayLabels = ["日", "月", "火", "水", "木", "金", "土"];

const formatWeekday = (dateStr: string) => {
  if (!dateStr) return "";
  const d = new Date(dateStr + "T00:00:00+09:00");
  if (Number.isNaN(d.getTime())) return "";
  // JST の 0:00 を UTC で見ると前日になるため、9時間ずらしてから曜日を取る
  return weekdayLabels[new Date(d.getTime() + 9 * 3600000).getUTCDay()];
};

const STORAGE_KEY = "admin-sales-state-mode";

const DAY_MS = 86400000;
const JST_MS = 9 * 3600000;

// ✅ JST の日付文字列（YYYY-MM-DD）。ブラウザのタイムゾーンに依存しない
const ymdJst = (d: Date) => new Date(d.getTime() + JST_MS).toISOString().slice(0, 10);

const addDaysStr = (ymd: string, n: number) => {
  const d = new Date(ymd + "T00:00:00+09:00");
  if (Number.isNaN(d.getTime())) return ymd;
  return ymdJst(new Date(d.getTime() + n * DAY_MS));
};

const addMonthsStr = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
};

const yen = (v: number) => Math.round(v).toLocaleString("ja-JP");

type RankKey = "sales" | "qty" | "profit";

type TrendBucket = { key: string; label: string; full: string; sales: number; orders: number };

// ✅ 前期間比（％）の表示
function Delta({ cur, prev, label }: { cur: number; prev: number | null; label: string }) {
  if (prev == null) return <span className="sd-delta is-none">{label}：—</span>;
  if (prev <= 0) {
    return (
      <span className="sd-delta is-none">
        {label}：{cur > 0 ? "新規" : "±0"}
      </span>
    );
  }
  const pct = Math.round(((cur - prev) / prev) * 1000) / 10;
  const cls = pct > 0 ? "is-up" : pct < 0 ? "is-down" : "is-flat";
  const arrow = pct > 0 ? "▲" : pct < 0 ? "▼" : "→";
  return (
    <span className={`sd-delta ${cls}`}>
      {label} {arrow} {Math.abs(pct).toLocaleString("ja-JP")}%
    </span>
  );
}

const toNumber = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const round0 = (v: unknown) => Math.max(0, Math.round(toNumber(v)));

const formatJst = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const paymentMethodLabel = (m: string | null | undefined) => {
  const v = String(m || "").trim();
  if (v === "paypay") return "PayPay";
  if (v === "points") return "ポイント";
  if (v === "coupon") return "クーポン";
  if (v === "guest") return "ゲスト";
  return v || "";
};

// ✅ v36：消費したロットの実際の原価（ファイル内で共有）
const lotCostStore: {
  byOrderProduct: Map<string, number>;
  byOrder: Map<string, number>;
} = { byOrderProduct: new Map(), byOrder: new Map() };

export default function AdminSales() {
  const navigate = useNavigate();
  const today = new Date();

  const formatYMD = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${dd}`;
  };

  const formatYM = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    return `${y}-${m}`;
  };

  const openedDay = formatYMD(today);
  const openedMonth = formatYM(today);
  const openedYear = String(today.getFullYear());

  const loadInitialMode = (): RangeMode => {
    if (typeof window === "undefined") return "day";
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const m = (raw || "").trim() as RangeMode;
      if (m === "day" || m === "week" || m === "month" || m === "year") return m;
      return "day";
    } catch {
      return "day";
    }
  };

  const [mode, setMode] = useState<RangeMode>(loadInitialMode());

  const [day, setDay] = useState<string>(openedDay);
  const [weekBase, setWeekBase] = useState<string>(openedDay);
  const [month, setMonth] = useState<string>(openedMonth);
  const [year, setYear] = useState<string>(openedYear);

  const [summary, setSummary] = useState<Summary>({
    cashSales: 0,
    orderCount: 0,
    grossSubtotal: 0,
    couponDiscount: 0,
    pointsTotal: 0,
    couponOrderCount: 0,
    pointsOrderCount: 0,
    costTotal: 0,
    profitTotal: 0,
    disposalCost: 0,
    disposalQty: 0,
    guestCount: 0,
  });
  const [disposals, setDisposals] = useState<DisposalRow[]>([]);
  const [prev, setPrev] = useState<PrevData | null>(null);
  const [items, setItems] = useState<SalesItem[]>([]);
  const [orderRows, setOrderRows] = useState<OrderRow[]>([]);
  const [itemRows, setItemRows] = useState<OrderItemRow[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  const [excelMsg, setExcelMsg] = useState<string>("");

  const [currentRange, setCurrentRange] = useState<{
    startIso: string;
    endIso: string;
    rangeLabel: string;
    mode: RangeMode;
  } | null>(null);

  // ✅ 表示の切り替え（商品ランキングの並び順・全件表示・グラフで選んだ棒）
  const [rankKey, setRankKey] = useState<RankKey>("sales");
  const [showAllRank, setShowAllRank] = useState(false);
  const [pickedBucket, setPickedBucket] = useState<string | null>(null);

  // ✅ レースコンディション防止（古い応答が新しい応答を上書きしない）
  const loadIdRef = useRef(0);

  // ✅ 商品の仕入れ原価（products.cost）を product_id / 商品名 で引けるように保持
  const costRef = useRef<{ byId: Map<number, number>; byName: Map<string, number> }>({
    byId: new Map(),
    byName: new Map(),
  });

  // ✅ 週の開始。JST 00:00 を UTC メソッドで扱うため、結果として「月曜〜日曜」の週になる（従来どおり）
  const getWeekStartDate = (dateStr: string) => {
    const base = new Date(dateStr + "T00:00:00+09:00");
    if (Number.isNaN(base.getTime())) return null;
    const dow = base.getUTCDay();
    base.setUTCDate(base.getUTCDate() - dow);
    return base;
  };

  const getWeekLabel = (weekBaseStr: string) => {
    if (!weekBaseStr) return "";
    const weekStart = getWeekStartDate(weekBaseStr);
    if (!weekStart) return "";
    const start = weekStart;
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 6);
    return `${ymdJst(start)} ～ ${ymdJst(end)}`;
  };

  const isCouponUsed = (o: OrderRow) => {
    const code = String(o.coupon_code || "").trim();
    return !!code || round0(o.discount_amount) > 0;
  };

  const isPointsUsed = (o: OrderRow) => {
    if (round0(o.points_used) > 0) return true;
    const ap = o.points_applied as unknown;
    if (typeof ap === "boolean") return ap;
    return round0(ap) > 0;
  };

  const splitDiscount = (o: OrderRow, itemsSum: number) => {
    const sub = round0(o.subtotal) > 0 ? round0(o.subtotal) : round0(itemsSum);
    const tot = round0(o.total);
    const combined = Math.max(0, sub - tot);
    const ap = typeof o.points_applied === "boolean" ? 0 : round0(o.points_applied);
    const pts = Math.min(Math.max(round0(o.points_used), ap), combined);
    return { sub, tot, combined, pts, coupon: combined - pts };
  };

  const loadSales = async (
    mode: RangeMode,
    day: string,
    weekBase: string,
    month: string,
    year: string
  ) => {
    const loadId = ++loadIdRef.current;
    setLoading(true);
    setError("");
    setItems([]);
    setOrderRows([]);
    setItemRows([]);
    setExcelMsg("");
    setSummary({
      cashSales: 0,
      orderCount: 0,
      grossSubtotal: 0,
      couponDiscount: 0,
      pointsTotal: 0,
      couponOrderCount: 0,
      pointsOrderCount: 0,
      costTotal: 0,
      profitTotal: 0,
      disposalCost: 0,
      disposalQty: 0,
      guestCount: 0,
    });
    setDisposals([]);
    setPrev(null);
    setPickedBucket(null);
    setShowAllRank(false);

    try {
      let start: Date;
      let end: Date;

      // ✅ 日本時間（+09:00）で日付境界を確定。ブラウザのタイムゾーン設定に依存しない
      if (mode === "day") {
        if (!day) return;
        start = new Date(day + "T00:00:00+09:00");
        end = new Date(start.getTime() + 86400000);
      } else if (mode === "week") {
        if (!weekBase) return;
        const weekStart = getWeekStartDate(weekBase);
        if (!weekStart) return;
        start = weekStart;
        end = new Date(start.getTime() + 7 * 86400000);
      } else if (mode === "month") {
        if (!month) return;
        start = new Date(month + "-01T00:00:00+09:00");
        // 翌月1日の JST 0:00 まで（UTCで月を足すと31日が抜けるため、文字列で計算）
        end = new Date(addMonthsStr(month, 1) + "-01T00:00:00+09:00");
      } else {
        if (!year) return;
        start = new Date(year + "-01-01T00:00:00+09:00");
        end = new Date(start.getTime());
        end.setUTCFullYear(end.getUTCFullYear() + 1);
      }

      const startIso = start.toISOString();
      const endIso = end.toISOString();

      const rangeLabel =
        mode === "day"
          ? day
          : mode === "week"
          ? getWeekLabel(weekBase)
          : mode === "month"
          ? month
          : `${year}年`;

      setCurrentRange({ startIso, endIso, rangeLabel, mode });

      // ✅ RPC で一括取得（RLSの影響を受けない・1リクエストで完了）
      const { data: raw, error: rpcError } = await supabase.rpc("admin_sales_summary", {
        p_start: startIso,
        p_end: endIso,
      });

      if (rpcError) {
        console.error("admin_sales_summary error:", rpcError);
        setError("売上データの取得に失敗しました（admin_sales_summary）");
        return;
      }

      const d = (Array.isArray(raw) ? raw?.[0] : raw) as SummaryRpc | null;
      const ordersArr = (d?.orders ?? []) as unknown as OrderRow[];
      const itemsRows = (d?.items ?? []) as unknown as OrderItemRow[];

      // ✅ 仕入れ原価を取得（products.cost）
      const costById = new Map<number, number>();
      const costByName = new Map<string, number>();
      try {
        const { data: prodRows, error: prodErr } = await supabase
          .from("products_admin")
          .select("id,name,cost");
        if (prodErr) {
          console.error("products cost load error:", prodErr);
        } else {
          for (const pr of (prodRows ?? []) as ProductCostRow[]) {
            const c = Math.max(0, Math.round(Number(pr?.cost ?? 0) || 0));
            if (pr?.id != null) costById.set(Number(pr.id), c);
            if (pr?.name != null) costByName.set(String(pr.name), c);
          }
        }
      } catch (eCost) {
        console.error("products cost load failed:", eCost);
      }
      costRef.current = { byId: costById, byName: costByName };

      // ✅ v36：実際に消費したロット原価（同じ商品でもロットごとに原価が違う場合に対応）
      try {
        const res = await fetchOrderLotCosts(ordersArr.map((o) => String(o.id)));
        lotCostStore.byOrderProduct = res.byOrderProduct;
        lotCostStore.byOrder = res.byOrder;
      } catch (eLotCost) {
        console.warn("lot cost load failed:", eLotCost);
      }

      // 注文×商品ごとの数量（ロット原価を行ごとに按分するため）
      const lotQtyByOrderProduct = new Map<string, number>();
      for (const row of itemsRows) {
        if (!row.order_id || row.product_id == null) continue;
        const k = `${row.order_id}__${Number(row.product_id)}`;
        lotQtyByOrderProduct.set(k, (lotQtyByOrderProduct.get(k) || 0) + round0(row.quantity));
      }

      const costOf = (row: OrderItemRow) => {
        const byId = row.product_id != null ? costById.get(Number(row.product_id)) : undefined;
        if (byId != null) return byId;
        return costByName.get(String(row.product_name ?? "")) ?? 0;
      };

      if (loadId !== loadIdRef.current) return;
      if (!ordersArr || ordersArr.length === 0) return;

      setOrderRows(ordersArr);
      setItemRows(itemsRows);

      // --- ここから集計（割引按分も含む） ---
      const orderMap = new Map<string, OrderRow>(ordersArr.map((o) => [o.id, o]));
      const orderSubtotalFromItems = new Map<string, number>();

      const byOrderProduct = new Map<
        string,
        { orderId: string; productName: string; qty: number; rawSub: number; costUnit: number }
      >();

      // ✅ 注文ごとの仕入れ原価合計
      const orderCostById = new Map<string, number>();

      for (const row of itemsRows) {
        const orderId = String(row.order_id || "");
        if (!orderId) continue;

        const productName = (row.product_name ?? "不明な商品") as string;
        const qty = round0(row.quantity);
        const price = round0(row.price);
        const rawSub = qty * price;

        orderSubtotalFromItems.set(
          orderId,
          (orderSubtotalFromItems.get(orderId) || 0) + rawSub
        );

        // ✅ v36：ロット原価があればそれを按分、無ければ商品の標準原価
        const lotKey = row.product_id != null ? `${orderId}__${Number(row.product_id)}` : "";
        const lotTotal = lotKey ? lotCostStore.byOrderProduct.get(lotKey) : undefined;
        const lotQty = lotKey ? lotQtyByOrderProduct.get(lotKey) || 0 : 0;
        const rowCost =
          lotTotal != null && lotQty > 0
            ? Math.round((lotTotal * qty) / lotQty)
            : costOf(row) * qty;
        const costUnit = qty > 0 ? Math.round(rowCost / qty) : 0;

        const key = `${orderId}__${productName}`;
        if (!byOrderProduct.has(key)) {
          byOrderProduct.set(key, { orderId, productName, qty: 0, rawSub: 0, costUnit });
        }
        const cur = byOrderProduct.get(key)!;
        cur.qty += qty;
        cur.rawSub += rawSub;
        cur.costUnit = costUnit;

        orderCostById.set(orderId, (orderCostById.get(orderId) || 0) + rowCost);
      }

      const productAgg = new Map<
        string,
        {
          quantity: number;
          subtotal_raw: number;
          subtotal_after_discount: number;
          couponOrders: Set<string>;
          pointsOrders: Set<string>;
          couponYen: number;
          pointsYen: number;
          cost_total: number;
        }
      >();

      for (const { orderId, productName, qty, rawSub, costUnit } of byOrderProduct.values()) {
        const o = orderMap.get(orderId);
        if (!o) continue;

        const s = splitDiscount(o, orderSubtotalFromItems.get(orderId) || 0);
        const orderSubtotal = s.sub;
        const orderDiscountTotal = s.combined;

        let share = 0;
        if (orderSubtotal > 0 && orderDiscountTotal > 0 && rawSub > 0) {
          const ratio = Math.min(1, Math.max(0, rawSub / orderSubtotal));
          share = Math.min(rawSub, Math.round(orderDiscountTotal * ratio));
        }

        const after = Math.max(0, rawSub - share);

        // この商品に乗った クーポン円 / ポイント円（割引を比率で按分）
        let couponYenShare = 0;
        let pointsYenShare = 0;
        if (orderSubtotal > 0 && rawSub > 0) {
          const ratio = Math.min(1, Math.max(0, rawSub / orderSubtotal));
          couponYenShare = Math.round(s.coupon * ratio);
          pointsYenShare = Math.round(s.pts * ratio);
        }

        if (!productAgg.has(productName)) {
          productAgg.set(productName, {
            quantity: 0,
            subtotal_raw: 0,
            subtotal_after_discount: 0,
            couponOrders: new Set<string>(),
            pointsOrders: new Set<string>(),
            couponYen: 0,
            pointsYen: 0,
            cost_total: 0,
          });
        }

        const p = productAgg.get(productName)!;
        p.quantity += qty;
        p.subtotal_raw += rawSub;
        p.subtotal_after_discount += after;
        p.couponYen += couponYenShare;
        p.pointsYen += pointsYenShare;
        p.cost_total += costUnit * qty;

        if (isCouponUsed(o)) p.couponOrders.add(orderId);
        if (isPointsUsed(o)) p.pointsOrders.add(orderId);
      }

      const list: SalesItem[] = Array.from(productAgg.entries())
        .map(([product_name, v]) => {
          const quantity = Math.max(0, Math.round(v.quantity));
          const subtotalRaw = Math.round(v.subtotal_raw);
          return {
            product_name,
            quantity,
            avg_unit_price: quantity > 0 ? Math.round(subtotalRaw / quantity) : 0,
            subtotal_raw: subtotalRaw,
            subtotal_after_discount: Math.round(v.subtotal_after_discount),
            coupon_orders_count: v.couponOrders.size,
            points_orders_count: v.pointsOrders.size,
            couponYen: Math.round(v.couponYen),
            pointsYen: Math.round(v.pointsYen),
            cost_unit: quantity > 0 ? Math.round(v.cost_total / quantity) : 0,
            cost_total: Math.round(v.cost_total),
            profit: Math.round(v.subtotal_after_discount - v.cost_total),
          };
        })
        .sort((a, b) => b.subtotal_after_discount - a.subtotal_after_discount);

      let cash = 0;
      let gross = 0;
      let ptotal = 0;
      let ctotal = 0;
      let cCnt = 0;
      let pCnt = 0;
      let costSum = 0;
      for (const o of ordersArr) {
        const s = splitDiscount(o, orderSubtotalFromItems.get(o.id) || 0);
        cash += round0(o.total);
        gross += s.sub;
        ptotal += s.pts;
        ctotal += s.coupon;
        costSum += Math.round(orderCostById.get(o.id) || 0);
        if (isCouponUsed(o)) cCnt++;
        if (isPointsUsed(o)) pCnt++;
      }

      // ✅ 廃棄ロス（在庫を減らした履歴＝処分した原価）を取得
      let disposalRows: DisposalRow[] = [];
      let disposalCost = 0;
      let disposalQty = 0;
      try {
        const { data: adjRaw, error: adjErr } = await supabase
          .from("stock_adjustments")
          .select("id,created_at,product_id,qty,reason,memo,cost,lot_label")
          .gte("created_at", startIso)
          .lt("created_at", endIso)
          .order("created_at", { ascending: false });

        if (adjErr) {
          console.warn("stock_adjustments error:", adjErr);
        } else if (adjRaw && adjRaw.length > 0) {
          const pids = Array.from(new Set((adjRaw as AdjRow[]).map((r) => Number(r.product_id))));
          const nameById = new Map<number, string>();
          const { data: prodRaw } = await supabase.from("products").select("id,name").in("id", pids);
          for (const pr of (prodRaw ?? []) as ProductCostRow[]) nameById.set(Number(pr.id), String(pr.name ?? ""));

          disposalRows = (adjRaw as AdjRow[])
            .filter((r) => toNumber(r.qty) < 0)
            .map((r) => {
              const qty = Math.abs(Math.round(toNumber(r.qty)));
              const cost = Math.max(0, Math.round(toNumber(r.cost)));
              return {
                id: String(r.id),
                created_at: r.created_at ?? null,
                product_id: Number(r.product_id),
                product_name: nameById.get(Number(r.product_id)) ?? `商品ID ${r.product_id}`,
                quantity: qty,
                cost,
                cost_total: qty * cost,
                reason: reasonLabelOf(String(r.reason ?? "")),
                memo: String(r.memo ?? ""),
                lot_label: String(r.lot_label ?? ""),
              };
            });
          disposalCost = disposalRows.reduce((sum, r) => sum + r.cost_total, 0);
          disposalQty = disposalRows.reduce((sum, r) => sum + r.quantity, 0);
        }
      } catch (eAdj) {
        console.warn("disposal load failed:", eAdj);
      }

      // ✅ ゲスト購入（user_id が空）の件数
      let guestCount = 0;
      try {
        const { count } = await supabase
          .from("orders_view")
          .select("id", { count: "exact", head: true })
          .is("user_id", null)
          .eq("status", "paid")
          .gte("created_at", startIso)
          .lt("created_at", endIso);
        guestCount = Number(count ?? 0);
      } catch (eGuest) {
        console.warn("guest count failed:", eGuest);
      }

      if (loadId !== loadIdRef.current) return;
      setDisposals(disposalRows);
      setItems(list);
      setSummary({
        cashSales: cash,
        orderCount: ordersArr.length,
        grossSubtotal: gross,
        couponDiscount: ctotal,
        pointsTotal: ptotal,
        couponOrderCount: cCnt,
        pointsOrderCount: pCnt,
        costTotal: Math.round(costSum),
        disposalCost: Math.round(disposalCost),
        disposalQty,
        guestCount,
        profitTotal: Math.round(cash - costSum - disposalCost),
      });

      // ✅ 比較期間（前日/前週/前月/前年）も取得 → Excel の「期間比較」シート用
      let prevStart: Date | null = null;
      let prevEnd: Date | null = null;
      let prevLabel = "";
      try {
        if (mode === "day") {
          prevStart = new Date(start.getTime() - 86400000);
          prevEnd = start;
          prevLabel = "前日";
        } else if (mode === "week") {
          prevStart = new Date(start.getTime() - 7 * 86400000);
          prevEnd = start;
          prevLabel = "前週";
        } else if (mode === "month") {
          prevStart = new Date(addMonthsStr(month, -1) + "-01T00:00:00+09:00");
          prevEnd = start;
          prevLabel = "前月";
        } else {
          prevStart = new Date(start.getTime());
          prevStart.setUTCFullYear(prevStart.getUTCFullYear() - 1);
          prevEnd = start;
          prevLabel = "前年";
        }

        // ✅ 期間がまだ途中（今日・今週・今月・今年）のときは、前の期間も「同じ経過時間ぶん」だけと比べる
        //    例：12/5 時点の今月 → 11/1〜11/5 の同じ時刻まで
        const nowMs = Date.now();
        if (end.getTime() > nowMs && nowMs > start.getTime()) {
          const elapsed = nowMs - start.getTime();
          prevEnd = new Date(Math.min(start.getTime(), prevStart.getTime() + elapsed));
          prevLabel = `${prevLabel}同時点`;
        }

        const prevRes = await supabase.rpc("admin_sales_summary", {
          p_start: prevStart.toISOString(),
          p_end: prevEnd.toISOString(),
        });
        if (loadId !== loadIdRef.current) return;
        if (!prevRes.error) {
          const pd = (Array.isArray(prevRes.data) ? prevRes.data?.[0] : prevRes.data) as SummaryRpc | null;
          const pOrders = (pd?.orders ?? []) as unknown as OrderRow[];
          const pItems = (pd?.items ?? []) as unknown as OrderItemRow[];
          const pSumByOrder = new Map<string, number>();
          for (const it of pItems) {
            if (!it.order_id) continue;
            pSumByOrder.set(
              it.order_id,
              (pSumByOrder.get(it.order_id) || 0) + round0(it.price) * round0(it.quantity)
            );
          }
          let pCash = 0;
          let pGross = 0;
          for (const o of pOrders) {
            pCash += round0(o.total);
            pGross += round0(o.subtotal) > 0 ? round0(o.subtotal) : (pSumByOrder.get(o.id) || 0);
          }
          if (pd?.orders !== undefined) {
            setPrev({
              label: prevLabel,
              current: { cashSales: cash, orderCount: ordersArr.length, grossSubtotal: gross },
              previous: { cashSales: pCash, orderCount: pOrders.length, grossSubtotal: pGross },
            });
          }
        }
      } catch (ePrev) {
        console.error("prev period fetch error:", ePrev);
        setPrev(null);
      }
    } catch (e) {
      console.error(e);
      if (loadId === loadIdRef.current) setError("予期せぬエラーが発生しました");
    } finally {
      if (loadId === loadIdRef.current) setLoading(false);
    }
  };

  // ✅ 初回表示時に「開いた日」に必ず合わせる
  useEffect(() => {
    setDay(openedDay);
    setWeekBase(openedDay);
    setMonth(openedMonth);
    setYear(openedYear);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    loadSales(mode, day, weekBase, month, year);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, day, weekBase, month, year]);

  // ✅ モードだけ保存
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(STORAGE_KEY, mode);
  }, [mode]);

  const rangeLabel =
    mode === "day"
      ? day
      : mode === "week"
      ? getWeekLabel(weekBase)
      : mode === "month"
      ? month
      : `${year}年`;

  const buildItemsTextMap = () => {
    const byOrder = new Map<string, Map<string, number>>();
    for (const it of itemRows) {
      if (!it.order_id) continue;
      if (!byOrder.has(it.order_id)) byOrder.set(it.order_id, new Map());
      const m = byOrder.get(it.order_id)!;
      const name = String(it.product_name || "不明な商品");
      m.set(name, (m.get(name) || 0) + round0(it.quantity));
    }
    const out = new Map<string, string>();
    for (const [oid, m] of byOrder) {
      out.set(oid, Array.from(m.entries()).map(([n, q]) => `${n}×${q}`).join("、"));
    }
    return out;
  };

  // ✅ Blob ダウンロード（サーバー生成のExcel用）
  const downloadBlob = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportExcel = async () => {
    if (!currentRange) return;
    if (orderRows.length === 0) {
      setExcelMsg("この期間に売上のデータがありません");
      return;
    }
    try {
      const nowJst = new Date().toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
      const itemsTextMap = buildItemsTextMap();
      const itemSumByOrder = new Map<string, number>();
      for (const it of itemRows) {
        if (!it.order_id) continue;
        itemSumByOrder.set(
          it.order_id,
          (itemSumByOrder.get(it.order_id) || 0) + round0(it.price) * round0(it.quantity)
        );
      }

      // ✅ v36：実際に消費したロット原価を優先（無ければ商品の標準原価）
      const orderCost = new Map<string, number>();
      for (const it of itemRows) {
        if (!it.order_id) continue;
        const k = it.product_id != null ? `${it.order_id}__${Number(it.product_id)}` : "";
        const lotTotal = k ? lotCostStore.byOrderProduct.get(k) : undefined;
        const c =
          lotTotal != null
            ? lotTotal
            : ((it.product_id != null ? costRef.current.byId.get(Number(it.product_id)) : undefined) ??
                costRef.current.byName.get(String(it.product_name ?? "")) ??
                0) * round0(it.quantity);
        orderCost.set(it.order_id, (orderCost.get(it.order_id) || 0) + c);
      }

      const orderData = orderRows.map((o) => {
        const s = splitDiscount(o, itemSumByOrder.get(o.id) || 0);
        const cost = Math.round(orderCost.get(o.id) || 0);
        return {
          id: o.id,
          created_at: formatJst(o.created_at),
          name: String(o.name || ""),
          email: String(o.email || ""),
          payment_method: paymentMethodLabel(o.payment_method),
          itemsText: itemsTextMap.get(o.id) || "-",
          subtotal: s.sub,
          couponCode: String(o.coupon_code || ""),
          coupon: s.coupon,
          points: s.pts,
          total: round0(o.total),
          cost,
          profit: round0(o.total) - cost,
        };
      });

      const payload = {
        range: { label: currentRange.rangeLabel, nowJst },
        summary,
        prev,
        products: items,
        orders: orderData,
        disposals,
      };
      const labelSafe = (currentRange.rangeLabel || "期間").replace(/[\\/:*?"<>|～~]/g, "_");
      const fileName = `OFFICE NAGAZON売上_${labelSafe}.xlsx`;

      // ✅ サーバー（VPS/Python）で本物のネイティブグラフ入りExcelを生成を試みる
      //   未セットアップ時は 404 等で失敗するので、下のフォールバックに自動で切り替わる
      let served = false;
      try {
        const res = await fetch("/api/export-sales-xlsx", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const blob = await res.blob();
          downloadBlob(blob, fileName);
          served = true;
        } else {
          console.warn("export-sales-xlsx server returned", res.status);
        }
      } catch (eServer) {
        console.error("server excel path failed:", eServer);
      }

      if (!served) {
        // ✅ フォールバック：ブラウザ内で生成（数式入り・セル塗りグラフ）
        await exportSalesXlsx(
          { label: currentRange.rangeLabel, nowJst },
          summary,
          prev,
          items,
          orderData,
          disposals
        );
      }
      setExcelMsg("Excelをダウンロードしました");
    } catch (e) {
      console.error(e);
      setExcelMsg("Excelの作成に失敗しました");
    }
  };

  // ===================== 表示用の集計 =====================

  const prevLabel = prev?.label ?? (mode === "day" ? "前日" : mode === "week" ? "前週" : mode === "month" ? "前月" : "前年");
  const prevVals = prev?.previous ?? null;
  const avgOrder = summary.orderCount > 0 ? summary.cashSales / summary.orderCount : 0;
  const prevAvgOrder =
    prevVals && prevVals.orderCount > 0 ? prevVals.cashSales / prevVals.orderCount : prevVals ? 0 : null;
  const marginPct = summary.cashSales > 0 ? Math.round((summary.profitTotal / summary.cashSales) * 100) : null;
  const totalQty = items.reduce((s, it) => s + it.quantity, 0);

  // ✅ 推移グラフ：日=1時間ごと / 週・月=1日ごと / 年=1か月ごと（注文の入金額 total を合計）
  const trend = useMemo<TrendBucket[]>(() => {
    if (!currentRange) return [];
    const start = new Date(currentRange.startIso).getTime();
    const end = new Date(currentRange.endIso).getTime();
    const m = currentRange.mode;
    let buckets: TrendBucket[] = [];
    let indexOf: (t: number) => number;

    if (m === "day") {
      buckets = Array.from({ length: 24 }, (_, h) => ({
        key: `h${h}`,
        label: `${h}`,
        full: `${h}:00〜${h}:59`,
        sales: 0,
        orders: 0,
      }));
      indexOf = (t) => Math.floor((t - start) / 3600000);
    } else if (m === "week" || m === "month") {
      const n = Math.round((end - start) / DAY_MS);
      buckets = Array.from({ length: n }, (_, i) => {
        const ymd = ymdJst(new Date(start + i * DAY_MS));
        const md = `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`;
        const wd = formatWeekday(ymd);
        return {
          key: ymd,
          label: m === "week" ? `${md}(${wd})` : String(Number(ymd.slice(8, 10))),
          full: `${md}（${wd}）`,
          sales: 0,
          orders: 0,
        };
      });
      indexOf = (t) => Math.floor((t - start) / DAY_MS);
    } else {
      buckets = Array.from({ length: 12 }, (_, i) => ({
        key: `m${i}`,
        label: `${i + 1}月`,
        full: `${i + 1}月`,
        sales: 0,
        orders: 0,
      }));
      indexOf = (t) => new Date(t + JST_MS).getUTCMonth();
    }

    for (const o of orderRows) {
      const t = o.created_at ? new Date(o.created_at).getTime() : NaN;
      if (!Number.isFinite(t) || t < start || t >= end) continue;
      const b = buckets[indexOf(t)];
      if (!b) continue;
      b.sales += round0(o.total);
      b.orders += 1;
    }

    // 日表示は営業時間まわり（データのある時間＋8〜20時）だけに絞る
    if (m === "day") {
      const used = buckets.filter((b) => b.orders > 0).map((b) => Number(b.label));
      const lo = Math.min(8, ...used);
      const hi = Math.max(20, ...used);
      buckets = buckets.slice(lo, hi + 1);
    }
    return buckets;
  }, [orderRows, currentRange]);

  const trendMax = Math.max(0, ...trend.map((b) => b.sales));
  const trendBest = trend.reduce<TrendBucket | null>(
    (best, b) => (b.sales > 0 && (!best || b.sales > best.sales) ? b : best),
    null
  );
  const trendActive = trend.filter((b) => b.orders > 0).length;
  const picked = trend.find((b) => b.key === pickedBucket) ?? null;
  const trendUnit = currentRange?.mode === "day" ? "時間" : currentRange?.mode === "year" ? "か月" : "日";
  const labelEvery = trend.length > 16 ? 5 : trend.length > 12 ? 2 : 1;

  // ✅ 商品ランキング
  const rankValue = (it: SalesItem) =>
    rankKey === "qty" ? it.quantity : rankKey === "profit" ? it.profit : it.subtotal_after_discount;
  const ranked = useMemo(() => {
    const val = (it: SalesItem) =>
      rankKey === "qty" ? it.quantity : rankKey === "profit" ? it.profit : it.subtotal_after_discount;
    return [...items].sort((a, b) => val(b) - val(a));
  }, [items, rankKey]);
  const rankMax = Math.max(1, ...ranked.map((it) => Math.max(0, rankValue(it))));
  const RANK_LIMIT = 10;
  const rankShown = showAllRank ? ranked : ranked.slice(0, RANK_LIMIT);
  const rankUnit = rankKey === "qty" ? "個" : "円";

  const openProduct = (name: string) => {
    if (!currentRange) return;
    navigate(`/admin-sales-product/${encodeURIComponent(name)}`, {
      state: {
        startIso: currentRange.startIso,
        endIso: currentRange.endIso,
        rangeLabel: currentRange.rangeLabel,
      },
    });
  };

  // ✅ 期間の移動
  const shiftPeriod = (dir: -1 | 1) => {
    if (mode === "day") setDay(addDaysStr(day, dir));
    else if (mode === "week") setWeekBase(addDaysStr(weekBase, 7 * dir));
    else if (mode === "month") setMonth(addMonthsStr(month, dir));
    else setYear(String((Number(year) || today.getFullYear()) + dir));
  };
  const goNow = () => {
    setDay(openedDay);
    setWeekBase(openedDay);
    setMonth(openedMonth);
    setYear(openedYear);
  };
  const isNow =
    mode === "day"
      ? day === openedDay
      : mode === "week"
      ? getWeekLabel(weekBase) === getWeekLabel(openedDay)
      : mode === "month"
      ? month === openedMonth
      : year === openedYear;
  const nowLabel = mode === "day" ? "今日" : mode === "week" ? "今週" : mode === "month" ? "今月" : "今年";

  const MODES: { key: RangeMode; label: string }[] = [
    { key: "day", label: "日" },
    { key: "week", label: "週" },
    { key: "month", label: "月" },
    { key: "year", label: "年" },
  ];

  const prettyRange =
    mode === "day"
      ? `${day.replace(/-/g, "/")}${formatWeekday(day) ? `（${formatWeekday(day)}）` : ""}`
      : mode === "month"
      ? `${month.slice(0, 4)}年${Number(month.slice(5, 7))}月`
      : mode === "week"
      ? rangeLabel.replace(/-/g, "/")
      : rangeLabel;

  const hasData = summary.orderCount > 0;

  return (
    <>
      <AdminHeader />

      <div className="sales-dash">
        {/* ---------- ヘッダー ---------- */}
        <header className="sd-head">
          <div>
            <h2 className="sd-title">売上状況</h2>
            <p className="sd-lead">支払い済みの注文だけを集計しています（日本時間）。</p>
          </div>
          <div className="sd-head-actions">
            <button
              type="button"
              className="sd-btn sd-btn-excel"
              onClick={handleExportExcel}
              disabled={loading || orderRows.length === 0}
              title="サマリー・商品別売上・チャート・注文一覧の4シート"
            >
              ⬇ Excelで保存
            </button>
          </div>
        </header>
        {excelMsg && <p className="sd-excel-msg">{excelMsg}</p>}

        {/* ---------- 期間の切り替え ---------- */}
        <section className="sd-period" aria-label="期間の切り替え">
          <div className="sd-modes" role="tablist">
            {MODES.map((m) => (
              <button
                key={m.key}
                type="button"
                role="tab"
                aria-selected={mode === m.key}
                className={mode === m.key ? "sd-mode is-active" : "sd-mode"}
                onClick={() => setMode(m.key)}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="sd-nav">
            <button type="button" className="sd-nav-arrow" onClick={() => shiftPeriod(-1)} aria-label="前の期間">
              ‹
            </button>
            <div className="sd-nav-center">
              <div className="sd-nav-label">{prettyRange}</div>
              <label className="sd-nav-pick">
                <span>{mode === "week" ? "週の日付を選ぶ" : mode === "year" ? "年を入力" : "日付を選ぶ"}</span>
                {mode === "day" && <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />}
                {mode === "week" && (
                  <input type="date" value={weekBase} onChange={(e) => setWeekBase(e.target.value)} />
                )}
                {mode === "month" && (
                  <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
                )}
                {mode === "year" && (
                  <input
                    type="number"
                    min="2000"
                    max="2100"
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                  />
                )}
              </label>
            </div>
            <button type="button" className="sd-nav-arrow" onClick={() => shiftPeriod(1)} aria-label="次の期間">
              ›
            </button>
          </div>

          <button type="button" className="sd-btn sd-btn-ghost sd-now" onClick={goNow} disabled={isNow}>
            {nowLabel}へ
          </button>
        </section>

        {loading ? (
          <Loading />
        ) : error ? (
          <p className="sd-error">{error}</p>
        ) : (
          <>
            {/* ---------- 主要な数字 ---------- */}
            <section className="sd-kpis">
              <div className="sd-kpi is-main">
                <div className="sd-kpi-label">売上（入金額）</div>
                <div className="sd-kpi-value">
                  {yen(summary.cashSales)}
                  <small>円</small>
                </div>
                <Delta cur={summary.cashSales} prev={prevVals ? prevVals.cashSales : null} label={`${prevLabel}比`} />
                {prevVals && <div className="sd-kpi-sub">{prevLabel} {yen(prevVals.cashSales)}円</div>}
              </div>

              <div className="sd-kpi">
                <div className="sd-kpi-label">粗利（利益）</div>
                <div className={`sd-kpi-value${summary.profitTotal < 0 ? " is-neg" : ""}`}>
                  {summary.profitTotal < 0 ? "−" : ""}
                  {yen(Math.abs(summary.profitTotal))}
                  <small>円</small>
                </div>
                <div className="sd-kpi-sub">
                  粗利率 <b>{marginPct == null ? "—" : `${marginPct}%`}</b>
                </div>
              </div>

              <div className="sd-kpi">
                <div className="sd-kpi-label">注文数</div>
                <div className="sd-kpi-value">
                  {summary.orderCount.toLocaleString("ja-JP")}
                  <small>件</small>
                </div>
                <Delta cur={summary.orderCount} prev={prevVals ? prevVals.orderCount : null} label={`${prevLabel}比`} />
                <div className="sd-kpi-sub">販売 {totalQty.toLocaleString("ja-JP")} 個</div>
              </div>

              <div className="sd-kpi">
                <div className="sd-kpi-label">客単価</div>
                <div className="sd-kpi-value">
                  {yen(avgOrder)}
                  <small>円</small>
                </div>
                <Delta cur={avgOrder} prev={prevAvgOrder} label={`${prevLabel}比`} />
                <div className="sd-kpi-sub">1注文あたりの入金額</div>
              </div>
            </section>

            {!hasData ? (
              <p className="sd-empty">この期間の売上はありません</p>
            ) : (
              <>
                <div className="sd-grid">
                  {/* ---------- 推移グラフ ---------- */}
                  <section className="sd-panel sd-trend">
                    <div className="sd-panel-head">
                      <h3>
                        売上の推移
                        <span>（{currentRange?.mode === "day" ? "1時間ごと" : currentRange?.mode === "year" ? "月ごと" : "日ごと"}）</span>
                      </h3>
                      {trendBest && (
                        <p className="sd-panel-note">
                          最も売れた{trendUnit === "時間" ? "時間" : trendUnit === "か月" ? "月" : "日"}：
                          <b>{trendBest.full}</b> {yen(trendBest.sales)}円
                        </p>
                      )}
                    </div>

                    <div className="sd-bars" role="list">
                      {trend.map((b, i) => {
                        const h = trendMax > 0 ? (b.sales / trendMax) * 100 : 0;
                        const isPicked = b.key === pickedBucket;
                        return (
                          <button
                            key={b.key}
                            type="button"
                            role="listitem"
                            className={`sd-bar${isPicked ? " is-picked" : ""}${b === trendBest ? " is-best" : ""}`}
                            onClick={() => setPickedBucket(isPicked ? null : b.key)}
                            onMouseEnter={() => setPickedBucket(b.key)}
                            aria-label={`${b.full} 売上${yen(b.sales)}円 ${b.orders}件`}
                          >
                            <span className="sd-bar-track">
                              <span
                                className="sd-bar-fill"
                                style={{ height: b.sales > 0 ? `max(4px, ${h}%)` : 0 }}
                              />
                            </span>
                            <span className="sd-bar-label">
                              {i % labelEvery === 0 || i === trend.length - 1 ? b.label : ""}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="sd-trend-foot" aria-live="polite">
                      {picked ? (
                        <>
                          <b>{picked.full}</b> 売上 <b>{yen(picked.sales)}円</b>・{picked.orders}件
                        </>
                      ) : (
                        <>
                          棒をタップ（PCはマウスを乗せる）と金額が出ます。売上のあった{trendUnit}：{trendActive}
                        </>
                      )}
                    </div>
                  </section>

                  {/* ---------- お金の内訳 ---------- */}
                  <section className="sd-panel sd-flow">
                    <div className="sd-panel-head">
                      <h3>お金の内訳</h3>
                    </div>
                    <dl className="sd-flow-list">
                      <div className="sd-flow-row">
                        <dt>商品の売上（割引前）</dt>
                        <dd>{yen(summary.grossSubtotal)}円</dd>
                      </div>
                      <div className="sd-flow-row is-minus">
                        <dt>
                          クーポン割引<span>{summary.couponOrderCount}件</span>
                        </dt>
                        <dd>−{yen(summary.couponDiscount)}円</dd>
                      </div>
                      <div className="sd-flow-row is-minus">
                        <dt>
                          ポイント充当<span>{summary.pointsOrderCount}件</span>
                        </dt>
                        <dd>−{yen(summary.pointsTotal)}円</dd>
                      </div>
                      <div className="sd-flow-row is-total">
                        <dt>入金売上</dt>
                        <dd>{yen(summary.cashSales)}円</dd>
                      </div>
                      <div className="sd-flow-row is-minus">
                        <dt>仕入れ原価</dt>
                        <dd>−{yen(summary.costTotal)}円</dd>
                      </div>
                      <div className="sd-flow-row is-minus">
                        <dt>
                          廃棄ロス<span>{summary.disposalQty.toLocaleString("ja-JP")}個</span>
                        </dt>
                        <dd>−{yen(summary.disposalCost)}円</dd>
                      </div>
                      <div className="sd-flow-row is-result">
                        <dt>粗利（利益）</dt>
                        <dd>
                          {summary.profitTotal < 0 ? "−" : ""}
                          {yen(Math.abs(summary.profitTotal))}円
                        </dd>
                      </div>
                    </dl>
                    <ul className="sd-chips">
                      <li>ゲスト購入 {summary.guestCount.toLocaleString("ja-JP")}件</li>
                      <li>クーポン利用 {summary.couponOrderCount}件</li>
                      <li>ポイント利用 {summary.pointsOrderCount}件</li>
                    </ul>
                    <p className="sd-note">
                      クーポン割引・ポイント充当は売上に含みません。原価が未登録の商品は0円で計算されます。
                    </p>
                    <div className="sd-correct">
                      <span>原価・廃棄ロスの金額が違うときは</span>
                      <button type="button" className="sd-btn sd-btn-ghost" onClick={() => navigate("/admin-corrections")}>
                        緊急修正へ
                      </button>
                    </div>
                  </section>
                </div>

                {/* ---------- 商品ランキング ---------- */}
                <section className="sd-panel sd-rank">
                  <div className="sd-panel-head sd-rank-head">
                    <h3>
                      商品ランキング<span>（{items.length}商品・タップで注文一覧）</span>
                    </h3>
                    <div className="sd-seg" role="tablist" aria-label="並び順">
                      {(
                        [
                          ["sales", "売上順"],
                          ["qty", "個数順"],
                          ["profit", "粗利順"],
                        ] as [RankKey, string][]
                      ).map(([k, l]) => (
                        <button
                          key={k}
                          type="button"
                          role="tab"
                          aria-selected={rankKey === k}
                          className={rankKey === k ? "is-active" : ""}
                          onClick={() => setRankKey(k)}
                        >
                          {l}
                        </button>
                      ))}
                    </div>
                  </div>

                  <ol className="sd-rank-list">
                    {rankShown.map((it, idx) => {
                      const v = rankValue(it);
                      const w = v > 0 ? Math.max(2, (v / rankMax) * 100) : 0;
                      const share =
                        rankKey === "qty"
                          ? totalQty > 0
                            ? Math.round((it.quantity / totalQty) * 100)
                            : 0
                          : summary.cashSales > 0
                          ? Math.round((it.subtotal_after_discount / summary.cashSales) * 100)
                          : 0;
                      const itMargin =
                        it.subtotal_after_discount > 0
                          ? Math.round((it.profit / it.subtotal_after_discount) * 100)
                          : null;
                      return (
                        <li key={it.product_name}>
                          <button type="button" className="sd-rank-item" onClick={() => openProduct(it.product_name)}>
                            <span className={`sd-rank-no${idx < 3 ? ` is-top${idx + 1}` : ""}`}>{idx + 1}</span>
                            <span className="sd-rank-body">
                              <span className="sd-rank-top">
                                <span className="sd-rank-name">{it.product_name}</span>
                                <span className="sd-rank-val">
                                  {v < 0 ? "−" : ""}
                                  {rankKey === "qty" ? Math.abs(v).toLocaleString("ja-JP") : yen(Math.abs(v))}
                                  <small>{rankUnit}</small>
                                </span>
                              </span>
                              <span className="sd-rank-track">
                                <span className="sd-rank-fill" style={{ width: `${w}%` }} />
                              </span>
                              <span className="sd-rank-meta">
                                <span>{it.quantity.toLocaleString("ja-JP")}個</span>
                                <span>売上 {yen(it.subtotal_after_discount)}円</span>
                                <span className={it.profit < 0 ? "is-neg" : "is-pos"}>
                                  粗利 {it.profit < 0 ? "−" : ""}
                                  {yen(Math.abs(it.profit))}円{itMargin != null ? `（${itMargin}%）` : ""}
                                </span>
                                {rankKey !== "profit" && <span>構成比 {share}%</span>}
                                {it.coupon_orders_count > 0 && (
                                  <span className="sd-tag is-coupon">クーポン{it.coupon_orders_count}</span>
                                )}
                                {it.points_orders_count > 0 && (
                                  <span className="sd-tag is-points">ポイント{it.points_orders_count}</span>
                                )}
                              </span>
                            </span>
                            <span className="sd-rank-go" aria-hidden="true">
                              ›
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ol>

                  {ranked.length > RANK_LIMIT && (
                    <button
                      type="button"
                      className="sd-btn sd-btn-ghost sd-rank-more"
                      onClick={() => setShowAllRank((v) => !v)}
                    >
                      {showAllRank ? "上位10件だけ表示" : `すべて表示（残り${ranked.length - RANK_LIMIT}商品）`}
                    </button>
                  )}
                </section>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}
