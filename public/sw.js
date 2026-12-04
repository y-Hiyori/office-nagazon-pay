// public/sw.js — OFFICE NAGAZON の PWA 用サービスワーカー
//
// 方針（お店のアプリなので「古い画面が出る」ことを一番避ける）
//   ・ページ（HTML）は常にネットから取得。つながらない時だけ offline.html を出す
//   ・/assets/ のビルド済みファイル（名前にハッシュ付き）とアイコンだけキャッシュ
//   ・API・Supabase・PayPay など他のサイトへの通信には一切触らない
const VERSION = "v1";
const STATIC_CACHE = `nagazon-static-${VERSION}`;
const OFFLINE_URL = "/offline.html";
const PRECACHE = [OFFLINE_URL, "/icons/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("nagazon-static-") && k !== STATIC_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase・PayPay などは素通し
  if (url.pathname.startsWith("/api/")) return;

  // ページ遷移：ネット優先、失敗したらオフライン画面
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  // ハッシュ付きビルドファイル（例 /assets/index-TeFddnmL.js）とアイコン：キャッシュ優先
  // public/assets/logo.png のようなハッシュなしの画像は差し替わることがあるので対象外
  const hashedBuild = /^\/assets\/.+-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?|png|jpe?g|svg|webp)$/.test(url.pathname);
  if (hashedBuild || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok && res.type === "basic") {
              const copy = res.clone();
              caches.open(STATIC_CACHE).then((cache) => cache.put(req, copy));
            }
            return res;
          })
      )
    );
  }
});
