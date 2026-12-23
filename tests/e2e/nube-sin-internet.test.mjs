import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp, cerrarServidor, registrarYCrearLocal, sentarYPedir } from '../lib.mjs';
after(cerrarServidor);

const db = p => p.evaluate(() => JSON.parse(localStorage.MOCK_DB).tables);
const swListo = p => p.evaluate(() => Promise.race([navigator.serviceWorker?.ready, new Promise(r => setTimeout(r, 4000))]));
async function sinRed(ctx, ...pages) { for (const p of pages) await p.evaluate(() => sessionStorage.setItem('MOCK_OFFLINE', '1')); await ctx.setOffline(true); }
async function conRed(ctx, ...pages) { for (const p of pages) await p.evaluate(() => sessionStorage.removeItem('MOCK_OFFLINE')); await ctx.setOffline(false); }
const esperarSync = p => p.waitForFunction(() => document.querySelector('#sync-st')?.textContent === '☁️ Sincronizado', null, { timeout: 15000 });

test('vende sin internet, recarga y sube todo al volver', async () => {
  const { page: p, ctx, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p); await swListo(p); await esperarSync(p);
    await sinRed(ctx, p);
    await sentarYPedir(p, 'Mesa Offline');
    await p.selectOption('#pg-metodo', 'Efectivo'); await p.waitForTimeout(150);
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(500);
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(1500);
    assert.match(await p.locator('#sync-st').textContent(), /Sin conexión · \d+ cambio/);
    await p.reload(); await p.waitForTimeout(1500);
    await p.click('[data-act="sede"]'); await p.waitForTimeout(2500);
    const v = await p.evaluate(() => SMR.S().sedes[SMR.S().sede].visitas.find(x => x.nombre === 'Mesa Offline'));
    assert.ok(v, 'la visita sigue después de recargar sin red'); assert.ok(v.t.pago, 'y sigue pagada');
    assert.equal((await db(p)).visitas?.length ?? 0, 0, 'nada llegó a la nube mientras no había red');
    await conRed(ctx, p); await esperarSync(p);
    const t = await db(p);
    assert.equal(t.visitas.filter(r => r.data.nombre === 'Mesa Offline').length, 1);
    assert.equal(t.pedidos.filter(r => r.visita_id === v.id).length, 1);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('dos equipos sin internet no se pisan', async () => {
  const { page: a, ctx, browser, url, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(a); await esperarSync(a);
    await a.evaluate(() => { const x = JSON.parse(localStorage.MOCK_DB); x.tables.miembros.push({ negocio_id: x.tables.negocios[0].id, user_id: 'u-mesero@test.cl', rol: 'mesero', email: 'mesero@test.cl', creado: new Date().toISOString() }); localStorage.MOCK_DB = JSON.stringify(x); });
    const b = await ctx.newPage(); b.on('dialog', d => d.accept());
    await b.goto(`${url}/SMR.html`); await b.waitForTimeout(600);
    await b.fill('input[name=email]', 'mesero@test.cl'); await b.fill('input[name=clave]', 'secreta123'); await b.click('[data-act="login"]'); await b.waitForTimeout(500);
    await b.click('[data-act="sede"]'); await b.waitForTimeout(2500);
    await sinRed(ctx, a, b);
    const sentar = (p, idx, nombre) => p.evaluate(([idx, nombre]) => { const d = SMR.S().sedes[SMR.S().sede], ms = d.mesas.filter(m => m.forma !== 'barra');
      SMR.A.sentar(d, SMR.ACT(), { mesa: ms.at(idx), pax: 2, nombre, origen: 'directo' }, SMR.Clock.now()); SMR.changed(); }, [idx, nombre]);
    await sentar(a, 0, 'Equipo A'); await sentar(b, -1, 'Equipo B'); await a.waitForTimeout(1500);
    // Los equipos recuperan la red uno tras otro (B primero). La base simulada vive en localStorage y no
    // admite dos escrituras simultáneas desde pestañas distintas; Supabase real guarda cada fila por separado.
    await conRed(ctx, b); await esperarSync(b);
    await a.evaluate(() => { sessionStorage.removeItem('MOCK_OFFLINE'); dispatchEvent(new Event('online')); }); await esperarSync(a); await a.waitForTimeout(1500);
    const nombres = (await db(a)).visitas.map(r => r.data.nombre).sort();
    assert.deepEqual(nombres, ['Equipo A', 'Equipo B']);
    const enA = await a.evaluate(() => SMR.S().sedes[SMR.S().sede].visitas.map(v => v.nombre).sort());
    assert.deepEqual(enA, ['Equipo A', 'Equipo B'], 'el equipo A ve también lo que hizo B sin red');
  } finally { await cerrar(); }
});

test('Mercado Pago sin internet muestra el aviso sin quedarse esperando', async () => {
  const { page: p, ctx, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p); await esperarSync(p);
    await p.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede]; d.config.pos = { proveedor: 'mercadopago', mpConectado: true }; localStorage.AFORIA_POS_EQUIPO = JSON.stringify({ mpTerminal: 'NEWLAND_N950__X1' }); SMR.changed(); });
    await sentarYPedir(p, 'Mesa MP');
    await sinRed(ctx, p);
    await p.selectOption('#pg-metodo', 'Débito'); await p.waitForTimeout(150);
    await p.click('[data-act="cobrar"]'); await p.waitForTimeout(1000);
    assert.match(await p.locator('#maq-ov').innerText(), /Sin conexión/);
  } finally { await cerrar(); }
});

