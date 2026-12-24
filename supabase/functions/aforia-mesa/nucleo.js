// Aforia · Lógica de la función aforia-mesa (pedidos por QR en la mesa).
// JavaScript puro: lo usan la función de Supabase (Deno) y el simulador de las pruebas en el navegador.
// Todo acceso a datos llega por `ctx`, así se prueba sin base de datos.
// Regla de oro: el celular nunca pone precios ni nombres, y nada llega a cocina sin que el garzón confirme.
import { stockMap, faltantes } from './inventario.js';

export const TOPES = { porPlato: 10, platos: 30, notaPlato: 140, notaGeneral: 200 };
export const ROLES_SALA = ['dueno', 'admin', 'cajero', 'anfitrion', 'mesero'];
const TIPOS_LLAMADO = ['mozo', 'cuenta'];
const MOTIVOS_SIN_CAMBIO = 'Ya no se puede cambiar: el garzón ya lo vio';

const ok = (body) => ({ status: 200, body });
const no = (status, error, extra = {}) => ({ status, body: { error, ...extra } });
const texto = (x, max) => String(x ?? '').trim().slice(0, max);
const uid = () => crypto.randomUUID();

class Falla extends Error { constructor(r) { super(r.body.error); this.r = r; } }
const falla = (...a) => { throw new Falla(no(...a)); };

// Vista para el celular: nunca expone el identificador del celular ni quién resolvió.
function vistaPublica(s, pedidos = []) {
  let progreso = { pendiente: 'esperando', cancelada: 'cancelado', rechazada: 'rechazado', atendida: 'atendido' }[s.estado];
  if (s.estado === 'confirmada') {
    // Al confirmar, la app puede dividirlo por estación: <pedidoId> y <pedidoId>_2, _3… Manda el más atrasado.
    const ps = pedidos.filter(x => x.id === s.pedidoId || String(x.id).startsWith(s.pedidoId + '_'));
    progreso = !ps.length ? 'confirmado' : ps.every(p => p.entregado) ? 'servido' : ps.every(p => p.listo) ? 'listo' : 'preparacion';
  }
  const { dispositivo, por, ...resto } = s;
  return { ...resto, progreso };
}

// Mesa y visita abierta; con `conCodigo`, exige el código de la visita (salvo que el local lo apague).
async function mesaYVisita(p, ctx, conCodigo) {
  const local = await ctx.local(p.l); if (!local) falla(404, 'Mesa no encontrada');
  const mesa = await ctx.mesa(p.l, p.m); if (!mesa) falla(404, 'Mesa no encontrada');
  const visita = await ctx.visitaAbierta(p.l, p.m);
  const pideCodigo = local.config?.qrCodigo !== false;
  if (conCodigo) {
    if (!visita) falla(409, 'La mesa no está abierta. Pídele al garzón que la abra.', { codigo: 'cerrada' });
    if (pideCodigo && (!visita.codigo || String(p.codigo ?? '') !== String(visita.codigo))) falla(403, 'Código incorrecto', { codigo: 'codigo' });
  }
  return { local, mesa, visita, pideCodigo };
}

// Valida los ítems contra la carta del servidor: precio y nombre salen de `productos`, nunca del celular.
export function armarItems(entrada, productos) {
  if (!Array.isArray(entrada) || !entrada.length) falla(400, 'El pedido está vacío');
  if (entrada.length > TOPES.platos) falla(400, `Máximo ${TOPES.platos} platos por pedido`);
  const items = entrada.map(x => {
    const prod = productos.find(p => p.id === x?.pid && p.activo !== false);
    if (!prod) falla(400, 'Uno de los productos ya no está en la carta');
    const n = Math.round(Number(x.q)), q = Number.isFinite(n) && n >= 1 ? n : 1;
    if (q > TOPES.porPlato) falla(400, `Máximo ${TOPES.porPlato} de un mismo plato; si son más, pídelo al garzón`);
    const nota = texto(x.nota, TOPES.notaPlato);
    return { pid: prod.id, nom: prod.nom, pre: +prod.pre || 0, q, ...(nota ? { nota } : {}) };
  });
  if (items.reduce((a, i) => a + i.q, 0) > TOPES.platos) falla(400, `Máximo ${TOPES.platos} platos por pedido`);
  return items;
}

