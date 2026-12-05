// src/lib/homeHero.ts
// ホームのヒーロー（スライド）を商品データから自動で作る。
//   1. セール中の商品（終了が近い順）
//   2. 新着の商品（登録から14日以内・新しい順）
//   3. 足りなければ在庫のある商品（新しい順）で埋める
// 同じ種類（「シリーズ名／味」）は1枚にまとめ、売り切れ・非表示の商品は出さない。
import { supabase } from "./supabase";
import { fetchSaleLots, type SaleLot } from "./lots";
import { ensureProductImageUrls } from "./productImages";
import { findProductImage } from "../data/products";
import { splitProductName } from "./productGroup";
import { FIXED_SLIDES } from "../data/homeSlides";

export type HeroKind = "sale" | "new" | "pick" | "info";

export type HeroSlide = {
  id: string;
  kind: HeroKind;
  tag: string;
  title: string;
  desc: string;
  link: string;
  buttonText: string;
  image?: string | null;
  icon?: string;
  /** 価格表示（商品スライドのみ） */
  price?: number;
  wasPrice?: number;
  offRate?: number;
  saleEndsAt?: string | null;
};

const NEW_DAYS = 14;
const MAX_PRODUCT_SLIDES = 6;
const MIN_PRODUCT_SLIDES = 3;

type Row = {
  id: number;
  name: string;
  price: number;
  stock: number;
  created_at: string | null;
};

function fixedSlides(position: "first" | "last"): HeroSlide[] {
  return FIXED_SLIDES.filter((s) => s.isVisible !== false && s.position === position).map((s) => ({
    id: `fixed-${s.id}`,
    kind: "info" as const,
    tag: s.tag,
    title: s.title,
    desc: s.desc,
    link: s.link,
    buttonText: s.buttonText,
    icon: s.icon,
  }));
}

/** 商品データの読み込みに失敗した時などに使う（固定スライドだけ） */
export function fallbackHeroSlides(): HeroSlide[] {
  return [...fixedSlides("first"), ...fixedSlides("last")];
}

export async function buildHeroSlides(): Promise<HeroSlide[]> {
  const { data, error } = await supabase
    .from("products")
    .select("id,name,price,stock,is_visible,created_at")
    .eq("is_visible", true)
    .gt("stock", 0)
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) {
    console.error("hero products load error:", error);
    return fallbackHeroSlides();
  }

  const rows: Row[] = (data ?? []).map((p: any) => ({
    id: Number(p.id),
    name: String(p.name ?? ""),
    price: Math.max(0, Math.floor(Number(p.price ?? 0))),
    stock: Number(p.stock ?? 0),
    created_at: p.created_at ?? null,
  }));

  let saleMap = new Map<number, SaleLot>();
  try {
    saleMap = await fetchSaleLots();
  } catch (e) {
    console.error("hero sale load error:", e);
  }
  await ensureProductImageUrls();

  const usedGroups = new Set<string>();
  const slides: HeroSlide[] = [];

  const push = (r: Row, kind: Exclude<HeroKind, "info">) => {
    if (slides.length >= MAX_PRODUCT_SLIDES) return;
    const { group, variant } = splitProductName(r.name);
    if (usedGroups.has(group)) return;
    usedGroups.add(group);

    const sale = saleMap.get(r.id);
    const base: HeroSlide = {
      id: `${kind}-${r.id}`,
      kind,
      tag: kind === "sale" ? "期間限定セール" : kind === "new" ? "NEW 新商品" : "おすすめ",
      title: group,
      desc:
        kind === "sale"
          ? "なくなり次第終了です。"
          : kind === "new"
            ? variant
              ? "新しい味が入荷しました。"
              : "新しく入荷しました。"
            : "社内売店で販売中です。",
      link: `/products/${r.id}`,
      buttonText: kind === "sale" ? "セール価格で見る" : "商品を見る",
      image: findProductImage(r.id) ?? null,
      price: r.price,
    };

    if (kind === "sale" && sale) {
      const now = Math.max(0, Math.floor(sale.sale_price));
      base.price = now;
      base.wasPrice = r.price > now ? r.price : undefined;
      base.offRate = r.price > now ? Math.round(((r.price - now) / r.price) * 100) : undefined;
      base.saleEndsAt = sale.sale_ends_at ?? null;
      base.desc =
        sale.sale_mode === "per_order"
          ? `1回のお会計で${sale.sale_qty}個までセール価格。`
          : `限定${sale.sale_qty}個・残り${sale.remaining}個。なくなり次第終了です。`;
    }
    slides.push(base);
  };

  // 1. セール中（終了が近い順。終了日時なしは後ろ）
  const saleRows = rows
    .filter((r) => saleMap.has(r.id))
    .sort((a, b) => {
      const ea = Date.parse(saleMap.get(a.id)?.sale_ends_at ?? "") || Infinity;
      const eb = Date.parse(saleMap.get(b.id)?.sale_ends_at ?? "") || Infinity;
      return ea - eb;
    });
  saleRows.forEach((r) => push(r, "sale"));

  // 2. 新着（14日以内）
  const since = Date.now() - NEW_DAYS * 24 * 60 * 60 * 1000;
  rows
    .filter((r) => r.created_at && Date.parse(r.created_at) >= since)
    .forEach((r) => push(r, "new"));

  // 3. 足りなければ在庫のある商品で埋める（写真のある商品を優先）
  if (slides.length < MIN_PRODUCT_SLIDES) {
    const withImage = rows.filter((r) => findProductImage(r.id));
    const withoutImage = rows.filter((r) => !findProductImage(r.id));
    for (const r of [...withImage, ...withoutImage]) {
      if (slides.length >= MIN_PRODUCT_SLIDES) break;
      push(r, "pick");
    }
  }

  return [...fixedSlides("first"), ...slides, ...fixedSlides("last")];
}
