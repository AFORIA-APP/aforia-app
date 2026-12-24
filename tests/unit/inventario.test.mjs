import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizarCantidad, stockMap, movsVenta, movsDevolucion, movsDevolucionItem, resumenMermas, faltantes, costoProducto, bajoMinimo, consumoPeriodo } from '../../js/inventario.js';

const base = () => ({
  insumos: [{ id: 'pisco', nombre: 'Pisco', unidad: 'l', minimo: 1, costo: 12000 }, { id: 'limon', nombre: 'Limón', unidad: 'kg', minimo: 0.5, costo: 2000 }],
  carta: [{ id: 'ps', nom: 'Pisco sour', pre: 6500, receta: [{ insumoId: 'pisco', cant: 0.09 }, { insumoId: 'limon', cant: 0.03 }] }, { id: 'agua', nom: 'Agua', pre: 1500 }],
  movs: [{ id: 'c1', ts: 1, insumoId: 'pisco', tipo: 'compra', cant: 5 }, { id: 'c2', ts: 1, insumoId: 'limon', tipo: 'compra', cant: 2 }],
});
const pedido = { id: 'p1', items: [{ pid: 'ps', nom: 'Pisco sour', q: 2, pre: 6500 }, { pid: 'agua', nom: 'Agua', q: 1, pre: 1500 }] };

test('normalizarCantidad acepta coma y rechaza vacíos o negativos', () => {
  assert.equal(normalizarCantidad('0,25'), 0.25); assert.equal(normalizarCantidad(' 1.5 '), 1.5); assert.equal(normalizarCantidad(3), 3);
  for (const x of ['', '-1', '0', 'abc', null, undefined, NaN]) assert.equal(normalizarCantidad(x), null, String(x));
});

test('stockMap suma los movimientos', () => {
  const d = { movs: [{ insumoId: 'a', cant: 10 }, { insumoId: 'a', cant: -2.5 }, { insumoId: 'a', cant: -0.5 }, { insumoId: 'b', cant: 0.1 }, { insumoId: 'b', cant: 0.2 }] };
  const s = stockMap(d); assert.equal(s.get('a'), 7); assert.equal(s.get('b'), 0.3);
});

test('movsVenta descuenta la receta por cantidad y es idempotente', () => {
  const d = base(), m = movsVenta(d, pedido, 'Ana', 100);
  assert.deepEqual(m.map(x => [x.id, x.insumoId, x.tipo, x.cant, x.pedidoId, x.usuario, x.ts]),
    [['v_p1_pisco', 'pisco', 'venta', -0.18, 'p1', 'Ana', 100], ['v_p1_limon', 'limon', 'venta', -0.06, 'p1', 'Ana', 100]]);
  d.movs.push(...m); assert.deepEqual(movsVenta(d, pedido, 'Ana', 101), []);
});

test('sin receta no descuenta y un insumo eliminado se ignora', () => {
  const d = base(); assert.deepEqual(movsVenta(d, { id: 'p2', items: [{ pid: 'agua', q: 3 }] }, 'x', 1), []);
  d.insumos = d.insumos.filter(i => i.id !== 'limon');
  assert.deepEqual(movsVenta(d, pedido, 'x', 1).map(x => x.insumoId), ['pisco']);
});

test('el mismo insumo en dos ítems del pedido suma en un solo movimiento', () => {
  const d = base(); d.carta.push({ id: 'ps2', nom: 'Pisco doble', pre: 9000, receta: [{ insumoId: 'pisco', cant: 0.18 }] });
  const m = movsVenta(d, { id: 'p3', items: [{ pid: 'ps', q: 1 }, { pid: 'ps2', q: 1 }] }, 'x', 1);
  assert.deepEqual(m.map(x => [x.id, x.cant]), [['v_p3_pisco', -0.27], ['v_p3_limon', -0.03]]);
});

test('movsDevolucion repone lo vendido una sola vez', () => {
  const d = base(); d.movs.push(...movsVenta(d, pedido, 'Ana', 100));
  const r = movsDevolucion(d, ['p1'], 200);
  assert.deepEqual(r.map(x => [x.id, x.tipo, x.cant, x.ts]), [['d_p1_pisco', 'devolucion', 0.18, 200], ['d_p1_limon', 'devolucion', 0.06, 200]]);
  d.movs.push(...r); assert.deepEqual(movsDevolucion(d, ['p1'], 201), []);
  assert.equal(stockMap(d).get('pisco'), 5);
});

test('faltantes informa lo que no alcanza', () => {
  const d = base(); d.movs = [{ insumoId: 'pisco', cant: 0.1 }, { insumoId: 'limon', cant: 2 }];
  const f = faltantes(d, d.carta[0], 2, stockMap(d));
  assert.deepEqual(f.map(x => [x.insumo.id, x.necesita, x.hay]), [['pisco', 0.18, 0.1]]);
  assert.deepEqual(faltantes(d, d.carta[1], 5, stockMap(d)), []);
});

test('costoProducto valora la receta al costo actual', () => {
  const d = base(); assert.equal(costoProducto(d, d.carta[0]), 1140); assert.equal(costoProducto(d, d.carta[1]), 0);
});

