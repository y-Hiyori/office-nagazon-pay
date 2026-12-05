// api/product-image.js
// 商品画像の管理（管理者専用）
//
//  action: "search" … 商品名で画像候補を探し、AI（Gemini）が一番合う画像を選ぶ
//          必要: YAHOO_APP_ID（Yahoo!ショッピング商品検索API・無料）
//          任意: GEMINI_API_KEY（無い場合は検索結果の1件目をおすすめにする）
//  action: "save"   … 画像（data URL）を Storage に保存し products.image_url を更新
//  action: "remove" … 画像を削除し products.image_url を空にする
//  action: "cleanup" … どの商品にも使われていない画像を消す（save / remove のたびにも自動で行う）
//  action: "desc-add" … 商品説明の写真を Storage（descriptions/）に保存し、description_images の最後に足す
//  action: "desc-set" … 商品説明の写真の並び替え・削除（今ある写真の中から並べ直した一覧を受け取る）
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
// 商品説明の写真（1商品あたりの枚数）
const MAX_DESC_IMAGES = 10;
const FOLDERS = ["products", "descriptions"];

const GEMINI_MODELS = [
  process.env.GEMINI_MODEL || "",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
].filter((m, i, a) => m && a.indexOf(m) === i);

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
  return FOLDERS.some((f) => path.startsWith(`${f}/`)) ? path : null;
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

// どの商品にも使われていない画像を Storage から消す（無料枠の容量を守るため）。
// 保存の途中（アップロード済み・商品の更新前）の画像を消さないよう、10分以上前の物だけ対象にする。
const ORPHAN_MIN_AGE_MS = 10 * 60 * 1000;
async function removeUnusedFiles(sb) {
  // 商品説明の写真の列がまだ無い（SQL未実行）なら、商品画像だけで判定する
  let rows;
  let withDesc = true;
  {
    const r1 = await sb.from("products").select("image_url,description_images");
    if (r1.error) {
      withDesc = false;
      const r2 = await sb.from("products").select("image_url");
      if (r2.error) return { removed: 0, error: r2.error.message };
      rows = r2.data;
    } else rows = r1.data;
  }
  const used = new Set();
  for (const r of rows || []) {
    const p0 = storagePathOf(r.image_url);
    if (p0) used.add(p0);
    for (const u of Array.isArray(r.description_images) ? r.description_images : []) {
      const p1 = storagePathOf(u);
      if (p1) used.add(p1);
    }
  }

  const unused = [];
  for (const folder of withDesc ? FOLDERS : ["products"]) {
    for (let offset = 0; ; offset += 1000) {
      const { data: files, error } = await sb.storage
        .from(BUCKET)
        .list(folder, { limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
      if (error) return { removed: 0, error: error.message };
      for (const f of files || []) {
        if (!f.id) continue; // フォルダ
        const path = `${folder}/${f.name}`;
        const created = Date.parse(f.created_at || "") || 0;
        if (!used.has(path) && Date.now() - created > ORPHAN_MIN_AGE_MS) unused.push(path);
      }
      if (!files || files.length < 1000) break;
    }
  }
  if (!unused.length) return { removed: 0 };
  const { error } = await sb.storage.from(BUCKET).remove(unused);
  return error ? { removed: 0, error: error.message } : { removed: unused.length };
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
  await removeUnusedFiles(sb).catch(() => null);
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
  await removeUnusedFiles(sb).catch(() => null);
  return [200, { ok: true }];
}

// ---------------- 商品説明の写真 ----------------
async function loadDescImages(sb, productId) {
  const { data, error } = await sb
    .from("products")
    .select("id,description_images")
    .eq("id", productId)
    .maybeSingle();
  if (error)
    return {
      err: [
        500,
        {
          ok: false,
          error: String(error.message).includes("description_images") ? "NO_DESC_COLUMN" : "QUERY_FAILED",
          detail: error.message,
        },
      ],
    };
  if (!data) return { err: [404, { ok: false, error: "PRODUCT_NOT_FOUND" }] };
  return { list: Array.isArray(data.description_images) ? data.description_images.map(String) : [] };
}

async function handleDescAdd(sb, body) {
  const productId = Number(body.product_id);
  if (!Number.isInteger(productId) || productId <= 0) return [400, { ok: false, error: "BAD_PRODUCT_ID" }];

  const m = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image || ""));
  if (!m) return [400, { ok: false, error: "BAD_IMAGE" }];
  const buf = Buffer.from(m[2], "base64");
  if (!buf.length || buf.length > MAX_SAVE_BYTES) return [400, { ok: false, error: "IMAGE_TOO_LARGE" }];

  const cur = await loadDescImages(sb, productId);
  if (cur.err) return cur.err;
  if (cur.list.length >= MAX_DESC_IMAGES) return [400, { ok: false, error: "TOO_MANY_IMAGES" }];

  const ext = m[1] === "image/webp" ? "webp" : m[1] === "image/png" ? "png" : "jpg";
  const path = `descriptions/${productId}-${Date.now()}.${ext}`;
  const { error: upErr } = await sb.storage.from(BUCKET).upload(path, buf, {
    contentType: m[1],
    cacheControl: "31536000",
    upsert: false,
  });
  if (upErr) return [500, { ok: false, error: "UPLOAD_FAILED", detail: upErr.message }];

  const url = sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  const next = [...cur.list, url];
  const { error: uErr } = await sb.from("products").update({ description_images: next }).eq("id", productId);
  if (uErr) {
    await sb.storage.from(BUCKET).remove([path]);
    return [500, { ok: false, error: "UPDATE_FAILED", detail: uErr.message }];
  }
  return [200, { ok: true, images: next }];
}

async function handleDescSet(sb, body) {
  const productId = Number(body.product_id);
  if (!Number.isInteger(productId) || productId <= 0) return [400, { ok: false, error: "BAD_PRODUCT_ID" }];
  const cur = await loadDescImages(sb, productId);
  if (cur.err) return cur.err;

  // 今ある写真の並べ替え・削除だけを受け付ける（外部のURLは足せない）
  const wanted = Array.isArray(body.images) ? body.images.map(String) : [];
  const next = wanted.filter((u, i) => cur.list.includes(u) && wanted.indexOf(u) === i);
  const { error: uErr } = await sb.from("products").update({ description_images: next }).eq("id", productId);
  if (uErr) return [500, { ok: false, error: "UPDATE_FAILED", detail: uErr.message }];

  // 外した写真で、ほかの商品も使っていないものは消す
  for (const u of cur.list.filter((x) => !next.includes(x))) {
    const path = storagePathOf(u);
    if (!path) continue;
    const { data: others } = await sb
      .from("products")
      .select("id")
      .contains("description_images", [u])
      .limit(1);
    if (!others || !others.length) await sb.storage.from(BUCKET).remove([path]);
  }
  return [200, { ok: true, images: next }];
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
    else if (body.action === "desc-add") result = await handleDescAdd(sb, body);
    else if (body.action === "desc-set") result = await handleDescSet(sb, body);
    else if (body.action === "cleanup") result = [200, { ok: true, ...(await removeUnusedFiles(sb)) }];
    else result = [400, { ok: false, error: "BAD_ACTION" }];

    return json(res, result[0], result[1]);
  } catch (e) {
    return json(res, 500, { ok: false, error: "SERVER_ERROR", detail: String(e?.message || e) });
  }
}
