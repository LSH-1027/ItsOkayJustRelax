/* 그랬구나 — 서비스 워커: 오프라인 캐시 + 알림 */

const CACHE = 'geuraetguna-v2';
const ASSETS = [
  './',
  'index.html',
  'style.css',
  'comfort.js',
  'app.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

/* ── 설치 / 정리 ────────────────────────────────────── */
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* ── 오프라인 전략 ──────────────────────────────────────
 * 앱 파일(html/css/js)은 네트워크 먼저 — 캐시 먼저로 두면 새로 배포해도
 * 예전 화면이 계속 뜬다. 네트워크가 안 되면 그때 캐시로 떨어진다.
 * 아이콘처럼 잘 안 바뀌는 것만 캐시 먼저.
 */
const STATIC = /\.(png|ico|webmanifest)$/;

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;

  if (STATIC.test(new URL(req.url).pathname)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
    return;
  }

  e.respondWith(
    fetch(req)
      .then((res) => {
        // 성공한 응답은 다음 오프라인을 위해 갱신해둔다
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('index.html')))
  );
});

/* ── 설정 보관 (워커는 localStorage를 못 읽는다) ────── */
const SETTINGS_URL = 'settings.json';

async function readSettings() {
  try {
    const res = await (await caches.open(CACHE)).match(SETTINGS_URL);
    return res ? await res.json() : null;
  } catch {
    return null;
  }
}

async function writeSettings(data) {
  const cache = await caches.open(CACHE);
  await cache.put(SETTINGS_URL, new Response(JSON.stringify(data), {
    headers: { 'Content-Type': 'application/json' },
  }));
}

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'settings') e.waitUntil(writeSettings(e.data.settings));
});

/* ── 알림 판단 ──────────────────────────────────────── */
function todayKey() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function maybeNotify() {
  const s = await readSettings();
  if (!s || !s.notifyOn) return;

  const [h, m] = String(s.notifyTime || '21:30').split(':').map(Number);
  const now = new Date();
  if (now.getHours() * 60 + now.getMinutes() < h * 60 + m) return;  // 아직 시각 전

  const today = todayKey();
  if (s.lastNotified === today) return;   // 오늘은 이미 알렸다
  if (s.lastWritten === today) return;    // 이미 썼으면 방해하지 않는다

  // 앱이 열려 있으면 페이지 쪽에 맡긴다 (localStorage를 직접 볼 수 있으니 더 정확하다)
  const clients = await self.clients.matchAll({ type: 'window' });
  if (clients.length) {
    clients.forEach((c) => c.postMessage({ type: 'check' }));
    return;
  }

  await writeSettings(Object.assign({}, s, { lastNotified: today }));
  await self.registration.showNotification('오늘의 한 줄', {
    body: '오늘 하루는 어땠어요? 한 줄만 적어두고 가요.',
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    tag: 'geuraetguna-daily',
    renotify: true,
    data: { url: './' },
  });
}

// 브라우저가 주기적으로 깨워줄 때 (설치형 PWA + 지원 브라우저)
self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'geuraetguna-check') e.waitUntil(maybeNotify());
});

// 브라우저를 다시 켰을 때 놓친 알림 챙기기
self.addEventListener('activate', (e) => e.waitUntil(maybeNotify()));

/* ── 알림을 누르면 앱으로 ───────────────────────────── */
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || './';

  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) return c.focus();
      }
      return self.clients.openWindow(target);
    })
  );
});
