// src/pages/Checkout.tsx
import { findProductImage } from "../data/products";
import { useProductImages } from "../lib/productImages";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { markCartCheckout, useCart } from "../context/CartContext";
import SiteFooter from "../components/SiteFooter";
import SiteHeader from "../components/SiteHeader";
import "./Checkout.css";

// ✅ 追加：アプリ内ダイアログ
import { appDialog } from "../lib/appDialog";
import { couponBaseOf, fetchSaleLots, splitSaleQty, type SaleLot } from "../lib/lots";
import { savePending } from "../lib/pendingPayment";

type StoredItem = {
  productId: string | number;
  name: string;
  price: number;
  quantity: number;
  stock: number;
  isShipping?: boolean;
  // ✅ セール適用の内訳（v26）
  saleQty: number;
  salePrice: number;
  normalQty: number;
  saleMode: "total" | "per_order" | null;
};

// ✅ 予約なし：balance と available だけ
type Wallet = { balance: number; available: number };

// ✅ 注文者情報（ゲスト購入用）
//   発送商品の注文では 郵便番号・住所・建物・電話番号 も必須になる
type GuestInfo = {
  name: string;
  email: string;
  postalCode: string;
  address: string;
  building: string;
  phone: string;
};
type GuestErrors = Partial<Record<keyof GuestInfo, string>>;

const GUEST_INFO_KEY = "nagazon_guest_info_v1";
const isEmailLike = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

function loadGuestInfo(): GuestInfo {
  try {
    const raw = localStorage.getItem(GUEST_INFO_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        name: String(p?.name ?? ""),
        email: String(p?.email ?? ""),
        postalCode: String(p?.postalCode ?? ""),
        address: String(p?.address ?? ""),
        building: String(p?.building ?? ""),
        phone: String(p?.phone ?? ""),
      };
    }
  } catch {}
  return { name: "", email: "", postalCode: "", address: "", building: "", phone: "" };
}

