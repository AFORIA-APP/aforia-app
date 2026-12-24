import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp, cerrarServidor, sentarYPedir, visita } from '../lib.mjs';
after(cerrarServidor);

// Local de prueba con un insumo (10 kg) y todas las recetas usando 0,1 kg.
async function preparar(p) {
  await p.click('[data-s="piso21"]'); await p.waitForTimeout(2500);
  await p.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede];
    d.insumos = [{ id: 'ins1', nombre: 'Base', unidad: 'kg', minimo: 0, costo: 10000 }];
    d.movs = [{ id: 'c1', ts: 1, insumoId: 'ins1', tipo: 'compra', cant: 10 }];
    for (const x of d.carta) x.receta = [{ insumoId: 'ins1', cant: 0.1 }]; SMR.changed(); });
}
const stock = p => p.evaluate(() => SMR.S().sedes[SMR.S().sede].movs.filter(m => m.insumoId === 'ins1').reduce((s, m) => s + m.cant, 0));
async function devolver(p, v, { motivo = 'Mal preparado', destino = 'merma', rehacer = false } = {}) {
  await p.click(`[data-act="devolverAbrir"][data-p="${v.pedidos[0].id}"][data-i="0"]`); await p.waitForTimeout(200);
  await p.click(`#dev-ov .dev-mot label:has(input[value="${motivo}"])`); await p.check(`#dev-ov [name="devdest"][value="${destino}"]`);
  if (rehacer) await p.check('#dev-rehacer');
  await p.click('[data-act="devolverConfirmar"]'); await p.waitForTimeout(300);
}

test('un plato que se botó no se cobra y queda como merma con su motivo', async () => {
  const { page: p, errores, cerrar } = await abrirApp();
  try {
    await preparar(p); await sentarYPedir(p, 'Mesa Dev', { cuenta: false });
    let v = await visita(p, 'Mesa Dev'); const it = v.pedidos[0].items[0], total0 = v.pedidos.flatMap(x => x.items).reduce((s, i) => s + i.pre * i.q, 0);
    const s0 = await stock(p);
    await devolver(p, v);
    v = await visita(p, 'Mesa Dev');
    const total1 = v.pedidos.flatMap(x => x.items).reduce((s, i) => s + i.pre * i.q, 0);
    assert.equal(total1, total0 - it.pre, 'el plato devuelto sale de la cuenta');
    assert.deepEqual(v.pedidos[0].devs.map(x => [x.nom, x.q, x.motivo, x.destino]), [[it.nom, 1, 'Mal preparado', 'merma']]);
    assert.equal(Math.round((await stock(p)) * 1000), Math.round(s0 * 1000), 'el stock sigue descontado');
    const mermas = await p.evaluate(() => SMR.S().sedes[SMR.S().sede].movs.filter(m => m.tipo === 'merma'));
    assert.equal(mermas.length, 1); assert.equal(mermas[0].motivo, 'Plato devuelto: Mal preparado');
    await p.keyboard.press('Escape'); await p.click('[data-v="analitica"]'); await p.waitForTimeout(400);
    const card = await p.locator('#an-devs').innerText();
    assert.match(card, /Mal preparado/); assert.match(card, new RegExp(it.nom));
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('si no se alcanzó a preparar, los insumos vuelven al inventario', async () => {
  const { page: p, errores, cerrar } = await abrirApp();
  try {
    await preparar(p); const s0 = await stock(p);
    await sentarYPedir(p, 'Mesa Stock', { cuenta: false });
    const v = await visita(p, 'Mesa Stock'), q = v.pedidos.flatMap(x => x.items).reduce((s, i) => s + i.q, 0);
    await devolver(p, v, { motivo: 'Demora', destino: 'stock' });
    assert.equal(Math.round((await stock(p)) * 1000), Math.round((s0 - 0.1 * (q - 1)) * 1000));
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('"preparar uno nuevo" manda la reposición a cocina y la cuenta no cambia', async () => {
  const { page: p, errores, cerrar } = await abrirApp();
  try {
    await preparar(p); await sentarYPedir(p, 'Mesa Rehacer', { cuenta: false });
    let v = await visita(p, 'Mesa Rehacer'); const it = v.pedidos[0].items[0], n0 = v.pedidos.length;
    const total = x => x.pedidos.flatMap(y => y.items).reduce((s, i) => s + i.pre * i.q, 0), t0 = total(v);
    await devolver(p, v, { rehacer: true });
    v = await visita(p, 'Mesa Rehacer');
    assert.equal(v.pedidos.length, n0 + 1); const nuevo = v.pedidos.at(-1);
    assert.equal(nuevo.items[0].nom, it.nom); assert.match(nuevo.items[0].nota, /Reposición/);
    assert.equal(total(v), t0);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
