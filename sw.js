/* Mi Gym · Service Worker
   - Abre la app desde el móvil al instante, con o sin cobertura.
   - Cuando hay red, guarda por detrás la última versión publicada.
   No hay que tocar este archivo al actualizar la app: basta con subir el index.html nuevo. */
const CACHE = 'migym-app-2';
const LIBS = 'migym-libs-1';
const RAIZ = new URL('./', self.registration.scope).href;
const PDF = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js';

const esApp = u => u.origin + u.pathname === RAIZ || u.origin + u.pathname === RAIZ + 'index.html';
const esLibreria = u => (u.hostname === 'cdn.jsdelivr.net' && u.pathname.startsWith('/npm/jspdf@')) ||
                        (u.hostname === 'www.gstatic.com' && u.pathname.startsWith('/firebasejs/'));

/* Descarga la app y la guarda solo si está completa. Así un wifi con página
   de acceso o una subida cortada nunca sustituyen a la versión que funciona. */
async function traeApp() {
  const r = await fetch(RAIZ, { cache: 'no-store' });
  if (r.ok) {
    const html = await r.clone().text();
    if (html.includes('const firebaseConfig') && html.trimEnd().endsWith('</html>')) {
      const c = await caches.open(CACHE);
      await c.put(RAIZ, new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
    }
  }
  return r;
}

async function guarda(nombre, req, r) {
  if (r.ok) (await caches.open(nombre)).put(req, r.clone());
  return r;
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const r = await traeApp();
    if (!r.ok) throw new Error('No se ha podido guardar la app');
    await Promise.allSettled([
      caches.open(CACHE).then(c => c.add(new Request(RAIZ + 'manifest.json', { cache: 'no-store' }))),
      caches.open(LIBS).then(c => c.add(new Request(PDF, { mode: 'cors' })))
    ]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const claves = await caches.keys();
    await Promise.all(claves.filter(k => k.startsWith('migym-') && k !== CACHE && k !== LIBS).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);

  if (esApp(u)) {
    /* la app pregunta si hay versión nueva: siempre a la red */
    if (req.mode !== 'navigate') { e.respondWith(traeApp()); return; }
    /* abrir la app: primero la copia del móvil, y se refresca por detrás */
    e.respondWith((async () => {
      const copia = await caches.match(RAIZ, { cacheName: CACHE });
      if (!copia) return traeApp();
      e.waitUntil(traeApp().catch(() => {}));
      return copia;
    })());
    return;
  }

  /* librerías con versión fija (PDF y Firebase): se descargan una vez */
  if (esLibreria(u)) {
    e.respondWith(caches.match(req.url, { cacheName: LIBS }).then(c => c || fetch(req).then(r => guarda(LIBS, req.url, r))));
    return;
  }

  /* resto de archivos de la carpeta, como manifest.json: red y, si falla, copia */
  if (u.href.startsWith(RAIZ)) {
    e.respondWith(fetch(req).then(r => guarda(CACHE, req.url, r)).catch(async () => (await caches.match(req.url, { cacheName: CACHE })) || Response.error()));
  }
});
