/* 도쿄 여행 지도 — 오프라인용 서비스 워커
   index.html 은 인터넷이 되면 늘 새것을 받는다. vendor/ · icons/ · manifest 를 바꾸면 VERSION 을 올린다.
   같은 주소(github.io)를 쓰는 다른 앱이 있으므로 캐시 이름은 PREFIX 로 시작하고, 남의 캐시는 지우지 않는다. */
const PREFIX = "tokyo-trip-";
const VERSION = "1";
const SHELL = PREFIX + "shell-" + VERSION;
const TILES = PREFIX + "tiles";
const FONTS = PREFIX + "fonts";
const KEEP = [SHELL, TILES, FONTS];
const FILES = ["./", "vendor/leaflet/leaflet.css", "vendor/leaflet/leaflet.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png"];
const MAX_TILES = 800;              /* 대략 10~15MB */
const TILE_AGE = 7 * 24 * 3600e3;   /* 이보다 오래된 지도 조각은 보여주면서 새로 받는다 */

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(names => Promise.all(names.filter(n => n.startsWith(PREFIX) && !KEEP.includes(n)).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const { request } = e, url = new URL(request.url);
  if (request.method !== "GET") return;
  if (request.mode === "navigate") {
    if (url.origin === location.origin) e.respondWith(page(e));
  } else if (url.hostname === "tile.openstreetmap.org") e.respondWith(tile(e));
  else if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") e.respondWith(font(e));
  else if (url.origin === location.origin) e.respondWith(caches.open(SHELL).then(c => c.match(request)).then(r => r || fetch(request)));
});

/* 화면: 인터넷 먼저. 3초 안에 안 오면(지하철 등) 저장해 둔 것을 연다 */
async function page(e) {
  const cache = await caches.open(SHELL), root = new URL("./", self.registration.scope).href;
  const path = new URL(e.request.url).pathname, isApp = path === new URL(root).pathname || path.endsWith("/index.html");
  const net = fetch(e.request).then(async r => {
    if (r.ok && isApp) await cache.put(root, r.clone());
    return r;
  });
  e.waitUntil(net.catch(() => {}));
  if (!isApp) return net;
  const saved = await cache.match(root);
  if (!saved) return net;
  return Promise.race([net.then(r => r.ok ? r : saved), new Promise(ok => setTimeout(ok, 3000, saved))]).catch(() => saved);
}

/* 지도 조각: 본 적 있는 곳만 저장한다. 미리 내려받는 것은 OSM 이용 규칙 위반이라 하지 않는다 */
async function tile(e) {
  const cache = await caches.open(TILES), hit = await cache.match(e.request);
  const load = () => fetch(e.request).then(async r => {
    if (r.ok && r.type !== "opaque") {
      /* 다른 사이트 응답의 date 헤더는 읽을 수 없어서 저장 시각을 직접 적는다 */
      const copy = new Response(await r.clone().blob(), { headers: { "content-type": r.headers.get("content-type") || "image/png", "x-saved": String(Date.now()) } });
      await cache.delete(e.request); await cache.put(e.request, copy); trim(e);
    }
    return r;
  });
  if (!hit) return load();
  if (Date.now() - Number(hit.headers.get("x-saved")) > TILE_AGE) e.waitUntil(load().catch(() => {}));
  return hit;
}
let trimming = null;
function trim(e) {
  trimming = trimming || new Promise(ok => setTimeout(ok, 1500)).then(async () => {
    trimming = null;
    const cache = await caches.open(TILES), keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_TILES)).map(k => cache.delete(k)));
  });
  try { e.waitUntil(trimming); } catch (x) { /* 이벤트가 이미 끝났으면 다음 조각 때 정리된다 */ }
}

/* 글꼴: 저장한 것을 먼저 쓴다. 없고 오프라인이면 기기 글꼴로 보인다 */
async function font(e) {
  const cache = await caches.open(FONTS), hit = await cache.match(e.request);
  if (hit) return hit;
  const r = await fetch(e.request);
  if (r.ok && r.type !== "opaque") await cache.put(e.request, r.clone());
  return r;
}
