// Aforia · Página del cliente para pedir desde la mesa con el QR (mesa.html).
// Habla solo con la función segura aforia-mesa. Nada llega a cocina hasta que el garzón confirma.
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + Math.round(+n || 0).toLocaleString('es-CL');
const MIN = 60_000, FINALES = ['servido', 'rechazado', 'cancelado', 'atendido'];
const ESTADO = {
  esperando: '⏳ Esperando confirmación del garzón', confirmado: '✅ Confirmado', preparacion: '👩‍🍳 En preparación',
  listo: '🛎️ Listo, ya viene a tu mesa', servido: '🍽️ Servido', rechazado: '❌ Rechazado', cancelado: 'Cancelado', atendido: '✅ El garzón ya te atendió',
};
const LLAMADO = { mozo: '🙋 Llamaste al garzón', cuenta: '🧾 Pediste la cuenta' };

const Q = new URLSearchParams(location.search), L = Q.get('l'), M = Q.get('m');
const DISP = localStorage.getItem('aforia.disp') || (() => { const x = crypto.randomUUID(); localStorage.setItem('aforia.disp', x); return x; })();
const KC = `aforia.codigo.${L}.${M}`;
let sb = null, CARTA = null, CAT = null, CARRO = [], EDIT = null, SOLS = [], VISTA = null, OCUPADO = false;

function cargarScript(src) { return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.append(s); }); }
let tt; function toast(t) { const el = $('#m-toast'); el.textContent = t; el.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('on'), 3500); }
function offline(on) { $('#m-offline').hidden = !on; }

async function api(accion, extra = {}) {
  if (navigator.onLine === false) { offline(true); return { ok: false, red: true }; }
  try {
    const codigo = localStorage.getItem(KC) || undefined;
    const { data, error } = await sb.functions.invoke('aforia-mesa', { body: { accion, l: L, m: M, disp: DISP, codigo, ...extra } });
    if (!error) { offline(false); return { ok: true, data }; }
    let b = {}; try { b = await error.context.json(); } catch {}
    if (!b.error) { offline(true); return { ok: false, red: true }; }
    return { ok: false, status: error.context?.status, ...b };
  } catch { offline(true); return { ok: false, red: true }; }
}

function mostrar(v) {
  VISTA = v;
  for (const s of ['cerrada', 'codigo', 'carta', 'revisar', 'seguir']) $('#m-' + s).hidden = s !== v;
  $('#m-acciones').hidden = !['carta', 'revisar', 'seguir'].includes(v);
  pintarCarro();
  if (v === 'carta') pintarCarta(); else if (v === 'revisar') pintarRevisar(); else if (v === 'seguir') pintarSeguir();
  scrollTo(0, 0);
}
function cerrada(txt = 'La mesa no está abierta. Pídele al garzón que la abra.') { $('#m-cerrada-txt').textContent = txt; mostrar('cerrada'); }
function pedirCodigo(err = '') { localStorage.removeItem(KC); $('#m-codigo-err').textContent = err; $('#m-codigo input').value = ''; mostrar('codigo'); }

// Respuestas de error comunes a todas las acciones. Devuelve true si ya se atendió.
function manejarError(r) {
  if (r.red) return true;
  if (r.codigo === 'codigo') { pedirCodigo(CARTA?.pideCodigo === false ? '' : 'Código incorrecto. Pídeselo de nuevo al garzón.'); return true; }
  if (r.codigo === 'cerrada') { cerrada(); return true; }
  if (r.status === 404) { cerrada('Este QR no corresponde a una mesa de este local.'); return true; }
  return false;
}

/* ---- carta y carro ---- */
const totalCarro = () => CARRO.reduce((a, i) => a + i.pre * i.q, 0);
const unidades = () => CARRO.reduce((a, i) => a + i.q, 0);
function pintarCarro() {
  const n = unidades(), el = $('#m-carro');
  el.hidden = !(VISTA === 'carta' && n > 0);
  el.querySelector('button').textContent = `${EDIT ? 'Volver a mi pedido' : 'Ver pedido'} (${n}) · ${money(totalCarro())}`;
}
function pintarCarta() {
  const ps = CARTA.productos, cats = [...new Set(ps.map(p => p.cat || 'Carta'))];
  if (!cats.includes(CAT)) CAT = cats[0];
  $('#m-tabs').innerHTML = cats.map(c => `<button class="btn${c === CAT ? ' on' : ''}" data-a="cat" data-c="${esc(c)}">${esc(c)}</button>`).join('');
  $('#m-prods').innerHTML = ps.filter(p => (p.cat || 'Carta') === CAT).map(p => {
    const q = CARRO.filter(i => i.pid === p.id).reduce((a, i) => a + i.q, 0);
    return `<button class="btn prod${p.agotado ? ' agotado' : ''}" data-a="add" data-p="${esc(p.id)}"><span>${esc(p.nom)}${p.agotado ? '<i>Agotado</i>' : ''}${q ? `<span class="q">${q}</span>` : ''}</span><b>${money(p.pre)}</b></button>`;
  }).join('') || '<p class="muted">Sin productos en esta categoría.</p>';
  const vivas = SOLS.filter(s => !FINALES.includes(s.progreso)).length;
  $('#m-ir-seguir').innerHTML = SOLS.length ? `<button class="btn" data-a="seguir">Mis pedidos${vivas ? ` (${vivas} en curso)` : ''}</button>` : '';
}
function agregar(pid) {
  const p = CARTA.productos.find(x => x.id === pid); if (!p) return;
  if (p.agotado) { toast('Agotado por ahora'); return; }
  const l = CARRO.find(i => i.pid === pid && !i.nota);
  if (l && l.q >= 10) { toast('Máximo 10 de un mismo plato; si son más, pídelo al garzón'); return; }
  if (CARRO.length >= 30 && !l) { toast('Máximo 30 platos por pedido'); return; }
  if (l) l.q++; else CARRO.push({ pid, nom: p.nom, pre: p.pre, q: 1, nota: '' });
  pintarCarta(); pintarCarro();
}

