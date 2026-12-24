import { assertEquals, assert, assertMatch } from 'jsr:@std/assert@1';
import { manejar, type Sec } from './nucleo.ts';

const PROD = 'https://api.haulmer.com', DEV = 'https://dev-api.haulmer.com';
const ORG = { rut: '76795561-8', razonSocial: 'HAULMER CHILE SPA', direccion: 'A PRAT 545 DP 2', cdgSIISucur: '81303347', comuna: 'Curicó',
  actividades: [{ giro: 'OTRO GIRO', codigoActividadEconomica: '111111', actividadPrincipal: false },
                { giro: 'PRODUCTOS Y SERVICIOS RELACIONADOS CON INTERNET', codigoActividadEconomica: '641990', actividadPrincipal: true }] };
type Ruta = [string, RegExp, (body: any, headers: Headers) => [number, unknown]];
function falso(rutas: Ruta[]) {
  const llamadas: { metodo: string; url: string; headers: Headers; body: any }[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    const metodo = init.method ?? 'GET', headers = new Headers(init.headers), body = init.body ? JSON.parse(String(init.body)) : null;
    llamadas.push({ metodo, url, headers, body });
    const r = rutas.find(([m, re]) => m === metodo && re.test(url));
    if (!r) return new Response('{}', { status: 404 });
    const [status, res] = r[2](body, headers); return new Response(JSON.stringify(res), { status });
  }) as typeof fetch;
  return { f, llamadas };
}
function ctx(rol: string, f: typeof fetch, sec: Sec | null = null) {
  const estado = { sec, guardados: 0 };
  return { estado, c: { rol, fetch: f, leer: async () => estado.sec, guardar: async (s: Sec) => { estado.sec = s; estado.guardados++; }, borrar: async () => { estado.sec = null; } } };
}
const EMISOR = { rut: '76795561-8', razon: 'HAULMER CHILE SPA', giro: 'PRODUCTOS Y SERVICIOS RELACIONADOS CON INTERNET', acteco: 641990, dir: 'A PRAT 545 DP 2', comuna: 'Curicó', sucursal: '81303347' };
const SEC: Sec = { proveedor: 'openfactura', clave: 'abc', ambiente: 'pruebas', emisor: EMISOR };
const DOC = { tipo: 39, fecha: '2026-12-24', items: [{ nom: 'Pisco sour', q: 2, pre: 5900, monto: 11800 }, { nom: 'Ceviche', q: 1, pre: 12000, monto: 12000 }], neto: 20000, iva: 3800, total: 23800 };

Deno.test('conectar con clave de pruebas detecta el ambiente y completa el emisor', async () => {
  const { f } = falso([['GET', /^https:\/\/api\.haulmer\.com\/v2\/dte\/organization/, () => [401, { statusCode: 401 }]],
                       ['GET', /^https:\/\/dev-api\.haulmer\.com\/v2\/dte\/organization/, (_b, h) => h.get('apikey') === 'abc' ? [200, ORG] : [401, {}]]]);
  const { estado, c } = ctx('dueno', f);
  const r = await manejar('conectar', { proveedor: 'openfactura', clave: '  abc \n' }, c);
  assertEquals(r.status, 200); assertEquals(r.body.ambiente, 'pruebas'); assertEquals(r.body.emisor, EMISOR);
  assertEquals(estado.sec?.clave, 'abc'); assert(!JSON.stringify(r.body).includes('abc"'));
  assert(!('clave' in r.body));
});

Deno.test('clave inválida no se guarda', async () => {
  const { f } = falso([['GET', /organization/, () => [401, {}]]]);
  const { estado, c } = ctx('admin', f);
  const r = await manejar('conectar', { proveedor: 'openfactura', clave: 'mala' }, c);
  assertEquals(r.status, 400); assertEquals(r.body.error, 'La clave no es válida'); assertEquals(estado.guardados, 0);
});

