import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizarRut, armarDocumento } from '../../js/dte.js';

const visita = (extra = {}) => ({ id: 'v1', propina: 2380, pedidos: [
  { id: 'p1', items: [{ nom: 'Pisco sour', pre: 5900, q: 1 }, { nom: 'Ceviche', pre: 12000, q: 1 }] },
  { id: 'p2', items: [{ nom: 'Pisco sour', pre: 5900, q: 1 }] }], ...extra });
const ahora = new Date(2026, 11, 24, 23, 50).getTime();

test('normalizarRut acepta puntos, sin guion y k minúscula; rechaza dígito malo', () => {
  assert.equal(normalizarRut('76.430.498-5'), '76430498-5');
  assert.equal(normalizarRut('764304985'), '76430498-5');
  assert.equal(normalizarRut(' 76430498-5 '), '76430498-5');
  assert.equal(normalizarRut('10.000.013-k'), '10000013-K');
  assert.equal(normalizarRut('76430498-4'), null);
  for (const x of ['', null, undefined, 'abc', '1-9x']) assert.equal(normalizarRut(x), null, String(x));
});

test('boleta agrupa ítems, calcula neto e IVA y deja fuera la propina', () => {
  const d = armarDocumento(visita(), { ahora });
  assert.equal(d.tipo, 39); assert.equal(d.fecha, '2026-12-24');
  assert.deepEqual(d.items, [{ nom: 'Pisco sour', q: 2, pre: 5900, monto: 11800 }, { nom: 'Ceviche', q: 1, pre: 12000, monto: 12000 }]);
  assert.equal(d.neto, 20000); assert.equal(d.iva, 3800); assert.equal(d.total, 23800);
  assert.ok(!('propina' in d)); assert.equal(d.items.reduce((s, i) => s + i.monto, 0), 23800);
});

test('factura exige receptor y lo conserva', () => {
  assert.throws(() => armarDocumento(visita(), { tipo: 33, ahora }), /Falta el receptor/);
  const r = { rut: '76430498-5', razon: 'HOSTY SPA', giro: 'Informática', dir: 'Arturo Prat 527', comuna: 'Curicó' };
  const d = armarDocumento(visita(), { tipo: 33, receptor: r, ahora });
  assert.equal(d.tipo, 33); assert.deepEqual(d.receptor, r);
});

test('nota de crédito exige referencia', () => {
  assert.throws(() => armarDocumento(visita(), { tipo: 61, ahora }), /referencia/i);
  const d = armarDocumento(visita(), { tipo: 61, ahora, referencia: { tipo: 39, folio: 752954, fecha: '2026-12-24', razon: 'Anula documento' } });
  assert.equal(d.tipo, 61); assert.equal(d.referencia.folio, 752954); assert.equal(d.total, 23800);
});

test('total cero no genera documento', () => {
  assert.equal(armarDocumento({ id: 'v2', pedidos: [{ id: 'p', items: [{ nom: 'Agua', pre: 0, q: 2 }] }] }, { ahora }), null);
  assert.equal(armarDocumento({ id: 'v3', pedidos: [] }, { ahora }), null);
});

test('usa v.total cuando existe', () => {
  const d = armarDocumento(visita({ total: 23800 }), { ahora }); assert.equal(d.total, 23800);
});
