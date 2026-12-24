// Documento tributario neutral (boleta 39, factura 33, nota de crédito 61).
// No depende de ningún proveedor: cada conector lo traduce a su formato.
export const IVA = 0.19;

export function normalizarRut(x) {
  const s = String(x ?? '').replace(/[.\s]/g, '').toUpperCase();
  const m = s.match(/^(\d{1,8})-?([\dK])$/); if (!m) return null;
  let suma = 0, mul = 2;
  for (let i = m[1].length - 1; i >= 0; i--) { suma += Number(m[1][i]) * mul; mul = mul === 7 ? 2 : mul + 1; }
  const r = 11 - (suma % 11), dv = r === 11 ? '0' : r === 10 ? 'K' : String(r);
  return dv === m[2] ? `${Number(m[1])}-${dv}` : null;
}

const fechaLocal = ts => { const f = new Date(ts); return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`; };

export function armarDocumento(v, { tipo = 39, receptor = null, referencia = null, ahora = Date.now() } = {}) {
  if (tipo === 33 && !receptor) throw new Error('Falta el receptor');
  if (tipo === 61 && !referencia) throw new Error('Falta la referencia al documento que se anula');
  const agrup = new Map();
  for (const p of v.pedidos || []) for (const i of p.items || []) {
    const k = i.nom + '|' + i.pre, a = agrup.get(k) || { nom: i.nom, q: 0, pre: i.pre, monto: 0 };
    a.q += i.q; a.monto = a.q * a.pre; agrup.set(k, a);
  }
  const items = [...agrup.values()].filter(i => i.q > 0 && i.monto > 0);
  const total = v.total ?? items.reduce((s, i) => s + i.monto, 0);
  if (!(total > 0) || !items.length) return null;
  const neto = Math.round(total / (1 + IVA));
  const doc = { tipo, fecha: fechaLocal(ahora), items, neto, iva: total - neto, total };
  if (receptor) doc.receptor = receptor;
  if (referencia) doc.referencia = referencia;
  return doc;
}