/* ---- revisar y enviar ---- */
function pintarRevisar() {
  $('#m-lineas').innerHTML = CARRO.map((i, n) => `<div class="lin" data-i="${n}"><div class="top"><span><b>${i.q}× ${esc(i.nom)}</b> <span class="muted">${money(i.pre * i.q)}</span></span>
    <span class="ctl"><button class="btn" data-a="menos" data-i="${n}" aria-label="Uno menos">−</button><button class="btn" data-a="mas" data-i="${n}" aria-label="Uno más">+</button></span></div>
    <input data-nota="${n}" maxlength="140" placeholder="Nota para este plato (opcional)" value="${esc(i.nota)}"></div>`).join('');
  $('#m-total').textContent = money(totalCarro());
  const b = $('[data-a="enviar"]'); b.textContent = EDIT ? 'Guardar cambios' : 'Enviar pedido'; b.disabled = OCUPADO || !CARRO.length;
}
async function enviar() {
  if (OCUPADO || !CARRO.length) return;
  const items = CARRO.map(({ pid, q, nota }) => ({ pid, q, nota })), nota = $('#m-nota').value.trim();
  OCUPADO = true; pintarRevisar();
  const r = EDIT ? await api('editar', { id: EDIT.id, version: EDIT.version, items, nota }) : await api('enviar', { items, nota });
  OCUPADO = false;
  if (r.ok) {
    toast(EDIT ? 'Cambios guardados. El garzón verá tu pedido actualizado.' : 'Pedido enviado. El garzón lo confirmará en un momento.');
    CARRO = []; EDIT = null; $('#m-nota').value = ''; await actualizar(); mostrar('seguir'); return;
  }
  if (manejarError(r)) return;
  if (r.agotados) {
    for (const p of CARTA.productos) if (r.agotados.includes(p.id)) p.agotado = true;
    CARRO = CARRO.filter(i => !r.agotados.includes(i.pid));
    toast(`${r.error}. Lo quitamos de tu pedido.`); if (!CARRO.length) mostrar('carta'); else pintarRevisar(); return;
  }
  if (r.status === 409 && EDIT) { toast(r.error); EDIT = null; CARRO = []; await actualizar(); mostrar('seguir'); return; }
  toast(r.error || 'No pudimos enviar tu pedido; inténtalo de nuevo'); pintarRevisar();
}

/* ---- seguimiento ---- */
function pintarSeguir() {
  const ahora = Date.now();
  $('#m-sols').innerHTML = SOLS.slice().reverse().map(s => {
    if (s.tipo !== 'pedido') return `<div class="sol"><div class="est">${LLAMADO[s.tipo] || ''}</div><div class="muted">${s.progreso === 'atendido' ? 'El garzón ya te atendió.' : 'Avisamos al garzón; ya viene.'}</div></div>`;
    const pend = s.progreso === 'esperando';
    return `<div class="sol" data-s="${esc(s.id)}"><div class="est">${ESTADO[s.progreso] || s.progreso}${s.progreso === 'rechazado' && s.motivo ? `: ${esc(s.motivo)}` : ''}</div>
      <ul>${s.items.map(i => `<li>${i.q}× ${esc(i.nom)}${i.nota ? ` <span class="muted">(${esc(i.nota)})</span>` : ''}</li>`).join('')}</ul>
      ${s.nota ? `<div class="muted">📝 ${esc(s.nota)}</div>` : ''}
      <div class="muted">${money(s.items.reduce((a, i) => a + i.pre * i.q, 0))}${s.ajustada ? ' · ajustado por el garzón' : ''}</div>
      ${pend && ahora - s.ts > 3 * MIN ? '<div class="pista">¿Nadie confirma? Llama al garzón con la mano.</div>' : ''}
      ${pend ? `<div class="acc"><button class="btn" data-a="editar" data-s="${esc(s.id)}">Cambiar</button><button class="btn dng" data-a="cancelar" data-s="${esc(s.id)}">Cancelar</button></div>` : ''}</div>`;
  }).join('') || '<p class="muted">Aún no has pedido nada desde este celular.</p>';
}
async function actualizar({ silencio = false } = {}) {
  const r = await api('estado');
  if (r.ok) { SOLS = r.data.solicitudes; if (VISTA === 'seguir') pintarSeguir(); else if (VISTA === 'carta') pintarCarta(); return true; }
  if (!silencio) manejarError(r); else if (r.codigo === 'cerrada' || r.codigo === 'codigo') manejarError(r);
  return false;
}
setInterval(() => { if (!document.hidden && SOLS.some(s => !FINALES.includes(s.progreso)) && ['seguir', 'carta'].includes(VISTA)) actualizar({ silencio: true }); }, 8000);

