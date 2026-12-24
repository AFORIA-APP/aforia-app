// Aforia · Inventario con recetas.
// El stock nunca se guarda: es la suma de movimientos (compra, venta, merma, ajuste, devolucion).
// Así dos equipos que descuentan a la vez nunca se pisan. Módulo puro, sin acceso al DOM.

const r3 = x => Math.round(x * 1000) / 1000;
const insumoDe = (d, id) => (d.insumos || []).find(i => i.id === id);
const productoDe = (d, id) => (d.carta || []).find(p => p.id === id);
const lineas = (d, producto) => (producto?.receta || []).filter(l => insumoDe(d, l.insumoId) && normalizarCantidad(l.cant) !== null);

export function normalizarCantidad(x) {
  if (x === null || x === undefined) return null;
  const n = typeof x === 'number' ? x : Number(String(x).trim().replace(',', '.'));
  return String(x).trim() !== '' && Number.isFinite(n) && n > 0 ? n : null;
}

export function stockMap(d) {
  const s = new Map();
  for (const m of d.movs || []) s.set(m.insumoId, (s.get(m.insumoId) || 0) + (+m.cant || 0));
  for (const [k, v] of s) s.set(k, r3(v));
  return s;
}

// Un movimiento por insumo y pedido (id v_<pedido>_<insumo>): enviar o sincronizar dos veces no duplica.
export function movsVenta(d, pedido, usuario, ts) {
  if ((d.movs || []).some(m => m.tipo === 'venta' && m.pedidoId === pedido.id)) return [];
  const porInsumo = new Map();
  for (const it of pedido.items || []) for (const l of lineas(d, productoDe(d, it.pid)))
    porInsumo.set(l.insumoId, (porInsumo.get(l.insumoId) || 0) + normalizarCantidad(l.cant) * (+it.q || 0));
  return [...porInsumo].filter(([, c]) => c > 0).map(([insumoId, c]) => ({
    id: `v_${pedido.id}_${insumoId}`, ts, insumoId, tipo: 'venta', cant: -r3(c), pedidoId: pedido.id, usuario }));
}

// Al anular una visita devuelve lo vendido de sus pedidos, menos lo que ya volvió por platos devueltos (di_…).
export function movsDevolucion(d, pedidoIds, ts) {
  const ids = new Set(pedidoIds), movs = d.movs || [];
  const hecho = new Set(movs.filter(m => m.tipo === 'devolucion').map(m => m.id)), yaVolvio = new Map();
  for (const m of movs) if (m.tipo === 'devolucion' && String(m.id).startsWith('di_') && ids.has(m.pedidoId))
    yaVolvio.set(m.pedidoId + '|' + m.insumoId, (yaVolvio.get(m.pedidoId + '|' + m.insumoId) || 0) + m.cant);
  return movs.filter(m => m.tipo === 'venta' && ids.has(m.pedidoId) && !hecho.has(`d_${m.pedidoId}_${m.insumoId}`))
    .map(m => ({ id: `d_${m.pedidoId}_${m.insumoId}`, ts, insumoId: m.insumoId, tipo: 'devolucion', cant: r3(Math.abs(m.cant) - (yaVolvio.get(m.pedidoId + '|' + m.insumoId) || 0)), pedidoId: m.pedidoId, motivo: 'Anulación' }))
    .filter(m => m.cant > 0);
}

// Plato devuelto: sus insumos vuelven al stock (devolución). Si el plato se preparó y se botó (destino "merma"),
// además se registra la merma con su motivo: el stock sigue descontado, pero el costo pasa de "vendido" a "merma".
export function movsDevolucionItem(d, item, { pedidoId, devId, destino, motivo, ts, usuario }) {
  const out = [];
  for (const l of lineas(d, productoDe(d, item.pid))) {
    const cant = r3(normalizarCantidad(l.cant) * (+item.q || 0)); if (!(cant > 0)) continue;
    const base = { ts, insumoId: l.insumoId, pedidoId, ...(usuario ? { usuario } : {}) };
    out.push({ id: `di_${pedidoId}_${devId}_${l.insumoId}`, ...base, tipo: 'devolucion', cant, motivo: 'Plato devuelto: ' + motivo });
    if (destino === 'merma') out.push({ id: `dm_${pedidoId}_${devId}_${l.insumoId}`, ...base, tipo: 'merma', cant: -cant, motivo: 'Plato devuelto: ' + motivo });
  }
  return out;
}

// Costo de las mermas del período [desde, hasta), por motivo (incluye las registradas a mano en Inventario).
export function resumenMermas(d, desde, hasta) {
  const por = new Map(); let costo = 0;
  for (const m of d.movs || []) if (m.tipo === 'merma' && m.ts >= desde && m.ts < hasta) {
    const c = -m.cant * (+insumoDe(d, m.insumoId)?.costo || 0), k = m.motivo || 'Sin motivo', x = por.get(k) || { motivo: k, costo: 0, ev: new Set() };
    x.costo += c; x.ev.add(String(m.id).startsWith('dm_') ? String(m.id).split('_').slice(0, 3).join('_') : m.id); por.set(k, x); costo += c;
  }
  return { costo: Math.round(costo), porMotivo: [...por.values()].map(x => ({ motivo: x.motivo, costo: Math.round(x.costo), n: x.ev.size })).sort((a, b) => b.costo - a.costo) };
}

export function faltantes(d, producto, q, stock) {
  return lineas(d, producto).map(l => ({ insumo: insumoDe(d, l.insumoId), necesita: r3(normalizarCantidad(l.cant) * q), hay: stock.get(l.insumoId) || 0 }))
    .filter(x => x.hay < x.necesita);
}

export function costoProducto(d, producto) {
  return Math.round(lineas(d, producto).reduce((a, l) => a + normalizarCantidad(l.cant) * (+insumoDe(d, l.insumoId).costo || 0), 0));
}

export function bajoMinimo(d, stock) {
  return (d.insumos || []).filter(i => (stock.get(i.id) || 0) <= (+i.minimo || 0));
}

export function consumoPeriodo(d, desde, hasta) {
  const porInsumo = new Map();
  for (const m of d.movs || []) if ((m.tipo === 'venta' || m.tipo === 'devolucion') && m.ts >= desde && m.ts < hasta)
    porInsumo.set(m.insumoId, (porInsumo.get(m.insumoId) || 0) - m.cant);
  let costoVendido = 0;
  for (const [k, v] of porInsumo) { porInsumo.set(k, r3(v)); costoVendido += v * (+insumoDe(d, k)?.costo || 0); }
  return { costoVendido: Math.round(costoVendido), porInsumo };
}
