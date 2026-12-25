import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { celular, cerrarServidor, sentarMesa, sincronizado, prepararQR } from '../lib.mjs';

after(cerrarServidor);

// Equipo con una mesa sentada y el celular del cliente abierto en mesa.html de esa mesa.
async function escenario({ sentar = true, antes } = {}) {
  const app = await prepararQR(); const { page: p, ctx, url } = app;
  if (antes) await antes(p);
  const info = sentar ? await sentarMesa(p) : await p.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede]; return { l: SMR.Nube.local.id, m: d.mesas.find(m => m.forma !== 'barra').id }; });
  const c = await celular(ctx, url, `mesa.html?l=${info.l}&m=${info.m}`);
  c.on('pageerror', e => app.errores.push('CEL ' + e.message));
  await c.waitForTimeout(600);
  return { ...app, c, info };
}
async function entrar(c, codigo) { await c.fill('#m-codigo input', codigo); await c.click('[data-a="entrar"]'); await c.waitForTimeout(500); }
async function agregar(c, n = 0, veces = 1) { for (let i = 0; i < veces; i++) await c.click(`#m-carta [data-a="add"]:not(.agotado) >> nth=${n}`); }
async function revisarYEnviar(c, { nota } = {}) {
  await c.click('[data-a="revisar"]'); await c.waitForSelector('#m-revisar:not([hidden])');
  if (nota) await c.fill('#m-nota', nota);
  await c.click('[data-a="enviar"]'); await c.waitForTimeout(700);
}
const sols = p => p.evaluate(() => SMR.S().sedes[SMR.S().sede].solicitudes || []);

