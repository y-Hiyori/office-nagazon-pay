// src/pages/AdminPage.tsx
// ✅ 商品管理（統合・v22）
//   ・商品を探しやすい一覧（検索＋絞り込みチップ＋統計）
//   ・カードをタップ → 商品ごとの操作パネル（在庫の追加／ロット編集／在庫を減らす／セール）
//   ・在庫の追加＝ロットの追加（原価と期限は必須）
//   ・ロットの保存はパネル下の「変更を保存」1つに統一
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import AdminHeader from "../components/AdminHeader";
import "./AdminPage.css";
import "./AdminCosts.css";
import { findProductImage } from "../data/products";
import {
  ensureProductImageUrls,
  getProductImageUrl,
  useProductImages,
} from "../lib/productImages";
import { removeProductImage, saveProductImage } from "../lib/productImageApi";
import ProductImagePicker from "../components/ProductImagePicker";
import ProductDescriptionEditor from "../components/ProductDescriptionEditor";
import ProductDescriptionPhotos from "../components/ProductDescriptionPhotos";
import {
  daysLeftOf,
  expiryStatusLabel,
  expiryStatusOf,
  isSaleLive,
  setProductSale,
  setProductSaleActive,
  setProductSaleCouponAllowed,
  type ExpiryStatus,
} from "../lib/lots";
import { appDialog } from "../lib/appDialog";
import Loading from "../components/Loading";

type ViewMode =
  | "all"
  | "selling"
  | "hidden"
  | "stock"
  | "expiry"
  | "expired"
  | "sale"
  | "missing"
  | "noimage";

type ProductRow = {
  id: number;
  name: string | null;
  price: number | null;
  original_price?: number | null;
  stock: number | null;
  is_visible?: boolean | null;
  max_per_order?: number | null;
  expiry_alert_days?: number | null;
  sale_price?: number | null;
  sale_qty?: number | null;
  sale_remaining?: number | null;
  sale_mode?: string | null;
  sale_starts_at?: string | null;
  sale_ends_at?: string | null;
  sale_active?: boolean | null;
  sale_coupon_allowed?: boolean | null;
  member_price?: number | null;
  cost?: number | null;
  earn_points?: number | null;
  is_shipping?: boolean | null;
  shipping_lead_min?: number | null;
  shipping_lead_max?: number | null;
  shipping_lead_unit?: string | null;
};

type Lot = {
  id: string;
  product_id: number;
  lot_label: string | null;
  cost: number;
  quantity: number;
  remaining: number;
  expiry_date: string | null;
  expiry_type: string;
  no_expiry?: boolean | null;
  received_at: string | null;
};

type LotDraft = {
  cost: string;
  expiry_date: string;
  expiry_type: string;
  lot_label: string;
  no_expiry: boolean;
};

type UnitDraft = {
  cost: string;
  expiry_date: string;
  expiry_type: "best_before" | "use_by";
  no_expiry: boolean;
};

type Reason = "discard" | "expired" | "return" | "sample" | "other";

const REASONS: { value: Reason; label: string }[] = [
  { value: "discard", label: "廃棄（傷み・破損）" },
  { value: "expired", label: "期限切れ廃棄" },
  { value: "return", label: "返品・返却" },
  { value: "sample", label: "試食・サンプル提供" },
  { value: "other", label: "その他（メモ必須）" },
];

const reasonLabel = (v: string) => REASONS.find((r) => r.value === v)?.label ?? v;

type StockAdj = {
  id: string;
  product_id: number;
  qty: number | null;
  reason: string | null;
  memo: string | null;
  cost: number | null;
  lot_label: string | null;
  expiry_date: string | null;
  created_at: string | null;
};

const fmtAdjDate = (iso?: string | null) => {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

type ReduceState = {
  productId: number;
  productName: string;
  lots: Lot[];
  selected: Record<string, boolean>;
  reason: "" | Reason;
  memo: string;
};

type ProductEdit = {
  name: string;
  price: string;
  memberPrice: string;
  earnPoints: string;
  cost: string;
  maxPerOrder: string;
  alertDays: string;
  isShipping: boolean;
  leadMin: string;
  leadMax: string;
  leadUnit: "business_days" | "days";
  isVisible: boolean;
  newId: string;
};

type AddForm = {
  productId: string;
  name: string;
  price: string;
  stock: string;
  memberPrice: string;
  earnPoints: string;
  cost: string;
  maxPerOrder: string;
  alertDays: string;
  expiryDate: string;
  expiryType: "best_before" | "use_by";
  noExpiry: boolean;
  lotLabel: string;
  isShipping: boolean;
  shippingLeadMin: string;
  shippingLeadMax: string;
  shippingLeadUnit: "business_days" | "days";
};

const emptyAddForm: AddForm = {
  productId: "",
  name: "",
  price: "",
  stock: "",
  memberPrice: "",
  earnPoints: "",
  cost: "",
  maxPerOrder: "",
  alertDays: "30",
  expiryDate: "",
  expiryType: "best_before",
  noExpiry: false,
  lotLabel: "初回入荷",
  isShipping: false,
  shippingLeadMin: "",
  shippingLeadMax: "",
  shippingLeadUnit: "business_days",
};

type Arrival = {
  cost: string;
  qty: string;
  expiryDate: string;
  expiryType: "best_before" | "use_by";
  noExpiry: boolean;
  memo: string;
  perUnit: boolean;
};

const emptyArrival: Arrival = {
  cost: "",
  qty: "",
  expiryDate: "",
  expiryType: "best_before",
  noExpiry: false,
  memo: "",
  perUnit: false,
};

const toInt = (v: any) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? n : 0;
};

const yen = (v: any) => toInt(v).toLocaleString("ja-JP");

const pad2 = (n: number) => String(n).padStart(2, "0");

