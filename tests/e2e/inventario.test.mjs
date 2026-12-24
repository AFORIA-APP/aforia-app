import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp, cerrarServidor } from '../lib.mjs';
after(cerrarServidor);

// Local Bar Piso 21 (modo local): carga 'pisco' con la compra indicada y da receta al Pisco sour.
async function preparar(p, compra) {
  await p.click('[data-s="piso21"]'); await p.waitForTimeout(3000);
  await p.evaluate(compra => { const d = SMR.S().sedes.piso21;
    d.insumos = [{ id: 'pisco', nombre: 'Pisco', unidad: 'l', minimo: 0.5, costo: 12000 }];
    d.movs = [{ id: 'c1', ts: 1, insumoId: 'pisco', tipo: 'compra', cant: compra }];
    d.carta.find(x => x.nom === 'Pisco sour').receta = [{ insumoId: 'pisco', cant: 0.09 }]; SMR.changed(); }, compra);
}
async function sentarConCarta(p, nombre) {
  const id = await p.evaluate(() => { const d = SMR.S().sedes.piso21, ocup = new Set(d.visitas.filter(v => !v.t.limpia).map(v => v.mesaId));
    return d.mesas.find(m => m.forma !== 'barra' && m.cap >= 2 && !ocup.has(m.id)).id; });
  await p.evaluate(id => SMR.abrirMesa(id), id); await p.waitForTimeout(300);
  await p.fill('#dr-nombre', nombre); await p.click('[data-act="sentar"]'); await p.waitForTimeout(300);
  await p.fill('#cart-q', 'pisco sour'); await p.locator('#cart-q').dispatchEvent('input'); await p.waitForTimeout(200);
}
const pisco = p => p.evaluate(() => { let s = 0; for (const m of SMR.S().sedes.piso21.movs) if (m.insumoId === 'pisco') s += m.cant; return Math.round(s * 1000) / 1000; });

test('enviar un pedido descuenta la receta y anular la visita la devuelve', async () => {
  const { page: p, errores, cerrar } = await abrirApp();
  try {
    await preparar(p, 1); await sentarConCarta(p, 'Mesa Inv');
    await p.click('#cart-prods .prod:has-text("Pisco sour")'); await p.click('#cart-prods .prod:has-text("Pisco sour")');
    await p.click('[data-act="enviarPedido"]'); await p.waitForTimeout(300);
    assert.equal(await pisco(p), 0.82);
    const movs = await p.evaluate(() => SMR.S().sedes.piso21.movs.filter(m => m.tipo === 'venta'));
    assert.equal(movs.length, 1); assert.equal(movs[0].usuario, 'Este equipo');
    await p.click('[data-act="anularVisita"]'); await p.waitForTimeout(300);
    assert.equal(await pisco(p), 1);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('producto sin stock aparece Agotado y se puede agregar confirmando', async () => {
  const { page: p, errores, cerrar } = await abrirApp();
  try {
    await preparar(p, 0.05); await sentarConCarta(p, 'Mesa Agotado');
    assert.match(await p.locator('#cart-prods .prod.agotado').innerText(), /Pisco sour[\s\S]*Agotado/);
    let dialogo = ''; p.removeAllListeners('dialog'); p.on('dialog', d => { dialogo = d.message(); d.accept(); });
    await p.click('#cart-prods .prod:has-text("Pisco sour")'); await p.waitForTimeout(200);
    assert.match(dialogo, /Sin stock suficiente de Pisco/);
    assert.equal(await p.locator('#cart-lines .cl').count(), 1);
    await p.click('[data-act="enviarPedido"]'); await p.waitForTimeout(300);
    assert.equal(await pisco(p), -0.04);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('avisa una vez cuando un insumo queda bajo el mínimo', async () => {
  const { page: p, cerrar } = await abrirApp();
  try {
    await preparar(p, 0.6); await sentarConCarta(p, 'Mesa Mínimo');
    await p.click('#cart-prods .prod:has-text("Pisco sour")'); await p.click('#cart-prods .prod:has-text("Pisco sour")');
    await p.click('[data-act="enviarPedido"]'); await p.waitForTimeout(200);
    assert.match(await p.locator('#toast').textContent(), /Queda poco: Pisco/);
  } finally { await cerrar(); }
});
