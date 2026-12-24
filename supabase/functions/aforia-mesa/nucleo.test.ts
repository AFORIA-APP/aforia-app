import { assertEquals, assert } from 'jsr:@std/assert@1';
// @ts-ignore: módulo JavaScript puro
import { manejar } from './nucleo.js';

const L = 'loc1', M = 'm1';
type Db = Record<string, any>;
function base(): Db {
  return {
    local: { id: L, nombre: 'Bar Piso 21', config: { estilo: 'noche' } },
    mesas: [{ id: M, nro: 4, nombre: 'Terraza 4' }],
    visitas: [{ id: 'v1', mesaId: M, codigo: '4821', pax: 2, estado: 'activa', t: { sentado: 1 }, pedidos: [] }],
    productos: [
      { id: 'p1', nom: 'Pisco sour', cat: 'Bebidas', pre: 5900, activo: true },
      { id: 'p2', nom: 'Ceviche', cat: 'Entradas', pre: 12000, activo: true, receta: [{ insumoId: 'i1', cant: 0.2 }] },
      { id: 'p3', nom: 'Oculto', cat: 'Bebidas', pre: 1000, activo: false }],
    insumos: [{ id: 'i1', nom: 'Pescado', unidad: 'kg' }],
    movs: [{ id: 'c1', insumoId: 'i1', cant: 1, tipo: 'compra' }],
    solicitudes: [] as any[], pedidos: [] as any[], limites: [] as string[], bloquear: new Set<string>(), t: 1_000_000,
  };
}
function ctx(db: Db, rol: string | null = null) {
  return {
    rol, usuario: rol ? 'garzon@test.cl' : null,
    ahora: () => db.t,
    limitar: async (clave: string) => { db.limites.push(clave); return !db.bloquear.has(clave.split(':')[0]); },
    local: async (l: string) => (l === L ? db.local : null),
    mesa: async (l: string, m: string) => (l === L ? db.mesas.find((x: any) => x.id === m) ?? null : null),
    visitaAbierta: async (_l: string, m: string) => db.visitas.find((v: any) => v.mesaId === m && v.estado === 'activa' && !v.t.pago) ?? null,
    productos: async () => db.productos,
    inventario: async () => ({ insumos: db.insumos, movs: db.movs }),
    solicitudes: async (_l: string, vid: string) => db.solicitudes.filter((s: any) => s.visitaId === vid),
    guardar: async (_l: string, s: any) => { const i = db.solicitudes.findIndex((x: any) => x.id === s.id); if (i >= 0) db.solicitudes[i] = s; else db.solicitudes.push(s); },
    guardarSi: async (_l: string, s: any, prev: number) => { const i = db.solicitudes.findIndex((x: any) => x.id === s.id); if (i < 0 || db.solicitudes[i].version !== prev) return false; db.solicitudes[i] = s; return true; },
    pedidos: async (_l: string, vid: string) => db.pedidos.filter((p: any) => p.visitaId === vid),
  };
}
const P = (extra: Record<string, unknown> = {}) => ({ l: L, m: M, disp: 'cel-A', codigo: '4821', ...extra });
const pedir = (db: Db, items: unknown[], extra = {}) => manejar('enviar', P({ items, ...extra }), ctx(db));

Deno.test('carta muestra solo productos activos y marca agotados', async () => {
  const db = base(); db.movs[0].cant = 0.1;
  const r = await manejar('carta', { l: L, m: M, disp: 'cel-A' }, ctx(db));
  assertEquals(r.status, 200);
  assertEquals(r.body.local, { nombre: 'Bar Piso 21', noche: true });
  assertEquals(r.body.mesa.nombre, 'Terraza 4');
  assertEquals([r.body.abierta, r.body.pideCodigo], [true, true]);
  assertEquals(r.body.productos.map((p: any) => [p.id, p.agotado]), [['p1', false], ['p2', true]]);
  assert(!JSON.stringify(r.body).includes('4821'), 'nunca entrega el código');
  assertEquals((await manejar('carta', { l: L, m: 'nada', disp: 'x' }, ctx(db))).status, 404);
});

