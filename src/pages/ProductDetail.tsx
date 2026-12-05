// src/pages/ProductDetail.tsx
import { useState, useEffect, useMemo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import "./ProductDetail.css";

import { useCart } from "../context/CartContext";
import { useIsMember } from "../lib/useIsMember";
import { memberPriceOf, effectivePrice } from "../lib/pricing";
import { supabase } from "../lib/supabase";
import { findProductImage } from "../data/products";
import { ensureProductImageUrls } from "../lib/productImages";
import type { Product } from "../types/Product";
import { fetchSaleLots, maxPerOrderOf, purchaseLimitOf, type SaleLot } from "../lib/lots";

import SiteFooter from "../components/SiteFooter";
import SiteHeader from "../components/SiteHeader";

// ✅ 追加：アプリ内ダイアログ
import { appDialog } from "../lib/appDialog";
import Loading from "../components/Loading";
import SaleCountdown from "../components/SaleCountdown";
import FavoriteButton from "../components/FavoriteButton";
import { splitProductName, variantLikePattern } from "../lib/productGroup";

const formatYen = (value: number) => (Number(value) || 0).toLocaleString("ja-JP");
const NEW_PERIOD_MS = 24 * 60 * 60 * 1000;

type DetailProduct = Product & {
  created_at?: string | null;
  is_visible?: boolean | null;
};

// 同じ種類の商品（味・種類ちがい）
type VariantOption = {
  id: number;
  label: string;
  price: number;
  stock: number;
  image: string | null;
};

function ProductDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const cart = useCart();

  const [product, setProduct] = useState<DetailProduct | null>(null);
  const [loading, setLoading] = useState(true);

  const [quantity, setQuantity] = useState(1);
  const isMember = useIsMember();
  // ✅ 商品説明（管理画面で入力した文章）
  const [description, setDescription] = useState<string>("");
  const [descImages, setDescImages] = useState<string[]>([]);
  // ✅ セール中ロット（同じ商品の一部だけセール価格で売る）
  const [saleLot, setSaleLot] = useState<SaleLot | null>(null);
  // ✅ 同じ種類の商品（「シリーズ名／味」でまとめた味・種類の一覧）
  const [variants, setVariants] = useState<VariantOption[]>([]);

  useEffect(() => {
    const loadProduct = async () => {
      setLoading(true);

      if (!id) {
        setProduct(null);
        setLoading(false);
        return;
      }

      const productId = Number(id);

      const { data, error } = await supabase
        .from("products")
        .select("id,stock,name,price,created_at,is_visible,original_price,member_price,earn_points,is_shipping,shipping_lead_min,shipping_lead_max,shipping_lead_unit,max_per_order,expiry_alert_days,sale_price,sale_qty,sale_remaining,sale_mode,sale_starts_at,sale_ends_at,sale_active")
        .eq("id", productId)
        .maybeSingle();

      if (error || !data) {
        console.error("商品取得エラー:", error);
        setProduct(null);
        setLoading(false);
        return;
      }

      await ensureProductImageUrls();
      const img = findProductImage(productId) ?? null;

      setProduct({
        id: data.id,
        name: data.name,
        price: data.price,
        original_price: (data as any).original_price ?? (data as any).originalPrice ?? null,
        member_price: (data as any).member_price ?? null,
        earn_points: Number((data as any).earn_points ?? 0),
        is_shipping: !!(data as any).is_shipping,
        shipping_lead_min:
          (data as any).shipping_lead_min != null ? Number((data as any).shipping_lead_min) : null,
        shipping_lead_max:
          (data as any).shipping_lead_max != null ? Number((data as any).shipping_lead_max) : null,
        shipping_lead_unit:
          (data as any).shipping_lead_unit === "days" ? "days" : "business_days",
        stock: Number((data as any).stock ?? 0),
        max_per_order:
          (data as any).max_per_order != null ? Number((data as any).max_per_order) : null,
        imageData: img,
        created_at: (data as any).created_at ?? null,
        is_visible: (data as any).is_visible ?? true,
      });


      // ✅ 商品説明は別に読む（列がまだ無い環境でも商品ページは表示できるように）
      try {
        const { data: d, error: dErr } = await supabase
          .from("products")
          .select("description")
          .eq("id", productId)
          .maybeSingle();
        setDescription(dErr ? "" : String((d as { description?: string | null } | null)?.description ?? "").trim());
      } catch {
        setDescription("");
      }
      // ✅ 説明の写真（列がまだ無い環境では出さない）
      try {
        const { data: di, error: diErr } = await supabase
          .from("products")
          .select("description_images")
          .eq("id", productId)
          .maybeSingle();
        const list = (di as { description_images?: string[] | null } | null)?.description_images;
        setDescImages(!diErr && Array.isArray(list) ? list.filter(Boolean) : []);
      } catch {
        setDescImages([]);
      }

      // ✅ 同じ種類（味・種類ちがい）の商品を取得
      try {
        const parts = splitProductName(data.name);
        if (parts.variant) {
          const { data: sibs } = await supabase
            .from("products")
            .select("id,name,price,stock,is_visible,created_at")
            .like("name", variantLikePattern(parts.group))
            .order("created_at", { ascending: true })
            .order("id", { ascending: true });

          const opts: VariantOption[] = (sibs ?? [])
            .filter((v: any) => v.is_visible !== false || Number(v.id) === productId)
            .map((v: any) => {
              const vp = splitProductName(v.name);
              return { v, vp };
            })
            .filter(({ vp }) => vp.variant && vp.group === parts.group)
            .map(({ v, vp }) => ({
              id: Number(v.id),
              label: String(vp.variant),
              price: Number(v.price ?? 0),
              stock: Number(v.stock ?? 0),
              image: findProductImage(Number(v.id)) ?? null,
            }));

          setVariants(opts.length > 1 ? opts : []);
        } else {
          setVariants([]);
        }
      } catch (eVar) {
        console.error("variant load failed:", eVar);
        setVariants([]);
      }

      try {
        const saleMap = await fetchSaleLots();
        setSaleLot(saleMap.get(productId) ?? null);
      } catch (eSale) {
        console.error("sale lot load failed:", eSale);
        setSaleLot(null);
      }
      setQuantity(1);
      setLoading(false);
    };

    loadProduct();
  }, [id]);

  const createdAtMs = useMemo(() => {
    const s = product?.created_at ?? null;
    if (!s) return 0;
    const t = new Date(s).getTime();
    return Number.isFinite(t) ? t : 0;
  }, [product?.created_at]);

  const isNewRaw = useMemo(() => {
    if (!createdAtMs) return false;
    return Date.now() - createdAtMs <= NEW_PERIOD_MS;
  }, [createdAtMs]);

  const stockNum = Number(product?.stock ?? 0) || 0;
  const isSoldOut = stockNum <= 0;

  // ✅ 1回の会計で買える上限（在庫と購入上限の小さい方）
  const maxPerOrder = maxPerOrderOf(product);
  const purchaseLimit = purchaseLimitOf(product);

  const isHidden = product?.is_visible === false;

  const canPurchase = !isHidden && !isSoldOut;

  const isNew = isNewRaw && canPurchase;

  const basePriceNum = effectivePrice(product, isMember);
  // ✅ セールロットの残数内なら、そのロットのセール価格を使う
  // セールの適用上限（合計◯個まで／1会計◯個まで）
  const saleLimit = saleLot
    ? saleLot.sale_mode === "per_order"
      ? Math.max(0, saleLot.sale_qty)
      : Math.max(0, saleLot.remaining)
    : 0;
  const saleAppliesQty = Math.min(Math.max(0, quantity), saleLimit);
  const lotSalePrice = saleLot && saleAppliesQty > 0 ? saleLot.sale_price : null;
  // ✅ セール適用分と通常価格分を分けて計算（超過分は通常価格）
  const saleUnitPrice = lotSalePrice != null ? Math.max(0, Math.floor(lotSalePrice)) : 0;
  const baseUnitPrice = Math.max(0, Math.floor(basePriceNum || 0));
  const normalAppliesQty = Math.max(0, Math.max(0, quantity) - saleAppliesQty);
  const priceNum = lotSalePrice != null ? lotSalePrice : basePriceNum;
  const memberPriceNum = isMember ? memberPriceOf(product) : null;
  const earnPoints = Math.max(0, Math.floor(Number((product as any)?.earn_points ?? 0)));
  // ✅ セール表示は「セール設定」だけで決める（商品の通常価格欄は廃止）
  const saleComparePrice = baseUnitPrice;
  const saleOffYen = Math.max(0, saleComparePrice - saleUnitPrice);
  const saleOffRate =
    saleComparePrice > 0 && saleOffYen > 0
      ? Math.round((saleOffYen / saleComparePrice) * 100)
      : 0;
  const subtotal =
    saleAppliesQty * saleUnitPrice + normalAppliesQty * baseUnitPrice;

  // ✅ 発送目安テキスト（商品詳細に表示）
  const shipLeadText = useMemo(() => {
    if (!product?.is_shipping) return null;
    const min = Number(product?.shipping_lead_min ?? 0);
    const max = Number(product?.shipping_lead_max ?? 0);
    const unit = product?.shipping_lead_unit === "days" ? "日" : "営業日";
    if (min <= 0 && max <= 0) return null;
    if (min > 0 && max >= min && max !== min) return `ご注文から${min}〜${max}${unit}以内に発送`;
    const n = max > 0 ? max : min;
    return `ご注文から${n}${unit}以内に発送`;
  }, [product]);

  // ✅ まとめ表示の時は「シリーズ名」を見出しに、味・種類は選択欄に出す
  const nameParts = splitProductName(product?.name);
  const hasVariants = variants.length > 1;
  const displayName = hasVariants ? nameParts.group : product?.name ?? "";
  const currentVariantLabel = hasVariants ? nameParts.variant : null;

  const handleSelectVariant = (variantId: number) => {
    if (!product || variantId === product.id) return;
    navigate(`/products/${variantId}`, { replace: true });
  };

  // ✅ 買えない理由を具体的に（ボタンの下にも表示）
  const cannotPurchaseReason = isHidden
    ? "この商品は現在、販売を停止しています。"
    : isSoldOut
      ? "この商品は売り切れです。入荷までお待ちください。"
      : "";

  // ✅ 数量の上限に達した時の案内
  const qtyLimitText =
    canPurchase && quantity >= purchaseLimit
      ? maxPerOrder != null && maxPerOrder <= stockNum
        ? `1回のお会計で${maxPerOrder}個までです。`
        : `在庫は残り${stockNum}個です。`
      : "";

  const titleBadge = useMemo(() => {
    if (!product) return null;
    if (isHidden) return { text: "販売停止中", kind: "blocked" as const };
    if (isSoldOut) return { text: "SOLD OUT", kind: "soldout" as const };
    if (isNew) return { text: "NEW", kind: "new" as const };
    return null;
  }, [product, isHidden, isSoldOut, isNew]);

  const handleChangeQty = (delta: number) => {
    if (!canPurchase) return;
    setQuantity((prev) => {
      const next = prev + delta;
      if (next < 1) return 1;
      if (next > purchaseLimit) return purchaseLimit;
      return next;
    });
  };

  // ✅ alert() → アプリ内ダイアログ
  const showCannotPurchase = async () => {
    await appDialog.alert({
      title: "購入できません",
      message: cannotPurchaseReason || "現在この商品は購入できません。",
    });
  };

  // ✅ 追加後に「次にどうするか」を選べるようにする
  const showAddedToCart = async (name: string, qty: number) => {
    const goCart = await appDialog.confirm({
      title: "カートに追加しました",
      message: `「${name}」を${qty}個カートに追加しました。\nお会計に進む場合は「カートを見る」を押してください。`,
      okText: "カートを見る",
      cancelText: "買い物を続ける",
    });
    if (goCart) navigate("/cart");
  };

  const handleAddToCart = async () => {
    if (!product) return;

    if (isHidden) return showCannotPurchase();
    if (isSoldOut) return showCannotPurchase();

    const existing = cart.cart.find((item) => item.id === product.id);
    const currentQty = existing ? existing.quantity : 0;
    const totalQty = currentQty + quantity;

    if (totalQty > purchaseLimit) {
      const left = Math.max(0, purchaseLimit - currentQty);
      await appDialog.alert({
        title: "これ以上カートに入れられません",
        message:
          `カートにすでに${currentQty}個入っています。` +
          (maxPerOrder != null && maxPerOrder <= stockNum
            ? `この商品は1回のお会計で${maxPerOrder}個までです。`
            : `在庫は残り${stockNum}個です。`) +
          (left > 0
            ? `\nあと${left}個まで追加できます。数量を減らしてお試しください。`
            : "\nカートの数量をご確認ください。"),
      });
      return;
    }

    // ✅ カートには通常価格で入れる（セール割引は購入手続きで数量ぶんだけ適用）
    const result = cart.addToCart(
      { ...product, price: basePriceNum, normalPrice: basePriceNum } as any,
      quantity
    );

    if (result === "mixed") {
      await appDialog.alert({
        title: "カートに追加できません",
        message:
          "発送商品とその場受け取り商品は同時に購入できません。\nまずカートを空にしてから、どちらかにまとめて追加してください。",
      });
      return;
    }

    await showAddedToCart(product.name, quantity);
  };

  const handleBuyNow = async () => {
    if (!product) return;

    if (isHidden) return showCannotPurchase();
    if (isSoldOut) return showCannotPurchase();

    navigate("/checkout", {
      state: {
        buyNow: {
          product: { ...product, price: basePriceNum, normalPrice: basePriceNum } as any,
          quantity,
        },
      },
    });
  };

  if (loading) {
    return (
      <div className="pdetail-wrap">
        <SiteHeader />
        <main className="pdetail-main">
          <Loading />
        </main>
        <SiteFooter />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="pdetail-wrap">
        <SiteHeader />
        <main className="pdetail-main">
          <div className="pdetail-notfound">
            <div className="pdetail-notfound-title">商品が見つかりませんでした。</div>
            <button className="pdetail-back" onClick={() => navigate("/products")} type="button">
              商品一覧へ戻る
            </button>
          </div>
        </main>
        <SiteFooter />
      </div>
    );
  }

  /* ---------------- 購入カードの中身（PC/SPで共有） ---------------- */
  const SummaryCardContent = (
    <>
      <div className="pdetail-titleRow">
        <div className="pdetail-titleMeta">
          {titleBadge && (
            <span className={`pdetail-inlineBadge ${titleBadge.kind}`}>
              {titleBadge.text}
            </span>
          )}
          {product?.is_shipping ? (
            <span className="pdetail-chip shipping">発送商品</span>
          ) : null}
        </div>

        <h1 className="pdetail-name">{displayName}</h1>
      </div>

      {hasVariants && (
        <div className="pdetail-variants">
          <div className="pdetail-variantsHead">
            <span className="pdetail-variantsLabel">味・種類</span>
            <span className="pdetail-variantsCurrent">{currentVariantLabel}</span>
          </div>
          <div className="pdetail-variantList" role="radiogroup" aria-label="味・種類を選ぶ">
            {variants.map((v) => {
              const selected = v.id === product.id;
              const sold = v.stock <= 0;
              return (
                <button
                  key={v.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={[
                    "pdetail-variant",
                    selected ? "is-selected" : "",
                    sold ? "is-soldout" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={() => handleSelectVariant(v.id)}
                >
                  <span className="pdetail-variantThumb">
                    {v.image ? <img src={v.image} alt="" /> : null}
                  </span>
                  <span className="pdetail-variantText">
                    <span className="pdetail-variantName">{v.label}</span>
                    <span className="pdetail-variantSub">
                      {sold ? "売り切れ" : `¥${formatYen(v.price)}`}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {lotSalePrice != null && !isSoldOut && (
        <div className="pdetail-saleHero">
          <div className="psh-top">
            <span className="psh-tag">期間限定セール</span>
            {saleLot?.sale_ends_at ? (
              <SaleCountdown endsAt={saleLot.sale_ends_at} className="psh-time" />
            ) : (
              <span className="psh-time">今だけ価格</span>
            )}
          </div>

          <div className="psh-main">
            <div className="psh-price">¥{formatYen(saleUnitPrice)}</div>
            {saleOffYen > 0 && (
              <div className="psh-off">
                {saleOffRate > 0 ? `${saleOffRate}%OFF` : `¥${formatYen(saleOffYen)} OFF`}
              </div>
            )}
          </div>

          {saleComparePrice > 0 && saleOffYen > 0 && (
            <div className="psh-old">
              通常価格 <s>¥{formatYen(saleComparePrice)}</s>
            </div>
          )}

          <div className="psh-meta">
            {saleLot?.sale_mode === "per_order"
              ? `1会計で${saleLimit}個までセール価格`
              : `限定${saleLot?.sale_qty ?? 0}個・残り${saleLot?.remaining ?? 0}個`}
            {saleAppliesQty > 0 ? ` ／ いまの数量は${saleAppliesQty}個に適用` : ""}
          </div>

          {saleLot?.sale_mode !== "per_order" &&
            (saleLot?.sale_qty ?? 0) > 0 && (
              <div className="psh-bar" aria-hidden="true">
                <span
                  style={{
                    width: `${Math.max(
                      0,
                      Math.min(
                        100,
                        Math.round(
                          ((saleLot?.remaining ?? 0) / Math.max(1, saleLot?.sale_qty ?? 1)) * 100
                        )
                      )
                    )}%`,
                  }}
                />
              </div>
            )}

          {(saleLot?.sale_mode !== "per_order" && (saleLot?.remaining ?? 0) <= 5) && (
            <div className="psh-urgent">残りわずか。なくなり次第終了です。</div>
          )}
        </div>
      )}

      {isMember && memberPriceNum != null ? (
        <div className="pdetail-pricePanel">
          <div className="pdetail-priceMainRow">
            <span className="pdetail-chip member">会員価格</span>
            <div className="pdetail-price is-member">¥{formatYen(priceNum)}</div>
          </div>
          <div className="pdetail-priceCompare">
            ¥{formatYen(Number(product?.price ?? 0))} → 会員 ¥{formatYen(priceNum)}
          </div>
        </div>
      ) : (
        <div className="pdetail-price">¥{formatYen(priceNum)}</div>
      )}

      {earnPoints > 0 ? (
        isMember ? (
          <div className="pdetail-points">
            購入すると <span className="pdetail-points-num">＋{earnPoints.toLocaleString("ja-JP")}pt</span>
          </div>
        ) : (
          <div className="pdetail-points guest">
            <span className="pdetail-points-msg">
              アカウント登録して購入すると <span className="pdetail-points-num">＋{earnPoints.toLocaleString("ja-JP")}pt</span> もらえます
            </span>
            <button className="pdetail-points-link" onClick={() => navigate("/signup")} type="button">
              会員登録はこちら
            </button>
          </div>
        )
      ) : null}

      {(lotSalePrice != null || maxPerOrder != null) && (
        <div className="pdetail-lotInfo">
          {lotSalePrice != null && (
            <div className="pdetail-lotSale">
              いまだけセール価格 {lotSalePrice === 0 ? "¥0（無料）" : `¥${formatYen(lotSalePrice)}`}
              （
              {saleLot?.sale_mode === "per_order"
                ? `1会計${saleLimit}個まで`
                : `セール残り${saleLot?.remaining}個`}
              ／{saleAppliesQty}個に適用）
              <br />
              内訳：セール {saleAppliesQty}個 × ¥{formatYen(saleUnitPrice)}
              {normalAppliesQty > 0 && (
                <>
                  {" "}+ 通常 {normalAppliesQty}個 × ¥{formatYen(baseUnitPrice)}
                </>
              )}
              {" ＝ "}
              <b>¥{formatYen(subtotal)}</b>
            </div>
          )}
          {maxPerOrder != null && (
            <div className="pdetail-lotLimit">1回のお会計で {maxPerOrder} 個まで</div>
          )}
        </div>
      )}

      <div className="pdetail-qtyRow">
        <div className="pdetail-qtyLabel" id="pdetail-qty-label">数量</div>
        <div className="pdetail-qtyControls" role="group" aria-labelledby="pdetail-qty-label">
          <button
            className="pdetail-qtyBtn"
            onClick={() => handleChangeQty(-1)}
            disabled={quantity <= 1 || !canPurchase}
            aria-label="数量を減らす"
            type="button"
          >
            −
          </button>

          <div className="pdetail-qtyValue" aria-live="polite" aria-atomic="true">
            <span className="pdetail-srOnly">数量 </span>
            {quantity}
            <span className="pdetail-srOnly">個</span>
          </div>

          <button
            className="pdetail-qtyBtn"
            onClick={() => handleChangeQty(1)}
            disabled={quantity >= purchaseLimit || !canPurchase}
            aria-label="数量を増やす"
            type="button"
          >
            ＋
          </button>
        </div>
      </div>

      {qtyLimitText && (
        <div className="pdetail-qtyHint" role="status">
          これ以上は選べません。{qtyLimitText}
        </div>
      )}

      <div className="pdetail-subtotalRow">
        <span>合計</span>
        <span className="pdetail-subtotal">¥{formatYen(subtotal)}</span>
      </div>

      {product?.is_shipping ? (
        <div className="pdetail-shipNote pdetail-shipNoteBox">
          <div className="pdetail-shipNoteMain">本商品は「発送」でお届けします。購入時に配送先の入力が必要です。</div>
          {shipLeadText ? <div className="pdetail-shipLead">発送目安：{shipLeadText}</div> : null}
        </div>
      ) : null}
    </>
  );

  return (
    <div className="pdetail-wrap">
      <SiteHeader />

      <main className="pdetail-main">
        <div className="pdetail-layoutTop">
          <section className="pdetail-left">
            <div className={`pdetail-mediaCard ${isSoldOut ? "is-soldout" : ""}`}>
              {/* 画像上の左上バッジ（SALEだけ。SOLDは中央大表示に変えたので不要） */}
              <div className="pdetail-badges">
                {lotSalePrice != null && !isSoldOut ? <span className="pdetail-badge sale">SALE</span> : null}
              </div>

              {product.imageData ? (
                <img src={product.imageData} alt={product.name} className="pdetail-image" />
              ) : (
                <div className="pdetail-noimg">NO IMAGE</div>
              )}

              {isSoldOut ? <div className="pdetail-soldLabel">SOLD OUT</div> : null}

              <FavoriteButton productId={product.id} />
            </div>
          </section>

          <aside className="pdetail-right">
            {/* PC：右カラムに購入カード（ボタン付き） */}
            <div className="pdetail-summaryCard">
              {SummaryCardContent}

              <div className="pdetail-actions">
                <button
                  className="pdetail-btn primary"
                  onClick={handleBuyNow}
                  disabled={!canPurchase}
                  type="button"
                >
                  {canPurchase ? `すぐに購入（${quantity}個）` : "購入できません"}
                </button>
                <button
                  className="pdetail-btn secondary"
                  onClick={handleAddToCart}
                  disabled={!canPurchase}
                  type="button"
                >
                  カートに入れる
                </button>
              </div>

              {!canPurchase && (
                <div className="pdetail-unavailable" role="status">
                  <p>{cannotPurchaseReason || "現在この商品は購入できません。"}</p>
                  <button type="button" className="pdetail-unavailableBtn" onClick={() => navigate("/products")}>
                    ほかの商品を見る
                  </button>
                </div>
              )}
              {canPurchase && (
                <div className="pdetail-note">「すぐに購入」はこの商品だけをお会計します。ほかの商品とまとめる場合は「カートに入れる」を押してください。</div>
              )}
            </div>
          </aside>
        </div>

        <section className="pdetail-descCard">
          <div className="pdetail-descHead">
            <h3 className="pdetail-descTitle">商品説明</h3>
          </div>

          {description ? <p className="pdetail-descText">{description}</p> : null}
          {descImages.map((u, i) => (
            <img
              key={u}
              src={u}
              alt={`${product.name} の説明写真 ${i + 1}枚目`}
              className="pdetail-descImage"
              loading="lazy"
            />
          ))}
          {!description && descImages.length === 0 ? (
            <div className="pdetail-descNone">この商品の説明はありません。</div>
          ) : null}
        </section>
      </main>

      {/* スマホ下固定バー */}
      <div className="pdetail-bottomFixed only-mobile">
        <div className="pdetail-bottomInner">
          <div className="pdetail-bottomTotalRow">
            <div className="pdetail-bottomLabel">合計（{quantity}個）</div>
            <div className="pdetail-bottomValue">¥{formatYen(subtotal)}</div>
          </div>

          <div className="pdetail-bottomBtns">
            <button
              className="pdetail-bottomBtn primary"
              onClick={handleBuyNow}
              disabled={!canPurchase}
              type="button"
              aria-label={canPurchase ? `${quantity}個をすぐに購入` : "購入できません"}
            >
              {canPurchase ? "すぐに購入" : isSoldOut ? "売り切れ" : "購入不可"}
            </button>
            <button
              className="pdetail-bottomBtn secondary"
              onClick={handleAddToCart}
              disabled={!canPurchase}
              type="button"
              aria-label={`${quantity}個をカートに入れる`}
            >
              カートに入れる
            </button>
          </div>
        </div>
      </div>

      <SiteFooter />
    </div>
  );
}

export default ProductDetail;
