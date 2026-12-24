import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codigoMesa, alertasSolicitud, pendientesDe, resumenQR } from '../../js/solicitudes.js';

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

test('resumenQR cuenta pedidos, motivos, tiempos y llamados del período', () => {
  const T = 1000 * MIN;
  const sols = [
    sol([it('a', 1)], { estado: 'confirmada', ts: T, resuelta: T + 2 * MIN, pedidoId: 'p1' }),
    sol([it('a', 1)], { estado: 'confirmada', ts: T + 10 * MIN, resuelta: T + 14 * MIN, pedidoId: 'p2' }),
    sol([it('a', 1)], { estado: 'rechazada', ts: T + 20 * MIN, resuelta: T + 21 * MIN, motivo: 'Pedido duplicado' }),
    sol([it('a', 1)], { estado: 'rechazada', ts: T + 30 * MIN, resuelta: T + 31 * MIN, motivo: 'Otro (sin stock de vasos)' }),
    sol([it('a', 1)], { estado: 'rechazada', ts: T + 40 * MIN, resuelta: T + 41 * MIN, motivo: 'Pedido duplicado' }),
    sol([it('a', 1)], { estado: 'cancelada', ts: T + 50 * MIN, resuelta: T + 51 * MIN }),
    sol([it('a', 1)], { estado: 'pendiente', ts: T + 55 * MIN }),
    sol([], { tipo: 'mozo', estado: 'atendida', ts: T, resuelta: T + 3 * MIN }),
    sol([], { tipo: 'cuenta', estado: 'pendiente', ts: T + 5 * MIN }),
    sol([it('a', 1)], { estado: 'confirmada', ts: T - 60 * MIN, resuelta: T - 59 * MIN }),
  ];
  const pedidos = [{ origen: 'qr', ts: T + 3 * MIN }, { origen: 'qr', ts: T + 15 * MIN }, { ts: T + 20 * MIN }, { ts: T + 25 * MIN }, { origen: 'qr', ts: T - 50 * MIN }];
  const r = resumenQR(sols, pedidos, T, T + 120 * MIN);
  assert.deepEqual([r.solicitudes, r.confirmadas, r.rechazadas, r.canceladas], [7, 2, 3, 1]);
  assert.equal(r.pctQR, 50);
  assert.equal(r.confirmacionMs, 3 * MIN);
  assert.deepEqual(r.porMotivo, [{ motivo: 'Pedido duplicado', n: 2 }, { motivo: 'Otro', n: 1 }]);
  assert.equal(r.llamados, 2); assert.equal(r.atencionMs, 3 * MIN);
});

test('resumenQR sin datos no divide por cero', () => {
  const r = resumenQR([], [], 0, 1);
  assert.deepEqual([r.solicitudes, r.pctQR, r.confirmacionMs, r.atencionMs, r.llamados], [0, 0, null, null, 0]);
});
