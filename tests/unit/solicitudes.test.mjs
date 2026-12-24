import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codigoMesa, alertasSolicitud, pendientesDe } from '../../js/solicitudes.js';

const MIN = 60_000;
const sol = (items, extra = {}) => ({ id: 's' + Math.random(), tipo: 'pedido', estado: 'pendiente', ts: 100 * MIN, visitaId: 'v1', items, ...extra });
const it = (pid, q, nom = pid) => ({ pid, nom, q, pre: 1000 });

test('codigoMesa da 4 dígitos', () => {
  for (let i = 0; i < 200; i++) assert.match(codigoMesa(), /^\d{4}$/);
});

test('alerta con 5 o más de un mismo plato', () => {
  assert.deepEqual(alertasSolicitud(sol([it('p1', 5, 'Pisco sour'), it('p2', 4, 'Ceviche')]), { pax: 4, otras: [], agotados: new Set(), ahora: 100 * MIN }), ['5 o más de Pisco sour']);
  assert.deepEqual(alertasSolicitud(sol([it('p1', 2), it('p1', 3, 'p1')]), { pax: 4, otras: [], agotados: new Set(), ahora: 0 }), ['5 o más de p1']);
});

test('alerta con más de 3 platos por persona', () => {
  assert.deepEqual(alertasSolicitud(sol([it('a', 4), it('b', 3)]), { pax: 2, otras: [], agotados: new Set(), ahora: 0 }), ['Más de 3 platos por persona']);
  assert.deepEqual(alertasSolicitud(sol([it('a', 3), it('b', 3)]), { pax: 2, otras: [], agotados: new Set(), ahora: 0 }), []);
});

test('alerta si es igual a otra solicitud de la mesa en los últimos 5 minutos', () => {
  const s = sol([it('a', 1), it('b', 2)]);
  const igual = sol([it('b', 2), it('a', 1)], { ts: 97 * MIN });
  assert.deepEqual(alertasSolicitud(s, { pax: 2, otras: [igual], agotados: new Set(), ahora: 100 * MIN }), ['Igual a otra solicitud de hace 3 min']);
  for (const otra of [{ ...igual, ts: 94 * MIN }, { ...igual, estado: 'cancelada' }, { ...igual, estado: 'rechazada' }, { ...igual, visitaId: 'v2' }, { ...igual, items: [it('a', 1)] }, { ...igual, tipo: 'mozo' }, s])
    assert.deepEqual(alertasSolicitud(s, { pax: 2, otras: [otra], agotados: new Set(), ahora: 100 * MIN }), [], JSON.stringify(otra));
});

test('alerta por cada plato agotado', () => {
  assert.deepEqual(alertasSolicitud(sol([it('a', 1, 'Ceviche'), it('b', 1, 'Lomo')]), { pax: 2, otras: [], agotados: new Set(['a', 'b']), ahora: 0 }), ['Se agotó: Ceviche', 'Se agotó: Lomo']);
});

test('pendientesDe devuelve las pendientes de la visita, de cualquier tipo y en orden', () => {
  const d = { solicitudes: [sol([], { id: 'b', ts: 3 }), sol([], { id: 'a', ts: 1, tipo: 'mozo' }), sol([], { id: 'c', estado: 'confirmada' }), sol([], { id: 'd', visitaId: 'v2' })] };
  assert.deepEqual(pendientesDe(d, 'v1').map(s => s.id), ['a', 'b']);
  assert.deepEqual(pendientesDe({}, 'v1'), []);
});
