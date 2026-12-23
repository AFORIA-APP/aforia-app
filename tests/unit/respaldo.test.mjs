import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardarRespaldo, leerRespaldo, guardarCuenta, leerCuenta, borrarDeOtros, esErrorDeRed } from '../../js/respaldo.js';

function almacenFalso({ limite = Infinity } = {}) {
  const m = new Map();
  return { m, get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null),
    removeItem: k => { m.delete(k); },
    setItem(k, v) { if (String(v).length > limite) { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; } m.set(k, String(v)); } };
}
const DIA = 86400000, ahora = Date.now();
const visita = (id, dias, limpia = true) => ({ id, t: { sentado: ahora - dias * DIA, limpia: limpia ? ahora - dias * DIA : null }, pedidos: [] });
const datos = (visitas, snap = []) => ({ d: { visitas, mesas: [] }, snap, cfgSnap: '{}', rol: 'dueno', local: { id: 'L1' }, negocio: { id: 'N1' } });

test('guarda y lee el respaldo por usuario y local', () => {
  const a = almacenFalso();
  assert.equal(guardarRespaldo(a, 'u1', 'L1', datos([visita('v1', 0)])).ok, true);
  const r = leerRespaldo(a, 'u1', 'L1');
  assert.equal(r.d.visitas[0].id, 'v1'); assert.equal(r.rol, 'dueno'); assert.ok(r.ts > 0);
  assert.equal(leerRespaldo(a, 'u2', 'L1'), null); assert.equal(leerRespaldo(a, 'u1', 'L2'), null);
  guardarCuenta(a, 'u1', { miembros: [{ rol: 'dueno' }], locales: [{ id: 'L1' }] });
  assert.equal(leerCuenta(a, 'u1').locales[0].id, 'L1'); assert.equal(leerCuenta(a, 'u2'), null);
});

test('con cuota llena descarta visitas cerradas antiguas y conserva las pendientes', () => {
  const vieja = visita('vieja', 10), pendiente = visita('pend', 10), hoy = visita('hoy', 0, false);
  pendiente.relleno = 'x'.repeat(50); vieja.relleno = 'x'.repeat(4000);
  const snap = [['visitas:vieja', JSON.stringify(vieja)], ['visitas:hoy', 'distinto']];   // 'pend' no está en snap → pendiente
  const base = JSON.stringify({ ...datos([vieja, pendiente, hoy], snap), ts: ahora }).length;
  const a = almacenFalso({ limite: base - 1000 });
  const r = guardarRespaldo(a, 'u1', 'L1', datos([vieja, pendiente, hoy], snap));
  assert.equal(r.ok, true);
  const ids = leerRespaldo(a, 'u1', 'L1').d.visitas.map(v => v.id);
  assert.deepEqual(ids, ['pend', 'hoy']);
  // la visita descartada también sale del registro de sincronización: si no, al reconectar se borraría de la nube
  assert.equal(leerRespaldo(a, 'u1', 'L1').snap.some(([k]) => k === 'visitas:vieja'), false);
});

test('devuelve motivo cuota si ni así cabe', () => {
  const a = almacenFalso({ limite: 50 });
  assert.deepEqual(guardarRespaldo(a, 'u1', 'L1', datos([visita('hoy', 0, false)])), { ok: false, motivo: 'cuota' });
});

test('borrarDeOtros no toca las claves del usuario actual', () => {
  const a = almacenFalso();
  guardarRespaldo(a, 'u1', 'L1', datos([])); guardarCuenta(a, 'u1', { miembros: [], locales: [] });
  guardarRespaldo(a, 'u2', 'L9', datos([])); guardarCuenta(a, 'u2', { miembros: [], locales: [] });
  a.setItem('SMR_3D_V1', '{}');
  assert.equal(borrarDeOtros(a, 'u1'), 2);
  assert.ok(leerRespaldo(a, 'u1', 'L1')); assert.ok(leerCuenta(a, 'u1'));
  assert.equal(leerRespaldo(a, 'u2', 'L9'), null); assert.equal(a.getItem('SMR_3D_V1'), '{}');
});

test('esErrorDeRed reconoce Failed to fetch y no un error 403', () => {
  assert.equal(esErrorDeRed(new TypeError('Failed to fetch')), true);
  assert.equal(esErrorDeRed({ message: 'TypeError: NetworkError when attempting to fetch resource.' }), true);
  assert.equal(esErrorDeRed({ message: 'new row violates row-level security policy', code: '42501' }), false);
  assert.equal(esErrorDeRed(null), false);
});