async function revisarAgotados(l, items, productos, ctx) {
  const { insumos, movs } = await ctx.inventario(l), d = { carta: productos, insumos, movs }, stock = stockMap(d);
  const porPid = new Map(); for (const i of items) porPid.set(i.pid, (porPid.get(i.pid) || 0) + i.q);
  const ag = [...porPid].filter(([pid, q]) => faltantes(d, productos.find(p => p.id === pid), q, stock).length).map(([pid]) => pid);
  if (ag.length) falla(409, 'Se agotó: ' + ag.map(pid => productos.find(p => p.id === pid).nom).join(', '), { agotados: ag });
}

async function limitarEnvio(p, ctx) {
  if (!(await ctx.limitar(`envio5:${p.l}:${p.m}`, 1, 5)) || !(await ctx.limitar(`envio600:${p.l}:${p.m}`, 20, 600)))
    falla(429, 'Vas muy rápido; espera unos segundos', { codigo: 'limite' });
}

// Una solicitud propia de este celular, de la visita abierta.
async function propia(p, ctx, visita) {
  const s = (await ctx.solicitudes(p.l, visita.id)).find(x => x.id === p.id);
  if (!s) falla(404, 'Solicitud no encontrada');
  if (s.dispositivo !== p.disp) falla(403, 'Esta solicitud es de otro celular');
  if (s.estado !== 'pendiente') falla(409, MOTIVOS_SIN_CAMBIO);
  return s;
}
async function guardarSiSigue(p, ctx, nuevo, prev) {
  if (!(await ctx.guardarSi(p.l, nuevo, prev))) falla(409, MOTIVOS_SIN_CAMBIO);
  return ok({ solicitud: vistaPublica(nuevo) });
}

const PUBLICAS = {
  async carta(p, ctx) {
    const { local, mesa, visita, pideCodigo } = await mesaYVisita(p, ctx, false);
    const productos = (await ctx.productos(p.l)).filter(x => x.activo !== false);
    const { insumos, movs } = await ctx.inventario(p.l), d = { carta: productos, insumos, movs }, stock = stockMap(d);
    return ok({
      local: { nombre: local.nombre, noche: local.config?.estilo === 'noche' },
      mesa: { nombre: mesa.nombre || `${mesa.forma === 'barra' ? 'Barra' : 'Mesa'} ${mesa.nro ?? ''}`.trim() },
      abierta: !!visita, pideCodigo,
      productos: productos.map(x => ({ id: x.id, nom: x.nom, cat: x.cat, pre: +x.pre || 0, agotado: faltantes(d, x, 1, stock).length > 0 })),
    });
  },
  async enviar(p, ctx) {
    const { visita } = await mesaYVisita(p, ctx, true);
    const productos = await ctx.productos(p.l), items = armarItems(p.items, productos);
    await revisarAgotados(p.l, items, productos, ctx);
    await limitarEnvio(p, ctx);
    const nota = texto(p.nota, TOPES.notaGeneral);
    const s = { id: uid(), visitaId: visita.id, mesaId: p.m, tipo: 'pedido', dispositivo: p.disp, items, nota, estado: 'pendiente', version: 1, ts: ctx.ahora() };
    await ctx.guardar(p.l, s);
    return ok({ solicitud: vistaPublica(s) });
  },
  async editar(p, ctx) {
    const { visita } = await mesaYVisita(p, ctx, true), s = await propia(p, ctx, visita);
    if (p.version !== undefined && +p.version !== s.version) falla(409, 'Tu pedido cambió en otro lado; revísalo de nuevo');
    const productos = await ctx.productos(p.l), items = armarItems(p.items, productos);
    await revisarAgotados(p.l, items, productos, ctx);
    await limitarEnvio(p, ctx);
    return guardarSiSigue(p, ctx, { ...s, items, nota: texto(p.nota, TOPES.notaGeneral), version: s.version + 1, editada: ctx.ahora() }, s.version);
  },
  async cancelar(p, ctx) {
    const { visita } = await mesaYVisita(p, ctx, true), s = await propia(p, ctx, visita);
    return guardarSiSigue(p, ctx, { ...s, estado: 'cancelada', version: s.version + 1, resuelta: ctx.ahora() }, s.version);
  },
  async llamar(p, ctx) {
    if (!TIPOS_LLAMADO.includes(p.tipo)) falla(400, 'Tipo de llamado no válido');
    const { visita } = await mesaYVisita(p, ctx, true);
    const ya = (await ctx.solicitudes(p.l, visita.id)).find(x => x.tipo === p.tipo && x.estado === 'pendiente');
    if (ya) return ok({ solicitud: vistaPublica(ya) });
    const s = { id: uid(), visitaId: visita.id, mesaId: p.m, tipo: p.tipo, dispositivo: p.disp, items: [], nota: '', estado: 'pendiente', version: 1, ts: ctx.ahora() };
    await ctx.guardar(p.l, s);
    return ok({ solicitud: vistaPublica(s) });
  },
  async estado(p, ctx) {
    const { visita } = await mesaYVisita(p, ctx, true);
    const sols = (await ctx.solicitudes(p.l, visita.id)).filter(x => x.dispositivo === p.disp).sort((a, b) => a.ts - b.ts);
    const pedidos = await ctx.pedidos(p.l, visita.id);
    return ok({ solicitudes: sols.map(s => vistaPublica(s, pedidos)) });
  },
};