async function llamar(tipo) {
  const r = await api('llamar', { tipo });
  if (r.ok) { toast(tipo === 'mozo' ? 'Avisamos al garzón. Ya viene.' : 'Avisamos al garzón que quieres la cuenta.'); await actualizar({ silencio: true }); return; }
  if (!manejarError(r)) toast(r.error || 'No pudimos avisar; llama al garzón con la mano');
}

/* ---- arranque ---- */
async function entrarConCodigo() {
  const c = $('#m-codigo input').value.trim();
  if (!/^\d{4}$/.test(c)) { $('#m-codigo-err').textContent = 'El código tiene 4 números.'; return; }
  localStorage.setItem(KC, c);
  if (await actualizar()) mostrar(SOLS.some(s => s.tipo === 'pedido' && !FINALES.includes(s.progreso)) ? 'seguir' : 'carta');
}
async function iniciar() {
  if (!L || !M) return cerrada('Este QR no es válido. Pídele ayuda al garzón.');
  const cfg = window.SMR_CONFIG;
  if (!cfg?.supabaseUrl) return cerrada('Este local aún no activa los pedidos por QR.');
  if (!window.supabase?.createClient) await cargarScript('vendor/supabase-js-2.121.0.js');
  sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: false } });
  const r = await api('carta');
  if (!r.ok) { if (r.red) $('#m-local').textContent = 'Sin conexión'; else if (!manejarError(r)) cerrada(r.error); return; }
  CARTA = r.data;
  document.body.classList.toggle('noche', !!CARTA.local.noche);
  $('#m-local').textContent = CARTA.local.nombre; $('#m-mesa').textContent = `${CARTA.mesa.nombre} · Pide desde tu celular`;
  document.title = `${CARTA.local.nombre} · ${CARTA.mesa.nombre}`;
  if (!CARTA.abierta) return cerrada();
  if (CARTA.pideCodigo && !localStorage.getItem(KC)) return pedirCodigo();
  if (await actualizar()) mostrar(SOLS.some(s => s.tipo === 'pedido' && !FINALES.includes(s.progreso)) ? 'seguir' : 'carta');
}

document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-a]'); if (!el) return;
  const a = el.dataset.a, i = +el.dataset.i;
  if (a === 'entrar') return entrarConCodigo();
  if (a === 'reintentar') return iniciar();
  if (a === 'cat') { CAT = el.dataset.c; return pintarCarta(); }
  if (a === 'add') return agregar(el.dataset.p);
  if (a === 'revisar') return mostrar('revisar');
  if (a === 'volver' || a === 'pedirmas') return mostrar('carta');
  if (a === 'seguir') { mostrar('seguir'); return actualizar(); }
  if (a === 'menos') { CARRO[i].q--; if (CARRO[i].q <= 0) CARRO.splice(i, 1); if (!CARRO.length && !EDIT) return mostrar('carta'); return pintarRevisar(); }
  if (a === 'mas') { if (CARRO[i].q >= 10) toast('Máximo 10 de un mismo plato'); else CARRO[i].q++; return pintarRevisar(); }
  if (a === 'enviar') return enviar();
  if (a === 'actualizar') return actualizar();
  if (a === 'editar') { const s = SOLS.find(x => x.id === el.dataset.s); if (!s) return;
    CARRO = s.items.map(x => ({ pid: x.pid, nom: x.nom, pre: x.pre, q: x.q, nota: x.nota || '' })); EDIT = { id: s.id, version: s.version }; $('#m-nota').value = s.nota || ''; return mostrar('revisar'); }
  if (a === 'cancelar') { if (!confirm('¿Cancelar este pedido?')) return;
    const r = await api('cancelar', { id: el.dataset.s }); if (r.ok) toast('Pedido cancelado'); else if (!manejarError(r)) toast(r.error); return actualizar(); }
  if (a === 'mozo' || a === 'cuenta') return llamar(a);
});
document.addEventListener('input', ev => { const n = ev.target.dataset?.nota; if (n !== undefined && CARRO[+n]) CARRO[+n].nota = ev.target.value; });
document.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.closest('#m-codigo')) entrarConCodigo(); });
addEventListener('offline', () => offline(true));
addEventListener('online', () => { offline(false); if (CARTA) actualizar({ silencio: true }); else iniciar(); });
iniciar();
