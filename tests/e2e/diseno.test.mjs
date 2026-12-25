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
