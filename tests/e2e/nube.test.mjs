import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp, cerrarServidor, registrarYCrearLocal } from '../lib.mjs';
after(cerrarServidor);
const db = p => p.evaluate(() => JSON.parse(localStorage.MOCK_DB).tables);

test('nube: plantilla, sincronización, recarga, cambio remoto y rol de mesero', async () => {
  const { page: p, errores, cerrar } = await abrirApp({ nube: true });
  try {
    await registrarYCrearLocal(p, { negocio: 'Café Aurora', local: 'Providencia' });
    await p.waitForTimeout(1500);
    assert.ok((await db(p)).mesas.length > 0);
    assert.equal(await p.locator('#sync-st').textContent(), '☁️ Sincronizado');
    assert.equal(await p.locator('#sim-btn').isHidden(), true);
    await p.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede], m = d.mesas[0]; SMR.A.sentar(d, SMR.ACT(), { mesa: m, pax: 2, nombre: 'Ana', origen: 'directo' }, SMR.Clock.now()); SMR.changed(); });
    await p.waitForTimeout(300);
    await p.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede], v = d.visitas.at(-1); SMR.A.pedido(v, [{ pid: d.carta[0].id, nom: d.carta[0].nom, q: 2, pre: d.carta[0].pre }], SMR.Clock.now()); SMR.changed(); });
    await p.waitForTimeout(1600);
    const t = await db(p); assert.equal(t.visitas.length, 1); assert.equal(t.pedidos.length, 1); assert.equal(t.pedidos[0].visita_id, t.visitas[0].id);
    await p.reload(); await p.waitForTimeout(800);
    await p.click('[data-act="sede"]'); await p.waitForTimeout(2500);
    const d = await p.evaluate(() => { const d = SMR.S().sedes[SMR.S().sede], v = d.visitas.at(-1); return { n: d.visitas.length, est: v.estado, ped: v.pedidos.length }; });
    assert.deepEqual(d, { n: 1, est: 'activa', ped: 1 });
    await p.evaluate(() => { const L = SMR.Nube.local.id; SMR.Nube.remoto('reservas', { eventType: 'INSERT', new: { local_id: L, id: 'rx1', data: { id: 'rx1', nombre: 'Remota', pax: 4, fecha: '2026-12-21', hora: '21:00', estado: 'confirmada', canal: 'web' } } }); });
    assert.equal(await p.evaluate(() => SMR.S().sedes[SMR.S().sede].reservas.some(r => r.id === 'rx1')), true);
    await p.evaluate(() => { const db = window.__mockDb; const n = db.tables.negocios[0]; db.tables.miembros.push({ negocio_id: n.id, user_id: 'u-mesero@test.cl', rol: 'mesero', email: 'mesero@test.cl', creado: new Date().toISOString() }); window.__mockPersist(); sessionStorage.removeItem('MOCK_USER'); });
    await p.reload(); await p.waitForTimeout(600);
    await p.fill('input[name=email]', 'mesero@test.cl'); await p.fill('input[name=clave]', 'secreta123'); await p.click('[data-act="login"]'); await p.waitForTimeout(500);
    await p.click('[data-act="sede"]'); await p.waitForTimeout(2500);
    const nav = await p.evaluate(() => [...document.querySelectorAll('.nv')].filter(b => !b.hidden).map(b => b.dataset.v).join(','));
    assert.equal(nav, 'sala,espera,cocina,barra'); assert.equal(await p.locator('#rol-pill').textContent(), 'Mesero');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
