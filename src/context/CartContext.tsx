// src/context/CartContext.tsx
// カートの中身をアプリ全体で共有する。
// ✅ 端末（localStorage）に保存し、再読み込み・アプリを閉じて開き直したあとも残す。
//    ・保存先はログイン中のユーザーごとに分ける（共有端末で別の人のカートと混ざらない）
//    ・ログインしていない間に入れた商品は、ログインしたときにその人のカートへ移す
//    ・読み込んだときに最新の在庫・公開状態を確認し、買えない商品は外す
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { Product } from "../types/Product";
import { supabase } from "../lib/supabase";
import { effectivePrice } from "../lib/pricing";
import { useUser } from "./UserContext";
import "./CartNotice.css";

export interface CartItem {
  id: number;        // product.id と同じ number
  product: Product;
  quantity: number;
}

// ✅ 受渡方法: shipping = 発送 / pickup = その場受け取り
export type Fulfillment = "shipping" | "pickup";
export type AddToCartResult = "ok" | "mixed";

export function fulfillmentOf(p: Product | undefined | null): Fulfillment {
  return p && p.is_shipping ? "shipping" : "pickup";
}

interface CartContextValue {
  cart: CartItem[];
  addToCart: (product: Product, qty: number) => AddToCartResult;
  removeFromCart: (id: number) => void;
  updateQuantity: (id: number, qty: number) => void;
  clearCart: () => void;
  getTotalPrice: () => number;
  fulfillment: Fulfillment; // カート全体の受渡方法（空なら pickup）
  cartReady: boolean; // 端末に保存したカートの読み込みが終わったか
}

const CartContext = createContext<CartContextValue | undefined>(undefined);

// ===== 端末への保存 =====
const KEY_PREFIX = "nagazon_cart_v1:";
const GUEST_KEY = `${KEY_PREFIX}guest`;
const keyFor = (userId: string | null) => (userId ? `${KEY_PREFIX}${userId}` : GUEST_KEY);

// PayPay へ移動する前に「カートから購入した注文ID」を残しておき、支払い完了画面でカートを空にする
const CART_ORDER_KEY = "nagazon_cart_order";

export function markCartCheckout(orderId: string) {
  try {
    if (orderId) localStorage.setItem(CART_ORDER_KEY, orderId);
  } catch {
    /* ignore */
  }
}

/** 支払い完了した注文がカートからの購入なら true を返し、印を消す */
export function takeCartCheckout(orderId: string): boolean {
  try {
    const saved = localStorage.getItem(CART_ORDER_KEY);
    if (!saved || !orderId || saved !== orderId) return false;
    localStorage.removeItem(CART_ORDER_KEY);
    return true;
  } catch {
    return false;
  }
}

function readCart(key: string): CartItem[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list
      .filter(
        (i: any) =>
          i &&
          typeof i === "object" &&
          i.product &&
          typeof i.product === "object" &&
          Number.isFinite(Number(i.id)) &&
          Number(i.quantity) > 0
      )
      .map((i: any) => ({
        id: Number(i.id),
        product: { ...i.product, id: Number(i.id) } as Product,
        quantity: Math.floor(Number(i.quantity)),
      }));
  } catch {
    return [];
  }
}

function writeCart(key: string, items: CartItem[]) {
  try {
    if (items.length === 0) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(items));
  } catch {
    /* 容量オーバー・プライベートモード等は保存しない（画面上のカートはそのまま使える） */
  }
}

// ✅ 在庫と「1会計あたりの購入上限」の小さい方
const capOf = (stock: number, maxPerOrder?: number | null) => {
  const s = Math.max(0, Math.floor(Number(stock) || 0));
  const lim = Math.floor(Number(maxPerOrder ?? 0));
  return Number.isFinite(lim) && lim > 0 ? Math.min(s, lim) : s;
};

// ✅ 在庫と「1会計あたりの購入上限」の小さい方でクランプ
const clampQty = (qty: number, stock: number, maxPerOrder?: number | null) =>
  Math.min(Math.max(qty, 1), Math.max(1, capOf(stock, maxPerOrder)));

