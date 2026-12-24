import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { celular, mesaFn, cerrarServidor, sentarMesa, sincronizado, prepararQR as preparar, pedirDesdeCelular } from '../lib.mjs';

after(cerrarServidor);


test('al sentar la mesa se ve su código', async () => {
  const { page: p, errores, cerrar } = await preparar();
  try {
    const info = await sentarMesa(p);
    assert.match(info.codigo, /^\d{4}$/);
    assert.match(await p.textContent('#dr-body'), new RegExp(`Código para pedir: ?${info.codigo}`));
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('una solicitud del celular aparece en vivo con sus alertas, el aviso de Sala y el brillo', async () => {
  const { page: p, cel, errores, cerrar } = await preparar();
  try {
    const info = await sentarMesa(p);
    await p.keyboard.press('Escape');
    assert.equal(await p.isVisible('#qr-aviso'), false, 'sin solicitudes no hay aviso');
    const r = await pedirDesdeCelular(cel, info, [{ pid: info.prod[0], q: 6, nota: 'bien helado' }], { nota: 'Alergia al maní' });
    assert.equal(r.status, 200, JSON.stringify(r));
    await p.waitForSelector('#qr-aviso:not([hidden])', { timeout: 3000 });
    assert.match(await p.textContent('#qr-aviso'), /1 solicitud/);
    assert.equal(await p.evaluate(m => SMR.solPendMesa(m), info.m), 1);
    await p.click('#qr-aviso'); await p.waitForTimeout(400);
    const txt = await p.textContent('#dr-sol');
    assert.match(txt, /Solicitudes del QR/); assert.match(txt, /6× /); assert.match(txt, /bien helado/); assert.match(txt, /Alergia al maní/);
    assert.match(txt, /5 o más de /);
    const llam = await mesaFn(cel, { accion: 'llamar', l: info.l, m: info.m, codigo: info.codigo, disp: 'cel-A', tipo: 'mozo' });
    assert.equal(llam.status, 200);
    await p.waitForFunction(() => /1 llamado/.test(document.querySelector('#qr-aviso').textContent), null, { timeout: 3000 });
    assert.match(await p.textContent('#dr-sol'), /Llamar al garzón/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('las solicitudes nunca se suben desde la app', async () => {
  const { page: p, cel, errores, cerrar } = await preparar();
  try {
    const info = await sentarMesa(p);
    assert.equal((await pedirDesdeCelular(cel, info, [{ pid: info.prod[0], q: 1 }])).status, 200);
    await p.waitForSelector('#qr-aviso:not([hidden])', { timeout: 3000 });
    await p.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede]; d.solicitudes[0].estado = 'confirmada'; SMR.changed(); });
    await p.waitForTimeout(1500);
    const calls = await p.evaluate(() => window.__mockCalls);
    assert.ok(!calls.some(c => /^(upsert|insert|update|delete):solicitudes$/.test(c)), calls.filter(c => /solicitudes/.test(c)).join(','));
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

// Inventario de prueba: un insumo con 10 kg y todas las recetas usando 0,1 kg.
async function conInventario(p) {
  await p.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede];
    d.insumos = [{ id: 'ins1', nombre: 'Base', unidad: 'kg', minimo: 0, costo: 10000 }];
    d.movs = [{ id: 'c1', ts: 1, insumoId: 'ins1', tipo: 'compra', cant: 10 }];
    for (const x of d.carta) x.receta = [{ insumoId: 'ins1', cant: 0.1 }]; SMR.changed(); });
  await sincronizado(p);
}
const solicitudes = p => p.evaluate(() => SMR.S().sedes[SMR.S().sede].solicitudes);
const visitaDe = (p, id) => p.evaluate(id => SMR.S().sedes[SMR.S().sede].visitas.find(v => v.id === id), id);
async function conSolicitud(items, { inventario = false } = {}) {
  const app = await preparar(); const { page: p, cel } = app;
  if (inventario) await conInventario(p);
  const info = await sentarMesa(p);
  const r = await pedirDesdeCelular(cel, info, items(info)); assert.equal(r.status, 200, JSON.stringify(r));
  await p.waitForSelector('#dr-sol .sol', { timeout: 3000 });
  return { ...app, info, sol: r.solicitud };
}
const progreso = async (cel, info) => (await mesaFn(cel, { accion: 'estado', l: info.l, m: info.m, codigo: info.codigo, disp: 'cel-A' })).solicitudes.map(s => s.progreso);

test('confirmar crea el pedido en cocina y descuenta inventario', async () => {
  const { page: p, cel, info, sol, errores, cerrar } = await conSolicitud(i => [{ pid: i.prod[0], q: 2, nota: 'sin hielo' }], { inventario: true });
  try {
    await p.click(`[data-act="solConfirmar"][data-s="${sol.id}"]`); await p.waitForTimeout(600);
    const v = await visitaDe(p, info.visitaId), ped = v.pedidos.at(-1);
    assert.equal(v.pedidos.length, 1); assert.equal(ped.origen, 'qr'); assert.equal(ped.solicitudId, sol.id);
    assert.deepEqual(ped.items.map(i => [i.pid, i.q, i.nota]), [[info.prod[0], 2, 'sin hielo']]);
    assert.ok(ped.est, 'tiene estación');
    const s = (await solicitudes(p)).find(x => x.id === sol.id);
    assert.equal(s.estado, 'confirmada'); assert.equal(s.pedidoId, ped.id); assert.equal(s.por, 'dueno@test.cl');
    const venta = await p.evaluate(id => SMR.S().sedes[SMR.S().sede].movs.filter(m => m.tipo === 'venta' && m.pedidoId === id).reduce((a, m) => a + m.cant, 0), ped.id);
    assert.equal(Math.round(venta * 10) / 10, -0.2);
    assert.equal(await p.isVisible('#qr-aviso'), false); assert.equal(await p.evaluate(m => SMR.solPendMesa(m), info.m), 0);
    await sincronizado(p);
    assert.deepEqual(await progreso(cel, info), ['preparacion']);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('ajustar cantidades antes de confirmar', async () => {
  const { page: p, info, sol, errores, cerrar } = await conSolicitud(i => [{ pid: i.prod[0], q: 3 }, { pid: i.prod[1], q: 1 }]);
  try {
    await p.click(`[data-act="solMenos"][data-s="${sol.id}"][data-i="0"]`);
    await p.click(`[data-act="solQuitar"][data-s="${sol.id}"][data-i="1"]`);
    assert.match(await p.textContent(`#dr-sol .sol[data-s="${sol.id}"]`), /2× /);
    await p.click(`[data-act="solConfirmar"][data-s="${sol.id}"]`); await p.waitForTimeout(600);
    const v = await visitaDe(p, info.visitaId);
    assert.deepEqual(v.pedidos.flatMap(x => x.items).map(i => [i.pid, i.q]), [[info.prod[0], 2]]);
    const s = (await solicitudes(p)).find(x => x.id === sol.id);
    assert.equal(s.ajustada, true); assert.deepEqual(s.items.map(i => i.q), [2]);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('rechazar con motivo', async () => {
  const { page: p, cel, info, sol, errores, cerrar } = await conSolicitud(i => [{ pid: i.prod[0], q: 1 }]);
  try {
    await p.click(`[data-act="solRechazar"][data-s="${sol.id}"]`); await p.waitForSelector('#solrech-ov:not([hidden])');
    await p.click('#solrech-ov label:has(input[value="Pedido duplicado"])');
    await p.click('[data-act="solRechazarConfirmar"]'); await p.waitForTimeout(600);
    assert.equal(await p.isVisible('#solrech-ov'), false);
    const s = (await solicitudes(p)).find(x => x.id === sol.id);
    assert.deepEqual([s.estado, s.motivo], ['rechazada', 'Pedido duplicado']);
    assert.equal((await visitaDe(p, info.visitaId)).pedidos.length, 0);
    assert.deepEqual(await progreso(cel, info), ['rechazado']);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('si el cliente editó, se muestra la versión nueva y no se crea el pedido', async () => {
  const { page: p, cel, info, sol, errores, cerrar } = await conSolicitud(i => [{ pid: i.prod[0], q: 1 }]);
  try {
    await p.evaluate(() => { window.__mockSync = () => {}; }); // el garzón no alcanza a ver el cambio en vivo
    const e = await mesaFn(cel, { accion: 'editar', l: info.l, m: info.m, codigo: info.codigo, disp: 'cel-A', id: sol.id, version: 1, items: [{ pid: info.prod[0], q: 4 }] });
    assert.equal(e.status, 200, JSON.stringify(e));
    await p.click(`[data-act="solConfirmar"][data-s="${sol.id}"]`); await p.waitForTimeout(600);
    assert.equal((await visitaDe(p, info.visitaId)).pedidos.length, 0);
    const s = (await solicitudes(p)).find(x => x.id === sol.id);
    assert.deepEqual([s.estado, s.version, s.items[0].q], ['pendiente', 2, 4]);
    assert.match(await p.textContent('#toast'), /El cliente cambió su pedido/);
    assert.match(await p.textContent(`#dr-sol .sol[data-s="${sol.id}"]`), /4× /);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('atender un llamado apaga el aviso y el brillo', async () => {
  const { page: p, cel, errores, cerrar } = await preparar();
  try {
    const info = await sentarMesa(p);
    const r = await mesaFn(cel, { accion: 'llamar', l: info.l, m: info.m, codigo: info.codigo, disp: 'cel-A', tipo: 'cuenta' });
    await p.waitForSelector('#dr-sol .sol', { timeout: 3000 });
    assert.equal(await p.evaluate(m => SMR.solPendMesa(m), info.m), 1);
    await p.click(`[data-act="solAtender"][data-s="${r.solicitud.id}"]`); await p.waitForTimeout(600);
    assert.equal(await p.evaluate(m => SMR.solPendMesa(m), info.m), 0);
    assert.equal(await p.isVisible('#qr-aviso'), false); assert.equal(await p.isVisible('#dr-sol'), false);
    assert.equal((await solicitudes(p))[0].estado, 'atendida');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('la hoja de QR tiene una por mesa con la dirección correcta', async () => {
  const { page: p, ctx, errores, cerrar } = await preparar();
  try {
    await p.click('[data-v="config"]'); await p.waitForSelector('#cfg-qr');
    const [hoja] = await Promise.all([ctx.waitForEvent('page'), p.click('[data-act="qrImprimir"]')]);
    await hoja.waitForSelector('.qr svg');
    const { l, mesas } = await p.evaluate(() => ({ l: SMR.Nube.local.id, mesas: SMR.S().sedes[SMR.S().sede].mesas.map(m => m.id) }));
    const qrs = await hoja.$$eval('.qr', xs => xs.map(x => ({ url: x.dataset.url, svg: !!x.querySelector('svg rect, svg path'), txt: x.textContent })));
    assert.equal(qrs.length, mesas.length);
    const base = new URL('mesa.html', p.url());
    for (const [i, q] of qrs.entries()) {
      const u = new URL(q.url);
      assert.equal(u.origin + u.pathname, base.origin + base.pathname);
      assert.equal(u.searchParams.get('l'), l); assert.equal(u.searchParams.get('m'), mesas[i]);
      assert.ok(q.svg, 'dibuja el QR'); assert.match(q.txt, /Escanea para pedir/);
    }
    // El dibujo corresponde a la dirección: se vuelve a generar con la misma librería y se compara.
    const dibujo = await hoja.$eval('.qr .cod path', x => x.getAttribute('d'));
    const esperado = await p.evaluate(u => { const q = qrcode(0, 'M'); q.addData(u); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }).match(/ d="([^"]+)"/)[1]; }, qrs[0].url);
    assert.equal(dibujo, esperado);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('sin código, el panel no lo muestra y el celular pide sin código', async () => {
  const { page: p, cel, errores, cerrar } = await preparar();
  try {
    await p.click('[data-v="config"]'); await p.waitForSelector('#qr-codigo');
    assert.equal(await p.isChecked('#qr-codigo'), true, 'por defecto se pide');
    await p.uncheck('#qr-codigo'); await p.waitForTimeout(200);
    assert.equal(await p.evaluate(() => SMR.S().sedes[SMR.S().sede].config.qrCodigo), false);
    await p.click('[data-v="sala"]'); await p.waitForTimeout(300);
    const info = await sentarMesa(p);
    assert.equal(await p.locator('.cod-qr').count(), 0);
    const carta = await mesaFn(cel, { accion: 'carta', l: info.l, m: info.m, disp: 'cel-A' });
    assert.equal(carta.pideCodigo, false);
    const r = await mesaFn(cel, { accion: 'enviar', l: info.l, m: info.m, disp: 'cel-A', items: [{ pid: info.prod[0], q: 1 }] });
    assert.equal(r.status, 200, JSON.stringify(r));
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Analítica muestra los pedidos por QR', async () => {
  const { page: p, cel, errores, cerrar } = await preparar();
  try {
    const info = await sentarMesa(p);
    const a = await pedirDesdeCelular(cel, info, [{ pid: info.prod[0], q: 1 }]);
    await p.waitForSelector(`[data-act="solConfirmar"][data-s="${a.solicitud.id}"]`, { timeout: 3000 });
    await p.click(`[data-act="solConfirmar"][data-s="${a.solicitud.id}"]`); await p.waitForTimeout(600); await sincronizado(p);
    const b = await pedirDesdeCelular(cel, info, [{ pid: info.prod[1], q: 1 }]);
    await p.waitForSelector(`[data-act="solRechazar"][data-s="${b.solicitud.id}"]`, { timeout: 3000 });
    await p.click(`[data-act="solRechazar"][data-s="${b.solicitud.id}"]`);
    await p.click('#solrech-ov label:has(input[value="Mesa equivocada"])'); await p.click('[data-act="solRechazarConfirmar"]'); await p.waitForTimeout(600);
    await p.keyboard.press('Escape'); await p.click('[data-v="analitica"]'); await p.waitForTimeout(400);
    const card = await p.locator('#an-qr').innerText();
    assert.match(card, /Pedidos por QR/);
    assert.match(card, /Solicitudes\s*2/i); assert.match(card, /Confirmadas\s*1/i);
    assert.match(card, /Mesa equivocada\s*1/);
    assert.match(card, /100\s*%/, 'el único pedido de la cocina vino del QR');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