// Acciones del equipo del local: exigen sesión con un rol de Sala. `l` es el local.
async function delLocal(p, ctx, tipos) {
  const s = await ctx.solicitud(p.l, String(p.id ?? ''));
  if (!s) falla(404, 'Solicitud no encontrada');
  if (!tipos.includes(s.tipo)) falla(400, 'Esta acción no corresponde a este tipo de solicitud');
  return s;
}
const EQUIPO = {
  async resolver(p, ctx) {
    const s = await delLocal(p, ctx, ['pedido']);
    if (!['confirmar', 'rechazar'].includes(p.decision)) falla(400, 'Decisión no válida');
    if (s.estado !== 'pendiente') falla(409, 'Ya fue resuelta', { solicitud: s });
    if (+p.version !== s.version) falla(409, 'El cliente cambió su pedido', { solicitud: s });
    const base = { ...s, version: s.version + 1, resuelta: ctx.ahora(), por: ctx.usuario || null };
    let nuevo;
    if (p.decision === 'rechazar') {
      const motivo = texto(p.motivo, 100); if (!motivo) falla(400, 'Indica el motivo del rechazo');
      nuevo = { ...base, estado: 'rechazada', motivo };
    } else {
      const pedidoId = texto(p.pedidoId, 64); if (!pedidoId) falla(400, 'Falta el identificador del pedido');
      nuevo = { ...base, estado: 'confirmada', pedidoId };
      if (Array.isArray(p.items)) {
        const items = armarItems(p.items, await ctx.productos(p.l)), clave = xs => JSON.stringify(xs.map(i => [i.pid, i.q, i.nota || '']));
        if (clave(items) !== clave(s.items)) Object.assign(nuevo, { items, ajustada: true });
      }
    }
    if (!(await ctx.guardarSi(p.l, nuevo, s.version))) falla(409, 'El cliente cambió su pedido', { solicitud: await ctx.solicitud(p.l, s.id) });
    return ok({ solicitud: nuevo });
  },
  async atender(p, ctx) {
    const s = await delLocal(p, ctx, TIPOS_LLAMADO);
    if (s.estado !== 'pendiente') return ok({ solicitud: s });
    const nuevo = { ...s, estado: 'atendida', version: s.version + 1, resuelta: ctx.ahora(), por: ctx.usuario || null };
    if (!(await ctx.guardarSi(p.l, nuevo, s.version))) return ok({ solicitud: await ctx.solicitud(p.l, s.id) });
    return ok({ solicitud: nuevo });
  },
};

export async function manejar(accion, p = {}, ctx) {
  try {
    if (EQUIPO[accion]) {
      if (!ROLES_SALA.includes(ctx.rol)) return no(403, 'No perteneces a este local');
      return await EQUIPO[accion](p, ctx);
    }
    const f = PUBLICAS[accion];
    if (!f) return no(400, 'Acción desconocida');
    // El identificador del celular lo inventa el propio celular: se acota antes de usarlo o guardarlo.
    p = { ...p, disp: typeof p.disp === 'string' ? texto(p.disp, 64) : '' };
    if (!p.disp) return no(400, 'Vuelve a escanear el QR de la mesa');
    if (!(await ctx.limitar(`disp:${p.disp}`, 60, 60))) return no(429, 'Vas muy rápido; espera unos segundos', { codigo: 'limite' });
    return await f(p, ctx);
  } catch (e) {
    if (e instanceof Falla) return e.r;
    throw e;
  }
}
