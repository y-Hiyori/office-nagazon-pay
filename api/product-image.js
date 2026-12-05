// api/product-image.js
// 商品画像の管理（管理者専用）
//
//  action: "search" … 商品名で画像候補を探し、AI（Gemini）が一番合う画像を選ぶ
//          必要: YAHOO_APP_ID（Yahoo!ショッピング商品検索API・無料）
//          任意: GEMINI_API_KEY（無い場合は検索結果の1件目をおすすめにする）
//  action: "save"   … 画像（data URL）を Storage に保存し products.image_url を更新
//  action: "remove" … 画像を削除し products.image_url を空にする
//  action: "clean"  … 画像（data URL）から「×20個」などの後から載せた文字をAIで消した画像を返す
//          必要: GEMINI_API_KEY（画像編集モデル。保存はしない。確認してから save する）
//
// 画像の縮小（600px・WebP）はブラウザ側で行ってから save に送る。
import { getAdminClient } from "./_guard.js";

export const config = { maxDuration: 60 };

const BUCKET = "product-images";
const MAX_SAVE_BYTES = 1.5 * 1024 * 1024;
const MAX_CANDIDATE_BYTES = 400 * 1024;
// Vercel の応答上限（4.5MB）に収めるため、候補画像の合計（base64前）を抑える
const MAX_TOTAL_CANDIDATE_BYTES = 2.4 * 1024 * 1024;
const MAX_CANDIDATES = 8;

const GEMINI_MODELS = [
  process.env.GEMINI_MODEL || "",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
].filter((m, i, a) => m && a.indexOf(m) === i);

// 画像編集（文字消し）用のモデル
const GEMINI_IMAGE_MODELS = [
  process.env.GEMINI_IMAGE_MODEL || "",
  "gemini-2.5-flash-image",
  "gemini-2.5-flash-image-preview",
].filter((m, i, a) => m && a.indexOf(m) === i);

const CLEAN_PROMPT = `Edit this product photo for an online shop listing.
Remove ONLY text and graphics that a seller added on top of the photo, such as:
quantity labels (e.g. "×20個", "10個", "×30", "12カップ×2箱"), price or sale badges, "送料無料",
point/campaign stickers, ribbons, watermarks, copyright notices, store names and captions.
Fill the removed areas naturally so they match the surrounding background.
Do NOT change the product itself: keep its shape, colors, packaging design and every letter
printed on the package exactly as they are. Do not add anything new, do not crop or zoom.
If there is nothing to remove, return the image unchanged.`;

function json(res, status, body) {
  return res.status(status).json(body);
}

async function requireAdmin(req, sb) {
  const auth = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!auth) return "NO_AUTH";
  const { data: userData, error } = await sb.auth.getUser(auth);
  if (error || !userData?.user) return "BAD_AUTH";
  const { data: profile } = await sb
    .from("profiles_view")
    .select("is_admin")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (!profile?.is_admin) return "NOT_ADMIN";
  return null;
}

// Storage の公開URL → バケット内パス（このバケットの物でなければ null）
function storagePathOf(url) {
  const s = String(url || "");
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const i = s.indexOf(marker);
  if (i < 0) return null;
  const path = decodeURIComponent(s.slice(i + marker.length).split("?")[0]);
  return path.startsWith("products/") ? path : null;
}

async function removeFileIfUnused(sb, url, exceptProductId) {
  const path = storagePathOf(url);
  if (!path) return;
  let q = sb.from("products").select("id").eq("image_url", url).limit(1);
  if (exceptProductId != null) q = q.neq("id", exceptProductId);
  const { data } = await q;
  if (data && data.length) return; // 他の商品が使っている
  await sb.storage.from(BUCKET).remove([path]);
}

// ---------------- 画像検索 ----------------
async function searchYahoo(name) {
  // 貼り付け時に入りがちな前後の空白・改行を取り除く
  const appId = String(process.env.YAHOO_APP_ID || "").trim();
  if (!appId) return { error: "NO_SEARCH_KEY" };

  const params = new URLSearchParams({
    appid: appId,
    query: name,
    results: "30",
    image_size: "600",
  });
  const r = await fetch(
    `https://shopping.yahooapis.jp/ShoppingWebService/V3/itemSearch?${params}`,
    { signal: AbortSignal.timeout(8000) }
  );
  if (!r.ok) {
    const detail = (await r.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 300);
    return { error: `SEARCH_FAILED_${r.status}`, detail };
  }
  const data = await r.json().catch(() => null);
  const hits = Array.isArray(data?.hits) ? data.hits : [];

  const seen = new Set();
  const list = [];
  for (const h of hits) {
    const url = h?.exImage?.url || h?.image?.medium || "";
    if (!/^https:\/\//.test(url) || seen.has(url)) continue;
    seen.add(url);
    list.push({ url, title: String(h?.name || "").slice(0, 80) });
  }
  return { list };
}

async function downloadImage(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const type = String(r.headers.get("content-type") || "").split(";")[0].trim();
    if (!/^image\/(jpeg|png|webp|gif)$/.test(type)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > MAX_CANDIDATE_BYTES) return null;
    return { type, b64: buf.toString("base64") };
  } catch {
    return null;
  }
}

