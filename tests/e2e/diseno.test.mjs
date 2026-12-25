import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp, cerrarServidor } from '../lib.mjs';

after(cerrarServidor);

const choca = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const ancho of [1010, 1280, 1600]) test(`sala 3D a ${ancho}px: nada se tapa (zonas con indicadores, leyenda con herramientas)`, async () => {
  const { page: p, errores, cerrar } = await abrirApp();
  try {
    await p.setViewportSize({ width: ancho, height: 800 });
    await p.click('[data-s="vistamare"]'); await p.waitForTimeout(2500);
    const z = await p.locator('#ov-zonas').boundingBox(), k = await p.locator('#ov-kpis').boundingBox();
    assert.ok(z && k, 'ambos visibles');
    assert.ok(!choca(z, k), `zonas ${JSON.stringify(z)} / indicadores ${JSON.stringify(k)}`);
    const l = await p.locator('#ov-leyenda').boundingBox(), h = await p.locator('#ov-tools').boundingBox();
    assert.ok(!choca(l, h), `leyenda ${JSON.stringify(l)} / herramientas ${JSON.stringify(h)}`);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

for (const [nombre, abrirPrimero] of [['abierta en el teléfono', false], ['abierta oculta y mostrada después (como en la demo)', true]]) test(`sala 3D en un teléfono (${nombre}): se ven todas las mesas y las herramientas caben`, async () => {
  const { page: p, errores, cerrar } = await abrirApp();
  try {
    await p.setViewportSize(abrirPrimero ? { width: 1280, height: 800 } : { width: 390, height: 760 });
    await p.click('[data-s="vistamare"]'); await p.waitForTimeout(2500);
    if (abrirPrimero) { await p.setViewportSize({ width: 390, height: 760 }); await p.waitForTimeout(1200); }
    const sc = await p.locator('#scene').boundingBox();
    const fuera = await p.$$eval('#scene .ml', (els, sc) => els.map(e => e.getBoundingClientRect()).filter(r => r.width && (r.left < sc.x - 1 || r.right > sc.x + sc.width + 1 || r.top < sc.y - 1 || r.bottom > sc.y + sc.height + 1)).length, sc);
    assert.equal(fuera, 0, `${fuera} mesas quedan fuera de la vista`);
    const h = await p.locator('#ov-tools').boundingBox();
    assert.ok(h.x >= sc.x - 1 && h.x + h.width <= sc.x + sc.width + 1, `herramientas ${JSON.stringify(h)} en sala ${JSON.stringify(sc)}`);
    if (await p.locator('#ov-leyenda').isVisible()) { const l = await p.locator('#ov-leyenda').boundingBox(); assert.ok(!choca(l, h), 'la leyenda no tapa las herramientas'); }
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('barra superior en un teléfono: nada se sale de la pantalla', async () => {
  const { page: p, errores, cerrar } = await abrirApp();
  try {
    await p.setViewportSize({ width: 390, height: 760 });
    await p.click('[data-s="vistamare"]'); await p.waitForTimeout(2000);
    const fuera = await p.$$eval('#top *', els => els.filter(e => { const r = e.getBoundingClientRect(); return r.width && getComputedStyle(e).visibility !== 'hidden' && r.right > innerWidth + 1; }).map(e => e.id || e.className || e.tagName));
    assert.deepEqual(fuera, []);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