// ISO文字列 → datetime-local（ブラウザのローカル時刻）
const toLocalDateTimeInput = (iso?: string | null): string => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(
    d.getHours()
  )}:${pad2(d.getMinutes())}`;
};

// datetime-local → ISO（空欄はnull）
const fromLocalDateTimeInput = (v: string): string | null => {
  const s = v.trim();
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

const SALE_STATE_LABEL: Record<string, string> = {
  live: "実施中",
  paused: "停止中",
  scheduled: "開始前",
  ended: "期間終了",
  soldout: "売り切れ",
  none: "未設定",
};

const fmtSaleDateTime = (iso?: string | null): string => {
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

const salePeriodText = (starts?: string | null, ends?: string | null): string => {
  if (!starts && !ends) return "期間指定なし";
  return `${starts ? fmtSaleDateTime(starts) : "すぐ"} 〜 ${ends ? fmtSaleDateTime(ends) : "無期限"}`;
};

const draftOf = (l: Lot): LotDraft => ({
  cost: String(toInt(l.cost)),
  expiry_date: l.expiry_date ? String(l.expiry_date).slice(0, 10) : "",
  expiry_type: l.expiry_type === "use_by" ? "use_by" : "best_before",
  lot_label: l.lot_label ?? "",
  no_expiry: !!l.no_expiry,
});

const emptyUnit = (cost: string, noExpiry = false): UnitDraft => ({
  cost,
  expiry_date: "",
  expiry_type: "best_before",
  no_expiry: noExpiry,
});

function AdminPage() {
  const navigate = useNavigate();

  const [products, setProducts] = useState<ProductRow[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const [viewMode, setViewMode] = useState<ViewMode>("all");
  const [q, setQ] = useState("");
  // ✅ 一覧の表示形式（カード／リスト）。端末ごとに覚えておく
  const [layout, setLayout] = useState<"card" | "list">(() => {
    try {
      return window.localStorage.getItem("admin-page-layout") === "list" ? "list" : "card";
    } catch {
      return "card";
    }
  });
  const changeLayout = (v: "card" | "list") => {
    setLayout(v);
    try {
      window.localStorage.setItem("admin-page-layout", v);
    } catch {
      /* 保存できなくても表示は切り替える */
    }
  };

  // 選択中の商品（操作パネル）
  const [openId, setOpenId] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<Record<string, LotDraft>>({});

  // 在庫の追加
  const [arrivals, setArrivals] = useState<Record<number, Arrival>>({});
  const [unitRows, setUnitRows] = useState<Record<number, UnitDraft[]>>({});
  const [bulkCost, setBulkCost] = useState<Record<number, string>>({});

  // セール
  const [saleReady, setSaleReady] = useState(true);
  const [saleCouponReady, setSaleCouponReady] = useState(true);
  const [saleOpen, setSaleOpen] = useState(false);
  const [saleDraft, setSaleDraft] = useState<{
    price: string;
    qty: string;
    mode: "total" | "per_order";
    startsAt: string;
    endsAt: string;
    active: boolean;
  }>({ price: "", qty: "", mode: "total", startsAt: "", endsAt: "", active: true });

  // 在庫を減らす
  const [adjust, setAdjust] = useState<ReduceState | null>(null);
  const [reduceErr, setReduceErr] = useState("");

  const [noExpiryReady, setNoExpiryReady] = useState(true);

  // 商品追加
  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState<AddForm>(emptyAddForm);
  const [addErr, setAddErr] = useState("");
  // 追加フォームで選んだ画像（縮小済み data URL）。商品の登録後に保存する
  const [addImage, setAddImage] = useState<string | null>(null);
  // 商品画像（Storage）が変わったら再描画する
  const imagesVersion = useProductImages();

  // ✅ v24：この画面で商品情報の編集・削除まで行う
  const [editOpen, setEditOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<ProductEdit | null>(null);
  const [editErr, setEditErr] = useState("");
  const [adjLog, setAdjLog] = useState<StockAdj[]>([]);

  const load = async () => {
    setLoading(true);
    ensureProductImageUrls(true);

    const baseCols = "id,name,price,original_price,stock,is_visible,max_per_order,expiry_alert_days,member_price,cost,earn_points,is_shipping,shipping_lead_min,shipping_lead_max,shipping_lead_unit,sale_price,sale_qty,sale_remaining,sale_mode,sale_starts_at,sale_ends_at,sale_active";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let pRes: any = await supabase
      .from("products_admin")
      .select(`${baseCols},sale_coupon_allowed`)
      .order("id", { ascending: true });

    // v57 SQL 未実行（sale_coupon_allowed 列なし）でも画面を出す
    setSaleCouponReady(!pRes.error);
    if (pRes.error) {
      pRes = await supabase
        .from("products_admin")
        .select(`${baseCols},sale_price,sale_qty,sale_remaining`)
        .order("id", { ascending: true });
    }

    if (pRes.error) {
      setSaleReady(false);
      pRes = await supabase.from("products_admin").select(baseCols).order("id", { ascending: true });
    } else {
      setSaleReady(true);
    }

    try {
      const aRes = await supabase
        .from("stock_adjustments")
        .select("id,product_id,qty,reason,memo,cost,lot_label,expiry_date,created_at")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (!aRes.error) setAdjLog((aRes.data ?? []) as StockAdj[]);
    } catch {
      /* v19 SQL 未実行でも落ちないように */
    }

    const lRes = await supabase.from("product_lots").select("*");

    if (pRes.error) {
      console.error("商品取得エラー:", pRes.error);
      setMsg("商品の読み込みに失敗しました: " + pRes.error.message);
      setProducts([]);
    } else {
      setProducts((pRes.data ?? []) as ProductRow[]);
    }

    if (lRes.error) {
      console.error("ロット取得エラー:", lRes.error);
      setLots([]);
    } else {
      const ls = (lRes.data ?? []) as Lot[];
      setLots(ls);
      const d: Record<string, LotDraft> = {};
      for (const l of ls) d[l.id] = draftOf(l);
      setDrafts(d);
      const probe = await supabase.from("product_lots").select("no_expiry").limit(1);
      setNoExpiryReady(!probe.error);
    }

    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lotsByProduct = useMemo(() => {
    const m = new Map<number, Lot[]>();
    for (const l of lots) {
      const id = Number(l.product_id);
      if (!m.has(id)) m.set(id, []);
      m.get(id)!.push(l);
    }
    return m;
  }, [lots]);

  const infoOf = (p: ProductRow) => {
    const ls = lotsByProduct.get(p.id) ?? [];
    const alertDays = toInt(p.expiry_alert_days) > 0 ? toInt(p.expiry_alert_days) : 30;

    let remaining = 0;
    let costSum = 0;
    let nearest: string | null = null;
    let missingCost = false;
    let missingExpiry = false;
    let hasDated = false;
    let hasNoExpiry = false;

    for (const l of ls) {
      const rem = Math.max(0, toInt(l.remaining));
      remaining += rem;
      costSum += toInt(l.cost) * rem;
      if (rem > 0 && toInt(l.cost) <= 0) missingCost = true;
      if (rem > 0 && !l.expiry_date && !l.no_expiry) missingExpiry = true;
      if (rem > 0 && l.expiry_date) {
        hasDated = true;
        const d = String(l.expiry_date).slice(0, 10);
        if (!nearest || d < nearest) nearest = d;
      }
      if (rem > 0 && !l.expiry_date && l.no_expiry) hasNoExpiry = true;
    }

    const avgCost = remaining > 0 ? Math.round(costSum / remaining) : 0;
    const status: ExpiryStatus = expiryStatusOf(nearest, alertDays);
    const stockNum = Math.max(0, toInt(p.stock));

    // 0円セールも有効（null のときだけセールなし）
    const salePriceNum =
      p.sale_price == null || p.sale_price === undefined ? null : Math.max(0, toInt(p.sale_price));
    const saleQtyN = Math.max(0, toInt(p.sale_qty));
    const saleRemainingN = Math.max(0, toInt(p.sale_remaining));
    const saleMode: "total" | "per_order" = p.sale_mode === "per_order" ? "per_order" : "total";
    const limitNum = toInt(p.max_per_order);

    const saleStartsAt = p.sale_starts_at ?? null;
    const saleEndsAt = p.sale_ends_at ?? null;
    const saleActive = p.sale_active !== false;
    const saleConfigured = salePriceNum != null;
    const hasSellableQuota =
      saleMode === "per_order" ? stockNum > 0 : saleRemainingN > 0;
    const saleLive =
      saleConfigured && isSaleLive(p) && hasSellableQuota;

    const nowMs = Date.now();
    const startMs = saleStartsAt ? Date.parse(saleStartsAt) : NaN;
    const endMs = saleEndsAt ? Date.parse(saleEndsAt) : NaN;

    let saleState: "none" | "live" | "paused" | "scheduled" | "ended" | "soldout" = "none";
    if (saleConfigured) {
      if (!saleActive) saleState = "paused";
      else if (Number.isFinite(startMs) && nowMs < startMs) saleState = "scheduled";
      else if (Number.isFinite(endMs) && nowMs > endMs) saleState = "ended";
      else if (!hasSellableQuota) saleState = "soldout";
      else saleState = "live";
    }

    return {
      lots: ls,
      count: ls.length,
      remaining,
      avgCost,
      costSum,
      nearest,
      status,
      alertDays,
      days: daysLeftOf(nearest),
      stockNum,
      unregistered: Math.max(0, stockNum - remaining),
      missingCost,
      missingExpiry,
      noExpiryOnly: !hasDated && hasNoExpiry,
      hasSale: saleConfigured,
      saleLive,
      saleState,
      saleActive,
      saleStartsAt,
      saleEndsAt,
      salePrice: salePriceNum,
      saleMode,
      saleQtyN,
      saleRemainingN,
      limit: limitNum > 0 ? limitNum : null,
    };
  };

  const extended = useMemo(
    () => products.map((p) => ({ p, info: infoOf(p) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [products, lotsByProduct]
  );

  const counts = useMemo(() => {
    let expired = 0;
    let soon = 0;
    let sale = 0;
    let missing = 0;
    let soldOut = 0;
    let visible = 0;
    let noImage = 0;
    for (const { p, info } of extended) {
      if (!findProductImage(p.id)) noImage++;
      if (info.status === "expired") expired++;
      else if (info.status === "urgent" || info.status === "warn") soon++;
      if (info.saleLive) sale++;
      if (info.missingCost || info.missingExpiry) missing++;
      if (info.stockNum <= 0) soldOut++;
      if (p.is_visible !== false) visible++;
    }
    return { expired, soon, sale, missing, soldOut, visible, noImage, total: extended.length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extended, imagesVersion]);

  const shown = useMemo(() => {
    const kw = q.trim().toLowerCase();
    let list = [...extended];

    if (kw) {
      list = list.filter(
        ({ p }) =>
          String(p.name ?? "").toLowerCase().includes(kw) || String(p.id).includes(kw)
      );
    }

    if (viewMode === "selling")
      list = list.filter(({ p, info }) => p.is_visible !== false && info.stockNum > 0);
    if (viewMode === "hidden") list = list.filter(({ p }) => p.is_visible === false);
    if (viewMode === "sale") list = list.filter(({ info }) => info.saleLive);
    if (viewMode === "missing")
      list = list.filter(({ info }) => info.missingCost || info.missingExpiry);
    if (viewMode === "noimage") list = list.filter(({ p }) => !findProductImage(p.id));

    if (viewMode === "stock") {
      list = list.filter(({ info }) => info.stockNum <= 3);
      list.sort((a, b) => a.info.stockNum - b.info.stockNum || a.p.id - b.p.id);
      return list;
    }

    if (viewMode === "expiry" || viewMode === "expired") {
      list = list.filter(({ info }) =>
        viewMode === "expired"
          ? info.status === "expired"
          : info.status === "expired" || info.status === "urgent" || info.status === "warn"
      );
      list.sort((a, b) => {
        const ad = a.info.days ?? Number.MAX_SAFE_INTEGER;
        const bd = b.info.days ?? Number.MAX_SAFE_INTEGER;
        if (ad !== bd) return ad - bd;
        return a.p.id - b.p.id;
      });
      return list;
    }

    list.sort((a, b) => a.p.id - b.p.id);
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extended, viewMode, q, imagesVersion]);

  const statusClass = (s: ExpiryStatus) =>
    s === "expired"
      ? "is-expired"
      : s === "urgent"
      ? "is-urgent"
      : s === "warn"
      ? "is-warn"
      : s === "ok"
      ? "is-ok"
      : "is-none";

  // ---------- 選択中の商品 ----------
  const openRow = useMemo(
    () => extended.find((e) => e.p.id === openId) ?? null,
    [extended, openId]
  );

  const adjForOpen = useMemo(
    () => (openId == null ? [] : adjLog.filter((a) => Number(a.product_id) === Number(openId))),
    [adjLog, openId]
  );
  const adjTotals = useMemo(() => {
    let qty = 0;
    let cost = 0;
    for (const a of adjForOpen) {
      const n = Math.abs(toInt(a.qty));
      qty += n;
      cost += n * Math.max(0, toInt(a.cost));
    }
    return { qty, cost };
  }, [adjForOpen]);

  const arrivalOf = (id: number): Arrival => arrivals[id] ?? emptyArrival;

  const setArrival = (id: number, patch: Partial<Arrival>) =>
    setArrivals((prev) => ({ ...prev, [id]: { ...(prev[id] ?? emptyArrival), ...patch } }));

  // ---------- 表示切替 ----------
  const toggleVisible = async (id: number, nextVisible: boolean) => {
    const { error } = await supabase.from("products").update({ is_visible: nextVisible }).eq("id", id);
    if (error) {
      setMsg("表示切替に失敗しました: " + error.message);
      return;
    }
    setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, is_visible: nextVisible } : p)));
  };

  // ---------- 在庫の追加（まとめて） ----------
  const addArrival = async (p: ProductRow) => {
    if (busy) return;
    const a = arrivalOf(p.id);
    const qty = toInt(a.qty);
    const costRaw = a.cost.trim();

    if (costRaw === "") {
      setMsg("原価（1個あたり）を入力してください");
      return;
    }
    if (qty <= 0) {
      setMsg("数量は1以上で入力してください");
      return;
    }
    if (!a.noExpiry && a.expiryDate.trim() === "") {
      setMsg("賞味期限（消費期限）を入力するか、「期限なし」にチェックしてください");
      return;
    }
    if (a.noExpiry && !noExpiryReady) {
      setMsg("「期限なし」を使うには supabase_v20_no_expiry.sql を実行してください");
      return;
    }

    const stockNow = toInt(p.stock);
    const ok = await appDialog.confirm({
      message:
        `「${p.name ?? p.id}」の在庫を ${qty}個 追加します（1個＝1ロット／${qty}件作成）。\n` +
        `在庫数：${stockNow} → ${stockNow + qty}\n\n` +
        `原価 ¥${yen(costRaw)}／${a.noExpiry ? "期限なし" : "期限 " + a.expiryDate}\n` +
        "よろしいですか？",
    });
    if (!ok) return;

    setBusy(true);
    try {
      // v25：ロットは1個＝1件（qty個ぶんのロットを作成する）
      const { error } = await supabase.from("product_lots").insert(
        Array.from({ length: qty }, () => ({
          product_id: p.id,
          lot_label: a.memo.trim() || null,
          cost: Math.max(0, toInt(costRaw)),
          quantity: 1,
          remaining: 1,
          expiry_date: a.noExpiry ? null : a.expiryDate.trim(),
          expiry_type: a.expiryType,
          no_expiry: a.noExpiry,
        }))
      );
      if (error) {
        setMsg("在庫の追加に失敗しました: " + error.message);
        return;
      }

      const { error: e2 } = await supabase
        .from("products")
        .update({ stock: stockNow + qty })
        .eq("id", p.id);
      if (e2) setMsg("入荷は登録しましたが、在庫数の更新に失敗しました: " + e2.message);
      else setMsg(`在庫を ${qty}個 追加しました（在庫数 ${stockNow + qty}）`);

      setArrivals((prev) => ({ ...prev, [p.id]: emptyArrival }));
      await load();
    } finally {
      setBusy(false);
    }
  };

  // ---------- 在庫の追加（1個ずつ） ----------
  const buildUnitRows = (p: ProductRow) => {
    const a = arrivalOf(p.id);
    const n = Math.min(200, Math.max(0, toInt(a.qty)));
    if (n <= 0) {
      setMsg("先に数量を1以上で入力してください");
      return;
    }
    const base = a.cost.trim();
    setUnitRows((prev) => ({
      ...prev,
      [p.id]: Array.from({ length: n }, () =>
        emptyUnit(base, a.noExpiry)
      ).map((r) => ({
        ...r,
        expiry_date: a.noExpiry ? "" : a.expiryDate,
        expiry_type: a.expiryType,
      })),
    }));
    setMsg(`${n}個ぶんの入力欄を作りました。1個ずつ原価と期限を入れてください`);
  };

  const setUnitRow = (pid: number, idx: number, key: keyof UnitDraft, value: string) => {
    setUnitRows((prev) => {
      const rows = [...(prev[pid] ?? [])];
      if (!rows[idx]) return prev;
      const row = { ...rows[idx] };
      if (key === "no_expiry") {
        row.no_expiry = value === "1";
        if (value === "1") row.expiry_date = "";
      } else if (key === "expiry_type") {
        row.expiry_type = value === "use_by" ? "use_by" : "best_before";
      } else {
        row[key] = value;
      }
      rows[idx] = row;
      return { ...prev, [pid]: rows };
    });
  };

  const removeUnitRow = (pid: number, idx: number) =>
    setUnitRows((prev) => ({ ...prev, [pid]: (prev[pid] ?? []).filter((_, i) => i !== idx) }));

  const fillUnitCost = (p: ProductRow) => {
    const v = (bulkCost[p.id] ?? "").trim();
    setUnitRows((prev) => ({
      ...prev,
      [p.id]: (prev[p.id] ?? []).map((r) => ({ ...r, cost: v })),
    }));
  };

  const saveUnitRows = async (p: ProductRow) => {
    if (busy) return;
    const rows = unitRows[p.id] ?? [];
    if (rows.length === 0) {
      setMsg("先に数量を入れて「1個ずつ入力する」を押してください");
      return;
    }
    if (rows.some((r) => r.cost.trim() === "")) {
      setMsg("原価は全行に入力してください");
      return;
    }
    if (rows.some((r) => !r.no_expiry && r.expiry_date.trim() === "")) {
      setMsg("賞味期限（消費期限）を入力するか、「期限なし」にチェックしてください");
      return;
    }
    if (rows.some((r) => r.no_expiry) && !noExpiryReady) {
      setMsg("「期限なし」を使うには supabase_v20_no_expiry.sql を実行してください");
      return;
    }

    const stockNow = toInt(p.stock);
    const ok = await appDialog.confirm({
      message:
        `「${p.name ?? p.id}」の在庫を ${rows.length}個 追加します（1個ずつ原価・期限を設定）。\n` +
        `在庫数：${stockNow} → ${stockNow + rows.length}\n` +
        "よろしいですか？",
    });
    if (!ok) return;

    setBusy(true);
    try {
      const { error } = await supabase.from("product_lots").insert(
        rows.map((r) => ({
          product_id: p.id,
          lot_label: null,
          cost: Math.max(0, toInt(r.cost)),
          quantity: 1,
          remaining: 1,
          expiry_date: r.no_expiry ? null : r.expiry_date.trim(),
          expiry_type: r.expiry_type,
          no_expiry: r.no_expiry,
        }))
      );
      if (error) {
        setMsg("在庫の追加に失敗しました: " + error.message);
        return;
      }
      const { error: e2 } = await supabase
        .from("products")
        .update({ stock: stockNow + rows.length })
        .eq("id", p.id);
      if (e2) setMsg("入荷は登録しましたが、在庫数の更新に失敗しました: " + e2.message);
      else setMsg(`在庫を ${rows.length}個 追加しました（在庫数 ${stockNow + rows.length}）`);

      setUnitRows((prev) => ({ ...prev, [p.id]: [] }));
      await load();
    } finally {
      setBusy(false);
    }
  };

  // ---------- ロットの変更（まとめて保存） ----------
  const dirtyLots = useMemo(() => {
    if (openId == null) return [] as Lot[];
    return (lotsByProduct.get(openId) ?? []).filter((l) => {
      const d = drafts[l.id];
      if (!d) return false;
      const o = draftOf(l);
      return (
        d.cost !== o.cost ||
        d.expiry_type !== o.expiry_type ||
        d.no_expiry !== o.no_expiry ||
        d.lot_label !== o.lot_label ||
        (d.no_expiry ? "" : d.expiry_date) !== (o.no_expiry ? "" : o.expiry_date)
      );
    });
  }, [lotsByProduct, openId, drafts]);

  const saveAllLots = async () => {
    if (busy || dirtyLots.length === 0) return;

    for (const l of dirtyLots) {
      const d = drafts[l.id];
      if (!d) continue;
      if (d.cost.trim() === "") {
        setMsg("原価が空のロットがあります。入力してください");
        return;
      }
      if (!d.no_expiry && d.expiry_date.trim() === "") {
        setMsg("期限が空のロットがあります。日付を入れるか「期限なし」にチェックしてください");
        return;
      }
      if (d.no_expiry && !noExpiryReady) {
        setMsg("「期限なし」を使うには supabase_v20_no_expiry.sql を実行してください");
        return;
      }
    }

    const ok = await appDialog.confirm({
      message: `${dirtyLots.length}件のロットの変更を保存しますか？`,
    });
    if (!ok) return;

    setBusy(true);
    try {
      for (const l of dirtyLots) {
        const d = drafts[l.id];
        const { error } = await supabase
          .from("product_lots")
          .update({
            cost: Math.max(0, toInt(d.cost)),
            expiry_date: d.no_expiry ? null : d.expiry_date.trim(),
            expiry_type: d.expiry_type === "use_by" ? "use_by" : "best_before",
            no_expiry: d.no_expiry,
            lot_label: d.lot_label.trim() || null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", l.id);
        if (error) {
          setMsg("保存に失敗しました: " + error.message);
          return;
        }
      }
      setMsg(`${dirtyLots.length}件のロットを保存しました`);
      await load();
    } finally {
      setBusy(false);
    }
  };

  // ---------- 在庫を減らす（ロット＝1個なので、選んだロットを削除する） ----------
  const openReduce = (p: ProductRow, lots: Lot[], preselect?: Lot) => {
    setReduceErr("");
    setAdjust({
      productId: p.id,
      productName: p.name ?? String(p.id),
      lots,
      selected: preselect ? { [preselect.id]: true } : {},
      reason: "",
      memo: "",
    });
  };

  const selectedLotIds = (st: ReduceState) =>
    st.lots.filter((l) => st.selected[l.id]).map((l) => l.id);

  const confirmReduce = async () => {
    if (!adjust || busy) return;

    const ids = selectedLotIds(adjust);
    if (ids.length === 0) {
      setReduceErr("削除する在庫（ロット）を選んでください");
      return;
    }
    if (!adjust.reason) {
      setReduceErr("理由を選択してください（必須）");
      return;
    }
    if (adjust.reason === "other" && adjust.memo.trim() === "") {
      setReduceErr("「その他」を選んだ場合はメモを入力してください");
      return;
    }

    const product = products.find((pp) => pp.id === adjust.productId);
    if (!product) {
      setReduceErr("商品が見つかりません。画面を再読み込みしてください");
      return;
    }

    setBusy(true);
    try {
      const targets = adjust.lots.filter((l) => adjust.selected[l.id]);
      const qty = ids.length;

      // ロットは1個＝1件なので、行ごと削除する
      const { error } = await supabase.from("product_lots").delete().in("id", ids);
      if (error) {
        setReduceErr("削除に失敗しました: " + error.message);
        return;
      }

      const { error: eLog } = await supabase.from("stock_adjustments").insert(
        targets.map((l) => ({
          product_id: product.id,
          lot_id: l.id,
          qty: -1,
          reason: adjust.reason,
          memo: adjust.memo.trim() || null,
          lot_label: l.lot_label,
          cost: toInt(l.cost),
          expiry_date: l.expiry_date ? String(l.expiry_date).slice(0, 10) : null,
        }))
      );

      const stockNow = Math.max(0, toInt(product.stock));
      await supabase
        .from("products")
        .update({ stock: Math.max(0, stockNow - qty) })
        .eq("id", product.id);

      if (eLog) {
        setMsg(
          `在庫を${qty}個削除しました（理由：${reasonLabel(adjust.reason)}）／履歴の保存に失敗: ${eLog.message}`
        );
      } else {
        setMsg(`「${product.name ?? product.id}」の在庫を${qty}個削除しました（理由：${reasonLabel(adjust.reason)}）`);
      }

      // 一括作成ボタン等のステートを初期化
      setAdjust(null);
      await load();
    } finally {
      setBusy(false);
    }
  };

  // ---------- セール ----------
  const openSalePanel = (p: ProductRow, info: ReturnType<typeof infoOf>) => {
    if (saleOpen) {
      setSaleOpen(false);
      return;
    }
    setSaleDraft({
      price: info.salePrice != null ? String(info.salePrice) : "",
      qty: info.saleQtyN > 0 ? String(info.saleQtyN) : "",
      mode: info.saleMode ?? "total",
      startsAt: toLocalDateTimeInput(info.saleStartsAt),
      endsAt: toLocalDateTimeInput(info.saleEndsAt),
      active: info.saleActive,
    });
    setSaleOpen(true);
    if (p.id !== openId) setOpenId(p.id);
  };

  const applySale = async (p: ProductRow, stockNum: number) => {
    if (busy) return;
    const price = toInt(saleDraft.price);
    const qty = toInt(saleDraft.qty);

    if (saleDraft.price.trim() === "") {
      setMsg("セール価格を入力してください（0円も設定できます）");
      return;
    }
    if (price < 0) {
      setMsg("セール価格は0円以上で入力してください");
      return;
    }
    if (qty <= 0) {
      setMsg("セール個数は1個以上で入力してください");
      return;
    }
    if (saleDraft.mode === "total" && stockNum > 0 && qty > stockNum) {
      setMsg(`在庫は${stockNum}個です。セール個数は在庫以下にしてください`);
      return;
    }

    const startsAt = fromLocalDateTimeInput(saleDraft.startsAt);
    const endsAt = fromLocalDateTimeInput(saleDraft.endsAt);
    if (saleDraft.startsAt.trim() !== "" && !startsAt) {
      setMsg("開始日時の形式が正しくありません");
      return;
    }
    if (saleDraft.endsAt.trim() !== "" && !endsAt) {
      setMsg("終了日時の形式が正しくありません");
      return;
    }
    if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      setMsg("終了日時は開始日時より後にしてください");
      return;
    }

    const periodText =
      startsAt || endsAt
        ? `\n期間：${startsAt ? fmtSaleDateTime(startsAt) : "すぐ"} 〜 ${endsAt ? fmtSaleDateTime(endsAt) : "無期限"}`
        : "\n期間：すぐ 〜 無期限";

    const ok = await appDialog.confirm({
      message:
        `「${p.name ?? p.id}」を セール価格 ¥${yen(price)}${price === 0 ? "（無料）" : ""} × ${qty}個 で販売しますか？` +
        periodText +
        (saleDraft.active ? "" : "\n※「反映」はオフのため、設定後もセール価格は適用されません"),
    });
    if (!ok) return;

    setBusy(true);
    try {
      const res = await setProductSale(p.id, price, qty, saleDraft.mode, {
        startsAt,
        endsAt,
        active: saleDraft.active,
      });
      if (!res.ok) {
        setMsg("セール設定に失敗しました: " + res.error);
        return;
      }
      setMsg(
        `セールを設定しました（${p.name ?? p.id}：¥${yen(price)}${price === 0 ? "（無料）" : ""} × ${qty}個${
          saleDraft.active ? "" : "・停止中"
        }）`
      );
      setSaleOpen(false);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const toggleSaleActive = async (p: ProductRow) => {
    if (busy) return;
    const next = p.sale_active === false;
    const ok = await appDialog.confirm({
      message: next
        ? `「${p.name ?? p.id}」のセール反映を再開しますか？`
        : `「${p.name ?? p.id}」のセール反映を一時停止しますか？\n（設定内容は残ります）`,
    });
    if (!ok) return;

    setBusy(true);
    try {
      const res = await setProductSaleActive(p.id, next);
      if (!res.ok) {
        setMsg("切り替えに失敗しました: " + res.error);
        return;
      }
      setMsg(next ? "セールの反映を再開しました" : "セールの反映を一時停止しました");
      await load();
    } finally {
      setBusy(false);
    }
  };

  // v57：セール中もクーポン割引を使えるか（商品ごと）
  const toggleSaleCoupon = async (p: ProductRow, allowed: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await setProductSaleCouponAllowed(p.id, allowed);
      if (!res.ok) {
        setMsg("クーポン設定の保存に失敗しました: " + res.error);
        return;
      }
      setProducts((list) =>
        list.map((x) => (x.id === p.id ? { ...x, sale_coupon_allowed: allowed } : x))
      );
      setMsg(
        allowed
          ? `「${p.name ?? p.id}」はセール中もクーポン割引を使えるようにしました`
          : `「${p.name ?? p.id}」はセール価格の分にクーポン割引を使えないようにしました`
      );
    } finally {
      setBusy(false);
    }
  };

  const clearSale = async (p: ProductRow) => {
    if (busy) return;
    const ok = await appDialog.confirm({
      message: `「${p.name ?? p.id}」のセールを解除して通常価格に戻しますか？`,
    });
    if (!ok) return;

    setBusy(true);
    try {
      const res = await setProductSale(p.id, null, 0, p.sale_mode === "per_order" ? "per_order" : "total");
      if (!res.ok) {
        setMsg("セール解除に失敗しました: " + res.error);
        return;
      }
      setMsg(`「${p.name ?? p.id}」のセールを解除しました`);
      setSaleOpen(false);
      await load();
    } finally {
      setBusy(false);
    }
  };

  // ---------- 商品情報の編集（v24：admin-edit を統合） ----------
  const openEditPanel = (p: ProductRow) => {
    if (editOpen && editId === p.id) {
      setEditOpen(false);
      setEditId(null);
      return;
    }
    setEditErr("");
    setEditDraft({
      name: p.name ?? "",
      price: p.price == null ? "" : String(toInt(p.price)),
      memberPrice: p.member_price == null ? "" : String(toInt(p.member_price)),
      earnPoints: p.earn_points == null ? "" : String(toInt(p.earn_points)),
      cost: p.cost == null ? "" : String(toInt(p.cost)),
      maxPerOrder: p.max_per_order == null ? "" : String(toInt(p.max_per_order)),
      alertDays: p.expiry_alert_days == null ? "30" : String(toInt(p.expiry_alert_days)),
      isShipping: !!p.is_shipping,
      leadMin: p.shipping_lead_min == null ? "" : String(toInt(p.shipping_lead_min)),
      leadMax: p.shipping_lead_max == null ? "" : String(toInt(p.shipping_lead_max)),
      leadUnit: p.shipping_lead_unit === "days" ? "days" : "business_days",
      isVisible: p.is_visible !== false,
      newId: String(p.id),
    });
    setEditId(p.id);
    setEditOpen(true);
  };

  const patchEdit = (patch: Partial<ProductEdit>) =>
    setEditDraft((d) => (d ? { ...d, ...patch } : d));

  const closeEditPanel = () => {
    setEditOpen(false);
    setEditId(null);
    setEditDraft(null);
    setEditErr("");
  };

  const saveProductEdit = async (p: ProductRow, lotsCount: number) => {
    if (busy || !editDraft) return;
    setEditErr("");

    const name = editDraft.name.trim();
    if (!name) {
      setEditErr("商品名を入力してください");
      return;
    }
    if (editDraft.price.trim() === "") {
      setEditErr("販売価格を入力してください（0円も設定できます）");
      return;
    }
    const priceNum = toInt(editDraft.price);
    if (priceNum < 0) {
      setEditErr("販売価格は0円以上で入力してください");
      return;
    }

    const leadMinNum = editDraft.leadMin.trim() === "" ? null : toInt(editDraft.leadMin);
    const leadMaxNum = editDraft.leadMax.trim() === "" ? null : toInt(editDraft.leadMax);
    if (editDraft.isShipping) {
      if (leadMinNum == null || leadMinNum < 0) {
        setEditErr("発送商品では発送目安（最短）を入力してください");
        return;
      }
      if (leadMaxNum == null || leadMaxNum < 0) {
        setEditErr("発送商品では発送目安（最長）を入力してください");
        return;
      }
      if (leadMinNum > leadMaxNum) {
        setEditErr("発送目安は「最短 ≦ 最長」で入力してください");
        return;
      }
    }

    const newId = toInt(editDraft.newId);
    const idChanged = newId > 0 && newId !== p.id;
    if (idChanged) {
      if (lotsCount > 0) {
        setEditErr("在庫ロットがあるため商品IDは変更できません（在庫を整理してから変更してください）");
        return;
      }
      const dup = products.some((x) => x.id === newId);
      if (dup) {
        setEditErr(`商品ID ${newId} はすでに使われています`);
        return;
      }
    }

    const ok = await appDialog.confirm({
      message: `「${p.name ?? p.id}」の商品情報を保存しますか？${
        idChanged ? `\n（商品IDを ${p.id} → ${newId} に変更します）` : ""
      }`,
    });
    if (!ok) return;

    const payload: Record<string, any> = {
      name,
      price: priceNum,
      // 旧「通常価格」欄は廃止。保存時に空にして、SALE表示をセール設定だけに統一する
      original_price: null,
      member_price: editDraft.memberPrice.trim() === "" ? null : Math.max(0, toInt(editDraft.memberPrice)),
      earn_points: Math.max(0, toInt(editDraft.earnPoints || 0)),
      cost: editDraft.cost.trim() === "" ? null : Math.max(0, toInt(editDraft.cost)),
      max_per_order:
        editDraft.maxPerOrder.trim() === "" ? null : Math.max(1, toInt(editDraft.maxPerOrder)),
      expiry_alert_days:
        editDraft.alertDays.trim() === "" ? 30 : Math.max(1, toInt(editDraft.alertDays)),
      is_shipping: editDraft.isShipping,
      shipping_lead_min: editDraft.isShipping ? leadMinNum : null,
      shipping_lead_max: editDraft.isShipping ? leadMaxNum : null,
      shipping_lead_unit: editDraft.isShipping ? editDraft.leadUnit : "business_days",
      is_visible: editDraft.isVisible,
    };
    if (idChanged) payload.id = newId;

    setBusy(true);
    try {
      const { error } = await supabase.from("products").update(payload).eq("id", p.id);
      if (error) {
        setEditErr("保存に失敗しました: " + error.message);
        return;
      }
      setMsg(
        `「${name}」の商品情報を保存しました${idChanged ? `（商品ID: ${newId}）` : ""}`
      );
      closeEditPanel();
      setOpenId(idChanged ? newId : p.id);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const deleteProduct = async (p: ProductRow, lotsCount: number) => {
    if (busy) return;
    const ok = await appDialog.confirm({
      title: "商品を削除",
      message:
        `「${p.name ?? p.id}」を完全に削除します。元に戻せません。\n` +
        (lotsCount > 0 ? `在庫ロット ${lotsCount}件も一緒に削除されます。\n` : "") +
        "（過去の注文履歴は残ります）\n\n本当に削除しますか？",
      okText: "削除する",
      cancelText: "キャンセル",
    });
    if (!ok) return;

    setBusy(true);
    try {
      if (lotsCount > 0) {
        const { error: eLot } = await supabase.from("product_lots").delete().eq("product_id", p.id);
        if (eLot) {
          setEditErr("在庫ロットの削除に失敗しました: " + eLot.message);
          return;
        }
      }
      const storedImage = getProductImageUrl(p.id);
      const { error } = await supabase.from("products").delete().eq("id", p.id);
      if (error) {
        setEditErr("商品の削除に失敗しました: " + error.message);
        return;
      }
      // Storage の画像も消して容量を空ける（失敗しても商品削除は完了扱い）
      if (storedImage) {
        try {
          await removeProductImage(p.id, storedImage);
        } catch (eImg) {
          console.error("product image remove failed:", eImg);
        }
      }
      setMsg(`「${p.name ?? p.id}」を削除しました`);
      closeEditPanel();
      setOpenId(null);
      await load();
    } finally {
      setBusy(false);
    }
  };

  // ---------- 商品を追加 ----------
  const submitAddProduct = async () => {
    if (busy) return;
    setAddErr("");

    const f = addForm;
    const idNum = Number(f.productId);
    const priceNum = Number(f.price);
    const stockNum = Number(f.stock || 0);
    const costNum = Math.floor(Number(f.cost || 0));

    if (!f.productId || !f.name || !f.price) {
      setAddErr("商品ID・商品名・価格を入力してください");
      return;
    }
    if (!Number.isInteger(idNum) || idNum <= 0) {
      setAddErr("商品IDは1以上の整数で入力してください");
      return;
    }
    if (!Number.isFinite(priceNum) || !Number.isFinite(stockNum) || stockNum < 0) {
      setAddErr("価格・在庫は数値で入力してください");
      return;
    }
    if (stockNum > 0) {
      if (f.cost.trim() === "") {
        setAddErr("在庫を登録する場合は「仕入れ原価（1個あたり）」が必須です");
        return;
      }
      if (!f.noExpiry && f.expiryDate.trim() === "") {
        setAddErr(
          "在庫を登録する場合は「賞味期限 / 消費期限」の入力（または「期限なし」の選択）が必須です"
        );
        return;
      }
      if (f.noExpiry && !noExpiryReady) {
        setAddErr("「期限なし」を使うには supabase_v20_no_expiry.sql を実行してください");
        return;
      }
    }
    if (f.isShipping) {
      const min = f.shippingLeadMin.trim();
      const max = f.shippingLeadMax.trim();
      if (min === "" || max === "") {
        setAddErr("発送商品では発送目安（最短・最長）の入力が必要です");
        return;
      }
      if (Number(min) > Number(max)) {
        setAddErr("発送目安は「最短 ≦ 最長」になるよう入力してください");
        return;
      }
    }

    const payload: Record<string, unknown> = {
      id: idNum,
      name: f.name.trim(),
      price: priceNum,
      cost: costNum,
      stock: stockNum,
      member_price: f.memberPrice.trim() === "" ? null : Math.floor(Number(f.memberPrice)),
      earn_points: Math.max(0, Math.floor(Number(f.earnPoints || 0) || 0)),
      max_per_order:
        f.maxPerOrder.trim() === "" ? null : Math.max(1, Math.floor(Number(f.maxPerOrder))),
      expiry_alert_days:
        f.alertDays.trim() === "" ? 30 : Math.max(1, Math.floor(Number(f.alertDays))),
      is_shipping: f.isShipping,
      shipping_lead_min: f.isShipping ? Math.floor(Number(f.shippingLeadMin)) : null,
      shipping_lead_max: f.isShipping ? Math.floor(Number(f.shippingLeadMax)) : null,
      shipping_lead_unit: f.isShipping ? f.shippingLeadUnit : "business_days",
    };

    setBusy(true);
    try {
      const { error } = await supabase.from("products").insert(payload);
      if (error) {
        setAddErr("商品追加に失敗: " + error.message);
        return;
      }

      if (stockNum > 0) {
        const { error: eLot } = await supabase.from("product_lots").insert(
          Array.from({ length: stockNum }, () => ({
            product_id: idNum,
            lot_label: f.lotLabel.trim() || "初回入荷",
            cost: costNum,
            quantity: 1,
            remaining: 1,
            expiry_date: f.noExpiry ? null : f.expiryDate.trim(),
            expiry_type: f.expiryType,
            no_expiry: f.noExpiry,
          }))
        );
        if (eLot) {
          setAddErr(
            "商品は追加しましたが、入荷の登録に失敗しました: " +
              eLot.message +
              "（この画面で改めて在庫を追加してください）"
          );
          await load();
          return;
        }
      }

      let imageNote = "";
      if (addImage) {
        try {
          await saveProductImage(idNum, addImage);
        } catch (eImg) {
          imageNote = `（画像の保存に失敗しました: ${
            eImg instanceof Error ? eImg.message : String(eImg)
          }。商品パネルから登録し直してください）`;
        }
      }

      setMsg(
        `商品「${f.name.trim()}」を追加しました${stockNum > 0 ? "（在庫も登録）" : ""}${imageNote}`
      );
      setAddOpen(false);
      setAddForm(emptyAddForm);
      setAddImage(null);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const filters: { key: ViewMode; label: string; count?: number }[] = [
    { key: "all", label: "すべて", count: counts.total },
    { key: "selling", label: "販売中", count: counts.visible },
    { key: "sale", label: "セール中", count: counts.sale },
    { key: "expiry", label: "期限間近", count: counts.soon },
    { key: "expired", label: "期限切れ", count: counts.expired },
    { key: "stock", label: "在庫わずか", count: counts.soldOut },
    { key: "missing", label: "原価・期限の未入力", count: counts.missing },
    { key: "hidden", label: "非表示" },
    { key: "noimage", label: "画像なし", count: counts.noImage },
  ];

  return (
    <>
      <AdminHeader />

      <div className="ap-page">
        <div className="ap-head">
          <div>
            <h1 className="ap-title">商品管理</h1>
            <p className="ap-sub">在庫の追加・ロットの編集・セール設定まで、この画面で完結します</p>
          </div>
          <button className="ap-add-btn" onClick={() => { setAddErr(""); setAddOpen(true); }}>
            ＋ 商品を追加
          </button>
        </div>

        {!saleReady && (
          <div className="ap-msg is-info">
            セール設定を使うには supabase_v18_product_sale.sql を実行してください。
          </div>
        )}
        {!noExpiryReady && (
          <div className="ap-msg is-info">
            「期限なし」を使うには supabase_v20_no_expiry.sql を実行してください。
          </div>
        )}
        {msg && <div className="ap-msg">{msg}</div>}

        <div className="ap-toolbar">
          <div className="apl-toolbar">
            <input
              className="ap-search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="🔍 商品名・商品IDで検索"
              inputMode="search"
              aria-label="商品を検索"
            />
            <div className="apl-layout" role="group" aria-label="表示の形">
              <button
                type="button"
                className={layout === "card" ? "is-active" : ""}
                aria-pressed={layout === "card"}
                aria-label="カードで表示"
                onClick={() => changeLayout("card")}
              >
                ▦<span className="apl-layout-text"> カード</span>
              </button>
              <button
                type="button"
                className={layout === "list" ? "is-active" : ""}
                aria-pressed={layout === "list"}
                aria-label="リストで表示"
                onClick={() => changeLayout("list")}
              >
                ☰<span className="apl-layout-text"> リスト</span>
              </button>
            </div>
          </div>

          <div className="ap-chips">
            {filters.map((f) => (
              <button
                key={f.key}
                className={`ap-chip ${viewMode === f.key ? "active" : ""} ${
                  f.key === "expired" && (f.count ?? 0) > 0 ? "is-alert" : ""
                } ${f.key === "missing" && (f.count ?? 0) > 0 ? "is-alert" : ""}`}
                onClick={() => setViewMode(f.key)}
                type="button"
              >
                {f.label}
                {f.count != null && <span className="ap-chip-count">{f.count}</span>}
              </button>
            ))}
          </div>
        </div>

        {!loading && (
          <p className="apl-count">
            {shown.length}件{q.trim() ? `（「${q.trim()}」で検索中）` : ""}・商品をタップすると在庫・セール・編集ができます
          </p>
        )}

        {loading ? (
          <Loading />
        ) : shown.length === 0 ? (
          <p className="ap-empty">該当する商品がありません</p>
        ) : layout === "list" ? (
          <div className="apl-list" role="list">
            <div className="apl-head" aria-hidden="true">
              <span>商品</span>
              <span>価格</span>
              <span>在庫</span>
              <span>期限</span>
              <span>原価</span>
            </div>
            {shown.map(({ p, info }) => {
              const imgSrc = findProductImage(p.id);
              const expLabel = info.noExpiryOnly
                ? "期限なし"
                : expiryStatusLabel(info.status, info.days);
              return (
                <button
                  key={p.id}
                  role="listitem"
                  type="button"
                  className={`apl-row ${info.stockNum <= 0 ? "is-soldout" : ""} ${
                    p.is_visible === false ? "is-hidden" : ""
                  }`}
                  onClick={() => {
                    setMsg("");
                    setSaleOpen(false);
                    setOpenId(p.id);
                  }}
                >
                  <span className="apl-row-main">
                    <span className="apl-row-thumb">
                      {imgSrc ? <img src={imgSrc} alt="" /> : <span>No img</span>}
                    </span>
                    <span className="apl-row-name">
                      <b>{p.name || "(名前なし)"}</b>
                      <span className="apl-row-tags">
                        <span className="apl-row-id">ID {p.id}</span>
                        {p.is_visible === false && <span className="ap-mini-tag">非表示</span>}
                        {info.saleLive && <span className="apl-row-tag is-sale">セール中</span>}
                        {(info.missingCost || info.missingExpiry) && (
                          <span className="apl-row-tag is-warn">原価・期限 未入力</span>
                        )}
                      </span>
                    </span>
                  </span>
                  <span className="apl-row-price">
                    ¥{yen(p.price)}
                    {info.saleLive && info.salePrice != null && (
                      <small>セール ¥{yen(info.salePrice)}</small>
                    )}
                  </span>
                  <span className={`apl-row-stock ${info.stockNum <= 0 ? "is-zero" : info.stockNum <= 3 ? "is-low" : ""}`}>
                    {info.stockNum <= 0 ? "在庫切れ" : `${info.stockNum}個`}
                  </span>
                  <span className="apl-row-exp">
                    <span className={`ap-exp ${statusClass(info.status)}`}>{expLabel}</span>
                  </span>
                  <span className="apl-row-cost">¥{yen(info.avgCost)}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="ap-grid">
            {shown.map(({ p, info }) => {
              const imgSrc = findProductImage(p.id);
              const expLabel = info.noExpiryOnly
                ? "期限なし"
                : expiryStatusLabel(info.status, info.days);

              return (
                <button
                  key={p.id}
                  className={`ap-card ${info.stockNum <= 0 ? "is-soldout" : ""} ${
                    info.status === "expired" ? "is-expired" : ""
                  }`}
                  onClick={() => {
                    setMsg("");
                    setSaleOpen(false);
                    setOpenId(p.id);
                  }}
                  type="button"
                >
                  <div className="ap-thumb">
                    {imgSrc ? (
                      <img src={imgSrc} alt={p.name ?? ""} />
                    ) : (
                      <span className="ap-noimg">画像なし</span>
                    )}
                    {info.stockNum <= 0 && <span className="ap-ribbon">在庫切れ</span>}
                    {info.saleLive && <span className="ap-ribbon sale">セール</span>}
                  </div>

                  <div className="ap-card-body">
                    <div className="ap-card-name">{p.name || "(名前なし)"}</div>

                    <div className="ap-card-price">
                      ¥{yen(p.price)}
                      {p.is_visible === false && <span className="ap-mini-tag">非表示</span>}
                    </div>

                    <div className="ap-card-row">
                      <span className="ap-stock">在庫 {info.stockNum}</span>
                      <span className={`ap-exp ${statusClass(info.status)}`}>{expLabel}</span>
                    </div>

                    <div className="ap-card-meta">
                      <span>ID {p.id}</span>
                      <span>原価 ¥{yen(info.avgCost)}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <p className="ap-note">
          ※ 在庫を増やすときは、原価と「賞味期限（消費期限）または期限なし」の登録が必要です。
          <br />※ 在庫を減らすときは、理由と対象ロットの指定が必要です（履歴に残ります）。
          <br />※ ロットの残数は購入時に「セール分 → 期限が近い順」で自動的に減ります。
        </p>
      </div>

      {/* ================= 商品ごとの操作パネル ================= */}
      {openRow && (
        <div className="ap-modal-back" onClick={() => setOpenId(null)}>
          <div className="ap-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ap-modal-head">
              <div className="ap-modal-head-main">
                <h2>{openRow.p.name || "(名前なし)"}</h2>
                <div className="ap-modal-head-meta">
                  <span>ID {openRow.p.id}</span>
                  <span>販売価格 ¥{yen(openRow.p.price)}</span>
                  {toInt(openRow.p.member_price) > 0 && (
                    <span>会員 ¥{yen(openRow.p.member_price)}</span>
                  )}
                  <span>在庫 {openRow.info.stockNum}</span>
                </div>
              </div>
              <div className="ap-modal-head-actions">
                <button
                  className={`admin-visible-btn ${openRow.p.is_visible === false ? "off" : "on"}`}
                  onClick={() => toggleVisible(openRow.p.id, openRow.p.is_visible === false)}
                  type="button"
                >
                  {openRow.p.is_visible === false ? "非表示" : "表示中"}
                </button>
                <button className="ap-close" onClick={() => setOpenId(null)} type="button">
                  閉じる
                </button>
              </div>
            </div>

            <div className="ap-modal-body">
              {/* ---- 商品画像（Storage に保存。デプロイ不要で反映） ---- */}
              <section className="ap-section">
                <h3 className="ap-section-title">商品画像</h3>
                <ProductImagePicker
                  key={openRow.p.id}
                  name={openRow.p.name ?? ""}
                  currentSrc={findProductImage(openRow.p.id) ?? null}
                  canRemove={!!getProductImageUrl(openRow.p.id)}
                  disabled={busy}
                  onPick={async (data) => {
                    if (data) await saveProductImage(openRow.p.id, data);
                    else await removeProductImage(openRow.p.id, getProductImageUrl(openRow.p.id));
                    setMsg(`「${openRow.p.name ?? openRow.p.id}」の画像を${data ? "更新" : "外"}しました`);
                  }}
                />
              </section>

              {/* ---- 商品説明（保存するとすぐ商品ページに反映） ---- */}
              <section className="ap-section">
                <h3 className="ap-section-title">商品説明</h3>
                <ProductDescriptionEditor
                  key={openRow.p.id}
                  productId={openRow.p.id}
                  productName={openRow.p.name ?? ""}
                  disabled={busy}
                  onSaved={(v) =>
                    setMsg(`「${openRow.p.name ?? openRow.p.id}」の説明を${v ? "保存" : "消去"}しました`)
                  }
                />
                <ProductDescriptionPhotos
                  key={`photos-${openRow.p.id}`}
                  productId={openRow.p.id}
                  productName={openRow.p.name ?? ""}
                  disabled={busy}
                  onChanged={(m) => setMsg(m)}
                />
              </section>

              {/* ---- 商品設定（v24：編集・削除までこの画面で完結） ---- */}
              <section className="ap-section">
                <h3 className="ap-section-title">商品設定</h3>

                {!(editOpen && editId === openRow.p.id) ? (
                  <>
                    <div className="ap-links">
                      <button
                        className="ap-edit-open"
                        type="button"
                        onClick={() => openEditPanel(openRow.p)}
                      >
                        商品情報を編集（名前・価格・発送など）
                      </button>
                      <button
                        className="ap-secondary"
                        type="button"
                        onClick={() => navigate(`/products/${openRow.p.id}`)}
                      >
                        商品ページを確認
                      </button>
                    </div>
                    <p className="ap-hint">
                      1会計の購入上限：
                      {openRow.info.limit != null ? `${openRow.info.limit}個` : "無制限"}
                      ／ 期限アラート：{openRow.info.alertDays}日以内
                      ／ 販売状態：{openRow.p.is_visible === false ? "非表示" : "表示中"}
                    </p>
                  </>
                ) : editDraft ? (
                  <div className="ap-edit">
                    <div className="ap-edit-grid">
                      <label className="ap-edit-wide">
                        <span>商品名 必須</span>
                        <input
                          type="text"
                          value={editDraft.name}
                          onChange={(e) => patchEdit({ name: e.target.value })}
                        />
                      </label>

                      <label>
                        <span>販売価格（円）必須</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          value={editDraft.price}
                          onChange={(e) => patchEdit({ price: e.target.value })}
                        />
                      </label>

                      <label>
                        <span>会員価格（円・空欄=販売価格）</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          placeholder="例: 130"
                          value={editDraft.memberPrice}
                          onChange={(e) => patchEdit({ memberPrice: e.target.value })}
                        />
                      </label>

                      <label>
                        <span>購入時付与ポイント（pt）</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          placeholder="例: 10"
                          value={editDraft.earnPoints}
                          onChange={(e) => patchEdit({ earnPoints: e.target.value })}
                        />
                      </label>

                      <label>
                        <span>仕入れ原価（1個・円／入荷時の既定値）</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          placeholder="例: 80"
                          value={editDraft.cost}
                          onChange={(e) => patchEdit({ cost: e.target.value })}
                        />
                      </label>

                      <label>
                        <span>1会計の購入上限（個・空欄=無制限）</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          placeholder="例: 3"
                          value={editDraft.maxPerOrder}
                          onChange={(e) => patchEdit({ maxPerOrder: e.target.value })}
                        />
                      </label>

                      <label>
                        <span>期限アラート日数（既定30日）</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          placeholder="30"
                          value={editDraft.alertDays}
                          onChange={(e) => patchEdit({ alertDays: e.target.value })}
                        />
                      </label>

                      <div className="ap-edit-wide">
                        <span>販売状態</span>
                        <label className="ap-edit-check">
                          <input
                            type="checkbox"
                            checked={editDraft.isVisible}
                            onChange={(e) => patchEdit({ isVisible: e.target.checked })}
                          />
                          <span>商品一覧に表示する（オフで非表示）</span>
                        </label>
                      </div>

                      <div className="ap-edit-wide">
                        <span>受渡方法</span>
                        <label className="ap-edit-check">
                          <input
                            type="checkbox"
                            checked={editDraft.isShipping}
                            onChange={(e) => patchEdit({ isShipping: e.target.checked })}
                          />
                          <span>発送商品（購入時に配送先の住所・電話番号が必要）</span>
                        </label>
                      </div>
                    </div>

                    {editDraft.isShipping && (
                      <div className="ap-edit-grid">
                        <label>
                          <span>発送目安（最短）必須</span>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            placeholder="例: 3"
                            value={editDraft.leadMin}
                            onChange={(e) => patchEdit({ leadMin: e.target.value })}
                          />
                        </label>
                        <label>
                          <span>発送目安（最長）必須</span>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            placeholder="例: 5"
                            value={editDraft.leadMax}
                            onChange={(e) => patchEdit({ leadMax: e.target.value })}
                          />
                        </label>
                        <label>
                          <span>単位</span>
                          <select
                            value={editDraft.leadUnit}
                            onChange={(e) =>
                              patchEdit({ leadUnit: e.target.value as "business_days" | "days" })
                            }
                          >
                            <option value="business_days">営業日</option>
                            <option value="days">日</option>
                          </select>
                        </label>
                      </div>
                    )}

                    <details className="ap-edit-id">
                      <summary>商品ID変更（注意）</summary>
                      <label>
                        <span>商品ID</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          value={editDraft.newId}
                          onChange={(e) => patchEdit({ newId: e.target.value })}
                        />
                      </label>
                      <p className="ap-hint">
                        在庫ロットが登録されている商品はIDを変更できません。変更するとリンク切れの原因になります。
                      </p>
                    </details>

                    {editErr && <p className="ac-modal-err">{editErr}</p>}

                    <div className="ap-edit-foot">
                      <button
                        className="ap-secondary"
                        type="button"
                        disabled={busy}
                        onClick={closeEditPanel}
                      >
                        キャンセル
                      </button>
                      <button
                        className="ap-edit-save"
                        type="button"
                        disabled={busy}
                        onClick={() => saveProductEdit(openRow.p, openRow.info.count)}
                      >
                        {busy ? <><span className="btn-spinner" />処理中...</> : "この商品の設定を保存"}
                      </button>
                    </div>

                    <div className="ap-danger">
                      <b>危険な操作</b>
                      <p className="ap-hint">
                        商品と在庫ロット（{openRow.info.count}件）をまとめて削除します。元に戻せません。
                      </p>
                      <button
                        className="ap-danger-btn"
                        type="button"
                        disabled={busy}
                        onClick={() => deleteProduct(openRow.p, openRow.info.count)}
                      >
                        この商品を削除する
                      </button>
                    </div>
                  </div>
                ) : null}
              </section>              {/* ---- セール ---- */}
              {saleReady && (
                <section className="ap-section">
                  <h3 className="ap-section-title">セール設定</h3>

                  {openRow.info.hasSale ? (
                    <div className={`ap-sale-info is-${openRow.info.saleState}`}>
                      <div>
                        <div className="ap-sale-price">
                          ¥{yen(openRow.info.salePrice ?? 0)}
                          {openRow.info.salePrice === 0 && <span className="ap-sale-free">無料</span>}
                          <span className={`ap-sale-status is-${openRow.info.saleState}`}>
                            {SALE_STATE_LABEL[openRow.info.saleState]}
                          </span>
                          <span className="ap-sale-orig">（通常 ¥{yen(openRow.p.price)}）</span>
                        </div>
                        <div className="ap-sale-sub">
                          {openRow.info.saleMode === "per_order"
                            ? `1会計 ${openRow.info.saleQtyN}個まで この価格`
                            : `合計 ${openRow.info.saleQtyN}個限定（残り ${openRow.info.saleRemainingN}個）`}
                        </div>
                        <div className="ap-sale-sub">
                          {salePeriodText(openRow.info.saleStartsAt, openRow.info.saleEndsAt)}
                        </div>
                      </div>
                      <div className="ap-sale-actions">
                        {(openRow.info.saleState === "live" || openRow.info.saleState === "paused") && (
                          <button
                            className="ap-secondary"
                            type="button"
                            disabled={busy}
                            onClick={() => toggleSaleActive(openRow.p)}
                          >
                            {openRow.info.saleState === "live" ? "一時停止" : "再開"}
                          </button>
                        )}
                        <button
                          className="ap-secondary"
                          type="button"
                          onClick={() => openSalePanel(openRow.p, openRow.info)}
                        >
                          {saleOpen ? "閉じる" : "内容を変更"}
                        </button>
                        <button
                          className="ap-secondary is-danger"
                          type="button"
                          disabled={busy}
                          onClick={() => clearSale(openRow.p)}
                        >
                          セール解除
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      className="ap-secondary"
                      type="button"
                      onClick={() => openSalePanel(openRow.p, openRow.info)}
                    >
                      {saleOpen ? "閉じる" : "セールを設定する"}
                    </button>
                  )}

                  {saleCouponReady ? (
                    <div className="ap-sale-coupon">
                      <label className="ap-sale-toggle">
                        <input
                          type="checkbox"
                          checked={openRow.p.sale_coupon_allowed !== false}
                          disabled={busy}
                          onChange={(e) => toggleSaleCoupon(openRow.p, e.target.checked)}
                        />
                        <span>セール中もクーポン割引を使えるようにする</span>
                      </label>
                      <p className="ap-hint">
                        オフにすると、セール価格で買う分にはクーポン割引がかかりません（セール個数を超えて通常価格になる分には使えます）。変更はすぐ保存されます。
                      </p>
                    </div>
                  ) : (
                    <p className="ap-hint">
                      「セール中もクーポンを使えるか」の設定を使うには、Supabase で SQL（supabase_v57_sale_coupon_allowed.sql）を実行してください。
                    </p>
                  )}

                  {saleOpen && (
                    <div className="ap-sale-form">
                      <label>
                        <span>セールの種類</span>
                        <select
                          value={saleDraft.mode}
                          onChange={(e) =>
                            setSaleDraft((d) => ({
                              ...d,
                              mode: e.target.value === "per_order" ? "per_order" : "total",
                            }))
                          }
                        >
                          <option value="total">合計◯個限定（設定した個数が売れたらセール終了）</option>
                          <option value="per_order">1会計で◯個まで（それ以上は通常価格）</option>
                        </select>
                      </label>
                      <label>
                        <span>セール価格（円・0で無料）</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          placeholder="0（無料）"
                          value={saleDraft.price}
                          onChange={(e) => setSaleDraft((d) => ({ ...d, price: e.target.value }))}
                        />
                      </label>
                      <label>
                        <span>
                          {saleDraft.mode === "per_order" ? "1会計での上限個数" : "セール個数（合計）"}
                        </span>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          placeholder="例: 5"
                          value={saleDraft.qty}
                          onChange={(e) => setSaleDraft((d) => ({ ...d, qty: e.target.value }))}
                        />
                      </label>
                      <label>
                        <span>開始日時（空欄=すぐ開始）</span>
                        <input
                          type="datetime-local"
                          value={saleDraft.startsAt}
                          onChange={(e) => setSaleDraft((d) => ({ ...d, startsAt: e.target.value }))}
                        />
                      </label>
                      <label>
                        <span>終了日時（空欄=無期限）</span>
                        <input
                          type="datetime-local"
                          value={saleDraft.endsAt}
                          onChange={(e) => setSaleDraft((d) => ({ ...d, endsAt: e.target.value }))}
                        />
                      </label>
                      <label className="ap-sale-toggle">
                        <input
                          type="checkbox"
                          checked={saleDraft.active}
                          onChange={(e) => setSaleDraft((d) => ({ ...d, active: e.target.checked }))}
                        />
                        <span>セールを反映する（オフにすると停止）</span>
                      </label>
                      <button
                        className="ap-primary"
                        type="button"
                        disabled={busy}
                        onClick={() => applySale(openRow.p, openRow.info.stockNum)}
                      >
                        {busy ? <><span className="btn-spinner" />処理中...</> : "この内容で保存"}
                      </button>
                      <p className="ap-hint">
                        {saleDraft.mode === "per_order"
                          ? "1回の会計につき指定した個数までセール価格、それを超えた分は通常価格で販売します。セールは解除するまで続きます。"
                          : "合計で指定した個数が売れたらセールを終了します（それ以降は通常価格）。"}
                        <br />
                        価格は<b>0円（無料）</b>も設定できます。通常価格は ¥{yen(openRow.p.price)} です。
                      </p>
                    </div>
                  )}
                </section>
              )}

              {/* ---- 在庫を追加 ---- */}
              <details className="ap-acc">
                <summary className="ap-acc-sum">
                  <span className="ap-acc-name">在庫を追加</span>
                  <span className="ap-req">原価・期限は必須</span>
                  <span className="ap-acc-chev">▼</span>
                </summary>
                <div className="ap-acc-body">

                {(() => {
                  const a = arrivalOf(openRow.p.id);
                  const rows = unitRows[openRow.p.id] ?? [];
                  return (
                    <>
                      <div className="ap-form">
                        <label>
                          <span>原価（1個・円）必須</span>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            placeholder="例: 80"
                            value={a.cost}
                            onChange={(e) => setArrival(openRow.p.id, { cost: e.target.value })}
                          />
                        </label>

                        <label>
                          <span>個数 必須（1個＝1ロット）</span>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            placeholder="例: 10"
                            value={a.qty}
                            onChange={(e) => setArrival(openRow.p.id, { qty: e.target.value })}
                          />
                        </label>

                        <label>
                          <span>賞味期限 / 消費期限 必須</span>
                          <input
                            type="date"
                            value={a.noExpiry ? "" : a.expiryDate}
                            disabled={a.noExpiry}
                            onChange={(e) => setArrival(openRow.p.id, { expiryDate: e.target.value })}
                          />
                          <span className="ac-noexp">
                            <input
                              type="checkbox"
                              checked={a.noExpiry}
                              onChange={(e) =>
                                setArrival(openRow.p.id, {
                                  noExpiry: e.target.checked,
                                  expiryDate: e.target.checked ? "" : a.expiryDate,
                                })
                              }
                            />
                            期限なし
                          </span>
                        </label>

                        <label>
                          <span>期限の種類</span>
                          <select
                            value={a.expiryType}
                            onChange={(e) =>
                              setArrival(openRow.p.id, {
                                expiryType: e.target.value as "best_before" | "use_by",
                              })
                            }
                          >
                            <option value="best_before">賞味期限</option>
                            <option value="use_by">消費期限</option>
                          </select>
                        </label>

                        <label className="ap-form-wide">
                          <span>メモ（任意）</span>
                          <input
                            type="text"
                            placeholder="例: ○○商店 9/19仕入れ"
                            value={a.memo}
                            onChange={(e) => setArrival(openRow.p.id, { memo: e.target.value })}
                          />
                        </label>
                      </div>

                      <label className="ap-toggle-row">
                        <input
                          type="checkbox"
                          checked={a.perUnit}
                          onChange={(e) => setArrival(openRow.p.id, { perUnit: e.target.checked })}
                        />
                        <span>1個ずつ原価・期限を入力する（細かく指定したい場合のみ）</span>
                      </label>

                      {a.perUnit && (
                        <div className="ap-units">
                          <div className="ap-units-bar">
                            <button className="ac-mini" type="button" onClick={() => buildUnitRows(openRow.p)}>
                              数量ぶんの入力欄を作る
                            </button>
                            <input
                              className="ap-inline-input"
                              type="number"
                              inputMode="numeric"
                              min={0}
                              placeholder="原価をまとめて入力"
                              value={bulkCost[openRow.p.id] ?? ""}
                              onChange={(e) =>
                                setBulkCost((prev) => ({ ...prev, [openRow.p.id]: e.target.value }))
                              }
                            />
                            <button className="ac-mini" type="button" onClick={() => fillUnitCost(openRow.p)}>
                              全行に反映
                            </button>
                            <button
                              className="ac-mini"
                              type="button"
                              onClick={() =>
                                setUnitRows((prev) => ({
                                  ...prev,
                                  [openRow.p.id]: (prev[openRow.p.id] ?? []).map((r) => ({
                                    ...r,
                                    no_expiry: true,
                                    expiry_date: "",
                                  })),
                                }))
                              }
                            >
                              すべて期限なし
                            </button>
                          </div>

                          {rows.length === 0 ? (
                            <p className="ap-hint">
                              数量を入れて「数量ぶんの入力欄を作る」を押してください。
                            </p>
                          ) : (
                            <>
                              <div className="ac-unit-list">
                                {rows.map((r, idx) => (
                                  <div className="ac-unit-row" key={idx}>
                                    <span className="ac-unit-no">{idx + 1}</span>
                                    <label>
                                      <span>原価（1個・円）必須</span>
                                      <input
                                        type="number"
                                        inputMode="numeric"
                                        min={0}
                                        value={r.cost}
                                        onChange={(e) => setUnitRow(openRow.p.id, idx, "cost", e.target.value)}
                                      />
                                    </label>
                                    <label>
                                      <span>期限 必須</span>
                                      <input
                                        type="date"
                                        value={r.no_expiry ? "" : r.expiry_date}
                                        disabled={r.no_expiry}
                                        onChange={(e) =>
                                          setUnitRow(openRow.p.id, idx, "expiry_date", e.target.value)
                                        }
                                      />
                                      <span className="ac-noexp">
                                        <input
                                          type="checkbox"
                                          checked={r.no_expiry}
                                          onChange={(e) =>
                                            setUnitRow(openRow.p.id, idx, "no_expiry", e.target.checked ? "1" : "")
                                          }
                                        />
                                        期限なし
                                      </span>
                                    </label>
                                    <label>
                                      <span>種類</span>
                                      <select
                                        value={r.expiry_type}
                                        onChange={(e) =>
                                          setUnitRow(openRow.p.id, idx, "expiry_type", e.target.value)
                                        }
                                      >
                                        <option value="best_before">賞味</option>
                                        <option value="use_by">消費</option>
                                      </select>
                                    </label>
                                    <button
                                      className="ac-del"
                                      type="button"
                                      onClick={() => removeUnitRow(openRow.p.id, idx)}
                                    >
                                      削除
                                    </button>
                                  </div>
                                ))}
                              </div>

                              <button
                                className="ap-primary"
                                type="button"
                                disabled={busy}
                                onClick={() => saveUnitRows(openRow.p)}
                              >
                                {busy
                                  ? "処理中..."
                                  : `${rows.length}個を1個ずつ在庫に追加（在庫 ${openRow.info.stockNum} → ${
                                      openRow.info.stockNum + rows.length
                                    }）`}
                              </button>
                            </>
                          )}
                        </div>
                      )}

                      {!a.perUnit && (
                        <button
                          className="ap-primary"
                          type="button"
                          disabled={busy}
                          onClick={() => addArrival(openRow.p)}
                        >
                          {busy
                            ? "処理中..."
                            : `在庫を追加する（在庫 ${openRow.info.stockNum} → ${
                                openRow.info.stockNum + Math.max(0, toInt(a.qty))
                              }）`}
                        </button>
                      )}
                    </>
                  );
                })()}
                </div>
              </details>

              {/* ---- ロット（在庫の内訳） ---- */}
              <details className="ap-acc">
                <summary className="ap-acc-sum">
                  <span className="ap-acc-name">在庫の内訳（ロット）</span>
                  {openRow.info.count > 0 && (
                    <span className="ap-badge">ロット {openRow.info.count}件</span>
                  )}
                  <span className="ap-acc-chev">▼</span>
                </summary>
                <div className="ap-acc-body">

                {openRow.info.lots.length === 0 ? (
                  <p className="ap-hint">まだ在庫（ロット）がありません。上の「在庫を追加」から登録してください。</p>
                ) : (
                  <div className="ap-lot-list">
                    {openRow.info.lots.map((l) => {
                      const d = drafts[l.id] ?? draftOf(l);
                      const rem = toInt(l.remaining);
                      const isNo = !!d.no_expiry;
                      const st = expiryStatusOf(d.expiry_date, openRow.info.alertDays);

                      return (
                        <div key={l.id} className={`ap-lot ${rem <= 0 ? "is-empty" : ""}`}>
                          <div className="ap-lot-left">
                            <span className={`ap-exp ${isNo ? "is-none" : statusClass(st)}`}>
                              {isNo ? "期限なし" : expiryStatusLabel(st, daysLeftOf(d.expiry_date))}
                            </span>
                            <span className={`ap-lot-rem ${rem <= 0 ? "is-zero" : ""}`}>残り {rem}個</span>
                            {l.lot_label && <span className="ap-lot-memo">{l.lot_label}</span>}
                          </div>

                          <div className="ap-lot-fields">
                            <label>
                              <span>原価</span>
                              <input
                                type="number"
                                inputMode="numeric"
                                min={0}
                                value={d.cost}
                                onChange={(e) =>
                                  setDrafts((prev) => ({
                                    ...prev,
                                    [l.id]: { ...d, cost: e.target.value },
                                  }))
                                }
                              />
                            </label>
                            <label>
                              <span>期限</span>
                              <input
                                type="date"
                                value={isNo ? "" : d.expiry_date}
                                disabled={isNo}
                                onChange={(e) =>
                                  setDrafts((prev) => ({
                                    ...prev,
                                    [l.id]: { ...d, expiry_date: e.target.value },
                                  }))
                                }
                              />
                            </label>
                            <label>
                              <span>種類</span>
                              <select
                                value={d.expiry_type}
                                onChange={(e) =>
                                  setDrafts((prev) => ({
                                    ...prev,
                                    [l.id]: { ...d, expiry_type: e.target.value },
                                  }))
                                }
                              >
                                <option value="best_before">賞味</option>
                                <option value="use_by">消費</option>
                              </select>
                            </label>
                            <label>
                              <span>メモ</span>
                              <input
                                type="text"
                                value={d.lot_label}
                                onChange={(e) =>
                                  setDrafts((prev) => ({
                                    ...prev,
                                    [l.id]: { ...d, lot_label: e.target.value },
                                  }))
                                }
                              />
                            </label>
                            <label className="ap-lot-check">
                              <input
                                type="checkbox"
                                checked={isNo}
                                onChange={(e) =>
                                  setDrafts((prev) => ({
                                    ...prev,
                                    [l.id]: {
                                      ...d,
                                      no_expiry: e.target.checked,
                                      expiry_date: e.target.checked ? "" : d.expiry_date,
                                    },
                                  }))
                                }
                              />
                              <span>期限なし</span>
                            </label>
                          </div>

                          <div className="ap-lot-right">
                            <span className="ap-lot-cost">在庫原価 ¥{yen(toInt(d.cost) * rem)}</span>
                            {rem > 0 && (
                              <button
                                className="ac-del"
                                type="button"
                                disabled={busy}
                                onClick={() => openReduce(openRow.p, openRow.info.lots, l)}
                              >
                                この1個を削除
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <button
                  className="ap-secondary is-danger ap-reduce-open"
                  type="button"
                  disabled={busy || openRow.info.lots.length === 0}
                  onClick={() => openReduce(openRow.p, openRow.info.lots)}
                >
                  在庫を減らす（複数選択して削除）
                </button>

                <div className="ap-lot-savebar">
                  <span className="ap-dirty">
                    {dirtyLots.length > 0
                      ? `${dirtyLots.length}件の変更が未保存です`
                      : "変更はありません"}
                  </span>
                  <button
                    className="ap-primary is-save"
                    type="button"
                    disabled={busy || dirtyLots.length === 0}
                    onClick={saveAllLots}
                  >
                    {busy ? <><span className="btn-spinner" />保存中...</> : "変更を保存"}
                  </button>
                </div>
                </div>
              </details>

              {/* ---- v29：在庫を減らした履歴 ---- */}
              <details className="ap-acc">
                <summary className="ap-acc-sum">
                  <span className="ap-acc-name">在庫を減らした履歴（処分の記録）</span>
                  {adjForOpen.length > 0 && <span className="ap-badge">{adjForOpen.length}件</span>}
                  <span className="ap-acc-chev">▼</span>
                </summary>
                <div className="ap-acc-body">
                  {adjForOpen.length === 0 ? (
                    <p className="ap-hint">まだ履歴はありません。</p>
                  ) : (
                    <>
                      <p className="ap-hint">
                        合計 <b>{adjTotals.qty}個</b> ／ 処分した原価 <b>¥{yen(adjTotals.cost)}</b>
                        <br />
                        この原価は「売上状況」の廃棄ロスと、Excelの「処分履歴」シートに反映されます。
                      </p>
                      <div className="ap-adj-list">
                        {adjForOpen.map((a) => {
                          const n = Math.abs(toInt(a.qty));
                          return (
                            <div className="ap-adj-row" key={a.id}>
                              <span className="ap-adj-date">{fmtAdjDate(a.created_at)}</span>
                              <span className="ap-adj-reason">{reasonLabel(String(a.reason ?? ""))}</span>
                              <span className="ap-adj-qty">{n}個</span>
                              <span className="ap-adj-cost">
                                原価 ¥{yen(a.cost)} × {n} = ¥{yen(n * Math.max(0, toInt(a.cost)))}
                              </span>
                              {a.expiry_date && (
                                <span className="ap-adj-exp">
                                  期限 {String(a.expiry_date).slice(0, 10)}
                                </span>
                              )}
                              {a.lot_label && <span className="ap-lot-memo">{a.lot_label}</span>}
                              {a.memo && <span className="ap-adj-memo">{a.memo}</span>}
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              </details>


            </div>
          </div>
        </div>
      )}

      {/* ================= 在庫を減らす（ロット＝1個なので選択削除） ================= */}
      {adjust && (
        <div className="ap-modal-back">
          <div className="ac-modal ac-modal-wide-box">
            <h3 className="ac-modal-title">在庫を減らす（ロットを削除）</h3>
            <p className="ac-modal-sub">
              {adjust.productName} ／ ロットは<b>1個＝1件</b>です。減らす在庫にチェックしてください。
            </p>

            <div className="ac-lot-pick-bar">
              <button
                className="ac-mini"
                type="button"
                onClick={() =>
                  setAdjust((prev) =>
                    prev
                      ? {
                          ...prev,
                          selected: Object.fromEntries(prev.lots.map((l) => [l.id, true])),
                        }
                      : prev
                  )
                }
              >
                すべて選択
              </button>
              <button
                className="ac-mini"
                type="button"
                onClick={() => setAdjust((prev) => (prev ? { ...prev, selected: {} } : prev))}
              >
                選択を解除
              </button>
              <span className="ac-lot-pick-count">選択中 {selectedLotIds(adjust).length}個</span>
            </div>

            <div className="ac-lot-pick-list">
              {adjust.lots.map((l) => {
                const rem = toInt(l.remaining);
                const st = expiryStatusOf(l.expiry_date, openRow?.info.alertDays ?? 30);
                const isNo = l.no_expiry === true || !l.expiry_date;
                return (
                  <label key={l.id} className="ac-lot-pick-row">
                    <input
                      type="checkbox"
                      checked={!!adjust.selected[l.id]}
                      onChange={(e) =>
                        setAdjust((prev) =>
                          prev
                            ? {
                                ...prev,
                                selected: { ...prev.selected, [l.id]: e.target.checked },
                              }
                            : prev
                        )
                      }
                    />
                    <span className={`ap-exp ${isNo ? "is-none" : statusClass(st)}`}>
                      {isNo ? "期限なし" : expiryStatusLabel(st, daysLeftOf(l.expiry_date))}
                    </span>
                    <span className="ac-lot-pick-cost">原価 ¥{yen(l.cost)}</span>
                    <span className="ac-lot-pick-rem">残り {rem}個</span>
                    {l.lot_label && <span className="ap-lot-memo">{l.lot_label}</span>}
                  </label>
                );
              })}
            </div>

            <div className="ac-modal-grid">
              <label>
                <span>理由 必須</span>
                <select
                  value={adjust.reason}
                  onChange={(e) =>
                    setAdjust((prev) => (prev ? { ...prev, reason: e.target.value as Reason | "" } : prev))
                  }
                >
                  <option value="">選択してください</option>
                  {REASONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ac-modal-wide">
                <span>メモ{adjust.reason === "other" ? "（必須）" : "（任意）"}</span>
                <input
                  type="text"
                  placeholder="例: 賞味期限切れのため廃棄"
                  value={adjust.memo}
                  onChange={(e) => setAdjust((prev) => (prev ? { ...prev, memo: e.target.value } : prev))}
                />
              </label>
            </div>

            <p className="ac-modal-note">
              選択した {selectedLotIds(adjust).length}個 を在庫から削除します（在庫数も同じ数だけ減ります）。
            </p>

            {reduceErr && <p className="ac-modal-err">{reduceErr}</p>}

            <div className="ac-modal-foot">
              <button className="ac-del" type="button" disabled={busy} onClick={() => setAdjust(null)}>
                キャンセル
              </button>
              <button className="ac-save" type="button" disabled={busy} onClick={confirmReduce}>
                {busy ? <><span className="btn-spinner" />処理中...</> : `選択した${selectedLotIds(adjust).length}個を削除`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= 商品を追加 ================= */}
      {addOpen && (
        <div className="ap-modal-back">
          <div className="ac-modal ac-modal-wide-box">
            <h3 className="ac-modal-title">商品を追加</h3>
            <p className="ac-modal-sub">
              在庫を入れる場合は<b>仕入れ原価</b>と<b>賞味期限（または期限なし）</b>が必須です。
            </p>

            <div className="ac-modal-grid">
              <label>
                <span>商品ID 必須</span>
                <input
                  type="number"
                  placeholder="例: 101"
                  value={addForm.productId}
                  onChange={(e) => setAddForm((f) => ({ ...f, productId: e.target.value }))}
                />
              </label>
              <label>
                <span>商品名 必須</span>
                <input
                  type="text"
                  placeholder="商品名（味ちがいは「シリーズ名／味」でまとめ表示）"
                  value={addForm.name}
                  onChange={(e) => setAddForm((f) => ({ ...f, name: e.target.value }))}
                />
              </label>
              <div className="ap-add-image">
                <span>商品画像（任意）</span>
                <ProductImagePicker
                  name={addForm.name}
                  currentSrc={addImage}
                  canRemove
                  disabled={busy}
                  onPick={(data) => setAddImage(data)}
                />
              </div>
              <label>
                <span>販売価格 必須</span>
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder="例: 150"
                  value={addForm.price}
                  onChange={(e) => setAddForm((f) => ({ ...f, price: e.target.value }))}
                />
              </label>
              <label>
                <span>在庫数</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="例: 10"
                  value={addForm.stock}
                  onChange={(e) => setAddForm((f) => ({ ...f, stock: e.target.value }))}
                />
              </label>
              <label>
                <span>仕入れ原価（1個・円）在庫がある場合は必須</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="例: 80"
                  value={addForm.cost}
                  onChange={(e) => setAddForm((f) => ({ ...f, cost: e.target.value }))}
                />
              </label>
              <label>
                <span>賞味期限 / 消費期限（在庫がある場合は必須）</span>
                <input
                  type="date"
                  value={addForm.noExpiry ? "" : addForm.expiryDate}
                  disabled={addForm.noExpiry}
                  onChange={(e) => setAddForm((f) => ({ ...f, expiryDate: e.target.value }))}
                />
                <span className="ac-noexp">
                  <input
                    type="checkbox"
                    checked={addForm.noExpiry}
                    onChange={(e) =>
                      setAddForm((f) => ({
                        ...f,
                        noExpiry: e.target.checked,
                        expiryDate: e.target.checked ? "" : f.expiryDate,
                      }))
                    }
                  />
                  期限なし
                </span>
              </label>
              <label>
                <span>期限の種類</span>
                <select
                  value={addForm.expiryType}
                  onChange={(e) =>
                    setAddForm((f) => ({ ...f, expiryType: e.target.value as "best_before" | "use_by" }))
                  }
                >
                  <option value="best_before">賞味期限</option>
                  <option value="use_by">消費期限</option>
                </select>
              </label>
              <label>
                <span>仕入れメモ（任意）</span>
                <input
                  type="text"
                  placeholder="例: ○○商店 9/19仕入れ"
                  value={addForm.lotLabel}
                  onChange={(e) => setAddForm((f) => ({ ...f, lotLabel: e.target.value }))}
                />
              </label>
              <label>
                <span>会員価格（空欄なら販売価格）</span>
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder="例: 130"
                  value={addForm.memberPrice}
                  onChange={(e) => setAddForm((f) => ({ ...f, memberPrice: e.target.value }))}
                />
              </label>
              <label>
                <span>購入時付与ポイント（pt）</span>
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder="例: 10"
                  value={addForm.earnPoints}
                  onChange={(e) => setAddForm((f) => ({ ...f, earnPoints: e.target.value }))}
                />
              </label>
              <label>
                <span>1会計の購入上限（個・空欄=無制限）</span>
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder="例: 3"
                  value={addForm.maxPerOrder}
                  onChange={(e) => setAddForm((f) => ({ ...f, maxPerOrder: e.target.value }))}
                />
              </label>
              <label>
                <span>賞味期限アラートの日数（既定30）</span>
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder="30"
                  value={addForm.alertDays}
                  onChange={(e) => setAddForm((f) => ({ ...f, alertDays: e.target.value }))}
                />
              </label>
              <label className="ac-modal-wide">
                <span>受渡方法</span>
                <label className="ac-noexp" style={{ marginTop: 2 }}>
                  <input
                    type="checkbox"
                    checked={addForm.isShipping}
                    onChange={(e) => setAddForm((f) => ({ ...f, isShipping: e.target.checked }))}
                  />
                  発送商品（購入時に配送先の住所・電話番号が必要）
                </label>
              </label>

              {addForm.isShipping && (
                <>
                  <label>
                    <span>発送目安・最短 必須</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      placeholder="例: 3"
                      value={addForm.shippingLeadMin}
                      onChange={(e) => setAddForm((f) => ({ ...f, shippingLeadMin: e.target.value }))}
                    />
                  </label>
                  <label>
                    <span>発送目安・最長 必須</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      placeholder="例: 5"
                      value={addForm.shippingLeadMax}
                      onChange={(e) => setAddForm((f) => ({ ...f, shippingLeadMax: e.target.value }))}
                    />
                  </label>
                  <label>
                    <span>単位</span>
                    <select
                      value={addForm.shippingLeadUnit}
                      onChange={(e) =>
                        setAddForm((f) => ({
                          ...f,
                          shippingLeadUnit: e.target.value as "business_days" | "days",
                        }))
                      }
                    >
                      <option value="business_days">営業日</option>
                      <option value="days">日</option>
                    </select>
                  </label>
                </>
              )}
            </div>

            {addErr && <p className="ac-modal-err">{addErr}</p>}

            <div className="ac-modal-foot">
              <button
                className="ac-del"
                type="button"
                disabled={busy}
                onClick={() => {
                  setAddOpen(false);
                  setAddErr("");
                  setAddImage(null);
                }}
              >
                キャンセル
              </button>
              <button className="ac-save" type="button" disabled={busy} onClick={submitAddProduct}>
                {busy ? <><span className="btn-spinner" />処理中...</> : "この内容で追加"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default AdminPage;
