import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp, registrarYCrearLocal, celular, mesaFn, cerrarServidor } from '../lib.mjs';

after(cerrarServidor);

// Sienta una mesa (sin pedir) y devuelve lo que necesita el celular para pedir.
export async function sentarMesa(p, nombre = 'Mesa QR', pax = 2) {
  const id = await p.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede]; const ocup = new Set(d.visitas.filter(v => !v.t.limpia).map(v => v.mesaId));
    return d.mesas.find(m => m.forma !== 'barra' && m.cap >= 2 && !ocup.has(m.id)).id; });
  await p.evaluate(id => SMR.abrirMesa(id), id); await p.waitForTimeout(300);
  await p.fill('#dr-pax', String(pax)); await p.fill('#dr-nombre', nombre); await p.click('[data-act="sentar"]'); await p.waitForTimeout(400);
  await sincronizado(p);
  return p.evaluate(({ id, nombre }) => { const d = SMR.S().sedes[SMR.S().sede], v = d.visitas.find(x => x.nombre === nombre);
    return { l: SMR.Nube.local.id, m: id, codigo: v.codigo, visitaId: v.id, prod: d.carta.filter(x => x.activo !== false).map(x => x.id) }; }, { id, nombre });
}
// Espera a que la app suba sus cambios a la base (simulada), para que el celular vea la mesa abierta.
export const sincronizado = p => p.waitForFunction(() => !SMR.Nube.pendiente() && !/Guardando/.test(document.querySelector('#sync-st')?.textContent || ''), null, { timeout: 5000 });
export async function preparar() {
  const app = await abrirApp({ nube: true });
  await registrarYCrearLocal(app.page);
  app.cel = await celular(app.ctx, app.url);
  return app;
}
export const pedirDesdeCelular = (cel, info, items, extra = {}) => mesaFn(cel, { accion: 'enviar', l: info.l, m: info.m, codigo: info.codigo, disp: 'cel-A', items, ...extra });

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