function parseAiResult(text, count) {
  const cleaned = String(text || "").replace(/```json/gi, "").replace(/```/g, "").trim();
  const s = cleaned.indexOf("{");
  const e = cleaned.lastIndexOf("}");
  if (s < 0 || e <= s) return null;
  try {
    const obj = JSON.parse(cleaned.slice(s, e + 1));
    const best = Number(obj.best);
    return {
      best: Number.isInteger(best) && best >= 0 && best < count ? best : -1,
      reason: String(obj.reason || "").slice(0, 120),
    };
  } catch {
    return null;
  }
}

async function chooseWithGemini(name, candidates) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;

  const prompt = `あなたは売店アプリの商品画像を選ぶ担当です。
商品名「${name}」の商品一覧用の画像として、一番ふさわしい画像の番号を選んでください。

条件（上ほど重要）:
- 商品名と同じ商品（味・種類・容量が一致）のパッケージが写っている
- 商品1個がはっきり写っている（まとめ買い・箱買い・セット・詰め合わせは避ける）
- 背景がシンプルで、文字の宣伝（送料無料・ポイント◯倍 など）が少ない
どれも違う商品なら best は -1 にしてください。

JSONだけを返してください: {"best":0,"reason":"40文字以内の日本語"}`;

  const parts = [{ text: prompt }];
  candidates.forEach((c, i) => {
    parts.push({ text: `画像 ${i}` });
    parts.push({ inline_data: { mime_type: c.type, data: c.b64 } });
  });

  for (const model of GEMINI_MODELS) {
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 300,
              responseMimeType: "application/json",
            },
          }),
          signal: AbortSignal.timeout(25000),
        }
      );
      if (!r.ok) continue;
      const data = await r.json().catch(() => null);
      const out = (data?.candidates?.[0]?.content?.parts || []).map((p) => p?.text || "").join("");
      const parsed = parseAiResult(out, candidates.length);
      if (parsed) return { ...parsed, model };
    } catch {
      // 次のモデルへ
    }
  }
  return null;
}

async function handleSearch(body) {
  const name = String(body.name || "").trim().slice(0, 100);
  if (!name) return [400, { ok: false, error: "NO_NAME" }];

  const found = await searchYahoo(name);
  if (found.error)
    return [
      found.error === "NO_SEARCH_KEY" ? 400 : 502,
      { ok: false, error: found.error, detail: found.detail || "" },
    ];

  // 候補をダウンロード（AIに見せる & ブラウザで縮小するため data URL で返す）
  const candidates = [];
  let totalBytes = 0;
  for (let i = 0; i < found.list.length && candidates.length < MAX_CANDIDATES; i += 4) {
    const chunk = found.list.slice(i, i + 4);
    const got = await Promise.all(chunk.map((c) => downloadImage(c.url)));
    got.forEach((g, j) => {
      if (!g || candidates.length >= MAX_CANDIDATES) return;
      const bytes = (g.b64.length * 3) / 4;
      if (totalBytes + bytes > MAX_TOTAL_CANDIDATE_BYTES) return;
      totalBytes += bytes;
      candidates.push({ ...chunk[j], ...g });
    });
  }
  if (!candidates.length) return [200, { ok: true, candidates: [], best: -1, ai: false }];

  const ai = await chooseWithGemini(name, candidates);

  return [
    200,
    {
      ok: true,
      ai: !!ai,
      best: ai ? ai.best : 0,
      reason: ai ? ai.reason : "",
      candidates: candidates.map((c) => ({
        title: c.title,
        source: c.url,
        dataUrl: `data:${c.type};base64,${c.b64}`,
      })),
    },
  ];
}