test('pedir con código: revisar, enviar y ver Esperando confirmación', async () => {
  const { page: p, c, info, errores, cerrar } = await escenario();
  try {
    assert.equal(await c.isVisible('#m-codigo'), true);
    assert.match(await c.textContent('body'), /Cavancha/);
    await entrar(c, info.codigo);
    assert.equal(await c.isVisible('#m-carta'), true);
    await agregar(c, 0, 2); await agregar(c, 1);
    assert.match(await c.textContent('#m-carro'), /Ver pedido \(3\)/);
    await c.click('[data-a="revisar"]');
    assert.match(await c.textContent('#m-revisar'), /2× /);
    await c.fill('#m-revisar [data-nota="0"]', 'sin hielo');
    await c.click('#m-revisar [data-a="menos"][data-i="1"]');
    assert.equal(await c.locator('#m-revisar [data-i="1"]').count(), 0, 'con 0 la línea desaparece');
    await c.fill('#m-nota', 'Alergia al maní');
    await c.click('[data-a="enviar"]'); await c.waitForTimeout(700);
    assert.equal(await c.isVisible('#m-seguir'), true);
    assert.match(await c.textContent('#m-seguir'), /Esperando confirmación/);
    await p.waitForSelector('#qr-aviso:not([hidden])', { timeout: 3000 });
    const s = (await sols(p))[0];
    assert.deepEqual(s.items.map(i => [i.pid, i.q, i.nota]), [[info.prod[0], 2, 'sin hielo']]); assert.equal(s.nota, 'Alergia al maní');
    await c.reload(); await c.waitForTimeout(800);
    assert.equal(await c.isVisible('#m-codigo'), false, 'el código queda guardado en el celular');
    assert.match(await c.textContent('#m-seguir'), /Esperando confirmación/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('código incorrecto lo vuelve a pedir', async () => {
  const { c, info, errores, cerrar } = await escenario();
  try {
    await entrar(c, info.codigo === '0000' ? '1111' : '0000');
    assert.equal(await c.isVisible('#m-codigo'), true);
    assert.match(await c.textContent('#m-codigo'), /Código incorrecto/);
    await entrar(c, info.codigo);
    assert.equal(await c.isVisible('#m-carta'), true);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('editar y cancelar mientras está pendiente', async () => {
  const { page: p, c, info, errores, cerrar } = await escenario();
  try {
    await entrar(c, info.codigo); await agregar(c, 0); await revisarYEnviar(c);
    const id = (await sols(p))[0]?.id ?? (await c.getAttribute('#m-seguir [data-a="editar"]', 'data-s'));
    await c.click(`[data-a="editar"][data-s="${id}"]`); await c.waitForSelector('#m-revisar:not([hidden])');
    await c.click('#m-revisar [data-a="mas"][data-i="0"]');
    assert.match(await c.textContent('[data-a="enviar"]'), /Guardar cambios/);
    await c.click('[data-a="enviar"]'); await c.waitForTimeout(700);
    await p.waitForFunction(() => SMR.S().sedes[SMR.S().sede].solicitudes?.[0]?.version === 2, null, { timeout: 3000 });
    assert.equal((await sols(p))[0].items[0].q, 2);
    await c.click(`[data-a="cancelar"][data-s="${id}"]`); await c.waitForTimeout(700);
    assert.match(await c.textContent('#m-seguir'), /Cancelado/);
    await p.waitForFunction(() => SMR.S().sedes[SMR.S().sede].solicitudes?.[0]?.estado === 'cancelada', null, { timeout: 3000 });
    assert.equal(await p.isVisible('#qr-aviso'), false);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('después de confirmado ya no se puede editar y se ve En preparación', async () => {
  const { page: p, c, info, errores, cerrar } = await escenario();
  try {
    await entrar(c, info.codigo); await agregar(c, 0); await revisarYEnviar(c);
    await p.waitForSelector('#dr-sol .sol', { timeout: 3000 });
    await p.click('[data-act="solConfirmar"]'); await p.waitForTimeout(500); await sincronizado(p);
    await c.click('[data-a="actualizar"]'); await c.waitForTimeout(700);
    assert.match(await c.textContent('#m-seguir'), /En preparación/);
    assert.equal(await c.locator('#m-seguir [data-a="editar"]').count(), 0);
    assert.equal(await c.locator('#m-seguir [data-a="cancelar"]').count(), 0);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('lo agotado no se puede agregar', async () => {
  const antes = p => p.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede];
    d.insumos = [{ id: 'ins1', nombre: 'Base', unidad: 'kg', minimo: 0, costo: 1000 }]; d.movs = [];
    d.carta[0].receta = [{ insumoId: 'ins1', cant: 0.1 }]; SMR.changed(); });
  const { c, info, errores, cerrar } = await escenario({ antes });
  try {
    await entrar(c, info.codigo);
    const ag = c.locator(`#m-carta [data-a="add"][data-p="${info.prod[0]}"]`);
    assert.match(await ag.getAttribute('class'), /agotado/); assert.match(await ag.textContent(), /Agotado/);
    await ag.click();
    assert.equal(await c.isVisible('#m-carro'), false, 'no se agregó');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('llamar al garzón y pedir la cuenta llegan al equipo', async () => {
  const { page: p, c, info, errores, cerrar } = await escenario();
  try {
    await entrar(c, info.codigo);
    await c.click('[data-a="mozo"]'); await c.waitForTimeout(500);
    assert.match(await c.textContent('#m-toast'), /Avisamos al garzón/);
    await c.click('[data-a="cuenta"]'); await c.waitForTimeout(500);
    await p.waitForFunction(() => /2 llamados/.test(document.querySelector('#qr-aviso')?.textContent || ''), null, { timeout: 3000 });
    assert.deepEqual((await sols(p)).map(s => s.tipo).sort(), ['cuenta', 'mozo']);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('sin conexión muestra el aviso', async () => {
  const { c, ctx, info, errores, cerrar } = await escenario();
  try {
    await entrar(c, info.codigo); await agregar(c, 0);
    await ctx.setOffline(true); await c.waitForTimeout(300);
    assert.equal(await c.isVisible('#m-offline'), true);
    assert.match(await c.textContent('#m-offline'), /Sin conexión\. Pídele tu pedido al garzón\./);
    await ctx.setOffline(false); await c.waitForTimeout(300);
    assert.equal(await c.isVisible('#m-offline'), false);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('con la mesa cerrada no deja pedir', async () => {
  const { c, errores, cerrar } = await escenario({ sentar: false });
  try {
    assert.equal(await c.isVisible('#m-cerrada'), true);
    assert.match(await c.textContent('#m-cerrada'), /La mesa no está abierta\. Pídele al garzón que la abra\./);
    assert.equal(await c.isVisible('#m-codigo'), false);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('la barra "Ver pedido" nunca queda tapada por los botones de abajo (iPhone angosto)', async () => {
  const { c, info, errores, cerrar } = await escenario();
  try {
    await c.setViewportSize({ width: 320, height: 640 });
    // Simula la franja inferior del iPhone (safe-area), que agranda la barra de botones.
    await c.addStyleTag({ content: '#m-acciones{padding-bottom:44px !important}' });
    await entrar(c, info.codigo); await agregar(c, 0, 2);
    const carro = await c.locator('#m-carro').boundingBox(), acc = await c.locator('#m-acciones').boundingBox();
    assert.ok(carro && acc, 'ambas barras visibles');
    assert.ok(carro.y + carro.height <= acc.y + 0.5, `Ver pedido termina en ${carro.y + carro.height}, los botones empiezan en ${acc.y}`);
    assert.ok(acc.y + acc.height <= 640.5, 'los botones caben en la pantalla');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
