// Ayudantes compartidos de las pruebas de punta a punta (Playwright).
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { iniciarServidor } from './servidor.mjs';

const require = createRequire(import.meta.url);
export const { chromium } = require('playwright');
const MOCKS = fileURLToPath(new URL('./mocks/', import.meta.url));

let servidor = null;
export async function servidorCompartido() { return servidor ||= await iniciarServidor(0); }
export async function cerrarServidor() { if (servidor) { await servidor.cerrar(); servidor = null; } }

export async function abrirApp({ nube = false, offline = false, ruta = 'SMR.html', browser: b0 } = {}) {
  const { url } = await servidorCompartido();
  const browser = b0 || await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 800 } });
  if (nube) {
    await ctx.addInitScript({ path: join(MOCKS, 'boletas-mock.js') });
    await ctx.addInitScript({ path: join(MOCKS, 'mesa-mock.js') });
    await ctx.addInitScript({ path: join(MOCKS, 'mercadopago-mock.js') });
    await ctx.addInitScript({ path: join(MOCKS, 'supabase-mock.js') });
  }
  await ctx.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await ctx.route(/\/config\.js$/, r => r.fulfill({ contentType: 'application/javascript',
    body: nube ? "window.SMR_CONFIG={supabaseUrl:'https://x.supabase.co',supabaseKey:'k'}" : '' }));
  const page = await ctx.newPage(); const errores = [];
  page.on('pageerror', e => errores.push('PAGEERROR ' + e.message));
  page.on('dialog', d => d.accept());
  await page.goto(`${url}/${ruta}`); await page.waitForTimeout(500);
  if (offline) await ctx.setOffline(true);
  return { page, ctx, browser, errores, url, cerrar: async () => { await ctx.close(); if (!b0) await browser.close(); } };
}

export async function registrarYCrearLocal(page, { email = 'dueno@test.cl', negocio = 'Bar Test', local = 'Cavancha', plantilla = 'mirador' } = {}) {
  await page.click('[data-act="authModo"][data-m="registro"]');
  await page.fill('input[name=email]', email); await page.fill('input[name=clave]', 'secreta123');
  await page.click('[data-act="registro"]'); await page.waitForTimeout(400);
  await page.fill('input[name=negocio]', negocio); await page.fill('input[name=local]', local);
  await page.click('[data-act="crearNegocio"]'); await page.waitForTimeout(400);
  await page.click('[data-act="sede"]'); await page.waitForTimeout(800);
  await page.click(`[data-tpl="${plantilla}"]`); await page.waitForTimeout(2500);
}

// Sienta un grupo en la primera mesa libre (no de barra), pide los 2 primeros productos y pide la cuenta.
export async function sentarYPedir(page, nombre, { cuenta = true } = {}) {
  const id = await page.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede]; const ocup = new Set(d.visitas.filter(v => !v.t.limpia).map(v => v.mesaId));
    return d.mesas.find(m => m.forma !== 'barra' && m.cap >= 2 && !ocup.has(m.id)).id; });
  await page.evaluate(id => SMR.abrirMesa(id), id); await page.waitForTimeout(300);
  await page.fill('#dr-nombre', nombre); await page.click('[data-act="sentar"]'); await page.waitForTimeout(300);
  await page.click('#cart-prods .prod >> nth=0'); await page.click('#cart-prods .prod >> nth=1');
  await page.click('[data-act="enviarPedido"]'); await page.waitForTimeout(300);
  if (cuenta) { await page.click('[data-act="pedirCuenta"]'); await page.waitForTimeout(300); }
  return id;
}
export const visita = (page, nombre) => page.evaluate(n => SMR.S().sedes[SMR.S().sede].visitas.find(x => x.nombre === n), nombre);

// Una pestaña "celular" en el mismo contexto (comparte la base simulada). Llama a la función del QR como el cliente.
export async function celular(ctx, url, ruta = 'tests/vacia.html') {
  const page = await ctx.newPage(); await page.setViewportSize({ width: 390, height: 800 });
  page.on('dialog', d => d.accept());
  await page.goto(`${url}/${ruta}`); return page;
}
export const mesaFn = (page, body) => page.evaluate(async b => { const r = await window.__mesaFn(b); return r.error ? { status: r.error.context.status, ...(await r.error.context.json()) } : { status: 200, ...r.data }; }, body);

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
export async function prepararQR() {
  const app = await abrirApp({ nube: true });
  await registrarYCrearLocal(app.page);
  app.cel = await celular(app.ctx, app.url);
  return app;
}
export const pedirDesdeCelular = (cel, info, items, extra = {}) => mesaFn(cel, { accion: 'enviar', l: info.l, m: info.m, codigo: info.codigo, disp: 'cel-A', items, ...extra });
