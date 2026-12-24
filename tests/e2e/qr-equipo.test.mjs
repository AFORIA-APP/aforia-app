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