// ログインしていない間のカートを、ログインした人のカートへまとめる
function mergeGuest(userItems: CartItem[], guestItems: CartItem[]): { items: CartItem[]; skipped: string[] } {
  if (guestItems.length === 0) return { items: userItems, skipped: [] };
  if (userItems.length === 0) return { items: guestItems, skipped: [] };

  const result = [...userItems];
  const skipped: string[] = [];
  const types = new Set(userItems.map((i) => fulfillmentOf(i.product)));
  for (const g of guestItems) {
    const idx = result.findIndex((i) => i.id === g.id);
    if (idx >= 0) {
      const cur = result[idx];
      result[idx] = {
        ...cur,
        quantity: clampQty(
          cur.quantity + g.quantity,
          Number(cur.product.stock) || 0,
          cur.product.max_per_order
        ),
      };
    } else if (types.has(fulfillmentOf(g.product))) {
      result.push(g);
    } else {
      skipped.push(g.product.name);
    }
  }
  return { items: result, skipped };
}

const PRODUCT_COLUMNS =
  "id,name,price,stock,is_visible,original_price,member_price,earn_points,is_shipping,shipping_lead_min,shipping_lead_max,shipping_lead_unit,max_per_order";

type CartState = { key: string | null; items: CartItem[] };

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { userId, ready } = useUser();
  const [state, setState] = useState<CartState>({ key: null, items: [] });
  const cart = state.items;

  // ✅ カートを最新の状態にしたときのお知らせ（短い日本語メッセージ）
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const showNotice = useCallback((text: string) => {
    setNotice(text);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 8000);
  }, []);

  // ✅ 最新の在庫・公開状態・価格を確認して、買えない商品を外す
  const refreshFromServer = useCallback(
    async (key: string, items: CartItem[], isMember: boolean, extraLines: string[] = []) => {
      const lines = [...extraLines];
      if (items.length > 0) {
        const ids = Array.from(new Set(items.map((i) => i.id)));
        const { data, error } = await supabase.from("products").select(PRODUCT_COLUMNS).in("id", ids);
        if (error || !data) {
          // 通信できないときは何もしない（購入手続きの前にもう一度確認される）
          console.error("cart refresh error:", error);
        } else {
          const rows = new Map<number, any>();
          (data as any[]).forEach((r) => rows.set(Number(r.id), r));

          const apply = (list: CartItem[], collect: boolean): CartItem[] => {
            const out: CartItem[] = [];
            for (const item of list) {
              const row = rows.get(item.id);
              if (!row) {
                // 今回確認していない商品（確認中に追加された等）はそのまま
                if (!ids.includes(item.id)) out.push(item);
                else if (collect) lines.push(`「${item.product.name}」は販売が終了したため外しました`);
                continue;
              }
              const name = String(row.name ?? item.product.name);
              const stock = Number(row.stock ?? 0) || 0;
              if (row.is_visible === false) {
                if (collect) lines.push(`「${name}」は現在購入できないため外しました`);
                continue;
              }
              if (stock <= 0) {
                if (collect) lines.push(`「${name}」は売り切れのため外しました`);
                continue;
              }
              const maxPerOrder = row.max_per_order != null ? Number(row.max_per_order) : null;
              const cap = capOf(stock, maxPerOrder);
              let quantity = item.quantity;
              if (quantity > cap) {
                quantity = cap;
                if (collect) lines.push(`「${name}」は${cap}個までのため数量を${cap}個にしました`);
              }
              const price = effectivePrice(
                { price: Number(row.price ?? 0), member_price: row.member_price ?? null },
                isMember
              );
              out.push({
                ...item,
                quantity,
                product: {
                  ...item.product,
                  name,
                  stock,
                  max_per_order: maxPerOrder,
                  is_shipping: !!row.is_shipping,
                  shipping_lead_min: row.shipping_lead_min != null ? Number(row.shipping_lead_min) : null,
                  shipping_lead_max: row.shipping_lead_max != null ? Number(row.shipping_lead_max) : null,
                  shipping_lead_unit: row.shipping_lead_unit === "days" ? "days" : "business_days",
                  original_price: row.original_price ?? null,
                  member_price: row.member_price ?? null,
                  earn_points: Number(row.earn_points ?? 0),
                  // ✅ カートには通常価格（会員なら会員価格）を入れる。セール割引は購入手続きで適用
                  price,
                  normalPrice: price,
                } as Product,
              });
            }
            return out;
          };

          apply(items, true); // お知らせの文面を作る
          setState((prev) => (prev.key === key ? { key, items: apply(prev.items, false) } : prev));
        }
      }
      if (lines.length > 0) showNotice(`カートを最新の状態にしました\n・${lines.join("\n・")}`);
    },
    [showNotice]
  );

  // ✅ 起動時・ログイン／ログアウト時に、その人のカートを読み込む
  useEffect(() => {
    if (!ready) return;
    const key = keyFor(userId);
    let items = readCart(key);
    let extra: string[] = [];

    if (userId) {
      // ログインしていない間に入れた商品を引き継ぐ
      const guest = readCart(GUEST_KEY);
      if (guest.length > 0) {
        const merged = mergeGuest(items, guest);
        items = merged.items;
        extra = merged.skipped.map(
          (n) => `「${n}」は受け取り方法が違うため、ログイン前のカートから引き継げませんでした`
        );
        // 先に保存してからゲスト分を消す（途中で止まっても商品が消えないように）
        writeCart(key, items);
        writeCart(GUEST_KEY, []);
      }
    }

    setState({ key, items });
    void refreshFromServer(key, items, !!userId, extra);
  }, [ready, userId, refreshFromServer]);

  // ✅ 変わるたびに端末へ保存
  useEffect(() => {
    if (!state.key) return;
    writeCart(state.key, state.items);
  }, [state]);

  // ✅ 別のタブで変わったカートを反映
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (!state.key || e.key !== state.key) return;
      const items = readCart(state.key);
      setState((prev) => (prev.key === e.key ? { key: prev.key, items } : prev));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [state.key]);

  const setItems = (fn: (prev: CartItem[]) => CartItem[]) =>
    setState((prev) => ({ key: prev.key, items: fn(prev.items) }));

  // ✅ 発送商品とその場受け取り商品の混在は禁止
  //   戻り値: "ok"（追加成功） / "mixed"（受渡方法が混在して追加不可）
  const addToCart = (product: Product, qty: number): AddToCartResult => {
    const addF = fulfillmentOf(product);

    // 同じ商品への数量追加は受渡方法を変えないので許可
    const exists = cart.some((i) => i.id === product.id);
    if (exists) {
      setItems((prev) =>
        prev.map((i) => {
          if (i.id !== product.id) return i;
          const stock = Number(i.product.stock) || 0;
          return {
            ...i,
            quantity: clampQty(i.quantity + qty, stock, i.product.max_per_order),
          };
        })
      );
      return "ok";
    }

    // 既存カートと受渡方法が食い違う新商品は追加不可
    const types = new Set(cart.map((i) => fulfillmentOf(i.product)));
    if (types.size > 0 && !types.has(addF)) {
      return "mixed";
    }

    setItems((prev) => [
      ...prev,
      {
        id: product.id,
        product,
        quantity: clampQty(qty, Number(product.stock) || 0, product.max_per_order),
      },
    ]);
    return "ok";
  };

  const updateQuantity = (id: number, qty: number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const stock = Number(item.product.stock) || 0;
        return {
          ...item,
          quantity: clampQty(qty, stock, item.product.max_per_order),
        };
      })
    );
  };

  const removeFromCart = (id: number) => setItems((prev) => prev.filter((item) => item.id !== id));

  const clearCart = () => setItems(() => []);

  const getTotalPrice = () =>
    cart.reduce((sum, item) => sum + Number(item.product.price) * item.quantity, 0);

  const fulfillment: Fulfillment = cart.some((i) => fulfillmentOf(i.product) === "shipping")
    ? "shipping"
    : "pickup";

  return (
    <CartContext.Provider
      value={{
        cart,
        addToCart,
        removeFromCart,
        updateQuantity,
        clearCart,
        getTotalPrice,
        fulfillment,
        cartReady: state.key !== null,
      }}
    >
      {children}
      {notice && (
        <div className="cart-notice" role="status" aria-live="polite">
          <div className="cart-notice-text">{notice}</div>
          <button
            type="button"
            className="cart-notice-close"
            aria-label="閉じる"
            onClick={() => setNotice(null)}
          >
            ×
          </button>
        </div>
      )}
    </CartContext.Provider>
  );
}

export const useCart = () => {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("CartContext が存在しません");
  return ctx;
};
