// Aforia · Solicitudes que llegan del QR de la mesa (pedidos y llamados al garzón). Módulo puro, sin DOM.
const MIN = 60_000;

export function codigoMesa() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 10000;
  return String(n).padStart(4, '0');
}

const firma = items => JSON.stringify([...(items || [])].map(i => [i.pid, +i.q]).sort((a, b) => String(a[0]).localeCompare(String(b[0])) || a[1] - b[1]));

// Avisos para que el garzón confirme con la mesa antes de enviar a cocina.
export function alertasSolicitud(sol, { pax = 1, otras = [], agotados = new Set(), ahora = 0 } = {}) {
  const out = [], items = sol.items || [], porPid = new Map();
  for (const i of items) { const a = porPid.get(i.pid) || { nom: i.nom, q: 0 }; a.q += +i.q || 0; porPid.set(i.pid, a); }
  for (const { nom, q } of porPid.values()) if (q >= 5) out.push(`5 o más de ${nom}`);
  if (items.reduce((a, i) => a + (+i.q || 0), 0) > 3 * Math.max(1, +pax || 1)) out.push('Más de 3 platos por persona');
  const f = firma(items);
  const igual = otras.filter(o => o.id !== sol.id && o.tipo === 'pedido' && o.visitaId === sol.visitaId && !['cancelada', 'rechazada'].includes(o.estado)
    && Math.abs(sol.ts - o.ts) <= 5 * MIN && firma(o.items) === f).sort((a, b) => b.ts - a.ts)[0];
  if (igual) out.push(`Igual a otra solicitud de hace ${Math.max(0, Math.round((ahora - igual.ts) / MIN))} min`);
  for (const [pid, { nom }] of porPid) if (agotados.has(pid)) out.push(`Se agotó: ${nom}`);
  return out;
}

export const pendientesDe = (d, visitaId) => (d.solicitudes || []).filter(s => s.visitaId === visitaId && s.estado === 'pendiente').sort((a, b) => a.ts - b.ts);

// Resumen para Analítica de lo pedido por QR en el período [t0, t1).
export function resumenQR(sols, pedidos, t0, t1) {
  const en = x => x.ts >= t0 && x.ts < t1, prom = xs => xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
  const S = (sols || []).filter(en), P = S.filter(s => s.tipo === 'pedido'), L = S.filter(s => s.tipo !== 'pedido');
  const est = e => P.filter(s => s.estado === e), ped = (pedidos || []).filter(en);
  const motivos = new Map();
  for (const s of est('rechazada')) { const m = String(s.motivo || 'Sin motivo').replace(/ \(.*\)$/, ''); motivos.set(m, (motivos.get(m) || 0) + 1); }
  const resueltas = xs => xs.filter(s => s.resuelta).map(s => s.resuelta - s.ts);
  return {
    solicitudes: P.length, confirmadas: est('confirmada').length, rechazadas: est('rechazada').length, canceladas: est('cancelada').length,
    pctQR: ped.length ? Math.round(ped.filter(p => p.origen === 'qr').length / ped.length * 100) : 0,
    confirmacionMs: prom(resueltas(est('confirmada'))),
    porMotivo: [...motivos].map(([motivo, n]) => ({ motivo, n })).sort((a, b) => b.n - a.n),
    llamados: L.length, atencionMs: prom(resueltas(L.filter(s => s.estado === 'atendida'))),
  };
}
