// Aforia · Función segura para emitir boletas, facturas y notas de crédito con el proveedor del local.
// La clave del proveedor se guarda en la tabla `integraciones`, que nadie puede leer desde la app.
// Despliegue: Supabase → Edge Functions → Deploy a new function → Via Editor, nombre "aforia-boletas",
// crear los archivos index.ts, nucleo.ts y openfactura.ts con este contenido y presionar Deploy.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { manejar, type Sec } from './nucleo.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const PROVEEDORES = ['openfactura'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const auth = req.headers.get('Authorization') ?? '';
    const usuario = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
    const servicio = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { accion, local_id, ...p } = await req.json();
    if (!accion || !local_id) return json({ error: 'Faltan datos' }, 400);
    const { data: rol, error: errRol } = await usuario.rpc('mi_rol_local', { p_local: local_id });
    if (errRol || !rol) return json({ error: 'No perteneces a este local' }, 403);

    const r = await manejar(accion, p, {
      rol, fetch,
      async leer() {
        const { data } = await servicio.from('integraciones').select('secreto').eq('local_id', local_id).in('proveedor', PROVEEDORES).maybeSingle();
        return data ? JSON.parse(data.secreto) as Sec : null;
      },
      async guardar(sec) {
        await servicio.from('integraciones').delete().eq('local_id', local_id).in('proveedor', PROVEEDORES);
        const { error } = await servicio.from('integraciones').insert({ local_id, proveedor: sec.proveedor, secreto: JSON.stringify(sec), actualizado: new Date().toISOString() });
        if (error) throw error;
      },
      async borrar() { await servicio.from('integraciones').delete().eq('local_id', local_id).in('proveedor', PROVEEDORES); },
    });
    return json(r.body, r.status);
  } catch (e) {
    return json({ error: 'Error interno', detalle: String((e as Error)?.message ?? e) }, 500);
  }
});
