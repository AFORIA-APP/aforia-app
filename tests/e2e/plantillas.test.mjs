import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp, registrarYCrearLocal, cerrarServidor } from '../lib.mjs';

after(cerrarServidor);

// Un local nuevo parte desde la plantilla de su tipo de negocio: plano, carta, horarios, ambiente y tiempos de alerta propios.
async function localDe(plantilla) {
  const app = await abrirApp({ nube: true });
  const tipos = await (async () => {
    try {
    const p = app.page;
    await p.click('[data-act="authModo"][data-m="registro"]');
    await p.fill('input[name=email]', 'dueno@test.cl'); await p.fill('input[name=clave]', 'secreta123');
    await p.click('[data-act="registro"]'); await p.waitForTimeout(400);
    await p.fill('input[name=negocio]', 'Negocio Test'); await p.fill('input[name=local]', 'Local Test');
    await p.click('[data-act="crearNegocio"]'); await p.waitForTimeout(400);
    await p.click('[data-act="sede"]'); await p.waitForSelector('[data-tpl]');
    const t = await p.$$eval('[data-tpl]', bs => bs.map(b => b.dataset.tpl));
    await p.click(`[data-tpl="${plantilla}"]`, { timeout: 5000 }); await p.waitForTimeout(2500);
    return t;
    } catch (e) { await app.cerrar(); throw e; }
  })();
  const d = await app.page.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede];
    return { zonas: d.zonas.map(z => z.nombre), mesas: d.mesas.length, barra: d.mesas.filter(m => m.forma === 'barra').length,
      carta: d.carta.map(p => p.nom), malos: d.carta.filter(p => Array.isArray(p) || typeof p.nom !== 'string' || !p.nom || typeof p.cat !== 'string' || !(p.pre > 0) || !p.id).length, cats: [...new Set(d.carta.map(p => p.cat))], estilo: d.config.estilo || 'dia', u: d.config.umbrales, staff: d.staff.map(s => s.nombre) }; });
  return { ...app, tipos, d };
}
const sinMarcaAjena = d => (assert.equal(d.malos, 0, 'cada producto tiene id, nombre, categoría y precio'), assert.doesNotMatch(JSON.stringify(d), /piso\s*21|\b21\b|bellavista|morrina/i, 'la plantilla no trae nombres de otro negocio'));

test('se ofrecen plantillas para restaurante, bar, sky bar, cafetería y en blanco', async () => {
  const { tipos, errores, cerrar } = await localDe('restaurante');
  try { assert.deepEqual(tipos, ['restaurante', 'bar', 'mirador', 'cafeteria', 'vacio']); assert.deepEqual(errores, []); } finally { await cerrar(); }
});

test('plantilla cafetería: ambiente de día, carta de café y alertas más rápidas', async () => {
  const { d, errores, cerrar } = await localDe('cafeteria');
  try {
    assert.equal(d.estilo, 'dia'); assert.ok(d.mesas >= 8);
    assert.ok(d.carta.some(n => /capuchino|cappuccino/i.test(n)), 'trae cafés');
    assert.ok(d.cats.includes('Cafés') && d.cats.includes('Pastelería'));
    assert.ok(d.u.sinPedido < 10 && d.u.servir <= 3 && d.u.cuenta < 8, 'en una cafetería todo es más rápido');
    sinMarcaAjena(d); assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('plantilla bar: ambiente de noche, puestos de barra y carta de tragos y picoteo', async () => {
  const { d, errores, cerrar } = await localDe('bar');
  try {
    assert.equal(d.estilo, 'noche'); assert.ok(d.barra >= 6, 'tiene puestos de barra');
    assert.ok(d.cats.includes('Tragos') && d.cats.includes('Para picar'));
    sinMarcaAjena(d); assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('plantilla sky bar: genérica, sin la carta ni los nombres de otro local', async () => {
  const { d, errores, cerrar } = await localDe('mirador');
  try {
    assert.equal(d.estilo, 'noche'); assert.ok(d.zonas.length >= 2); assert.ok(d.carta.length >= 15);
    sinMarcaAjena(d); assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('el historial de ejemplo usa la carta del tipo de local (cafetería)', async () => {
  const { page: p, errores, cerrar } = await localDe('cafeteria');
  try {
    const r = await p.evaluate(() => { SMR.generarHistorial(3, [SMR.S().sede]); const d = SMR.S().sedes[SMR.S().sede];
      const vs = d.visitas.filter(v => v.demo), its = vs.flatMap(v => v.pedidos.flatMap(x => x.items));
      const porCat = {}; for (const i of its) porCat[i.cat] = (porCat[i.cat] || 0) + i.q;
      const peds = vs.flatMap(v => v.pedidos);
      return { visitas: vs.length, vacias: vs.filter(v => !v.pedidos.length).length, porCat,
        cafeEnBarra: peds.filter(x => x.items.some(i => i.cat === 'Cafés')).every(x => x.est === 'barra') }; });
    assert.ok(r.visitas > 20, `visitas: ${r.visitas}`);
    assert.equal(r.vacias, 0, 'ninguna visita queda sin pedidos');
    for (const c of ['Cafés', 'Pastelería', 'Sándwiches']) assert.ok(r.porCat[c] > 0, `se piden ${c}: ${JSON.stringify(r.porCat)}`);
    assert.ok(r.cafeEnBarra, 'los cafés salen por la barra');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('el garzón toma pedidos y edita la carta con las categorías propias del local', async () => {
  const { page: p, errores, cerrar } = await localDe('cafeteria');
  try {
    const id = await p.evaluate(() => SMR.S().sedes[SMR.S().sede].mesas.find(m => m.forma !== 'barra').id);
    await p.evaluate(id => SMR.abrirMesa(id), id); await p.waitForTimeout(300);
    await p.fill('#dr-nombre', 'Grupo'); await p.click('[data-act="sentar"]'); await p.waitForTimeout(400);
    const chips = await p.$$eval('#cart-chips [data-c]', bs => bs.map(b => b.dataset.c));
    for (const c of ['Cafés', 'Pastelería', 'Sándwiches', 'Bebidas']) assert.ok(chips.includes(c), `chip ${c}: ${chips}`);
    assert.ok(!chips.includes('Fondos'), 'no muestra categorías que la carta no tiene');
    assert.ok(await p.locator('#cart-prods .prod').count() > 0, 'se ven productos para pedir');
    await p.click('#cart-chips [data-c="Pastelería"]'); await p.waitForTimeout(150);
    assert.match(await p.locator('#cart-prods').innerText(), /Medialuna/);
    await p.keyboard.press('Escape'); await p.click('[data-v="config"]'); await p.waitForTimeout(500);
    const cat = await p.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede], c = d.carta.find(x => x.nom === 'Capuchino');
      const el = document.querySelector(`[data-chg="cartaProp"][data-id="${c.id}"][data-k="cat"]`); return el?.value; });
    assert.equal(cat, 'Cafés', 'el editor muestra la categoría real del producto');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