function Checkout() {
  // 商品画像（Storage）の読み込みが終わったら再描画する
  useProductImages();
  const navigate = useNavigate();
  const location = useLocation();
  const cart = useCart();

  const [method, setMethod] = useState<"paypay" | "">("");
  const [isProcessing, setIsProcessing] = useState(false);

  // ✅ 在庫再確認中フラグ
  const [isCheckingStock, setIsCheckingStock] = useState(false);

  // ✅ NAGAZON PAY ID（Supabase設定でON/OFF）
  const [storeAuthRequired, setStoreAuthRequired] = useState<boolean>(true);
  const [storeAuthLoading, setStoreAuthLoading] = useState<boolean>(true);

  const [showStoreAuth, setShowStoreAuth] = useState(false);
  const [storeCode, setStoreCode] = useState("");

  const [couponCode, setCouponCode] = useState("");
  const [discountYen, setDiscountYen] = useState(0);
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [couponMsg, setCouponMsg] = useState<string>("");
  const [couponBusy, setCouponBusy] = useState(false);

  // ✅ NAGAZON PAY ID 確認中・エラー（ダイアログではなく入力欄の下に出す）
  const [storeBusy, setStoreBusy] = useState(false);
  const [storeError, setStoreError] = useState("");

  // ✅ ポイント（最初から表示）
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [pointsToUse, setPointsToUse] = useState(0);
  const [pointsMsg, setPointsMsg] = useState("");

  // ✅ 注文者情報（ログイン中は自動入力・ゲストは保存値）
  const [guestInfo, setGuestInfo] = useState<GuestInfo>(loadGuestInfo());
  const [guestErrors, setGuestErrors] = useState<GuestErrors>({});
  const [authUser, setAuthUser] = useState<{ id: string; email?: string } | null>(null);

  // ✅ 注文者情報の表示モード: "view"（確認表示）⇔ "edit"（入力画面を開く）
  //    参考サイト（shop_payment）と同じく、最初から入力画面は出さない
  const [infoMode, setInfoMode] = useState<"view" | "edit">("view");

  // ✅ PayPayへ移動後に「戻る」で帰ってきた時、ボタンが「処理中…」のまま固まらないようにする
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => {
      if (e.persisted) {
        setIsProcessing(false);
        setIsCheckingStock(false);
      }
    };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  const formatPrice = (value: number | string) => Number(value || 0).toLocaleString("ja-JP");

  const state =
    (location.state as { buyNow?: { product: any; quantity: number } } | undefined) ?? undefined;
  const buyNow = state?.buyNow;

  const items = buyNow
    ? [{ id: buyNow.product.id, product: buyNow.product, quantity: buyNow.quantity }]
    : cart.cart;

  // ✅ セール（商品単位・2パターン）を取得
  const [saleMap, setSaleMap] = useState<Map<number, SaleLot>>(new Map());
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const m = await fetchSaleLots();
        if (!cancelled) setSaleMap(m);
      } catch {
        if (!cancelled) setSaleMap(new Map());
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // ✅ 商品ごとのセール適用内訳（セール価格×個数 ＋ 通常価格×超過分）
  const pricedItems = useMemo(() => {
    return (items as any[]).map((it) => {
      const id = Number(it?.product?.id);
      const qty = Math.max(0, Math.floor(Number(it?.quantity) || 0));
      // セール価格が product.price に入っていても壊れないよう normalPrice を優先
      const normal = Math.max(
        0,
        Math.floor(Number((it?.product as any)?.normalPrice ?? it?.product?.price) || 0)
      );
      const s = Number.isFinite(id) ? saleMap.get(id) ?? null : null;
      const { saleQty, normalQty } = splitSaleQty(qty, s);
      const salePrice = s ? Math.max(0, Math.floor(s.sale_price)) : 0;
      return {
        item: it,
        id,
        qty,
        normal,
        sale: s,
        saleQty,
        normalQty,
        salePrice,
        lineTotal: saleQty * salePrice + normalQty * normal,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, saleMap]);

  const cartSubtotal = buyNow
    ? (Number(buyNow.product.price) || 0) * buyNow.quantity
    : cart.getTotalPrice();
  const pricedSubtotal = pricedItems.reduce((sum, x) => sum + x.lineTotal, 0);
  const hasAnySale = pricedItems.some((x) => x.saleQty > 0);
  const subtotal = hasAnySale ? pricedSubtotal : cartSubtotal;

  // ✅ 受渡方法：商品に1つでも発送商品が含まれれば「発送」
  const fulfillmentType: "shipping" | "pickup" = (items as any[]).some(
    (it) => it?.product?.is_shipping
  )
    ? "shipping"
    : "pickup";
  const needsShipping = fulfillmentType === "shipping";

  // ✅ 発送商品とその場受け取り商品の混在はここでも抑止（保険）
  const hasMixedFulfillment = useMemo(() => {
    const types = new Set(
      (items as any[]).map((it) => (it?.product?.is_shipping ? "shipping" : "pickup"))
    );
    return types.size > 1;
  }, [items]);

  // ✅ ポイント上限（クーポン後の残額・保有ptの小さい方）
  const pointsMax = useMemo(() => {
    const maxUsable = Math.max(subtotal - discountYen, 0);
    const available = Number(wallet?.available ?? 0);
    return Math.max(Math.min(available, maxUsable), 0);
  }, [wallet?.available, subtotal, discountYen]);

  // ✅ ポイント割引（常に丸め）
  const pointsDiscountYen = useMemo(() => {
    const p = Math.max(Math.floor(pointsToUse || 0), 0);
    return Math.min(p, pointsMax);
  }, [pointsToUse, pointsMax]);

  const payableTotal = useMemo(
    () => Math.max(subtotal - discountYen - pointsDiscountYen, 0),
    [subtotal, discountYen, pointsDiscountYen]
  );

  // ✅ 設定取得（NAGAZON PAY IDのON/OFF）
  // 推奨RPC:
  //   public.store_auth_is_required() returns boolean
  //   public.store_auth_verify(p_code text) returns boolean
  useEffect(() => {
    (async () => {
      setStoreAuthLoading(true);
      try {
        const { data, error } = await supabase.rpc("store_auth_is_required");
        if (error) {
          console.error("store_auth_is_required error:", error);
          setStoreAuthRequired(true); // 取れない時は安全側(ON)に倒す
        } else {
          setStoreAuthRequired(Boolean(data));
        }
      } catch (e) {
        console.error(e);
        setStoreAuthRequired(true);
      } finally {
        setStoreAuthLoading(false);
      }
    })();
  }, []);

  // ✅ ログインチェック + ポイント取得 + 注文者情報の自動入力
  useEffect(() => {
    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      setAuthUser(user as { id: string; email?: string } | null);

      if (!user) {
        // ✅ ゲスト：端末に保存済みの入力値を復元（あれば）
        const saved = loadGuestInfo();
        setGuestInfo((prev) => ({
          ...prev,
          name: prev.name || saved.name,
          email: prev.email || saved.email,
        }));
        setWallet(null);
        return;
      }

      // ✅ アカウント登録済み：プロフィールから取得して反映（自動入力）
      //    ※ プロフィールの値を正として反映（修正後の値を勝手に潰さない）
      const { data: profile } = await supabase
        .from("profiles_view")
        .select("name, email")
        .eq("id", user.id)
        .maybeSingle();
      const autoName = profile?.name || user.user_metadata?.full_name || user.user_metadata?.name || "";
      const autoEmail = profile?.email || user.email || "";
      setGuestInfo((prev) => ({
        ...prev,
        name: prev.name || autoName || "",
        email: prev.email || autoEmail || "",
      }));

      const { data: w, error: wErr } = await supabase.rpc("points_get_my_wallet");
      if (wErr) {
        console.error("points_get_my_wallet error:", wErr);
        setWallet({ balance: 0, available: 0 });
        return;
      }

      const row = Array.isArray(w) ? w?.[0] : (w as any);
      const balance = Number(row?.balance ?? 0);
      const available = Number(row?.available ?? balance);
      setWallet({ balance, available });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  // ✅ 入力値を上限で強制丸め
  const setPointsClamped = (raw: number) => {
    const v = Math.max(Math.floor(raw || 0), 0);
    const clamped = Math.min(v, pointsMax);
    setPointsToUse(clamped);

    if (clamped <= 0) setPointsMsg("");
    else setPointsMsg(`ポイント適用：-${formatPrice(clamped)}円`);
  };

  // クーポン適用
  // ✅ v33：対象者・1人上限・対象商品に対応したクーポン判定
  const applyCoupon = async () => {
    const code = couponCode.trim().toUpperCase();
    setCouponMsg("");

    if (!code) {
      clearCoupon();
      setCouponMsg("クーポンコードを入力してください。");
      return;
    }

    const nowIso = new Date().toISOString();

    const { data, error } = await supabase
      .from("coupons")
      .select(
        "code, discount_type, discount_value, max_discount_yen, min_subtotal, is_active, starts_at, ends_at, usage_limit, used_count, audience, per_user_limit, target_scope"
      )
      .eq("code", code)
      .maybeSingle();

    if (error) {
      console.error("coupon load error:", error);
      clearCoupon();
      setCouponMsg("クーポン確認に失敗しました。");
      return;
    }

    if (!data || !data.is_active) {
      clearCoupon();
      setCouponMsg("このクーポンは使えません。");
      return;
    }

    if (data.starts_at && nowIso < data.starts_at) {
      clearCoupon();
      setCouponMsg("このクーポンはまだ使えません（開始前）。");
      return;
    }
    if (data.ends_at && nowIso > data.ends_at) {
      clearCoupon();
      setCouponMsg("このクーポンは期限切れです。");
      return;
    }

    // ✅ 対象者（全員／会員のみ／ゲストのみ）
    const aud = String((data as any).audience ?? "all");
    const isGuest = !authUser;
    if (aud === "member" && isGuest) {
      clearCoupon();
      setCouponMsg("このクーポンは会員（アカウント登録済み）専用です。");
      return;
    }
    if (aud === "guest" && !isGuest) {
      clearCoupon();
      setCouponMsg("このクーポンはゲスト購入専用です。");
      return;
    }

    if (data.usage_limit != null && (data.used_count ?? 0) >= data.usage_limit) {
      clearCoupon();
      setCouponMsg("このクーポンは上限回数に達しました。");
      return;
    }

    // ✅ 1人あたりの使用回数上限
    const perUser = (data as any).per_user_limit;
    if (perUser != null && Number(perUser) > 0) {
      const mail = (authUser?.email ?? guestInfo.email ?? "").trim();
      const { data: usedCnt } = await supabase.rpc("coupon_usage_count", {
        p_code: code,
        p_email: mail,
      });
      if (Number(usedCnt ?? 0) >= Number(perUser)) {
        clearCoupon();
        setCouponMsg("このクーポンは、あなたはすでに使用回数の上限に達しています。");
        return;
      }
    }

    // ✅ 対象商品が決まっている場合は、その商品の小計にだけ適用する
    //    v57：セール中クーポン不可の商品は、セール価格の分を割引の計算から除く
    let base = subtotal;
    let targetItems = pricedItems;
    if (String((data as any).target_scope ?? "all") === "products") {
      const { data: tgt, error: tErr } = await supabase
        .from("coupon_products")
        .select("product_id")
        .eq("code", code);
      if (tErr) {
        console.error("coupon_products error:", tErr);
        clearCoupon();
        setCouponMsg("クーポン確認に失敗しました。");
        return;
      }
      const ids = new Set((tgt ?? []).map((t: any) => Number(t.product_id)));
      targetItems = pricedItems.filter((x) => ids.has(Number(x.id)));
      base = targetItems.reduce((sum, x) => sum + x.lineTotal, 0);
      if (base <= 0) {
        clearCoupon();
        setCouponMsg("このクーポンの対象商品がカートにありません。");
        return;
      }
    }

    const saleExcluded = targetItems.reduce((sum, x) => sum + (x.lineTotal - couponBaseOf(x)), 0);
    if (saleExcluded > 0) {
      base = Math.max(0, base - saleExcluded);
      if (base <= 0) {
        clearCoupon();
        setCouponMsg("セール中の商品には、このクーポンは使えません。");
        return;
      }
    }

    if (data.min_subtotal != null && subtotal < data.min_subtotal) {
      clearCoupon();
      setCouponMsg(`小計が${formatPrice(data.min_subtotal)}円以上で使えます。`);
      return;
    }

    let discount = 0;
    const v = Number(data.discount_value ?? 0);
    if ((data.discount_type ?? "yen") === "percent") discount = Math.floor((base * v) / 100);
    else discount = v;

    if (data.max_discount_yen != null) discount = Math.min(discount, Number(data.max_discount_yen));
    discount = Math.min(discount, base);

    if (discount <= 0) {
      clearCoupon();
      setCouponMsg("このクーポンは使えません。");
      return;
    }

    setDiscountYen(discount);
    setAppliedCoupon(data.code);
    setCouponMsg(
      `クーポン適用：-${formatPrice(discount)}円` +
        (String((data as any).target_scope ?? "all") === "products" ? "（対象商品のみ）" : "") +
        (saleExcluded > 0 ? "（セール中の一部商品は対象外）" : "")
    );

    setTimeout(() => setPointsClamped(pointsToUse), 0);
  };

  // ✅ 「適用」ボタン・Enter キー用（確認中は二重に押せないようにする）
  const handleApplyCoupon = async (ev?: { preventDefault: () => void }) => {
    ev?.preventDefault();
    if (couponBusy) return;
    setCouponBusy(true);
    try {
      await applyCoupon();
    } finally {
      setCouponBusy(false);
    }
  };

  const clearCoupon = () => {
    setCouponCode("");
    setDiscountYen(0);
    setAppliedCoupon(null);
    setCouponMsg("");
  };

  // ✅ 在庫再チェック
  const recheckStockBeforeConfirm = async () => {
    const ids = Array.from(
      new Set(items.map((it: any) => Number(it?.product?.id)).filter((v) => Number.isFinite(v)))
    ) as number[];

    if (ids.length === 0) return { ok: false as const, ngNames: ["（商品不明）"] };

    const { data, error } = await supabase
      .from("products")
      .select("id,name,stock,is_visible,max_per_order")
      .in("id", ids);

    if (error) {
      console.error("stock recheck error:", error);
      throw error;
    }

    const map = new Map<
      number,
      { name: string; stock: number; is_visible: boolean; max_per_order: number }
    >();
    (data ?? []).forEach((p: any) => {
      map.set(Number(p.id), {
        name: String(p.name ?? ""),
        stock: Number(p.stock ?? 0),
        is_visible: p.is_visible !== false,
        max_per_order: Math.max(0, Math.floor(Number((p as any).max_per_order ?? 0)) || 0),
      });
    });

    const ngNames: string[] = [];
    for (const it of items as any[]) {
      const pid = Number(it?.product?.id);
      const row = map.get(pid);

      const name = String(it?.product?.name ?? row?.name ?? "（商品名不明）");
      const qty = Number(it?.quantity ?? 0);

      if (!row || row.is_visible === false || (row.stock ?? 0) < qty) ngNames.push(name);
      else if ((row.max_per_order ?? 0) > 0 && qty > (row.max_per_order as number)) {
        ngNames.push(`${name}（1回のお会計で${row.max_per_order}個まで）`);
      }
    }
    return { ok: ngNames.length === 0, ngNames };
  };

  // ✅ 注文者情報の入力チェック（必須：本名・メールアドレス）
  const validateGuestInfo = (v: GuestInfo): GuestErrors => {
    const e: GuestErrors = {};

    if (!v.name.trim()) e.name = "本名（氏名）を入力してください。";
    if (!v.email.trim()) e.email = "メールアドレスを入力してください。";
    else if (!isEmailLike(v.email)) e.email = "メールアドレスの形式が正しくありません。";

    // ✅ 発送商品の注文は配送先も必須
    if (needsShipping) {
      const postal = v.postalCode.trim();
      if (!postal) e.postalCode = "郵便番号を入力してください。";
      else if (!/^\d{3}-?\d{4}$/.test(postal)) e.postalCode = "郵便番号の形式が正しくありません（例: 100-0001）。";

      if (!v.address.trim()) e.address = "住所を入力してください。";

      const ph = v.phone.trim().replace(/[-－\s]/g, "");
      if (!v.phone.trim()) e.phone = "電話番号を入力してください。";
      else if (!/^0\d{9,11}$/.test(ph)) e.phone = "電話番号の形式が正しくありません（例: 090-1234-5678）。";
    }
    return e;
  };

  const setGuestField = (key: keyof GuestInfo) => (e: any) => {
    const v = e.target.value;
    setGuestInfo((prev) => ({ ...prev, [key]: v }));
    setGuestErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  // ✅ 入力欄とラベル・エラー文を結びつける（読み上げで「どの欄の何がだめか」が伝わる）
  const fieldA11y = (key: keyof GuestInfo) => {
    const hasHelp = !!guestErrors[key] || key === "email" || key === "phone";
    return {
      id: `co-${key}`,
      "aria-invalid": guestErrors[key] ? true : undefined,
      "aria-describedby": hasHelp ? `co-${key}-help` : undefined,
      "aria-required": true,
    } as const;
  };

  const scrollToGuestError = () => {
    window.setTimeout(() => {
      const first = document.querySelector(".co-field.is-error") || document.querySelector(".co-field");
      first?.scrollIntoView({ behavior: "smooth", block: "center" });
      // 最初の誤りの入力欄にカーソルを移す（すぐ打ち直せるように）
      const input = first?.querySelector("input") as HTMLInputElement | null;
      input?.focus({ preventScroll: true });
    }, 50);
  };

  // ✅ ゲストの入力は端末に保存（次回購入で再入力不要に）
  useEffect(() => {
    if (authUser?.id) return;
    try {
      localStorage.setItem(GUEST_INFO_KEY, JSON.stringify(guestInfo));
    } catch {}
  }, [guestInfo, authUser?.id]);

  // ✅ 決済処理本体（ID入力がOFFのときもここへ）
  const startPaymentFlow = async () => {
    let redirecting = false;

    try {
      setIsProcessing(true);

      const {
        data: { user: authData },
      } = await supabase.auth.getUser();
      const user = authData ?? null;

      // ✅ 注文者情報の必須チェック（未入力なら警告→編集画面へ）
      const gErr = validateGuestInfo(guestInfo);
      setGuestErrors(gErr);
      if (Object.keys(gErr).length > 0) {
        await appDialog.alert({
          title: "入力が必要です",
          message:
            needsShipping
              ? "注文者情報と配送先を入力してください。\n氏名・メール・郵便番号・住所・電話番号を「修正」ボタンから入力してください。"
              : "注文者情報を入力してください。\n氏名・メールアドレスを「修正」ボタンから入力してください。",
        });
        setInfoMode("edit");
        scrollToGuestError();
        return;
      }

      // ✅ 購入者名・メールはフォームの値を優先（ログイン中は自動入力済み）
      const buyerName = guestInfo.name.trim() || "(名前未設定)";
      const buyerEmail = guestInfo.email.trim() || (user?.email ?? "");

      const itemsForStorage: StoredItem[] = pricedItems.map((x) => ({
        productId: x.item.product.id,
        name: x.item.product.name,
        price: x.normal,
        quantity: x.qty,
        stock: Number(x.item.product.stock ?? 0),
        isShipping: !!x?.item?.product?.is_shipping,
        saleQty: x.saleQty,
        salePrice: x.salePrice,
        normalQty: x.normalQty,
        saleMode: x.sale ? x.sale.sale_mode : null,
      }));

      const pointsUsed = Number(pointsDiscountYen || 0);

      // ========= 0円購入（クーポン/ポイントで0円） =========
      if (payableTotal === 0) {
        const token0yen =
          (globalThis.crypto as any)?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;

        // 0円購入は、ゲスト／会員を問わずサーバー側（service role）で完結させる。
        // 価格・セール・クーポン・ポイント残高を Edge Function が再計算するため、
        // 画面の金額を書き換えても不正な注文は作れない。
        const { data: zeroResult, error: zeroErr } = await supabase.functions.invoke(
          "guest-checkout",
          {
            body: {
              token: token0yen,
              coupon: appliedCoupon,
              fulfillmentType,
              buyer: {
                name: guestInfo.name.trim(),
                email: guestInfo.email.trim(),
                phone: guestInfo.phone.trim(),
                postalCode: guestInfo.postalCode.trim(),
                address: guestInfo.address.trim(),
                building: guestInfo.building.trim(),
              },
              items: itemsForStorage.map((it) => ({
                productId: it.productId,
                name: it.name,
                quantity: it.quantity,
              })),
            },
          }
        );

        if (zeroErr || !zeroResult?.ok) {
          console.error("zero-yen checkout error:", zeroErr, zeroResult);
          const code = String(zeroResult?.error || "");
          const message =
            code === "insufficient points"
              ? "ポイント残高が足りません。内容をご確認ください。"
              : code === "stock insufficient" || code === "max per order exceeded"
                ? "在庫または購入上限をご確認ください。"
                : code === "coupon not allowed for sale items"
                  ? "セール中の商品には、このクーポンは使えません。"
                  : code.includes("coupon")
                  ? "クーポンの利用条件をご確認ください。"
                  : String(zeroResult?.error || zeroErr?.message || "注文の作成に失敗しました");
          await appDialog.alert({ title: "エラー", message });
          return;
        }

        const zeroOrderId = String(zeroResult.orderId || "");

        // ✅ 購入者本人へ購入完了メールを送る（注文には name / email を保存済み）
        if (buyerEmail) {
          await fetch("/api/send-buyer-order-email", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ orderId: zeroOrderId, token: token0yen }),
          }).catch((err) => console.error("send-buyer-order-email failed:", err));
        }

        // ✅ 発送商品 → 管理者へ購入者情報メール（お問い合わせテンプレを再利用）
        if (needsShipping) {
          await fetch("/api/send-admin-shipping-email", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ orderId: zeroOrderId, token: token0yen }),
          }).catch((err) => console.error("send-admin-shipping-email failed:", err));
        }

        if (!buyNow && typeof (cart as any).clearCart === "function") (cart as any).clearCart();
        navigate(
          `/purchase-complete/${zeroOrderId}?orderId=${encodeURIComponent(
            zeroOrderId
          )}&token=${encodeURIComponent(token0yen)}&paid=1`,
          { replace: true }
        );
        return;
      }

      // ========= PayPay購入 =========
      if (method !== "paypay") {
        await appDialog.alert({
          title: "支払い方法",
          message: "支払い方法を選択してください",
        });
        return;
      }

      // ✅ orderId を先に作って、OCIとフロントで同じIDを使う
      const orderIdForPayPay =
        (globalThis.crypto as any)?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;

      // 会員判定・ポイント残高はサーバー側でトークンから確定させる
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token ?? "";

      const res = await fetch("/api/create-paypay-order", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({
          orderId: orderIdForPayPay,
          total: payableTotal,
          subtotal,
          discountYen,
          coupon: appliedCoupon,
          pointsUsed,
          buyerEmail: buyerEmail || null,
          buyerName,
          phone: guestInfo.phone.trim() || null,
          postalCode: guestInfo.postalCode.trim() || null,
          address: guestInfo.address.trim() || null,
          building: guestInfo.building.trim() || null,
          fulfillmentType,
          items: itemsForStorage.map((it) => ({
            productId: Number(it.productId),
            name: it.name,
            price: it.price,
            quantity: it.quantity,
            isShipping: !!it?.isShipping,
          })),
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        console.error("create-paypay-order failed:", res.status, errText);
        let serverMsg = "";
        try {
          serverMsg = String(JSON.parse(errText)?.message || "");
        } catch {}
        throw new Error(serverMsg || "PayPay注文作成に失敗しました");
      }

      const data = await res.json();

      // ✅ PayPayへ飛ぶURLはここ（redirectUrlじゃない）
      const paypayUrl: string | null = data?.paypay?.url ?? data?.redirectUrl ?? null;

      if (!paypayUrl) {
        console.error("create-paypay-order response:", data);
        throw new Error("PayPay URL が取得できませんでした");
      }

      redirecting = true;
      // ✅ 支払わずに戻ってきた場合に「支払い再開・取り消し」ができるよう保存
      savePending({
        orderId: String(data?.orderId || ""),
        token: String(data?.token || ""),
        merchantPaymentId: String(data?.merchantPaymentId || ""),
        paypayUrl,
        codeId: data?.codeId ? String(data.codeId) : undefined,
        expiryDate: Number(data?.expiryDate || 0) || null,
        total: payableTotal,
        createdAt: Date.now(),
      });
      // ✅ カートから買った場合は、支払い完了画面でカートを空にする
      if (!buyNow) markCartCheckout(String(data?.orderId || ""));
      window.location.href = paypayUrl;
    } catch (e) {
      console.error(e);
      await appDialog.alert({
        title: "決済エラー",
        message:
          e instanceof Error && e.message && e.message !== "PayPay注文作成に失敗しました"
            ? e.message
            : "決済の開始に失敗しました。時間をおいてお試しください。",
      });
    } finally {
      if (!redirecting) setIsProcessing(false);
    }
  };

  const handleClickConfirmButton = async () => {
    if (isProcessing || isCheckingStock) return;

    if (!buyNow && cart.cart.length === 0) {
      await appDialog.alert({
        title: "カート",
        message: "カートが空です",
      });
      return;
    }
    if (!method) {
      await appDialog.alert({
        title: "支払い方法",
        message: "支払い方法を選択してください",
      });
      return;
    }

    // ✅ 発送商品とその場受け取り商品の混在は不可（保険）
    if (hasMixedFulfillment) {
      await appDialog.alert({
        title: "購入できません",
        message:
          "発送商品とその場受け取り商品は同時に購入できません。\nカートを空にして、どちらかにまとめてください。",
      });
      return;
    }

    // ✅ 注文者情報チェック（未入力なら警告→編集画面へ）
    const vErr = validateGuestInfo(guestInfo);
    setGuestErrors(vErr);
    if (Object.keys(vErr).length > 0) {
      await appDialog.alert({
        title: "入力が必要です",
        message:
          needsShipping
            ? "注文者情報と配送先を入力してください。\n氏名・メール・郵便番号・住所・電話番号を「修正」ボタンから入力してください。"
            : "注文者情報を入力してください。\n氏名・メールアドレスを「修正」ボタンから入力してください。",
      });
      setInfoMode("edit");
      scrollToGuestError();
      return;
    }

    setIsCheckingStock(true);
    try {
      const result = await recheckStockBeforeConfirm();
      if (!result.ok) {
        await appDialog.alert({
          title: "在庫が確保できません",
          message:
            `商品の確保ができません。\n在庫不足または非表示：\n` +
            `・${result.ngNames.join("\n・")}\n\n` +
            `カートをリセットしてホームに戻ります。`,
        });

        if (!buyNow && typeof (cart as any).clearCart === "function") (cart as any).clearCart();
        navigate("/", { replace: true });
        return;
      }

      // ✅ 設定ロード中は安全側で止める
      if (storeAuthLoading) {
        await appDialog.alert({
          title: "読み込み中",
          message: "設定を読み込み中です。少し待ってからもう一度お試しください。",
        });
        return;
      }

      // ✅ ONならモーダル、OFFならそのまま決済へ
      if (storeAuthRequired) setShowStoreAuth(true);
      else await startPaymentFlow();
    } catch (e) {
      console.error(e);
      await appDialog.alert({
        title: "在庫確認エラー",
        message: "在庫確認に失敗しました。時間をおいてお試しください。",
      });
    } finally {
      setIsCheckingStock(false);
    }
  };

  const handleStoreAuthCancel = () => {
    if (storeBusy) return;
    setShowStoreAuth(false);
    setStoreCode("");
    setStoreError("");
  };

  // ✅ モーダル表示中は Esc で閉じられるようにする
  useEffect(() => {
    if (!showStoreAuth) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleStoreAuthCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showStoreAuth, storeBusy]);

  const handleStoreAuthConfirm = async (ev?: { preventDefault: () => void }) => {
    ev?.preventDefault();
    if (storeBusy) return;
    setStoreError("");
    try {
      const code = storeCode;

      if (!code.trim()) {
        setStoreError("NAGAZON PAY ID を入力してください。");
        return;
      }

      setStoreBusy(true);
      // ✅ Supabase RPCで検証（ハッシュはフロントに出さない）
      const { data: ok, error } = await supabase.rpc("store_auth_verify", { p_code: code });
      setStoreBusy(false);

      if (error) {
        console.error("store_auth_verify error:", error);
        setStoreError("確認できませんでした。通信状態を確かめて、もう一度「次へ進む」を押してください。");
        return;
      }

      if (!ok) {
        setStoreError("NAGAZON PAY ID が違います。店頭に掲示されている ID を確かめて、入力し直してください。");
        return;
      }

      // ✅ 認証OK → モーダル閉じて決済へ
      setShowStoreAuth(false);
      setStoreCode("");
      await startPaymentFlow();
    } catch (e) {
      console.error(e);
      setStoreBusy(false);
      setStoreError("確認できませんでした。時間をおいて、もう一度お試しください。");
    }
  };

  // ✅ 次に何をすればいいかの案内（購入ボタンのそばに出す）
  const guestInfoIncomplete = Object.keys(validateGuestInfo(guestInfo)).length > 0;
  const nextStepText = (() => {
    if (infoMode === "edit") return "注文者情報を入力したら「保存」を押してください。";
    if (guestInfoIncomplete) return "注文者情報が未入力です。「修正」から入力してください。";
    if (!method) return "支払い方法の「PayPay」を選んでください。";
    if (payableTotal === 0) return "「購入を確定する」で注文が完了します（お支払いは0円です）。";
    return "「購入を確定する」を押すと PayPay の画面に移動します。";
  })();
  const confirmLabel = isCheckingStock ? (
    <>
      <span className="btn-spinner" />
      在庫を確認しています…
    </>
  ) : isProcessing ? (
    <>
      <span className="btn-spinner" />
      {payableTotal === 0 ? "注文を確定しています…" : "PayPay に移動しています…"}
    </>
  ) : (
    `購入を確定する（${formatPrice(payableTotal)}円）`
  );

  return (
    <div className="checkout-page-wrap">
      <SiteHeader />

      <main className="checkout-page">
        <div className="checkout-layout">
          <div className="checkout-main">
            {/* 購入商品 */}
            <section className="co-section">
              <h3 className="co-section-title">購入商品</h3>
              <div className={`co-fulfillBanner ${fulfillmentType}`}>
                {fulfillmentType === "shipping"
                  ? "📦 発送でお届けします（下で配送先を入力）"
                  : "🏠 その場受け取りでお渡しします"}
              </div>
              <div className="co-card">
                {pricedItems.map((x) => (
                  <div className="co-item" key={x.item.id}>
                    <img
                      src={findProductImage(x.item.product.id) ?? x.item.product.imageData ?? "/no-image.png"}
                      className="co-item-img"
                      alt={x.item.product.name}
                    />
                    <div className="co-item-info">
                      <div className="co-item-name">
                        {x.item.product.name}
                        {x.item.product.is_shipping ? (
                          <span className="co-item-tag shipping">発送</span>
                        ) : (
                          <span className="co-item-tag pickup">受け取り</span>
                        )}
                        {x.saleQty > 0 && <span className="co-item-tag sale">セール</span>}
                      </div>
                      <div className="co-item-sub">
                        {x.saleQty > 0 && (
                          <>
                            <b>
                              セール {formatPrice(x.salePrice)}円 × {x.saleQty}
                            </b>
                            {x.normalQty > 0 && " ／ "}
                          </>
                        )}
                        {x.normalQty > 0 || x.saleQty === 0 ? (
                          <>
                            {formatPrice(x.normal)}円 × {x.normalQty > 0 ? x.normalQty : x.qty}
                          </>
                        ) : null}
                      </div>
                      {x.saleQty > 0 && x.sale?.coupon_allowed === false && (
                        <div className="co-item-note">セール価格の分はクーポン割引の対象外です</div>
                      )}
                    </div>
                    <div className="co-item-right">
                      <div className="co-item-subtotal">{formatPrice(x.lineTotal)}円</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* ✅ 注文者情報（ゲスト購入対応・ログイン中は自動入力） */}
                        {/* ✅ 注文者情報：アカウント時は自動入力して表示、ゲスト時も確認表示から「修正」で入力（参考サイトと同じUI） */}
            <section className="co-section">
              <h3 className="co-section-title">注文者情報</h3>
              <div className="co-card">
                <div className="guest-info-note">
                  {needsShipping
                    ? "発送商品のため、配送先（郵便番号・住所・電話番号）の入力が必要です。"
                    : authUser?.id
                      ? "アカウント情報を自動入力しました。変更する場合は「修正」ボタンから変更できます。"
                      : "アカウント未登録のまま購入できます。ご連絡のためご入力ください。"}
                </div>

                {/* ----- 確認表示モード（最初からこれを出す） ----- */}
                {infoMode === "view" ? (
                  <div className="buyer-view">
                    <div className="buyer-view-row">
                      <span className="buyer-view-label">氏名</span>
                      <span className="buyer-view-value">
                        {guestInfo.name.trim() || <em className="buyer-view-empty">未入力</em>}
                      </span>
                    </div>
                    <div className="buyer-view-row">
                      <span className="buyer-view-label">メールアドレス</span>
                      <span className="buyer-view-value">
                        {guestInfo.email.trim() || <em className="buyer-view-empty">未入力</em>}
                      </span>
                    </div>
                    {needsShipping ? (
                      <>
                        <div className="buyer-view-row">
                          <span className="buyer-view-label">郵便番号</span>
                          <span className="buyer-view-value">
                            {guestInfo.postalCode.trim() || <em className="buyer-view-empty">未入力</em>}
                          </span>
                        </div>
                        <div className="buyer-view-row">
                          <span className="buyer-view-label">住所</span>
                          <span className="buyer-view-value">
                            {guestInfo.address.trim() || <em className="buyer-view-empty">未入力</em>}
                            {guestInfo.building.trim() ? " " + guestInfo.building.trim() : ""}
                          </span>
                        </div>
                        <div className="buyer-view-row">
                          <span className="buyer-view-label">電話番号</span>
                          <span className="buyer-view-value">
                            {guestInfo.phone.trim() || <em className="buyer-view-empty">未入力</em>}
                          </span>
                        </div>
                      </>
                    ) : null}
                    <button
                      type="button"
                      className="buyer-edit-btn"
                      onClick={() => {
                        setGuestErrors({});
                        setInfoMode("edit");
                      }}
                    >
                      修正
                    </button>
                    {guestErrors.name || guestErrors.email || guestErrors.postalCode || guestErrors.address || guestErrors.phone ? (
                      <div className="co-help is-error" style={{ marginTop: 10 }}>
                        注文者情報が未入力です。「修正」から入力してください。
                      </div>
                    ) : null}
                  </div>
                ) : (
                  /* ----- 編集モード（修正ボタン直後のみ・入力項目は名前とメールの2つ） ----- */
                  <div className="co-fields">
                    <div className={`co-field ${guestErrors.name ? "is-error" : ""}`}>
                      <label htmlFor="co-name">
                        本名（氏名） <span className="contact-req">必須</span>
                      </label>
                      <input
                        type="text"
                        className="co-input"
                        value={guestInfo.name}
                        onChange={setGuestField("name")}
                        {...fieldA11y("name")}
                        placeholder="山田 太郎"
                        autoComplete="name"
                      />
                      {guestErrors.name && <div className="co-help is-error" id="co-name-help">{guestErrors.name}</div>}
                    </div>

                    <div className={`co-field ${guestErrors.email ? "is-error" : ""}`}>
                      <label htmlFor="co-email">
                        メールアドレス <span className="contact-req">必須</span>
                      </label>
                      <input
                        type="email"
                        className="co-input"
                        value={guestInfo.email}
                        onChange={setGuestField("email")}
                        {...fieldA11y("email")}
                        placeholder="example@example.com"
                        autoComplete="email"
                        inputMode="email"
                      />
                      {guestErrors.email ? (
                        <div className="co-help is-error" id="co-email-help">{guestErrors.email}</div>
                      ) : (
                        <div className="co-help" id="co-email-help">購入完了メールをこちらへお送りします。</div>
                      )}
                    </div>

                    {needsShipping ? (
                      <>
                        <div className={`co-field ${guestErrors.postalCode ? "is-error" : ""}`}>
                          <label htmlFor="co-postalCode">
                            郵便番号 <span className="contact-req">必須</span>
                          </label>
                          <input
                            type="text"
                            className="co-input"
                            value={guestInfo.postalCode}
                            onChange={setGuestField("postalCode")}
                        {...fieldA11y("postalCode")}
                            placeholder="例: 100-0001"
                            autoComplete="postal-code"
                            inputMode="numeric"
                          />
                          {guestErrors.postalCode && (
                            <div className="co-help is-error" id="co-postalCode-help">{guestErrors.postalCode}</div>
                          )}
                        </div>

                        <div className={`co-field ${guestErrors.address ? "is-error" : ""}`}>
                          <label htmlFor="co-address">
                            住所 <span className="contact-req">必須</span>
                          </label>
                          <input
                            type="text"
                            className="co-input"
                            value={guestInfo.address}
                            onChange={setGuestField("address")}
                        {...fieldA11y("address")}
                            placeholder="例: 東京都千代田区丸の内1-1-1"
                            autoComplete="street-address"
                          />
                          {guestErrors.address && (
                            <div className="co-help is-error" id="co-address-help">{guestErrors.address}</div>
                          )}
                        </div>

                        <div className="co-field">
                          <label htmlFor="co-building">建物名・部屋番号（任意）</label>
                          <input
                            type="text"
                            className="co-input"
                            value={guestInfo.building}
                            onChange={setGuestField("building")}
                            id="co-building"
                            placeholder="例: サンプルビル 3F"
                            autoComplete="street-address"
                          />
                        </div>

                        <div className={`co-field ${guestErrors.phone ? "is-error" : ""}`}>
                          <label htmlFor="co-phone">
                            電話番号 <span className="contact-req">必須</span>
                          </label>
                          <input
                            type="tel"
                            className="co-input"
                            value={guestInfo.phone}
                            onChange={setGuestField("phone")}
                        {...fieldA11y("phone")}
                            placeholder="例: 090-1234-5678"
                            autoComplete="tel"
                            inputMode="tel"
                          />
                          {guestErrors.phone ? (
                            <div className="co-help is-error" id="co-phone-help">{guestErrors.phone}</div>
                          ) : (
                            <div className="co-help" id="co-phone-help">配送の連絡に使用します。</div>
                          )}
                        </div>
                      </>
                    ) : null}

                    <div className="buyer-edit-actions">
                      <button
                        type="button"
                        className="buyer-save-btn"
                        onClick={() => {
                          const e = validateGuestInfo(guestInfo);
                          setGuestErrors(e);
                          if (Object.keys(e).length > 0) {
                            appDialog.alert({
                              title: "入力エラー",
                              message: needsShipping
                                ? "氏名・メール・郵便番号・住所・電話番号を正しく入力してください。"
                                : "氏名・メールアドレスを正しく入力してください。",
                            });
                            return;
                          }
                          setInfoMode("view"); // 保存して確認表示に戻す
                        }}
                      >
                        保存
                      </button>
                      <button
                        type="button"
                        className="buyer-cancel-btn"
                        onClick={() => {
                          setInfoMode("view");
                        }}
                      >
                        戻る
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* クーポン */}
            <section className="co-section">
              <h3 className="co-section-title" id="co-coupon-title">クーポンコード</h3>
              <div className="co-card">
                <p className="co-optional-note">お持ちの方のみ入力してください（なくても購入できます）。</p>
                <form className="coupon-row" onSubmit={handleApplyCoupon} noValidate>
                  <label htmlFor="co-coupon" className="co-sr-only">
                    クーポンコード
                  </label>
                  <input
                    id="co-coupon"
                    className="coupon-input"
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value)}
                    placeholder="例: NAGAZON10"
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    enterKeyHint="done"
                    aria-describedby="co-coupon-msg"
                    aria-invalid={couponMsg && !appliedCoupon ? true : undefined}
                  />
                  <button className="coupon-apply" type="submit" disabled={couponBusy}>
                    {couponBusy ? <><span className="btn-spinner" />確認中</> : "適用"}
                  </button>
                </form>

                <div id="co-coupon-msg" aria-live="polite">
                  {(couponMsg || appliedCoupon) && (
                    <div className={`coupon-msg ${appliedCoupon ? "ok" : "ng"}`}>
                      <span>
                        {appliedCoupon ? "✓ " : "⚠ "}
                        {couponMsg}
                      </span>
                      {appliedCoupon && (
                        <button className="coupon-clear" type="button" onClick={clearCoupon}>
                          解除
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* ✅ ポイント */}
            <section className="co-section">
              <h3 className="co-section-title">ポイント</h3>
              <div className="co-card">
                {!authUser?.id && (
                  <div className="co-points-guest">
                    ゲスト購入ではポイントは使えません。ポイントを使うには、先にアカウントでログインしてください。
                  </div>
                )}
                <div className="co-points-meta">
                  <span>利用可能：{Number(wallet?.available ?? 0).toLocaleString("ja-JP")} pt</span>
                  <span>今回使える上限：{Number(pointsMax ?? 0).toLocaleString("ja-JP")} pt</span>
                </div>

                <label htmlFor="co-points" className="co-points-label">
                  使うポイント
                </label>
                <div className="co-points-row">
                  <input
                    id="co-points"
                    className="coupon-input"
                    disabled={!authUser?.id}
                    inputMode="numeric"
                    value={String(pointsToUse)}
                    onChange={(e) => {
                      const v = Number(e.target.value.replace(/[^\d]/g, "") || 0);
                      setPointsClamped(v);
                    }}
                    onFocus={(e) => e.currentTarget.select()}
                    placeholder="0"
                    aria-describedby="co-points-help"
                  />
                  <button
                    className="coupon-apply"
                    type="button"
                    onClick={() => setPointsClamped(pointsMax)}
                    disabled={!authUser?.id || pointsMax <= 0}
                  >
                    全部使う
                  </button>
                </div>

                <div aria-live="polite">
                  {(pointsMsg || pointsDiscountYen > 0) && (
                    <div className="coupon-msg ok co-points-msg">
                      <span>✓ {pointsMsg || `ポイント適用：-${formatPrice(pointsDiscountYen)}円`}</span>
                      <button
                        className="coupon-clear"
                        type="button"
                        onClick={() => {
                          setPointsToUse(0);
                          setPointsMsg("");
                        }}
                      >
                        使わない
                      </button>
                    </div>
                  )}
                </div>

                <div className="co-points-help" id="co-points-help">
                  1pt＝1円として使えます。0 のままならポイントは使いません（クーポン適用後の金額まで）。
                </div>
              </div>
            </section>

            {/* 支払い方法（モバイル） */}
            <section className="co-section only-mobile">
              <h3 className="co-section-title">支払い方法</h3>
              <div className="co-card" role="radiogroup" aria-label="支払い方法">
                <button
                  type="button"
                  role="radio"
                  aria-checked={method === "paypay"}
                  className={`pay-card ${method === "paypay" ? "selected" : ""}`}
                  onClick={() => setMethod("paypay")}
                >
                  <div className="pay-left">
                    <div className="pay-title">PayPay</div>
                    <div className="pay-desc">{method === "paypay" ? "選択中：PayPay アプリでお支払い" : "タップして選択"}</div>
                  </div>
                  <div className="pay-check-area">
                    <div className="pay-check" aria-hidden="true">{method === "paypay" ? "✓" : ""}</div>
                  </div>
                </button>
              </div>
            </section>

            {/* 明細（モバイル） */}
            <section className="co-section only-mobile">
              <h3 className="co-section-title">お支払い明細</h3>
              <div className="co-card">
                <div className="sum-row">
                  <span>小計</span>
                  <span>{formatPrice(subtotal)}円</span>
                </div>
                <div className="sum-row">
                  <span>クーポン</span>
                  <span className={discountYen > 0 ? "sum-discount" : ""}>-{formatPrice(discountYen)}円</span>
                </div>
                <div className="sum-row">
                  <span>ポイント</span>
                  <span className={pointsDiscountYen > 0 ? "sum-discount" : ""}>
                    -{formatPrice(pointsDiscountYen)}円
                  </span>
                </div>
                <div className="sum-sep" />
                <div className="sum-row sum-total">
                  <span>合計</span>
                  <span>{formatPrice(payableTotal)}円</span>
                </div>
              </div>
            </section>
          </div>

          {/* 右側（PC） */}
          <aside className="checkout-side">
            <section className="co-section only-desktop">
              <h3 className="co-section-title">支払い方法</h3>
              <div className="co-card" role="radiogroup" aria-label="支払い方法">
                <button
                  type="button"
                  role="radio"
                  aria-checked={method === "paypay"}
                  className={`pay-card pay-mini ${method === "paypay" ? "selected" : ""}`}
                  onClick={() => setMethod("paypay")}
                >
                  <div className="pay-left">
                    <div className="pay-title">PayPay</div>
                    <div className="pay-desc">{method === "paypay" ? "選択中：PayPay アプリでお支払い" : "タップして選択"}</div>
                  </div>
                  <div className="pay-check-area">
                    <div className="pay-check" aria-hidden="true">{method === "paypay" ? "✓" : ""}</div>
                  </div>
                </button>
              </div>
            </section>

            <section className="co-section only-desktop">
              <h3 className="co-section-title">お支払い明細</h3>
              <div className="co-card">
                <div className="sum-row">
                  <span>小計</span>
                  <span>{formatPrice(subtotal)}円</span>
                </div>
                <div className="sum-row">
                  <span>クーポン</span>
                  <span className={discountYen > 0 ? "sum-discount" : ""}>-{formatPrice(discountYen)}円</span>
                </div>
                <div className="sum-row">
                  <span>ポイント</span>
                  <span className={pointsDiscountYen > 0 ? "sum-discount" : ""}>
                    -{formatPrice(pointsDiscountYen)}円
                  </span>
                </div>
                <div className="sum-sep" />
                <div className="sum-row sum-total">
                  <span>合計</span>
                  <span>{formatPrice(payableTotal)}円</span>
                </div>

                <p className="co-next-step" aria-live="polite">{nextStepText}</p>
                <button
                  type="button"
                  className="side-pay-btn"
                  onClick={handleClickConfirmButton}
                  disabled={isProcessing || isCheckingStock}
                  aria-busy={isProcessing || isCheckingStock}
                >
                  {confirmLabel}
                </button>
              </div>
            </section>
          </aside>
        </div>
      </main>

      <div className="checkout-bottom-fixed only-mobile">
        <p className="co-next-step co-next-step--bar" aria-live="polite">{nextStepText}</p>
        <button
          type="button"
          className="checkout-btn checkout-btn-full"
          onClick={handleClickConfirmButton}
          disabled={isProcessing || isCheckingStock}
          aria-busy={isProcessing || isCheckingStock}
        >
          {confirmLabel}
        </button>
      </div>

      <SiteFooter />

      {showStoreAuth && (
        <div
          className="pay-modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleStoreAuthCancel();
          }}
        >
          <div className="pay-modal" role="dialog" aria-modal="true" aria-labelledby="store-auth-title" aria-describedby="store-auth-desc">
            <h3 id="store-auth-title">NAGAZON PAY ID</h3>
            <p id="store-auth-desc" className="pay-modal-desc">
              お店で案内している NAGAZON PAY ID を入力して「次へ進む」を押してください。
            </p>
            <form onSubmit={handleStoreAuthConfirm} noValidate>
              <label htmlFor="store-auth-code" className="co-sr-only">
                NAGAZON PAY ID
              </label>
              <input
                id="store-auth-code"
                type="password"
                value={storeCode}
                onChange={(e) => {
                  setStoreCode(e.target.value);
                  if (storeError) setStoreError("");
                }}
                placeholder="ID を入力"
                className={`store-auth-input ${storeError ? "is-error" : ""}`}
                autoFocus
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="go"
                disabled={storeBusy}
                aria-invalid={storeError ? true : undefined}
                aria-describedby={storeError ? "store-auth-error" : undefined}
              />
              {storeError && (
                <p className="store-auth-error" id="store-auth-error" role="alert">
                  ⚠ {storeError}
                </p>
              )}
              <div className="modal-buttons">
                <button className="modal-main-btn" type="submit" disabled={storeBusy}>
                  {storeBusy ? <><span className="btn-spinner" />確認しています…</> : "次へ進む"}
                </button>
                <button className="modal-sub-btn" type="button" onClick={handleStoreAuthCancel} disabled={storeBusy}>
                  戻る
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default Checkout;
