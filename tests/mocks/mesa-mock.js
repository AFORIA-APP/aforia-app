// Imita la función segura "aforia-mesa" para las pruebas: ejecuta la lógica real (nucleo.js) contra la base
// simulada en localStorage.MOCK_DB, que comparten todas las pestañas del contexto. Estado en window.__mesa.
(() => {
  const K = 'MOCK_DB';
  const KS = 'MOCK_DB_SOL';
  const leer = () => { const db = JSON.parse(localStorage.getItem(K) || 'null') || { tables: {}, users: [] }; db.tables.solicitudes = JSON.parse(localStorage.getItem(KS) || '[]'); return db; };
  const err = (status, body) => ({ data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { status, json: async () => body } } });
  let nucleo;
  window.__mesa = { calls: [] };
  window.__mesaLimite = false;
  window.__mesaFn = async (body) => {
    nucleo ||= await import('/supabase/functions/aforia-mesa/nucleo.js');
    const { accion, local_id, ...p } = JSON.parse(JSON.stringify(body)); p.l = local_id ?? p.l;
    window.__mesa.calls.push(accion);
    const filas = t => (leer().tables[t] || []).filter(r => r.local_id === p.l);
    const datos = t => filas(t).map(r => r.data);
    const escribir = (fn) => { const t = JSON.parse(localStorage.getItem(KS) || '[]'); const r = fn(t); localStorage.setItem(KS, JSON.stringify(t)); window.__mockSync?.(); return r; };
    const user = JSON.parse(sessionStorage.getItem('MOCK_USER') || 'null'), db0 = leer();
    const loc = (db0.tables.locales || []).find(x => x.id === p.l);
    const rol = user && loc ? (db0.tables.miembros || []).find(x => x.user_id === user.id && x.negocio_id === loc.negocio_id)?.rol ?? null : null;
    const ctx = {
      rol, usuario: rol ? user.email : null,
      ahora: () => window.SMR?.Clock?.now?.() ?? Date.now(),
      limitar: async () => !window.__mesaLimite,
      local: async l => { const x = (leer().tables.locales || []).find(r => r.id === l); return x ? { id: x.id, nombre: x.nombre, config: x.config || {} } : null; },
      mesa: async (l, m) => datos('mesas').find(x => x.id === m) ?? null,
      visitaAbierta: async (l, m) => datos('visitas').filter(v => v.mesaId === m && v.estado === 'activa' && !v.t?.pago).sort((a, b) => (b.t?.sentado ?? 0) - (a.t?.sentado ?? 0))[0] ?? null,
      productos: async () => datos('productos'),
      inventario: async () => ({ insumos: datos('insumos'), movs: datos('movimientos') }),
      solicitudes: async (l, vid) => datos('solicitudes').filter(s => s.visitaId === vid),
      solicitud: async (l, id) => datos('solicitudes').find(s => s.id === id) ?? null,
      guardar: async (l, s) => escribir(t => { const now = new Date().toISOString(), i = t.findIndex(r => r.local_id === l && r.id === s.id), row = { local_id: l, id: s.id, visita_id: s.visitaId, data: s, actualizado: now };
        if (i >= 0) t[i] = row; else t.push(row); }),
      guardarSi: async (l, s, prev) => escribir(t => { const i = t.findIndex(r => r.local_id === l && r.id === s.id);
        if (i < 0 || t[i].data.version !== prev) return false; t[i] = { ...t[i], data: s, actualizado: new Date().toISOString() }; return true; }),
      pedidos: async (l, vid) => filas('pedidos').filter(r => r.visita_id === vid).map(r => r.data),
    };
    const r = await nucleo.manejar(accion, p, ctx);
    return r.status === 200 ? { data: r.body, error: null } : err(r.status, r.body);
  };
})();
