(() => {
  const K = 'MOCK_DB';
  const db = JSON.parse(localStorage.getItem(K) || 'null') || { tables: {}, users: [] };
  // Las solicitudes del QR van en su propia clave: las escribe otra pestaña (la función simulada) y así
  // una pestaña con una copia vieja de MOCK_DB no las pisa al guardar lo suyo.
  const KS = 'MOCK_DB_SOL', leerSol = () => JSON.parse(localStorage.getItem(KS) || '[]');
  const persist = () => { const { solicitudes, ...resto } = db.tables; localStorage.setItem(K, JSON.stringify({ ...db, tables: resto })); };
  // Varias pestañas del mismo navegador comparten la "base de datos": se relee antes de cada operación.
  const recargar = () => { const x = JSON.parse(localStorage.getItem(K) || 'null'); if (x) { db.tables = x.tables; db.users = x.users; } db.tables.solicitudes = leerSol(); };
  // Sin red simulada: cada pestaña marca sessionStorage.MOCK_OFFLINE = '1'. Devuelve el mismo error que supabase-js.
  const sinRed = () => sessionStorage.getItem('MOCK_OFFLINE') === '1';
  const errRed = () => ({ data: null, error: { message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' } });
  const T = n => (db.tables[n] ??= []);
  const pk = { miembros: ['negocio_id', 'user_id'], negocios: ['id'], invitaciones: ['id'], locales: ['id'] };
  const keyOf = (t, r) => (pk[t] || ['local_id', 'id']).map(k => r[k]).join('|');
  const chans = [];
  const emit = (t, ev, row, old) => chans.forEach(c => c.hs.filter(h => h.table === t).forEach(h => setTimeout(() => h.cb({ eventType: ev, new: row || {}, old: old || {} }), 5)));
  window.__mockCalls = []; window.__mockDb = db; window.__mockPersist = () => persist();
  // Tiempo real entre pestañas: lo que escribe otra pestaña (la función simulada del QR) llega como evento.
  const CRUZADAS = ['solicitudes'], vistos = new Map();
  const huella = (t, r) => keyOf(t, r);
  window.__mockSync = () => {
    recargar();
    for (const t of CRUZADAS) {
      const antes = vistos.get(t) || new Map(), ahora = new Map();
      for (const r of T(t)) { const k = huella(t, r), j = JSON.stringify(r); ahora.set(k, j); if (antes.get(k) !== j) emit(t, antes.has(k) ? 'UPDATE' : 'INSERT', JSON.parse(j)); }
      vistos.set(t, ahora);
    }
  };
  window.addEventListener('storage', e => { if (e.key === KS) window.__mockSync(); });
  let user = JSON.parse(sessionStorage.getItem('MOCK_USER') || 'null');
  const rid = () => crypto.randomUUID();
  class Q {
    constructor(t) { this.t = t; this.f = []; this.op = 'select'; }
    select(cols) { this.cols = cols; return this; }
    eq(k, v) { this.f.push(r => r[k] === v); return this; }
    in(k, vs) { this.f.push(r => vs.includes(r[k])); return this; }
    order(k) { this.ord = k; return this; }
    range(a, b) { this.rg = [a, b]; return this; }
    upsert(rows, o) { this.op = 'upsert'; this.rows = [].concat(rows); return this; }
    insert(rows) { this.op = 'insert'; this.rows = [].concat(rows); return this; }
    update(v) { this.op = 'update'; this.val = v; return this; }
    delete() { this.op = 'delete'; return this; }
    then(res, rej) {
      // Red lenta simulada para lecturas: sessionStorage.MOCK_SELECT_DELAY = milisegundos.
      const ms = this.op === 'select' ? +(sessionStorage.getItem('MOCK_SELECT_DELAY') || 0) : 0;
      const go = () => { try { res(this.run()); } catch (e) { rej(e); } };
      ms ? setTimeout(go, ms) : go();
    }
    run() {
      if (sinRed()) return errRed();
      // Tablas que aún no existen (migración pendiente): sessionStorage.MOCK_SIN_TABLAS = 'insumos,movimientos'.
      if ((sessionStorage.getItem('MOCK_SIN_TABLAS') || '').split(',').includes(this.t)) return { data: null, error: { message: `relation "public.${this.t}" does not exist`, code: '42P01' } };
      recargar(); const t = T(this.t); window.__mockCalls.push(this.op + ':' + this.t);
      if (!user) return { data: null, error: { message: 'no auth' } };
      const now = new Date().toISOString();
      if (this.op === 'select') {
        let out = t.filter(r => this.f.every(f => f(r)));
        if (this.ord) out = out.slice().sort((a, b) => String(a[this.ord]).localeCompare(String(b[this.ord])));
        if (this.rg) out = out.slice(this.rg[0], this.rg[1] + 1);
        if (this.t === 'miembros' && /negocios\(/.test(this.cols || '')) out = out.map(r => ({ ...r, negocios: T('negocios').find(n => n.id === r.negocio_id) }));
        return { data: JSON.parse(JSON.stringify(out)), error: null };
      }
      if (this.op === 'upsert' || this.op === 'insert') {
        for (const r0 of this.rows) {
          const r = { creado: now, ...(this.t === 'locales' || this.t === 'invitaciones' ? { id: r0.id || rid() } : {}), ...r0, actualizado: now };
          const i = t.findIndex(x => keyOf(this.t, x) === keyOf(this.t, r));
          if (i >= 0) { t[i] = { ...t[i], ...r }; emit(this.t, 'UPDATE', t[i]); } else { t.push(r); emit(this.t, 'INSERT', r); }
        }
        persist(); return { data: null, error: null };
      }
      if (this.op === 'update') {
        t.forEach((r, i) => { if (this.f.every(f => f(r))) { t[i] = { ...r, ...this.val }; emit(this.t, 'UPDATE', t[i]); } });
        persist(); return { data: null, error: null };
      }
      if (this.op === 'delete') {
        for (let i = t.length - 1; i >= 0; i--) if (this.f.every(f => f(t[i]))) { const o = t[i]; t.splice(i, 1); emit(this.t, 'DELETE', null, { local_id: o.local_id, id: o.id }); }
        persist(); return { data: null, error: null };
      }
    }
  }
  const auth = {
    onAuthStateChange(cb) { this.cb = cb; return { data: { subscription: { unsubscribe() {} } } }; },
    async getSession() { return { data: { session: user ? { user } : null } }; },
    async signUp({ email }) { user = { id: rid(), email }; sessionStorage.setItem('MOCK_USER', JSON.stringify(user)); return { data: { user, session: { user } }, error: null }; },
    async signInWithPassword({ email }) { user = { id: 'u-' + email, email }; sessionStorage.setItem('MOCK_USER', JSON.stringify(user)); return { data: { user, session: { user } }, error: null }; },
    async signOut() { user = null; sessionStorage.removeItem('MOCK_USER'); this.cb?.('SIGNED_OUT'); return {}; },
    async resetPasswordForEmail() { return { error: null }; }, async updateUser() { return { data: {}, error: null }; },
  };
  window.supabase = { createClient: () => ({
    auth,
    from: t => new Q(t),
    async rpc(fn, a) {
      if (sinRed()) return errRed();
      recargar(); window.__mockCalls.push('rpc:' + fn);
      if (fn === 'aceptar_invitaciones') return { data: 0, error: null };
      if (fn === 'crear_negocio') {
        const n = { id: rid(), nombre: a.p_nombre, marca: {}, creado: new Date().toISOString() };
        T('negocios').push(n); T('miembros').push({ negocio_id: n.id, user_id: user.id, rol: 'dueno', email: user.email, nombre: null, creado: n.creado });
        T('locales').push({ id: rid(), negocio_id: n.id, nombre: a.p_local, config: {}, creado: n.creado }); persist(); return { data: n.id, error: null };
      }
    },
    channel(name) { const c = { name, hs: [], on(ev, o, cb) { this.hs.push({ table: o.table, cb }); return this; }, subscribe(cb) { setTimeout(() => cb('SUBSCRIBED'), 10); chans.push(this); return this; } }; return c; },
    removeChannel(c) { const i = chans.indexOf(c); if (i >= 0) chans.splice(i, 1); },
  }) };
})();
