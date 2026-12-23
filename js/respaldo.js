// Aforia · Respaldo local del modo nube.
// Guarda en el equipo el estado del local y el registro de sincronización (snap),
// para abrir y vender sin internet y subir lo pendiente al volver la conexión.
// Módulo puro: el almacenamiento se recibe como parámetro (localStorage en la app).

const DIA = 86400000;
const claveR = (u, l) => `AFORIA_R_${u}_${l}`;
const claveC = u => `AFORIA_C_${u}`;
const esCuota = e => e?.name === 'QuotaExceededError' || /quota/i.test(e?.message || '');

function escribir(almacen, clave, obj) {
  try { almacen.setItem(clave, JSON.stringify(obj)); return true; }
  catch (e) { if (esCuota(e)) return false; throw e; }
}
function leer(almacen, clave) {
  try { const t = almacen.getItem(clave); return t ? JSON.parse(t) : null; } catch { return null; }
}

// Una visita se puede descartar del respaldo si está cerrada hace más de 2 días
// y tanto ella como todos sus pedidos ya están en el registro de sincronización.
function descartable(v, snapKeys, limite) {
  const cerrada = v?.t?.limpia; if (!cerrada || cerrada > limite) return false;
  if (!snapKeys.has('visitas:' + v.id)) return false;
  return (v.pedidos || []).every(p => snapKeys.has('pedidos:' + p.id));
}

export function guardarRespaldo(almacen, usuarioId, localId, datos) {
  const clave = claveR(usuarioId, localId), completo = { ...datos, ts: Date.now() };
  if (escribir(almacen, clave, completo)) return { ok: true };
  const snapKeys = new Set((datos.snap || []).map(([k]) => k)), limite = Date.now() - 2 * DIA;
  const fuera = new Set();
  const visitas = (datos.d?.visitas || []).filter(v => {
    if (!descartable(v, snapKeys, limite)) return true;
    fuera.add('visitas:' + v.id); for (const p of v.pedidos || []) fuera.add('pedidos:' + p.id); return false;
  });
  // Lo descartado sale también del snap: si quedara, al reconectar se borraría de la nube.
  const reducido = { ...completo, d: { ...datos.d, visitas }, snap: (datos.snap || []).filter(([k]) => !fuera.has(k)) };
  if (fuera.size && escribir(almacen, clave, reducido)) return { ok: true };
  return { ok: false, motivo: 'cuota' };
}

export const leerRespaldo = (almacen, usuarioId, localId) => leer(almacen, claveR(usuarioId, localId));
export function guardarCuenta(almacen, usuarioId, { miembros, locales }) { escribir(almacen, claveC(usuarioId), { miembros, locales, ts: Date.now() }); }
export const leerCuenta = (almacen, usuarioId) => leer(almacen, claveC(usuarioId));

export function borrarDeOtros(almacen, usuarioId) {
  const borrar = [];
  for (let i = 0; i < almacen.length; i++) {
    const k = almacen.key(i);
    if (!/^AFORIA_[RC]_/.test(k) || k === claveC(usuarioId) || k.startsWith(`AFORIA_R_${usuarioId}_`)) continue;
    borrar.push(k);
  }
  borrar.forEach(k => almacen.removeItem(k));
  return borrar.length;
}

export function esErrorDeRed(e) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!e) return false;
  return /failed to fetch|networkerror|network request failed|load failed|err_internet|fetch failed/i.test(String(e.message || e));
}
