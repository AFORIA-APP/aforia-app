// Aforia · Función segura para pedir desde la mesa con el QR.
// Los clientes no inician sesión: la función valida mesa, visita abierta y código, pone los precios desde la carta
// y limita las solicitudes. El equipo del local la llama con su sesión para confirmar, rechazar o atender.
// Despliegue: Supabase → Edge Functions → Deploy a new function → Via Editor, nombre "aforia-mesa",
// crear index.ts, nucleo.js e inventario.js con este contenido, DESACTIVAR "Verify JWT" y presionar Deploy.
import { createClient } from 'npm:@supabase/supabase-js@2';
// @ts-ignore: módulo JavaScript puro, compartido con las pruebas del navegador
import { manejar } from './nucleo.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EQUIPO = ['resolver', 'atender'];
type Fila = { data: any };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const servicio = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const { accion, local_id, ...p } = await req.json();
    p.l = local_id ?? p.l;
    if (typeof accion !== 'string' || typeof p.l !== 'string' || !UUID.test(p.l)) return json({ error: 'Mesa no encontrada' }, 404);

    let rol: string | null = null, usuario: string | null = null;
    if (EQUIPO.includes(accion)) {
      const auth = req.headers.get('Authorization') ?? '';
      const cliente = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
      const [{ data: r }, { data: u }] = await Promise.all([cliente.rpc('mi_rol_local', { p_local: p.l }), cliente.auth.getUser()]);
      rol = (r as string) || null; usuario = u?.user?.email ?? null;
    }

    const filas = async (tabla: string, filtro: (q: any) => any) => {
      const out: any[] = [];
      for (let desde = 0; desde < 50_000; desde += 1000) {
        const { data, error } = await filtro(servicio.from(tabla).select('data')).range(desde, desde + 999);
        if (error) { if (tabla === 'insumos' || tabla === 'movimientos') return []; throw error; }
        out.push(...(data as Fila[]).map((f) => f.data));
        if ((data as Fila[]).length < 1000) break;
      }
      return out;
    };
    const ctx = {
      rol, usuario,
      ahora: () => Date.now(),
      async limitar(clave: string, max: number, seg: number) {
        const { data, error } = await servicio.rpc('contar_acceso', { p_clave: clave, p_max: max, p_seg: seg });
        return !error && data === true; // si la base no responde, se frena (más seguro que dejar pasar)
      },
      async local(l: string) {
        const { data } = await servicio.from('locales').select('id,nombre,config').eq('id', l).maybeSingle();
        return data;
      },
      async mesa(l: string, m: string) {
        const { data } = await servicio.from('mesas').select('data').eq('local_id', l).eq('id', String(m ?? '')).maybeSingle();
        return data?.data ?? null;
      },
      async visitaAbierta(l: string, m: string) {
        const vs = await filas('visitas', (q) => q.eq('local_id', l).eq('data->>mesaId', String(m ?? '')));
        return vs.filter((v) => v.estado === 'activa' && !v.t?.pago).sort((a, b) => (b.t?.sentado ?? 0) - (a.t?.sentado ?? 0))[0] ?? null;
      },
      productos: (l: string) => filas('productos', (q) => q.eq('local_id', l)),
      async inventario(l: string) {
        const [insumos, movs] = await Promise.all([filas('insumos', (q) => q.eq('local_id', l)), filas('movimientos', (q) => q.eq('local_id', l))]);
        return { insumos, movs };
      },
      solicitudes: (l: string, vid: string) => filas('solicitudes', (q) => q.eq('local_id', l).eq('visita_id', vid)),
      async solicitud(l: string, id: string) {
        const { data } = await servicio.from('solicitudes').select('data').eq('local_id', l).eq('id', id).maybeSingle();
        return data?.data ?? null;
      },
      async guardar(l: string, s: any) {
        const { error } = await servicio.from('solicitudes').upsert({ local_id: l, id: s.id, visita_id: s.visitaId, data: s, actualizado: new Date().toISOString() });
        if (error) throw error;
      },
      async guardarSi(l: string, s: any, prev: number) {
        const { data, error } = await servicio.from('solicitudes').update({ data: s, actualizado: new Date().toISOString() })
          .eq('local_id', l).eq('id', s.id).eq('data->>version', String(prev)).select('id');
        if (error) throw error;
        return (data ?? []).length === 1;
      },
      pedidos: (l: string, vid: string) => filas('pedidos', (q) => q.eq('local_id', l).eq('visita_id', vid)),
    };
    const r = await manejar(accion, p, ctx);
    return json(r.body, r.status);
  } catch (e) {
    console.error('aforia-mesa', e);
    return json({ error: 'No pudimos procesar tu pedido; inténtalo de nuevo o pídele al garzón' }, 500);
  }
});