test('bajoMinimo incluye el stock igual al mínimo', () => {
  const d = base(); d.movs = [{ insumoId: 'pisco', cant: 1 }, { insumoId: 'limon', cant: 2 }];
  assert.deepEqual(bajoMinimo(d, stockMap(d)).map(i => i.id), ['pisco']);
});

test('consumoPeriodo neto de ventas y devoluciones dentro del rango', () => {
  const d = base();
  d.movs.push({ id: 'a', ts: 10, insumoId: 'pisco', tipo: 'venta', cant: -0.5 }, { id: 'b', ts: 20, insumoId: 'pisco', tipo: 'devolucion', cant: 0.1 },
    { id: 'c', ts: 99, insumoId: 'pisco', tipo: 'venta', cant: -3 }, { id: 'e', ts: 15, insumoId: 'pisco', tipo: 'merma', cant: -1 });
  const r = consumoPeriodo(d, 5, 50);
  assert.equal(r.porInsumo.get('pisco'), 0.4); assert.equal(r.costoVendido, 4800);
});

test('plato devuelto que se botó: la merma queda registrada y el stock no cambia', () => {
  const d = base(); d.movs.push(...movsVenta(d, pedido, 'Ana', 100)); const antes = stockMap(d);
  const m = movsDevolucionItem(d, { pid: 'ps', q: 1 }, { pedidoId: 'p1', devId: 'x1', destino: 'merma', motivo: 'Mal preparado', ts: 200, usuario: 'Ana' });
  assert.deepEqual(m.map(x => [x.id, x.tipo, x.cant]), [['di_p1_x1_pisco', 'devolucion', 0.09], ['dm_p1_x1_pisco', 'merma', -0.09], ['di_p1_x1_limon', 'devolucion', 0.03], ['dm_p1_x1_limon', 'merma', -0.03]]);
  assert.equal(m[1].motivo, 'Plato devuelto: Mal preparado'); assert.equal(m[1].pedidoId, 'p1');
  d.movs.push(...m); assert.deepEqual(stockMap(d), antes);
});

test('plato devuelto sin preparar vuelve al inventario', () => {
  const d = base(); d.movs.push(...movsVenta(d, pedido, 'Ana', 100));
  const m = movsDevolucionItem(d, { pid: 'ps', q: 2 }, { pedidoId: 'p1', devId: 'x2', destino: 'stock', motivo: 'Demora', ts: 200 });
  assert.deepEqual(m.map(x => [x.tipo, x.cant]), [['devolucion', 0.18], ['devolucion', 0.06]]);
  d.movs.push(...m); assert.equal(stockMap(d).get('pisco'), 5); assert.equal(stockMap(d).get('limon'), 2);
  assert.deepEqual(movsDevolucionItem(d, { pid: 'agua', q: 1 }, { pedidoId: 'p1', devId: 'x3', destino: 'merma', motivo: 'x', ts: 1 }), []);
});

test('anular la visita después de devolver un plato devuelve solo lo que falta', () => {
  const d = base(); d.movs.push(...movsVenta(d, pedido, 'Ana', 100));
  d.movs.push(...movsDevolucionItem(d, { pid: 'ps', q: 1 }, { pedidoId: 'p1', devId: 'x1', destino: 'stock', motivo: 'Demora', ts: 150 }));
  const m = movsDevolucion(d, ['p1'], 300);
  assert.deepEqual(m.map(x => [x.insumoId, x.cant]), [['pisco', 0.09], ['limon', 0.03]]);
  d.movs.push(...m); assert.equal(stockMap(d).get('pisco'), 5); assert.equal(stockMap(d).get('limon'), 2);
});

test('resumenMermas agrupa el costo por motivo, incluidas las mermas a mano', () => {
  const d = base(); d.movs.push(...movsVenta(d, pedido, 'Ana', 100));
  d.movs.push(...movsDevolucionItem(d, { pid: 'ps', q: 2 }, { pedidoId: 'p1', devId: 'x1', destino: 'merma', motivo: 'Mal preparado', ts: 200 }));
  d.movs.push({ id: 'm1', ts: 300, insumoId: 'limon', tipo: 'merma', cant: -0.5, motivo: 'Vencido' }, { id: 'm2', ts: 5000, insumoId: 'limon', tipo: 'merma', cant: -1 });
  const r = resumenMermas(d, 0, 1000);
  assert.equal(r.costo, Math.round(0.18 * 12000 + 0.06 * 2000 + 0.5 * 2000));
  assert.deepEqual(r.porMotivo.map(x => [x.motivo, x.costo]), [['Plato devuelto: Mal preparado', 2280], ['Vencido', 1000]]);
  assert.equal(resumenMermas(d, 4000, 6000).porMotivo[0].motivo, 'Sin motivo');
});

test('la copia de inventario.js en la función aforia-mesa es idéntica', async () => {
  const { readFile } = await import('node:fs/promises');
  const a = await readFile(new URL('../../js/inventario.js', import.meta.url), 'utf8');
  const b = await readFile(new URL('../../supabase/functions/aforia-mesa/inventario.js', import.meta.url), 'utf8');
  assert.equal(b, a, 'Copia js/inventario.js a supabase/functions/aforia-mesa/inventario.js');
});
