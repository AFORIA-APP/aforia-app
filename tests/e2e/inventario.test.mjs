import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp, cerrarServidor, registrarYCrearLocal } from '../lib.mjs';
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

async function crearPiscoConCompra(p) {
  await p.click('[data-v="inventario"]'); await p.waitForTimeout(200);
  await p.fill('#ins-nom', 'Pisco'); await p.selectOption('#ins-uni', 'l'); await p.fill('#ins-min', '0,5'); await p.click('[data-act="insAdd"]'); await p.waitForTimeout(150);
  await p.selectOption('#mov-tipo', 'compra'); await p.selectOption('#mov-ins', { label: 'Pisco' });
  await p.fill('#mov-cant', '2'); await p.fill('#mov-costo', '24000'); await p.click('[data-act="movAdd"]'); await p.waitForTimeout(150);
}

test('crear insumo, registrar compra con costo y ver el costo del plato', async () => {
  const { page: p, errores, cerrar } = await abrirApp();
  try {
    await p.click('[data-s="piso21"]'); await p.waitForTimeout(3000);
    await crearPiscoConCompra(p);
    const fila = p.locator('#inv-tabla tr:has-text("Pisco")');
    assert.match(await fila.innerText(), /\$12\.000/);
    assert.match(await fila.innerText(), /\b2\b/);
    await p.click('[data-v="config"]'); await p.waitForTimeout(200);
    const id = await p.evaluate(() => SMR.S().sedes.piso21.carta.find(x => x.nom === 'Pisco sour').id);
    await p.click(`[data-act="recetaAbrir"][data-id="${id}"]`); await p.waitForTimeout(150);
    await p.click('[data-act="recLinea"]'); await p.selectOption('#receta-ov .rec-ins >> nth=0', { label: 'Pisco (l)' });
    await p.fill('#receta-ov .rec-cant >> nth=0', '0,09'); await p.locator('#receta-ov .rec-cant >> nth=0').dispatchEvent('change'); await p.waitForTimeout(150);
    assert.match(await p.locator('#rec-costo').innerText(), /\$1\.080/);
    assert.deepEqual(await p.evaluate(id => SMR.S().sedes.piso21.carta.find(x => x.id === id).receta.map(l => l.cant), id), [0.09]);
    await p.keyboard.press('Escape');
    assert.match(await p.locator(`[data-act="recetaAbrir"][data-id="${id}"]`).innerText(), /1 insumo/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('conteo físico crea ajustes', async () => {
  const { page: p, errores, cerrar } = await abrirApp();
  try {
    await p.click('[data-s="piso21"]'); await p.waitForTimeout(3000);
    await crearPiscoConCompra(p);
    await p.click('[data-act="conteo"]'); await p.waitForTimeout(100);
    await p.fill('#inv-tabla .conteo-in >> nth=0', '1,7'); await p.click('[data-act="conteoGuardar"]'); await p.waitForTimeout(150);
    const aj = await p.evaluate(() => SMR.S().sedes.piso21.movs.filter(m => m.tipo === 'ajuste').map(m => [m.cant, m.motivo]));
    assert.deepEqual(aj, [[-0.3, 'Conteo físico']]);
    assert.match(await p.locator('#inv-tabla tr:has-text("Pisco")').innerText(), /1,7/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('analítica muestra margen', async () => {
  const { page: p, errores, cerrar } = await abrirApp();
  try {
    await preparar(p, 2);
    await p.evaluate(() => { const d = SMR.S().sedes.piso21; d.insumos[0].costo = 12000; d.carta.find(x => x.nom === 'Pisco sour').pre = 5900; SMR.changed(); });
    await sentarConCarta(p, 'Mesa Margen');
    await p.click('#cart-prods .prod:has-text("Pisco sour")'); await p.click('#cart-prods .prod:has-text("Pisco sour")');
    await p.click('[data-act="enviarPedido"]'); await p.waitForTimeout(200);
    await p.keyboard.press('Escape'); await p.click('[data-v="analitica"]'); await p.waitForTimeout(500);
    const fila = await p.locator('#tabla-margen tr:has-text("Pisco sour")').innerText();
    assert.match(fila, /\$1\.080/); assert.match(fila, /\$4\.820/); assert.match(fila, /82%/);
    assert.match(await p.locator('#v-analitica').innerText(), /Costos y márgenes/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('el cajero ve inventario pero no puede crear insumos', async () => {
  const { page: p, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p); await p.waitForTimeout(1500);
    await p.evaluate(() => { const db = window.__mockDb, n = db.tables.negocios[0];
      db.tables.miembros.push({ negocio_id: n.id, user_id: 'u-caja@test.cl', rol: 'cajero', email: 'caja@test.cl', creado: new Date().toISOString() });
      window.__mockPersist(); sessionStorage.removeItem('MOCK_USER'); });
    await p.reload(); await p.waitForTimeout(600);
    await p.fill('input[name=email]', 'caja@test.cl'); await p.fill('input[name=clave]', 'secreta123'); await p.click('[data-act="login"]'); await p.waitForTimeout(500);
    await p.click('[data-act="sede"]'); await p.waitForTimeout(2500);
    const nav = await p.evaluate(() => [...document.querySelectorAll('.nv')].filter(b => !b.hidden).map(b => b.dataset.v));
    assert.ok(nav.includes('inventario'));
    await p.click('[data-v="inventario"]'); await p.waitForTimeout(200);
    assert.equal(await p.locator('[data-act="insAdd"]').count(), 0);
    assert.equal(await p.locator('[data-act="movAdd"]').count(), 1, 'sí puede registrar movimientos');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('una receta con un insumo eliminado muestra "insumo eliminado" y no se cae', async () => {
  const { page: p, errores, cerrar } = await abrirApp();
  try {
    await preparar(p, 1);
    const id = await p.evaluate(() => { const d = SMR.S().sedes.piso21; d.insumos = []; SMR.changed(); return d.carta.find(x => x.nom === 'Pisco sour').id; });
    await p.click('[data-v="inventario"]'); await p.waitForTimeout(150);
    assert.match(await p.locator('#v-inventario').innerText(), /insumo eliminado/, 'el historial conserva el movimiento');
    await p.click('[data-v="config"]'); await p.waitForTimeout(150);
    await p.click(`[data-act="recetaAbrir"][data-id="${id}"]`); await p.waitForTimeout(150);
    assert.match(await p.locator('#receta-ov').innerText(), /insumo eliminado/);
    assert.match(await p.locator('#rec-costo').innerText(), /Costo \$0/);
    await p.click('[data-act="recCerrar"]');
    await sentarConCarta(p, 'Mesa Sin Insumo'); await p.click('#cart-prods .prod:has-text("Pisco sour")'); await p.click('[data-act="enviarPedido"]'); await p.waitForTimeout(200);
    assert.equal(await p.evaluate(() => SMR.S().sedes.piso21.movs.filter(m => m.tipo === 'venta').length), 0);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

// Modo nube: insumo con compra y receta en el primer producto "pisco sour" de la carta del local.
async function prepararNube(p) {
  await p.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede];
    d.insumos.push({ id: 'pisco', nombre: 'Pisco', unidad: 'l', minimo: 0.5, costo: 12000 });
    d.movs.push({ id: 'c1', ts: Date.now(), insumoId: 'pisco', tipo: 'compra', cant: 1 });
    d.carta.push({ id: 'ps-nube', nom: 'Pisco sour nube', cat: 'Bebidas', est: 'barra', pre: 5900, prep: 3, receta: [{ insumoId: 'pisco', cant: 0.09 }] }); SMR.changed(); });
  const id = await p.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede]; return d.mesas.find(m => m.forma !== 'barra' && m.cap >= 2).id; });
  await p.evaluate(id => SMR.abrirMesa(id), id); await p.waitForTimeout(300);
  await p.fill('#dr-nombre', 'Mesa Nube'); await p.click('[data-act="sentar"]'); await p.waitForTimeout(300);
  await p.fill('#cart-q', 'pisco sour nube'); await p.waitForTimeout(200);
  await p.click('#cart-prods .prod >> nth=0'); await p.click('[data-act="enviarPedido"]'); await p.waitForTimeout(300);
}
const esperarSync = p => p.waitForFunction(() => document.querySelector('#sync-st')?.textContent === '☁️ Sincronizado', null, { timeout: 15000 });

test('inventario se sincroniza en la nube', async () => {
  const { page: p, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p); await esperarSync(p);
    await prepararNube(p); await p.waitForTimeout(1200); await esperarSync(p);
    const t = await p.evaluate(() => JSON.parse(localStorage.MOCK_DB).tables);
    assert.equal(t.insumos.length, 1);
    const ped = await p.evaluate(() => SMR.S().sedes[SMR.S().sede].visitas.find(v => v.nombre === 'Mesa Nube').pedidos[0].id);
    assert.ok(t.movimientos.some(r => r.id === `v_${ped}_pisco` && r.data.cant === -0.09), 'el movimiento de venta está en la nube');
    await p.reload(); await p.waitForTimeout(800); await p.click('[data-act="sede"]'); await p.waitForTimeout(2500);
    assert.equal(await p.evaluate(() => { let s = 0; for (const m of SMR.S().sedes[SMR.S().sede].movs) s += m.cant; return Math.round(s * 1000) / 1000; }), 0.91);
    assert.equal(await p.evaluate(() => SMR.S().sedes[SMR.S().sede].carta.find(x => x.id === 'ps-nube').receta[0].cant), 0.09);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('sin la migración 004 la app sigue funcionando', async () => {
  const { page: p, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await p.evaluate(() => sessionStorage.setItem('MOCK_SIN_TABLAS', 'insumos,movimientos'));
    await registrarYCrearLocal(p); await esperarSync(p);
    await prepararNube(p); await p.waitForTimeout(1200); await esperarSync(p);
    const t = await p.evaluate(() => JSON.parse(localStorage.MOCK_DB).tables);
    assert.ok(t.visitas.some(r => r.data.nombre === 'Mesa Nube'), 'la visita se sincroniza igual');
    await p.click('[data-v="inventario"]'); await p.waitForTimeout(200);
    assert.match(await p.locator('#v-inventario').innerText(), /se guarda solo en este equipo hasta ejecutar supabase\/migraciones\/004_inventario\.sql/);
    await p.waitForTimeout(2500);                                   // deja guardar la copia local
    await p.reload(); await p.waitForTimeout(800); await p.click('[data-act="sede"]'); await p.waitForTimeout(2500);
    assert.deepEqual(await p.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede]; return [d.insumos.length, d.movs.length]; }), [1, 2], 'tras recargar, el inventario sigue en este equipo');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('sin la migración 004, abrir sin internet y reconectar no deja la sincronización en error', async () => {
  const { page: p, ctx, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await p.evaluate(() => sessionStorage.setItem('MOCK_SIN_TABLAS', 'insumos,movimientos'));
    await registrarYCrearLocal(p); await esperarSync(p);
    await prepararNube(p); await p.waitForTimeout(2500); await esperarSync(p);
    await p.evaluate(() => sessionStorage.setItem('MOCK_OFFLINE', '1')); await ctx.setOffline(true);
    await p.reload(); await p.waitForTimeout(1200); await p.click('[data-act="sede"]'); await p.waitForTimeout(2500);
    await p.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede]; d.movs.push({ id: 'm-off', ts: Date.now(), insumoId: 'pisco', tipo: 'merma', cant: -0.1 }); SMR.changed(); });
    await p.waitForTimeout(800);
    await p.evaluate(() => sessionStorage.removeItem('MOCK_OFFLINE')); await ctx.setOffline(false);
    await esperarSync(p);
    assert.equal(await p.evaluate(() => SMR.S().sedes[SMR.S().sede].movs.length), 3, 'el inventario local se conserva');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
