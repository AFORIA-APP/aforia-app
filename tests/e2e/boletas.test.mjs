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