Deno.test('emitir boleta envía el formato del SII con llave de reintento', async () => {
  const { f, llamadas } = falso([['POST', /^https:\/\/dev-api\.haulmer\.com\/v2\/dte\/document$/, () => [200, { TOKEN: 'tok', FOLIO: 752954 }]]]);
  const { c } = ctx('mesero', f, SEC);
  const r = await manejar('emitir', { doc: { ...DOC, correo: 'ana@test.cl' }, llave: 'v1-39' }, c);
  assertEquals(r.status, 200); assertEquals(r.body, { folio: 752954, token: 'tok', prueba: true });
  const [ll] = llamadas; assertEquals(ll.headers.get('apikey'), 'abc'); assertEquals(ll.headers.get('Idempotency-Key'), 'v1-39');
  const e = ll.body.dte.Encabezado;
  assertEquals(e.IdDoc.TipoDTE, 39); assertEquals(e.IdDoc.Folio, 0); assertEquals(e.IdDoc.FchEmis, '2026-12-24');
  assertEquals(e.Emisor.RUTEmisor, '76795561-8'); assertEquals(e.Receptor.RUTRecep, '66666666-6');
  assertEquals([e.Totales.MntNeto, e.Totales.IVA, e.Totales.MntTotal], [20000, 3800, 23800]);
  assertEquals(ll.body.dte.Detalle[0], { NroLinDet: 1, NmbItem: 'Pisco sour', QtyItem: 2, PrcItem: 5900, MontoItem: 11800 });
  assertEquals(ll.body.sendEmail, { to: 'ana@test.cl' }); assertEquals(ll.body.response, ['FOLIO', 'PDF', '80MM']);
});

Deno.test('el PDF de la emisión vuelve a la app', async () => {
  const { f } = falso([['POST', /document$/, () => [200, { TOKEN: 't', FOLIO: 9, PDF: 'JVBERi0x' }]]]);
  const r = await manejar('emitir', { doc: DOC, llave: 'v9-39' }, ctx('cajero', f, SEC).c);
  assertEquals(r.body, { folio: 9, token: 't', prueba: true, pdf: 'JVBERi0x' });
});

Deno.test('respuesta perdida: el reintento recupera el mismo folio', async () => {
  const { f } = falso([['POST', /document$/, () => [400, { error: { code: 'OF-06', message: 'Este DTE ya fue emitido', details: [{ field: 'token', issue: 'tok1' }] } }]],
                       ['GET', /\/v2\/dte\/document\/tok1\/json$/, () => [200, { json: { Encabezado: { IdDoc: { Folio: 77 } } } }]]]);
  const { c } = ctx('cajero', f, SEC);
  const r = await manejar('emitir', { doc: DOC, llave: 'v1-39' }, c);
  assertEquals(r.status, 200); assertEquals(r.body.folio, 77); assertEquals(r.body.token, 'tok1');
});

Deno.test('errores traducidos: montos (no reintentar) y servicio caído (reintentar)', async () => {
  const m = falso([['POST', /document$/, () => [400, { error: { code: 'OF-10', message: 'Validación de Campos', details: [{ field: 'MntNeto', issue: 'Monto erróneo : 1000' }] } }]]]);
  const r1 = await manejar('emitir', { doc: DOC, llave: 'a' }, ctx('cajero', m.f, SEC).c);
  assertEquals(r1.status, 400); assertMatch(r1.body.error, /^Los montos no cuadran/); assertEquals(r1.body.reintentar, false);
  const caido = falso([['POST', /document$/, () => [503, {}]]]);
  const r2 = await manejar('emitir', { doc: DOC, llave: 'a' }, ctx('cajero', caido.f, SEC).c);
  assertEquals(r2.status, 502); assertEquals(r2.body.reintentar, true); assertMatch(r2.body.error, /se reintentará/);
  const sinRed = (async () => { throw new TypeError('fetch failed'); }) as typeof fetch;
  const r3 = await manejar('emitir', { doc: DOC, llave: 'a' }, ctx('cajero', sinRed, SEC).c);
  assertEquals(r3.body.reintentar, true);
});

