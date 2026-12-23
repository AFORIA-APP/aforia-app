import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { abrirApp, cerrarServidor, registrarYCrearLocal, sentarYPedir, visita } from '../lib.mjs';

let agente;
before(async () => { agente = spawn('node', [fileURLToPath(new URL('../mocks/agente-transbank.mjs', import.meta.url)), '8091'], { stdio: 'ignore' }); await new Promise(r => setTimeout(r, 800)); });
after(async () => { agente?.kill(); await cerrarServidor(); });

test('Transbank: conexión, pago aprobado con datos de la tarjeta y rechazo', async () => {
  const { page: p, errores, cerrar } = await abrirApp();
  try {
    await p.click('[data-s="piso21"]'); await p.waitForTimeout(3500);
    await p.click('[data-v="config"]'); await p.selectOption('[data-chg="posProv"]', 'transbank'); await p.waitForTimeout(200);
    await p.click('[data-v="caja"]'); await p.waitForTimeout(300);
    await p.fill('[data-k="tbkUrl"]', 'http://localhost:8091'); await p.locator('[data-k="tbkUrl"]').dispatchEvent('change');
    await p.click('[data-act="posProbar"]'); await p.waitForTimeout(2500);
    assert.match(await p.locator('#pos-estado').textContent(), /Máquina conectada/);
    await p.click('[data-v="sala"]'); await sentarYPedir(p, 'Mesa Tbk');
    await p.selectOption('#pg-metodo', 'Crédito'); await p.waitForTimeout(150);
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(2000);
    const v = await visita(p, 'Mesa Tbk');
    assert.ok(v.t.pago); assert.equal(v.metodo, 'Débito');
    assert.deepEqual([v.pagos[0].auth, v.pagos[0].ultimos4, v.pagos[0].prov], ['A1B2C3', '4321', 'transbank']);
    assert.equal(v.boleta.folio, 1);
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
    await sentarYPedir(p, 'Mesa Rechazo');
    await p.fill('#pg-monto', '7777'); await p.click('[data-act="pagoMaquina"]'); await p.waitForTimeout(1500);
    assert.match(await p.locator('#maq-ov').innerText(), /Transacción rechazada/);
    assert.equal(await p.locator('#dr-pago .pg').count(), 0);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Mercado Pago: conectar clave, elegir máquina y cobrar', async () => {
  const { page: p, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p);
    await p.click('[data-v="config"]'); await p.selectOption('[data-chg="posProv"]', 'mercadopago'); await p.waitForTimeout(200);
    await p.fill('#mp-token', 'clave-mala'); await p.click('[data-act="posToken"]'); await p.waitForTimeout(300);
    assert.match(await p.locator('#toast').textContent(), /APP_USR- o TEST-/);
    await p.fill('#mp-token', 'APP_USR-1234567890-abcdef'); await p.click('[data-act="posToken"]'); await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => SMR.S().sedes[SMR.S().sede].config.pos.mpConectado), true);
    assert.equal(await p.evaluate(() => JSON.stringify(SMR.S()).includes('APP_USR')), false);
    await p.click('[data-v="caja"]'); await p.click('[data-act="posProbar"]'); await p.waitForTimeout(400);
    assert.match(await p.locator('#pos-terms').innerText(), /N950NCB000111/);
    await p.check('input[name=mpterm][value="NEWLAND_N950__N950NCB000111"]'); await p.waitForTimeout(200);
    await p.click('[data-v="sala"]'); await sentarYPedir(p, 'Mesa MP');
    await p.selectOption('#pg-metodo', 'Débito'); await p.waitForTimeout(150);
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(3000);
    assert.match(await p.locator('#maq-ov').innerText(), /pasa o acerca la tarjeta/);
    await p.waitForTimeout(3000);
    const v = await visita(p, 'Mesa MP');
    assert.ok(v.t.pago); assert.equal(v.pagos[0].prov, 'mercadopago'); assert.equal(v.pagos[0].auth, '9988776655');
    assert.deepEqual(await p.evaluate(() => window.__mp.calls), ['guardar_token', 'guardar_token', 'terminales', 'cobrar', 'estado', 'estado']);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