Deno.test('sin código o con código incorrecto no se puede pedir', async () => {
  const db = base();
  for (const codigo of [undefined, '0000']) {
    const r = await pedir(db, [{ pid: 'p1', q: 1 }], { codigo });
    assertEquals([r.status, r.body.codigo], [403, 'codigo']);
  }
  db.local.config.qrCodigo = false;
  assertEquals((await pedir(db, [{ pid: 'p1', q: 1 }], { codigo: undefined })).status, 200);
  assertEquals((await manejar('carta', { l: L, m: M }, ctx(db))).body.pideCodigo, false);
});

Deno.test('con la mesa cerrada no se puede pedir', async () => {
  const db = base(); db.visitas[0].t.pago = 5;
  const r = await pedir(db, [{ pid: 'p1', q: 1 }]);
  assertEquals([r.status, r.body.codigo], [409, 'cerrada']);
  assertEquals((await manejar('carta', { l: L, m: M }, ctx(db))).body.abierta, false);
});

Deno.test('con la visita nueva el código viejo no sirve', async () => {
  const db = base(); db.visitas[0].t.pago = 5;
  db.visitas.push({ id: 'v2', mesaId: M, codigo: '1357', pax: 4, estado: 'activa', t: { sentado: 9 }, pedidos: [] });
  assertEquals((await pedir(db, [{ pid: 'p1', q: 1 }])).body.codigo, 'codigo');
  const r = await pedir(db, [{ pid: 'p1', q: 1 }], { codigo: '1357' });
  assertEquals([r.status, r.body.solicitud.visitaId], [200, 'v2']);
});

Deno.test('el precio lo pone el servidor y rechaza productos inválidos', async () => {
  const db = base();
  const r = await pedir(db, [{ pid: 'p1', q: 2, pre: 1, nom: 'Gratis', nota: 'sin azúcar' }], { nota: 'Alergia al maní' });
  assertEquals(r.status, 200);
  const s = db.solicitudes[0];
  assertEquals(s.items, [{ pid: 'p1', nom: 'Pisco sour', pre: 5900, q: 2, nota: 'sin azúcar' }]);
  assertEquals([s.tipo, s.estado, s.version, s.dispositivo, s.mesaId, s.nota], ['pedido', 'pendiente', 1, 'cel-A', M, 'Alergia al maní']);
  for (const pid of ['nope', 'p3']) assertEquals((await pedir(db, [{ pid, q: 1 }])).status, 400);
  assertEquals((await pedir(db, [])).status, 400);
});

Deno.test('respeta los topes', async () => {
  const db = base();
  assertEquals((await pedir(db, [{ pid: 'p1', q: 11 }])).status, 400);
  assertEquals((await pedir(db, Array.from({ length: 31 }, () => ({ pid: 'p1', q: 1 })))).status, 400);
  db.t += 10_000;
  const r = await pedir(db, [{ pid: 'p1', q: '2.7', nota: 'x'.repeat(300) }], { nota: 'y'.repeat(300) });
  assertEquals(r.status, 200);
  const s = r.body.solicitud;
  assertEquals([s.items[0].q, s.items[0].nota.length, s.nota.length], [3, 140, 200]);
  db.t += 10_000;
  assertEquals((await pedir(db, [{ pid: 'p1', q: 0 }])).body.solicitud.items[0].q, 1);
});

Deno.test('un plato agotado se rechaza con su nombre', async () => {
  const db = base(); db.movs[0].cant = 0.3;
  const r = await pedir(db, [{ pid: 'p2', q: 2 }]);
  assertEquals(r.status, 409); assertEquals(r.body.error, 'Se agotó: Ceviche'); assertEquals(r.body.agotados, ['p2']);
});

Deno.test('límite por mesa: un segundo envío dentro de 5 s da 429', async () => {
  const db = base();
  assertEquals((await pedir(db, [{ pid: 'p1', q: 1 }])).status, 200);
  assert(db.limites.includes(`envio5:${L}:${M}`) && db.limites.includes(`envio600:${L}:${M}`) && db.limites.includes('disp:cel-A'));
  db.bloquear.add('envio5');
  const r = await pedir(db, [{ pid: 'p1', q: 1 }]);
  assertEquals([r.status, r.body.codigo], [429, 'limite']);
  db.bloquear = new Set(['disp']);
  assertEquals((await manejar('carta', { l: L, m: M, disp: 'cel-A' }, ctx(db))).status, 429);
});