Deno.test('roles: el mesero emite boleta pero no anula ni conecta', async () => {
  const { f } = falso([['POST', /document$/, () => [200, { TOKEN: 't', FOLIO: 1 }]]]);
  const { c } = ctx('mesero', f, SEC);
  assertEquals((await manejar('emitir', { doc: { ...DOC, tipo: 61, referencia: { tipo: 39, folio: 1, fecha: '2026-12-24', razon: 'Anula documento' } }, llave: 'x' }, c)).status, 403);
  assertEquals((await manejar('conectar', { proveedor: 'openfactura', clave: 'z' }, c)).status, 403);
  assertEquals((await manejar('desconectar', {}, c)).status, 403);
});

Deno.test('sin conexión pide conectar el proveedor', async () => {
  const r = await manejar('emitir', { doc: DOC, llave: 'x' }, ctx('cajero', falso([]).f, null).c);
  assertEquals(r.status, 409); assertEquals(r.body.error, 'Conecta tu proveedor de boletas en Configuración');
});

Deno.test('factura y nota de crédito llevan receptor, montos brutos y referencia', async () => {
  const { f, llamadas } = falso([['POST', /document$/, () => [200, { TOKEN: 't', FOLIO: 5 }]]]);
  const { c } = ctx('dueno', f, SEC);
  const rec = { rut: '76430498-5', razon: 'HOSTY SPA', giro: 'INFORMATICA', dir: 'ARTURO PRAT 527', comuna: 'Curicó' };
  await manejar('emitir', { doc: { ...DOC, tipo: 33, receptor: rec }, llave: 'v1-33' }, c);
  const e = llamadas[0].body.dte.Encabezado;
  assertEquals(e.IdDoc.TipoDTE, 33); assertEquals(e.IdDoc.MntBruto, 1); assertEquals(e.Emisor.Acteco, 641990); assertEquals(e.Emisor.RznSoc, 'HAULMER CHILE SPA');
  assertEquals(e.Receptor, { RUTRecep: '76430498-5', RznSocRecep: 'HOSTY SPA', GiroRecep: 'INFORMATICA', DirRecep: 'ARTURO PRAT 527', CmnaRecep: 'Curicó' });
  assertEquals(e.Totales.TasaIVA, '19');
  await manejar('emitir', { doc: { ...DOC, tipo: 33, receptor: { ...rec, giro: 'EMPRESAS DE SERVICIOS INTEGRALES DE INFORMATICA' } }, llave: 'v2-33' }, c);
  assertEquals(llamadas[1].body.dte.Encabezado.Receptor.GiroRecep, 'EMPRESAS DE SERVICIOS INTEGRALES DE INFO');
  llamadas.splice(1, 1);
  await manejar('emitir', { doc: { ...DOC, tipo: 61, referencia: { tipo: 39, folio: 752954, fecha: '2026-12-24', razon: 'Anula documento' } }, llave: 'v1-61' }, c);
  const n = llamadas[1].body.dte;
  assertEquals(n.Encabezado.IdDoc.TipoDTE, 61); assertEquals(n.Encabezado.Receptor.RUTRecep, '66666666-6');
  assertEquals(n.Referencia, [{ NroLinRef: 1, TpoDocRef: '39', FolioRef: '752954', FchRef: '2026-12-24', CodRef: '1', RazonRef: 'Anula documento' }]);
});

Deno.test('contribuyente normaliza la respuesta', async () => {
  const { f } = falso([['GET', /\/v2\/dte\/taxpayer\/76430498-5$/, () => [200, { rut: '76430498-5', razonSocial: 'HOSTY SPA', direccion: 'ARTURO PRAT 527', comuna: 'Curicó', actividades: [{ giro: 'INFORMATICA', actividadPrincipal: true }] }]]]);
  const r = await manejar('contribuyente', { rut: '76430498-5' }, ctx('cajero', f, SEC).c);
  assertEquals(r.body, { rut: '76430498-5', razon: 'HOSTY SPA', giro: 'INFORMATICA', dir: 'ARTURO PRAT 527', comuna: 'Curicó' });
});
