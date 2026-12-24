// Añade functions.invoke al cliente simulado: imita la función "aforia-pagos" con Mercado Pago
// y deriva "aforia-boletas" a boletas-mock.js y "aforia-mesa" a mesa-mock.js.
(() => {
  const orig = Object.getOwnPropertyDescriptor(window, 'supabase');
  let real; Object.defineProperty(window, 'supabase', { configurable: true, get: () => real, set: v => {
    const cc = v.createClient; real = { ...v, createClient: (...a) => { const c = cc(...a); c.functions = { async invoke(nombre, { body }) {
      if (sessionStorage.getItem('MOCK_OFFLINE') === '1') return { data: null, error: { message: 'Failed to send a request to the Edge Function', context: { json: async () => ({}) } } };
      if (nombre === 'aforia-boletas') return window.__boletas(body);
      if (nombre === 'aforia-mesa') return window.__mesaFn(body);
      (window.__mp ||= { calls: [], polls: 0 }).calls.push(body.accion);
      const M = window.__mp;
      if (body.accion === 'guardar_token') return body.token.startsWith('APP_USR-') ? { data: { ok: true }, error: null } : { data: null, error: { message: 'x', context: { json: async () => ({ error: 'La clave debe empezar con APP_USR- o TEST-' }) } } };
      if (body.accion === 'terminales') return { data: { data: { terminals: [{ id: 'NEWLAND_N950__N950NCB000111', operating_mode: 'PDV' }, { id: 'NEWLAND_N950__N950NCB000222', operating_mode: 'UNDEFINED' }] } }, error: null };
      if (body.accion === 'cobrar') { M.orden = { monto: body.monto, terminal: body.terminal }; M.polls = 0; return { data: { id: 'ORD123', status: 'created' }, error: null }; }
      if (body.accion === 'estado') { M.polls++; return { data: M.polls < 2 ? { id: 'ORD123', status: 'at_terminal' } : { id: 'ORD123', status: 'processed', transactions: { payments: [{ id: 'PAY1', paid_amount: String(M.orden.monto), payment_method: { id: 'debvisa', type: 'debit_card' }, reference: { id: '9988776655' }, status: 'processed' }] } }, error: null }; }
      return { data: {}, error: null };
    } }; return c; } };
  } });
})();