// ---------------- 文字消し（AI画像編集） ----------------
async function handleClean(body) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return [400, { ok: false, error: "NO_AI_KEY" }];

  const m = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image || ""));
  if (!m) return [400, { ok: false, error: "BAD_IMAGE" }];
  if (Buffer.byteLength(m[2], "base64") > MAX_SAVE_BYTES)
    return [400, { ok: false, error: "IMAGE_TOO_LARGE" }];

  const details = [];
  for (const model of GEMINI_IMAGE_MODELS) {
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [{ text: CLEAN_PROMPT }, { inline_data: { mime_type: m[1], data: m[2] } }],
              },
            ],
            generationConfig: { responseModalities: ["TEXT", "IMAGE"], temperature: 0.2 },
          }),
          signal: AbortSignal.timeout(50000),
        }
      );
      if (!r.ok) {
        details.push(`${model}: HTTP ${r.status} ${(await r.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 200)}`);
        continue;
      }
      const data = await r.json().catch(() => null);
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const img = parts.map((p) => p?.inlineData || p?.inline_data).find((d) => d?.data);
      if (!img) {
        details.push(`${model}: no image (${String(data?.candidates?.[0]?.finishReason || "")})`);
        continue;
      }
      const mime = img.mimeType || img.mime_type || "image/png";
      return [200, { ok: true, image: `data:${mime};base64,${img.data}`, model }];
    } catch (e) {
      details.push(`${model}: ${String(e?.message || e).slice(0, 200)}`);
    }
  }
  const quota = details.some((d) => d.includes("HTTP 429"));
  return [502, { ok: false, error: quota ? "AI_QUOTA" : "AI_FAILED", detail: details.join(" | ") }];
}

// ---------------- 保存・削除 ----------------
async function handleSave(sb, body) {
  const productId = Number(body.product_id);
  if (!Number.isInteger(productId) || productId <= 0) return [400, { ok: false, error: "BAD_PRODUCT_ID" }];

  const m = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image || ""));
  if (!m) return [400, { ok: false, error: "BAD_IMAGE" }];
  const buf = Buffer.from(m[2], "base64");
  if (!buf.length || buf.length > MAX_SAVE_BYTES) return [400, { ok: false, error: "IMAGE_TOO_LARGE" }];

  const { data: row, error: rErr } = await sb
    .from("products")
    .select("id,image_url")
    .eq("id", productId)
    .maybeSingle();
  if (rErr) return [500, { ok: false, error: "QUERY_FAILED", detail: rErr.message }];
  if (!row) return [404, { ok: false, error: "PRODUCT_NOT_FOUND" }];

  const ext = m[1] === "image/webp" ? "webp" : m[1] === "image/png" ? "png" : "jpg";
  const path = `products/${productId}-${Date.now()}.${ext}`;
  const { error: upErr } = await sb.storage.from(BUCKET).upload(path, buf, {
    contentType: m[1],
    cacheControl: "31536000",
    upsert: false,
  });
  if (upErr) return [500, { ok: false, error: "UPLOAD_FAILED", detail: upErr.message }];

  const url = sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  const { error: uErr } = await sb.from("products").update({ image_url: url }).eq("id", productId);
  if (uErr) {
    await sb.storage.from(BUCKET).remove([path]);
    return [500, { ok: false, error: "UPDATE_FAILED", detail: uErr.message }];
  }

  if (row.image_url && row.image_url !== url) await removeFileIfUnused(sb, row.image_url, productId);
  return [200, { ok: true, image_url: url }];
}

async function handleRemove(sb, body) {
  const productId = Number(body.product_id);
  let url = String(body.url || "");

  if (Number.isInteger(productId) && productId > 0) {
    const { data: row } = await sb
      .from("products")
      .select("id,image_url")
      .eq("id", productId)
      .maybeSingle();
    if (row) {
      url = row.image_url || url;
      if (row.image_url) await sb.from("products").update({ image_url: null }).eq("id", productId);
    }
  }
  if (url) await removeFileIfUnused(sb, url, null);
  return [200, { ok: true }];
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "METHOD_NOT_ALLOWED" });

  try {
    const sb = getAdminClient();
    const authErr = await requireAdmin(req, sb);
    if (authErr) return json(res, authErr === "NOT_ADMIN" ? 403 : 401, { ok: false, error: authErr });

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    let result;
    if (body.action === "search") result = await handleSearch(body);
    else if (body.action === "save") result = await handleSave(sb, body);
    else if (body.action === "remove") result = await handleRemove(sb, body);
    else if (body.action === "clean") result = await handleClean(body);
    else result = [400, { ok: false, error: "BAD_ACTION" }];

    return json(res, result[0], result[1]);
  } catch (e) {
    return json(res, 500, { ok: false, error: "SERVER_ERROR", detail: String(e?.message || e) });
  }
}
