import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chromium, servidorCompartido, cerrarServidor } from '../lib.mjs';

after(cerrarServidor);

// La demo en vivo (demo/armar.sh) usa el código real: si un cambio del sistema la rompe, esta prueba falla.
test('la demo en vivo se arma y el pedido viaja del celular al panel y de vuelta', async () => {
  execFileSync('bash', ['demo/armar.sh'], { stdio: 'ignore' });
  const { url } = await servidorCompartido();
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  const p = await ctx.newPage(), errores = [];
  p.on('pageerror', e => errores.push(e.message));
  try {
    await p.goto(`${url}/demo/dist/index.html`);
    await p.waitForSelector('#carga', { state: 'hidden', timeout: 60000 });
    assert.equal(await p.textContent('#carga-txt'), 'Listo');
    assert.equal(await p.locator('#mesa option').count(), 2, 'dos mesas sentadas');
    const codigo = (await p.textContent('#codigo')).trim(); assert.match(codigo, /^\d{4}$/);
    const cel = p.frameLocator('#cel'), pan = p.frameLocator('#panel');
    await cel.locator('#m-codigo input').fill(codigo); await cel.locator('[data-a="entrar"]').click();
    await cel.locator('#m-carta [data-a="add"]').first().click(); await cel.locator('[data-a="revisar"]').click();
    await cel.locator('[data-a="enviar"]').click();
    await p.waitForFunction(() => document.querySelector('#badge').textContent === '1', null, { timeout: 5000 });
    await pan.locator('#qr-aviso').click(); await pan.locator('[data-act="solConfirmar"]').first().click();
    await p.waitForTimeout(1500); await cel.locator('[data-a="actualizar"]').click();
    await cel.locator('#m-seguir', { hasText: 'En preparación' }).waitFor({ timeout: 5000 });
    assert.deepEqual(errores, []);
  } finally { await ctx.close(); await browser.close(); }
});

test('la demo trae historial para la analítica, guía para presentar y cambia de tipo de local', async () => {
  execFileSync('bash', ['demo/armar.sh'], { stdio: 'ignore' });
  const { url } = await servidorCompartido();
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  const p = await ctx.newPage(), errores = [];
  p.on('pageerror', e => errores.push(e.message));
  const panel = () => p.frames().find(f => f.url().endsWith('/app.html'));
  const datos = () => panel().evaluate(() => { const d = SMR.S().sedes[SMR.S().sede];
    return { demo: d.visitas.filter(v => v.demo).length, local: SMR.Nube.local.nombre, carta: d.carta.map(x => x.nom) }; });
  try {
    await p.goto(`${url}/demo/dist/index.html`);
    await p.waitForSelector('#carga', { state: 'hidden', timeout: 120000 });
    let d = await datos();
    assert.ok(d.demo > 50, `historial de ejemplo: ${d.demo} visitas`);
    assert.equal(d.local, 'Restaurante Demo');
    await p.click('#guia-btn'); assert.equal(await p.isVisible('#guia'), true);
    assert.ok(await p.locator('#guia li').count() >= 5, 'la guía tiene los pasos de la presentación');
    await p.click('#guia [data-cerrar]'); assert.equal(await p.isVisible('#guia'), false);
    await p.selectOption('#tipo', 'cafeteria');
    await p.waitForSelector('#carga', { state: 'hidden', timeout: 120000 });
    d = await datos();
    assert.equal(d.local, 'Cafetería Demo'); assert.ok(d.carta.includes('Capuchino')); assert.ok(d.demo > 50);
    assert.equal(await p.inputValue('#tipo'), 'cafeteria', 'recuerda el tipo elegido');
    await p.frameLocator('#cel').locator('body', { hasText: 'Cafetería Demo' }).waitFor({ timeout: 8000 });
    assert.deepEqual(errores, []);
  } finally { await ctx.close(); await browser.close(); }
});
