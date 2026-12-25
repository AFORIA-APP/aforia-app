import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp, cerrarServidor } from '../lib.mjs';
after(cerrarServidor);

test('caja: abrir, cobro dividido con vuelto, retiro y cierre con diferencia', async () => {
  const { page: p, errores, cerrar } = await abrirApp();
  try {
    await p.click('[data-s="piso21"]'); await p.waitForTimeout(3500);
    await p.click('[data-v="caja"]'); await p.fill('#cj-fondo', '20000'); await p.click('[data-act="cajaAbrir"]');
    await p.waitForFunction(() => document.querySelector('#bd-caja')?.textContent === 'abierta', null, { timeout: 5000 }).catch(() => {});
    assert.equal(await p.locator('#bd-caja').textContent(), 'abierta');
    await p.click('[data-v="sala"]');
    const id = await p.evaluate(() => SMR.S().sedes.piso21.mesas.find(m => m.forma !== 'barra' && m.cap >= 4).id);
    await p.evaluate(id => SMR.abrirMesa(id), id); await p.waitForTimeout(300);
    await p.fill('#dr-nombre', 'Grupo Test'); await p.click('[data-act="sentar"]'); await p.waitForTimeout(300);
    for (const q of ['Mix 21', 'Pisco sour', 'Pisco sour']) { await p.fill('#cart-q', q); await p.locator('#cart-q').dispatchEvent('input'); await p.waitForTimeout(150); await p.click('#cart-prods .prod >> nth=0'); }
    await p.click('[data-act="enviarPedido"]'); await p.waitForTimeout(300);
    await p.click('[data-act="pedirCuenta"]'); await p.waitForTimeout(300);
    await p.selectOption('#pg-metodo', 'Débito'); await p.waitForTimeout(150);
    await p.click('[data-act="pagoDividir"][data-n="2"]'); await p.fill('#pg-auth', '004512'); await p.click('[data-act="pagoAgregar"]'); await p.waitForTimeout(150);
    await p.selectOption('#pg-metodo', 'Efectivo'); await p.waitForTimeout(150);
    await p.fill('#pg-monto', '25000'); await p.click('[data-act="pagoAgregar"]'); await p.waitForTimeout(150);
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(400);
    const v = await p.evaluate(() => SMR.S().sedes.piso21.visitas.find(x => x.nombre === 'Grupo Test'));
    assert.equal(v.total + v.propina, 43670); assert.equal(v.metodo, 'Mixto');
    assert.equal(v.pagos[0].auth, '004512'); assert.equal(v.pagos[1].vuelto, 3165); assert.equal(v.boleta.folio, 1);
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
    await p.click('[data-v="caja"]'); await p.waitForTimeout(300);
    await p.fill('#cj-ret-monto', '5000'); await p.fill('#cj-ret-motivo', 'Hielo'); await p.click('[data-act="cajaRetiro"]'); await p.waitForTimeout(200);
    assert.match(await p.locator('#v-caja .kpis').innerText(), /\$36\.835/);
    await p.fill('#cj-contado', '40000'); await p.click('[data-act="cajaCerrar"]'); await p.waitForTimeout(300);
    assert.match(await p.locator('#toast').textContent(), /sobran \$3\.165/);
    assert.equal(await p.evaluate(() => SMR.S().sedes.piso21.cajas.some(c => !c.cierre)), false);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