test('otro usuario en el mismo equipo no ve el respaldo anterior', async () => {
  const { page: p, ctx, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p, { email: 'a@test.cl', negocio: 'Negocio A', local: 'Local A' }); await esperarSync(p);
    const idA = await p.evaluate(() => SMR.Nube.user.id);
    await sinRed(ctx, p); await sentarYPedir(p, 'Pendiente A', { cuenta: false }); await p.waitForTimeout(2500);
    assert.ok(await p.evaluate(id => Object.keys(localStorage).some(k => k.startsWith('AFORIA_R_' + id)), idA), 'hay respaldo de A');
    await conRed(ctx, p);
    await p.evaluate(() => SMR.UI.salir()); await p.waitForTimeout(1500);
    await p.click('[data-act="authModo"][data-m="registro"]');
    await p.fill('input[name=email]', 'b@test.cl'); await p.fill('input[name=clave]', 'secreta123'); await p.click('[data-act="registro"]'); await p.waitForTimeout(500);
    assert.equal(await p.evaluate(id => Object.keys(localStorage).some(k => k.startsWith('AFORIA_R_' + id) || k === 'AFORIA_C_' + id), idA), false);
    assert.doesNotMatch(await p.locator('#splash-in').innerText(), /Local A/);
  } finally { await cerrar(); }
});

test('un cambio hecho mientras se recargan los datos al volver la red no se pierde', async () => {
  const { page: p, ctx, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p); await esperarSync(p);
    await sinRed(ctx, p);
    await sentarYPedir(p, 'Antes', { cuenta: false }); await p.waitForTimeout(1000);
    await p.evaluate(() => sessionStorage.setItem('MOCK_SELECT_DELAY', '2000'));
    await conRed(ctx, p); await p.waitForTimeout(600);           // ya subió "Antes" y está descargando los datos
    await p.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede], m = d.mesas.filter(x => x.forma !== 'barra').at(-1);
      SMR.A.sentar(d, SMR.ACT(), { mesa: m, pax: 2, nombre: 'Durante', origen: 'directo' }, SMR.Clock.now()); SMR.changed(); });
    await p.waitForTimeout(3000); await p.evaluate(() => sessionStorage.removeItem('MOCK_SELECT_DELAY')); await esperarSync(p);
    const local = await p.evaluate(() => SMR.S().sedes[SMR.S().sede].visitas.map(v => v.nombre).sort());
    assert.deepEqual(local, ['Antes', 'Durante'], 'el equipo conserva el cambio');
    await p.waitForTimeout(1500);
    assert.deepEqual((await db(p)).visitas.map(r => r.data.nombre).sort(), ['Antes', 'Durante'], 'y lo sube a la nube');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
