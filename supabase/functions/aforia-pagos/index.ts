// Aforia · Función segura para cobrar con Mercado Pago Point.
// Guarda la clave (Access Token) de cada local en la tabla `integraciones`,
// que nadie puede leer desde la app, y habla con la API de Mercado Pago.
// Despliegue: Supabase → Edge Functions → Deploy a new function → Via Editor,
// nombre "aforia-pagos", pegar este archivo y presionar Deploy.
import { createClient } from 'npm:@supabase/supabase-js@2';

const MP = Deno.env.get('MP_API_URL') ?? 'https://api.mercadopago.com';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const ROLES_ADMIN = ['dueno', 'admin'];
const ROLES_COBRO = ['dueno', 'admin', 'cajero', 'mesero', 'anfitrion'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const auth = req.headers.get('Authorization') ?? '';
    // Cliente con la sesión del usuario: sirve para comprobar su rol en el local.
    const usuario = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
    // Cliente de servicio: único que puede leer las claves guardadas.
    const servicio = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const { accion, local_id, ...p } = await req.json();
    if (!accion || !local_id) return json({ error: 'Faltan datos' }, 400);
    const { data: rol, error: errRol } = await usuario.rpc('mi_rol_local', { p_local: local_id });
    if (errRol || !rol) return json({ error: 'No perteneces a este local' }, 403);

    if (accion === 'guardar_token') {
      if (!ROLES_ADMIN.includes(rol)) return json({ error: 'Solo el dueño o un administrador puede conectar Mercado Pago' }, 403);
      const token = String(p.token ?? '').trim();
      if (!/^(APP_USR|TEST)-[\w-]{10,}$/.test(token)) return json({ error: 'La clave debe empezar con APP_USR- o TEST-' }, 400);
      const prueba = await fetch(`${MP}/terminals/v1/list?limit=1`, { headers: { Authorization: `Bearer ${token}` } });
      if (prueba.status === 401) return json({ error: 'Mercado Pago rechazó la clave. Revisa que la copiaste completa.' }, 400);
      const { error } = await servicio.from('integraciones')
        .upsert({ local_id, proveedor: 'mercadopago', secreto: token, actualizado: new Date().toISOString() });
      if (error) throw error;
      return json({ ok: true });
    }
    if (accion === 'borrar_token') {
      if (!ROLES_ADMIN.includes(rol)) return json({ error: 'Solo el dueño o un administrador' }, 403);
      await servicio.from('integraciones').delete().eq('local_id', local_id).eq('proveedor', 'mercadopago');
      return json({ ok: true });
    }

    const { data: fila } = await servicio.from('integraciones').select('secreto')
      .eq('local_id', local_id).eq('proveedor', 'mercadopago').maybeSingle();
    if (!fila) return json({ error: 'Este local aún no conecta su cuenta de Mercado Pago' }, 409);
    const mp = (ruta: string, init: RequestInit = {}) => fetch(MP + ruta, {
      ...init, headers: { Authorization: `Bearer ${fila.secreto}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
    const responder = (r: { status: number; body: any }) =>
      json(r.status < 300 ? r.body : { error: r.body?.message || r.body?.errors?.[0]?.message || `Mercado Pago respondió ${r.status}`, detalle: r.body }, r.status < 300 ? 200 : 502);

    if (accion === 'terminales') return responder(await mp('/terminals/v1/list?limit=50&offset=0'));
    if (accion === 'modo_pdv') {
      if (!ROLES_ADMIN.includes(rol)) return json({ error: 'Solo el dueño o un administrador' }, 403);
      return responder(await mp('/terminals/v1/setup', { method: 'PATCH', body: JSON.stringify({ terminals: [{ id: p.terminal, operating_mode: 'PDV' }] }) }));
    }
    if (!ROLES_COBRO.includes(rol)) return json({ error: 'Tu rol no puede cobrar' }, 403);
    if (accion === 'cobrar') {
      const monto = Math.round(Number(p.monto));
      if (!(monto > 0) || !p.terminal) return json({ error: 'Monto o máquina inválidos' }, 400);
      const ref = String(p.ref ?? '').replace(/[^\w-]/g, '').slice(0, 64) || crypto.randomUUID();
      return responder(await mp('/v1/orders', {
        method: 'POST', headers: { 'X-Idempotency-Key': ref },
        body: JSON.stringify({
          type: 'point', external_reference: ref, expiration_time: 'PT3M',
          description: String(p.descripcion ?? 'Consumo').slice(0, 150),
          transactions: { payments: [{ amount: String(monto) }] },
          config: { point: { terminal_id: p.terminal, print_on_terminal: 'no_ticket' } },
        }),
      }));
    }
    if (accion === 'estado') return responder(await mp(`/v1/orders/${encodeURIComponent(p.order_id)}`));
    if (accion === 'cancelar') return responder(await mp(`/v1/orders/${encodeURIComponent(p.order_id)}/cancel`, {
      method: 'POST', headers: { 'X-Idempotency-Key': crypto.randomUUID(), 'x-allow-cancelable-status': 'at_terminal' },
    }));
    return json({ error: 'Acción desconocida' }, 400);
  } catch (e) {
    return json({ error: 'Error interno', detalle: String((e as Error)?.message ?? e) }, 500);
  }
});
