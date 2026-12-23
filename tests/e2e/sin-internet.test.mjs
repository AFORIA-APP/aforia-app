import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp, cerrarServidor } from '../lib.mjs';
after(cerrarServidor);

test('abre la app sin internet después de una primera visita', async () => {
  const { page: p, ctx, errores, cerrar } = await abrirApp();
  try {
    await p.evaluate(() => Promise.race([navigator.serviceWorker?.ready, new Promise(r => setTimeout(r, 4000))]));
    await p.waitForTimeout(500);
    await ctx.setOffline(true);
    await p.reload(); await p.waitForTimeout(1500);
    assert.equal(await p.locator('[data-s="piso21"]').count(), 1, 'muestra el selector de locales');
    await p.click('[data-s="piso21"]'); await p.waitForTimeout(3000);
    assert.equal(await p.locator('#scene canvas').count() > 0, true, 'dibuja el salón 3D sin red');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('no guarda en caché respuestas de Supabase', async () => {
  const { page: p, ctx, cerrar } = await abrirApp();
  try {
    let n = 0;
    await ctx.route('https://x.supabase.co/**', r => r.fulfill({ body: String(++n), headers: { 'Access-Control-Allow-Origin': '*' } }));
    await p.evaluate(() => Promise.race([navigator.serviceWorker?.ready, new Promise(r => setTimeout(r, 4000))]));
    await p.reload(); await p.waitForTimeout(800);
    await p.evaluate(async () => { await fetch('https://x.supabase.co/rest/v1/x'); await fetch('https://x.supabase.co/rest/v1/x'); });
    assert.equal(n, 2);
    assert.equal(await p.evaluate(() => !!navigator.serviceWorker.controller), true, 'el service worker controla la página');
  } finally { await cerrar(); }
});

test('con conexión, una versión nueva se descarga en la siguiente carga', async () => {
  const { page: p, ctx, cerrar } = await abrirApp();
  try {
    await p.evaluate(() => Promise.race([navigator.serviceWorker?.ready, new Promise(r => setTimeout(r, 4000))]));
    await p.reload(); await p.waitForTimeout(800);
    await ctx.route('**/js/respaldo.js', r => r.fulfill({ contentType: 'application/javascript', body: '// version-nueva\nexport const x = 1;' }));
    const cuerpo = await p.evaluate(async () => (await fetch('js/respaldo.js')).text());
    assert.match(cuerpo, /version-nueva/);
  } finally { await cerrar(); }
});

test('sin internet también abre desde la dirección raíz del sitio', async () => {
  const { page: p, ctx, url, cerrar } = await abrirApp({ ruta: '' });
  try {
    await p.waitForURL(/SMR\.html/);
    await p.evaluate(() => Promise.race([navigator.serviceWorker?.ready, new Promise(r => setTimeout(r, 4000))]));
    await p.goto(`${url}/`); await p.waitForURL(/SMR\.html/); await p.waitForTimeout(500);
    await ctx.setOffline(true);
    await p.goto(`${url}/`).catch(() => {}); await p.waitForTimeout(1500);
    assert.match(p.url(), /SMR\.html/);
    assert.equal(await p.locator('[data-s="piso21"]').count(), 1, 'muestra la app');
  } finally { await cerrar(); }
});
