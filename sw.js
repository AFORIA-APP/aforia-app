// Aforia · Service worker: guarda la app en el equipo para abrirla sin internet.
// Al publicar cambios en archivos de NUCLEO, sube VERSION para que los equipos los descarguen.
const VERSION = 'aforia-v2';
const NUCLEO = [
  './SMR.html', './index.html', './config.js',
  './vendor/three-0.170.0/three.module.js',
  './vendor/three-0.170.0/addons/controls/OrbitControls.js',
  './vendor/three-0.170.0/addons/renderers/CSS2DRenderer.js',
  './vendor/supabase-js-2.121.0.js',
  './vendor/transbank-pos-sdk-web-5.1.0.js',
  './js/respaldo.js',
  './js/inventario.js', './js/dte.js', './js/solicitudes.js',
];
const RUTAS = new Set(NUCLEO.map(r => new URL(r, self.location).pathname));

self.addEventListener('install', ev => {
  ev.waitUntil(caches.open(VERSION).then(c => c.addAll(NUCLEO)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', ev => {
  ev.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Red primero (con 3 s de espera) y caché como respaldo: así nunca se mezclan archivos viejos y nuevos
// mientras haya conexión, y sin conexión se abre la última versión guardada.
async function redPrimero(req, respaldo = req) {
  const cache = await caches.open(VERSION);
  try {
    const res = await Promise.race([fetch(req), new Promise((_, no) => setTimeout(() => no(new Error('lento')), 3000))]);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (e) {
    const guardada = await cache.match(respaldo, { ignoreSearch: true });
    if (guardada) return guardada;
    throw e;
  }
}
async function cachePrimero(req) {
  const cache = await caches.open(VERSION), guardada = await cache.match(req);
  if (guardada) return guardada;
  const res = await fetch(req); if (res.ok || res.type === 'opaque') cache.put(req, res.clone()); return res;
}

self.addEventListener('fetch', ev => {
  const req = ev.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Archivos propios: los de NUCLEO quedan guardados desde la instalación, y cualquier otro de la app
  // (un módulo nuevo en js/, por ejemplo) se guarda la primera vez que se descarga con internet.
  if (url.origin === self.location.origin && (RUTAS.has(url.pathname) || /\.(html|js|css|json|svg|png)$/.test(url.pathname))) return ev.respondWith(redPrimero(req));
  // La dirección del sitio sin archivo (…/aforia-app/) es index.html.
  if (url.origin === self.location.origin && url.pathname.endsWith('/') && RUTAS.has(url.pathname + 'index.html'))
    return ev.respondWith(redPrimero(req, new URL('./index.html', self.location).href));
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') return ev.respondWith(cachePrimero(req));
  // Todo lo demás (Supabase, Mercado Pago, etc.) pasa directo y nunca se guarda.
});
