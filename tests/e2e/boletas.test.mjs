import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp, cerrarServidor, registrarYCrearLocal, sentarYPedir, visita } from '../lib.mjs';

after(cerrarServidor);
const CLAVE = '928e15a2d14d4a6292345f04960f4bd3';
const cfg = p => p.evaluate(() => SMR.S().sedes[SMR.S().sede].config.boleta);

export async function conectarOpenFactura(p) {
  await p.click('[data-v="config"]'); await p.waitForTimeout(200);
  await p.check('[data-chg="bolModo"][value="proveedor"]'); await p.waitForTimeout(200);
  await p.fill('#bol-clave', `  ${CLAVE} `); await p.click('[data-act="bolConectar"]'); await p.waitForTimeout(500);
}

test('conectar OpenFactura con una sola clave completa los datos del emisor', async () => {
  const { page: p, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p); await conectarOpenFactura(p);
    const card = await p.locator('#cfg-boleta').innerText();
    assert.match(card, /Conectado a OpenFactura/); assert.match(card, /HAULMER CHILE SPA/); assert.match(card, /76795561-8/); assert.match(card, /Pruebas/);
    const c = await cfg(p); assert.equal(c.modo, 'proveedor'); assert.equal(c.conectado, true); assert.equal(c.emisor.rut, '76795561-8');
    assert.ok(!(await p.evaluate(() => JSON.stringify(SMR.S()))).includes(CLAVE), 'la clave no queda en los datos del local');
    assert.equal(await p.inputValue('#bol-clave').catch(() => ''), '');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('una clave mala muestra un mensaje claro y no conecta', async () => {
  const { page: p, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p);
    await p.click('[data-v="config"]'); await p.check('[data-chg="bolModo"][value="proveedor"]'); await p.waitForTimeout(200);
    await p.fill('#bol-clave', 'mala'); await p.click('[data-act="bolConectar"]'); await p.waitForTimeout(400);
    assert.match(await p.locator('#toast').innerText(), /La clave no es válida/);
    assert.notEqual((await cfg(p)).conectado, true);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('un proveedor que aún no conectamos ofrece seguir con "Emito en otro sistema"', async () => {
  const { page: p, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p);
    await p.click('[data-v="config"]'); await p.check('[data-chg="bolModo"][value="proveedor"]'); await p.waitForTimeout(200);
    await p.selectOption('#bol-prov', 'bsale'); await p.waitForTimeout(200);
    assert.match(await p.locator('#cfg-boleta').innerText(), /Todavía no conectamos Bsale/);
    assert.equal((await cfg(p)).pedido, 'bsale');
    await p.click('[data-act="bolUsarExterno"]'); await p.waitForTimeout(200);
    assert.equal((await cfg(p)).modo, 'externo');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('sin iniciar sesión, conectar un proveedor no está disponible', async () => {
  const { page: p, errores, cerrar } = await abrirApp();
  try {
    await p.click('[data-s="piso21"]'); await p.waitForTimeout(2500);
    await p.click('[data-v="config"]'); await p.waitForTimeout(200);
    assert.equal(await p.locator('[data-chg="bolModo"][value="proveedor"]').isDisabled(), true);
    assert.match(await p.locator('#cfg-boleta').innerText(), /Necesita iniciar sesión/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

const emitidos = p => p.evaluate(() => window.__bol.calls.filter(c => c.accion === 'emitir'));

test('al cobrar se emite la boleta real y se envía al correo del cliente', async () => {
  const { page: p, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p); await conectarOpenFactura(p);
    await p.click('[data-v="sala"]'); await sentarYPedir(p, 'Mesa Bol');
    await p.fill('#pg-correo', 'ana@test.cl'); await p.locator('#pg-correo').dispatchEvent('change');
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(700);
    const v = await visita(p, 'Mesa Bol'), em = await emitidos(p);
    assert.equal(em.length, 1); assert.equal(em[0].doc.tipo, 39); assert.equal(em[0].doc.total, v.total);
    assert.equal(em[0].doc.correo, 'ana@test.cl'); assert.equal(em[0].llave, v.id + '-39');
    assert.ok(!('propina' in em[0].doc));
    assert.equal(v.boleta.estado, 'emitida'); assert.equal(v.boleta.folio, 752954); assert.equal(v.boleta.prueba, true);
    const ov = await p.locator('#boleta-ov').innerText();
    assert.match(ov, /N° 752954/); assert.match(ov, /PRUEBA/); assert.match(ov, /HAULMER CHILE SPA/); assert.match(ov, /ana@test\.cl/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('factura: el RUT se valida y los datos de la empresa se completan solos', async () => {
  const { page: p, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p); await conectarOpenFactura(p);
    await p.click('[data-v="sala"]'); await sentarYPedir(p, 'Mesa Fac');
    await p.check('#pg-factura'); await p.waitForTimeout(150);
    await p.fill('#pg-rut', '76430498-4'); await p.click('[data-act="bolBuscarRut"]'); await p.waitForTimeout(250);
    assert.match(await p.locator('#toast').innerText(), /RUT no válido/);
    assert.equal((await p.evaluate(() => window.__bol.calls.filter(c => c.accion === 'contribuyente'))).length, 0);
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(250);
    assert.match(await p.locator('#toast').innerText(), /RUT de la empresa/);
    assert.equal((await visita(p, 'Mesa Fac')).t.pago, undefined);
    await p.fill('#pg-rut', '76.430.498-5'); await p.click('[data-act="bolBuscarRut"]'); await p.waitForTimeout(300);
    assert.match(await p.locator('#pg-receptor').innerText(), /HOSTY SPA/);
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(700);
    const v = await visita(p, 'Mesa Fac'), [e] = await emitidos(p);
    assert.equal(e.doc.tipo, 33); assert.equal(e.doc.receptor.rut, '76430498-5'); assert.equal(e.llave, v.id + '-33');
    assert.equal(v.boleta.tipo, 33); assert.equal(v.boleta.receptor.razon, 'HOSTY SPA');
    assert.match(await p.locator('#boleta-ov').innerText(), /FACTURA ELECTRÓNICA/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('"Emito en otro sistema": se anota el N° de boleta sin llamar a ningún proveedor', async () => {
  const { page: p, errores, cerrar } = await abrirApp();
  try {
    await p.click('[data-s="piso21"]'); await p.waitForTimeout(2500);
    await p.click('[data-v="config"]'); await p.check('[data-chg="bolModo"][value="externo"]'); await p.waitForTimeout(150);
    await p.click('[data-v="sala"]'); await sentarYPedir(p, 'Mesa Ext');
    await p.fill('#pg-folio', '1234'); await p.locator('#pg-folio').dispatchEvent('change');
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(400);
    const v = await visita(p, 'Mesa Ext');
    assert.equal(v.boleta.modo, 'externo'); assert.equal(v.boleta.folio, 1234); assert.equal(v.boleta.estado, 'emitida');
    assert.match(await p.locator('#boleta-ov').innerText(), /N° 1234/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('una cuenta de $0 no genera boleta', async () => {
  const { page: p, errores, cerrar } = await abrirApp();
  try {
    await p.click('[data-s="piso21"]'); await p.waitForTimeout(2500);
    await p.evaluate(() => { for (const x of SMR.S().sedes[SMR.S().sede].carta) x.pre = 0; });
    await p.click('[data-v="config"]'); await p.click('[data-v="sala"]'); await sentarYPedir(p, 'Mesa Cero');
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(400);
    const v = await visita(p, 'Mesa Cero');
    assert.ok(v.t.pago); assert.equal(v.boleta, undefined);
    assert.equal(await p.locator('#boleta-ov').isHidden(), true);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

async function sinRed(ctx, p) { await p.evaluate(() => sessionStorage.setItem('MOCK_OFFLINE', '1')); await ctx.setOffline(true); }
async function conRed(ctx, p) { await p.evaluate(() => sessionStorage.removeItem('MOCK_OFFLINE')); await ctx.setOffline(false); }

test('si el proveedor falla, la boleta queda pendiente, el pago se guarda y se reintenta desde Caja', async () => {
  const { page: p, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p); await conectarOpenFactura(p);
    await p.evaluate(() => { window.__bol.fallar = { status: 502, reintentar: true }; });
    await p.click('[data-v="sala"]'); await sentarYPedir(p, 'Mesa Falla');
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(600);
    let v = await visita(p, 'Mesa Falla');
    assert.ok(v.t.pago, 'el pago queda registrado'); assert.equal(v.boleta.estado, 'pendiente');
    const t = await p.locator('#toast').innerText(); assert.match(t, /La boleta quedó pendiente/); assert.match(t, /se reintentará/);
    assert.match(await p.locator('#boleta-ov').innerText(), /Quedó pendiente/);
    await p.click('[data-act="bolCerrar"]'); await p.keyboard.press('Escape');
    await p.click('[data-v="caja"]'); await p.waitForTimeout(300);
    const caja = await p.locator('#bol-pendientes').innerText();
    assert.match(caja, /Mesa Falla/); assert.match(caja, /ocupado/);
    await p.evaluate(() => { window.__bol.fallar = null; });
    await p.click('#bol-pendientes [data-act="bolReintentarTodas"]'); await p.waitForTimeout(800);
    v = await visita(p, 'Mesa Falla');
    assert.equal(v.boleta.estado, 'emitida'); assert.ok(v.boleta.folio > 0);
    assert.equal(await p.locator('#bol-pendientes').count(), 0);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('cerrar la caja con boletas pendientes avisa antes', async () => {
  const { page: p, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p); await conectarOpenFactura(p);
    await p.click('[data-v="caja"]'); await p.click('[data-act="cajaAbrir"]'); await p.waitForTimeout(200);
    await p.evaluate(() => { window.__bol.fallar = { status: 400, reintentar: false, error: 'Los montos no cuadran: MntNeto' }; });
    await p.click('[data-v="sala"]'); await sentarYPedir(p, 'Mesa Pend');
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(600);
    await p.click('[data-act="bolCerrar"]'); await p.keyboard.press('Escape');
    await p.click('[data-v="caja"]'); await p.waitForTimeout(300);
    assert.match(await p.locator('#bol-pendientes').innerText(), /Los montos no cuadran/);
    await p.fill('#cj-contado', '0');
    p.removeAllListeners('dialog'); let msg = '';
    p.once('dialog', d => { msg = d.message(); d.dismiss(); });
    await p.click('[data-act="cajaCerrar"]'); await p.waitForTimeout(300);
    assert.match(msg, /Quedan 1 boleta\(s\) pendiente\(s\)/);
    assert.ok(await p.evaluate(() => SMR.S().sedes[SMR.S().sede].cajas.some(c => !c.cierre)), 'la caja sigue abierta');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('sin internet la boleta queda pendiente y se emite sola al volver la red', async () => {
  const { page: p, ctx, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p); await conectarOpenFactura(p);
    await p.click('[data-v="sala"]'); await sentarYPedir(p, 'Mesa SinRed');
    await sinRed(ctx, p);
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(600);
    let v = await visita(p, 'Mesa SinRed');
    assert.ok(v.t.pago); assert.equal(v.boleta.estado, 'pendiente');
    assert.equal((await emitidos(p)).length, 0);
    await conRed(ctx, p); await p.waitForTimeout(2500);
    v = await visita(p, 'Mesa SinRed'); const em = await emitidos(p);
    assert.equal(v.boleta.estado, 'emitida'); assert.equal(em.length, 1); assert.equal(em[0].llave, v.id + '-39');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('anular una boleta emite la nota de crédito y bloquea borrar la visita', async () => {
  const { page: p, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p); await conectarOpenFactura(p);
    await p.click('[data-v="sala"]'); await sentarYPedir(p, 'Mesa Anula');
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(700);
    let v = await visita(p, 'Mesa Anula');
    await p.click('[data-act="bolCerrar"]');
    await p.click(`[data-act="anularVisita"][data-id="${v.id}"]`); await p.waitForTimeout(300);
    assert.match(await p.locator('#toast').innerText(), /Primero anula la boleta/);
    assert.ok(await visita(p, 'Mesa Anula'), 'la visita no se borra');
    await p.click('[data-act="verBoleta"]'); await p.waitForTimeout(200);
    await p.click('#boleta-ov [data-act="bolAnular"]'); await p.waitForTimeout(700);
    v = await visita(p, 'Mesa Anula');
    const nc = (await emitidos(p)).find(c => c.doc.tipo === 61);
    assert.ok(nc, 'se pidió la nota de crédito');
    assert.deepEqual([nc.doc.referencia.tipo, nc.doc.referencia.folio], [39, 752954]); assert.equal(nc.llave, v.id + '-61'); assert.equal(nc.doc.total, v.boleta.total);
    assert.equal(v.nota.estado, 'emitida'); assert.ok(v.nota.folio > 0);
    assert.match(await p.locator('#boleta-ov').innerText(), /Anulada con nota de crédito N° \d+/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('el mesero no ve el botón para anular boletas', async () => {
  const { page: p, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p); await conectarOpenFactura(p);
    await p.click('[data-v="sala"]'); await sentarYPedir(p, 'Mesa Mesero');
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(700);
    await p.click('[data-act="bolCerrar"]');
    await p.evaluate(() => { SMR.Nube.rol = 'mesero'; });
    await p.click('[data-act="verBoleta"]'); await p.waitForTimeout(200);
    assert.equal(await p.locator('#boleta-ov [data-act="bolAnular"]').count(), 0);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Caja lista los documentos de hoy y abre la boleta de una mesa ya liberada', async () => {
  const { page: p, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p); await conectarOpenFactura(p);
    await p.click('[data-v="sala"]'); await sentarYPedir(p, 'Mesa Ida');
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(700); await p.click('[data-act="bolCerrar"]');
    await p.click('[data-act="liberar"]'); await p.waitForTimeout(200); await p.keyboard.press('Escape');
    await p.click('[data-v="caja"]'); await p.waitForTimeout(300);
    const t = await p.locator('#bol-docs').innerText(); assert.match(t, /Mesa Ida/); assert.match(t, /752954/);
    await p.click('#bol-docs [data-act="bolVer"]'); await p.waitForTimeout(200);
    assert.match(await p.locator('#boleta-ov').innerText(), /N° 752954/);
    assert.equal(await p.locator('#boleta-ov [data-act="bolAnular"]').count(), 1);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

const DIA = 25 * 3600e3;
test('pasadas 24 horas de un envío en duda, el reintento busca la boleta antes de emitir otra', async () => {
  const { page: p, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p); await conectarOpenFactura(p);
    await p.evaluate(() => { window.__bol.fallar = { status: 502, reintentar: true, incierto: true }; });
    await p.click('[data-v="sala"]'); await sentarYPedir(p, 'Mesa Duda');
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(600);
    let v = await visita(p, 'Mesa Duda'); assert.equal(v.boleta.estado, 'pendiente'); assert.ok(v.boleta.incierto, 'se anota que quedó en duda');
    await p.evaluate(dia => { window.__bol.fallar = null; window.__bol.recuperar = { folio: 5555, token: 'tR', prueba: true }; SMR.Clock.set(SMR.Clock.now() + dia); }, DIA);
    await p.click(`#boleta-ov [data-act="bolReintentar"]`); await p.waitForTimeout(600);
    const em = await emitidos(p), ult = em.at(-1);
    assert.ok(Array.isArray(ult.verificar?.excluir), 'pide verificar antes de emitir');
    v = await visita(p, 'Mesa Duda');
    assert.equal(v.boleta.estado, 'emitida'); assert.equal(v.boleta.folio, 5555); assert.equal(v.boleta.incierto, undefined);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('si el envío falló sin llegar al proveedor, el reintento no necesita verificar', async () => {
  const { page: p, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p); await conectarOpenFactura(p);
    await p.evaluate(() => { window.__bol.fallar = { status: 502, reintentar: true, incierto: false }; });
    await p.click('[data-v="sala"]'); await sentarYPedir(p, 'Mesa Segura');
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(600);
    assert.equal((await visita(p, 'Mesa Segura')).boleta.incierto, undefined);
    await p.evaluate(dia => { window.__bol.fallar = null; SMR.Clock.set(SMR.Clock.now() + dia); }, DIA);
    await p.click(`#boleta-ov [data-act="bolReintentar"]`); await p.waitForTimeout(600);
    assert.equal((await emitidos(p)).at(-1).verificar, undefined);
    assert.equal((await visita(p, 'Mesa Segura')).boleta.estado, 'emitida');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