Deno.test('solo el mismo celular edita o cancela, y editar sube la versión', async () => {
  const db = base();
  const id = (await pedir(db, [{ pid: 'p1', q: 1 }])).body.solicitud.id;
  const otro = { disp: 'cel-B' };
  assertEquals((await manejar('editar', P({ ...otro, id, version: 1, items: [{ pid: 'p1', q: 2 }] }), ctx(db))).status, 403);
  assertEquals((await manejar('cancelar', P({ ...otro, id }), ctx(db))).status, 403);
  const e = await manejar('editar', P({ id, version: 1, items: [{ pid: 'p1', q: 2 }, { pid: 'p2', q: 1 }], nota: 'rápido' }), ctx(db));
  assertEquals(e.status, 200);
  assertEquals([db.solicitudes[0].version, db.solicitudes[0].items.length, !!db.solicitudes[0].editada, db.solicitudes[0].nota], [2, 2, true, 'rápido']);
  const c = await manejar('cancelar', P({ id }), ctx(db));
  assertEquals([c.status, db.solicitudes[0].estado], [200, 'cancelada']);
});

Deno.test('ya confirmada no se puede editar ni cancelar', async () => {
  const db = base();
  const id = (await pedir(db, [{ pid: 'p1', q: 1 }])).body.solicitud.id;
  db.solicitudes[0].estado = 'confirmada';
  for (const [a, x] of [['editar', { id, version: 1, items: [{ pid: 'p1', q: 2 }] }], ['cancelar', { id }]] as const) {
    const r = await manejar(a, P(x), ctx(db));
    assertEquals([r.status, r.body.error], [409, 'Ya no se puede cambiar: el garzón ya lo vio']);
  }
});

Deno.test('llamar dos veces no duplica', async () => {
  const db = base();
  const a = await manejar('llamar', P({ tipo: 'mozo' }), ctx(db));
  const b = await manejar('llamar', P({ tipo: 'mozo' }), ctx(db));
  assertEquals([a.status, b.status], [200, 200]); assertEquals(a.body.solicitud.id, b.body.solicitud.id);
  await manejar('llamar', P({ tipo: 'cuenta' }), ctx(db));
  assertEquals(db.solicitudes.map((s: any) => [s.tipo, s.estado]), [['mozo', 'pendiente'], ['cuenta', 'pendiente']]);
  assertEquals((await manejar('llamar', P({ tipo: 'otro' }), ctx(db))).status, 400);
});

Deno.test('estado muestra el progreso desde el pedido', async () => {
  const db = base();
  const id1 = (await pedir(db, [{ pid: 'p1', q: 1 }])).body.solicitud.id; db.t += 10_000;
  const id2 = (await pedir(db, [{ pid: 'p2', q: 1 }])).body.solicitud.id; db.t += 10_000;
  await pedir(db, [{ pid: 'p1', q: 1 }], { disp: 'cel-B' });
  Object.assign(db.solicitudes.find((s: any) => s.id === id1), { estado: 'confirmada', pedidoId: 'ped1' });
  db.pedidos.push({ id: 'ped1', visitaId: 'v1', listo: 50, entregado: null });
  const r = await manejar('estado', P(), ctx(db));
  assertEquals(r.status, 200);
  assertEquals(r.body.solicitudes.map((s: any) => [s.id, s.progreso]), [[id1, 'listo'], [id2, 'esperando']]);
  assert(!('dispositivo' in r.body.solicitudes[0]), 'no expone el identificador del celular');
  db.pedidos[0].entregado = 60;
  assertEquals((await manejar('estado', P(), ctx(db))).body.solicitudes[0].progreso, 'servido');
  db.solicitudes.find((s: any) => s.id === id2).estado = 'rechazada';
  assertEquals((await manejar('estado', P(), ctx(db))).body.solicitudes[1].progreso, 'rechazado');
});
