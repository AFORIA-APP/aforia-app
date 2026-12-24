// Conector OpenFactura (Haulmer). Traduce el documento neutral de Aforia al formato del SII
// y los errores del proveedor a mensajes simples. Documentación: docsapi-openfactura.haulmer.com
export type Emisor = { rut: string; razon: string; giro: string; acteco: number; dir: string; comuna: string; sucursal: string };
export type Receptor = { rut: string; razon: string; giro: string; dir: string; comuna: string };
export type Item = { nom: string; q: number; pre: number; monto: number };
export type Doc = { tipo: 39 | 33 | 61; fecha: string; items: Item[]; neto: number; iva: number; total: number;
  receptor?: Receptor; referencia?: { tipo: number; folio: number; fecha: string; razon: string }; correo?: string };
export type Ambiente = 'produccion' | 'pruebas';
export type SecOF = { clave: string; ambiente: Ambiente; emisor: Emisor };

export class ErrorProveedor extends Error {
  constructor(message: string, public reintentar: boolean) { super(message); }
}
const env = (k: string): string | undefined => { try { return (globalThis as any).Deno?.env?.get?.(k); } catch { return undefined; } };
const URL_DE = (a: Ambiente) => a === 'produccion'
  ? (env('OPENFACTURA_URL_PROD') ?? 'https://api.haulmer.com') : (env('OPENFACTURA_URL_DEV') ?? 'https://dev-api.haulmer.com');
const OCUPADO = 'OpenFactura está ocupado o no responde; se reintentará';

async function llamar(f: typeof fetch, ambiente: Ambiente, clave: string, ruta: string, init: RequestInit = {}) {
  let r: Response;
  try {
    r = await f(URL_DE(ambiente) + ruta, { ...init, headers: { apikey: clave, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  } catch { throw new ErrorProveedor(OCUPADO, true); }
  const body = await r.json().catch(() => ({}));
  return { status: r.status, body };
}
function fallar(status: number, body: any): never {
  if (status === 401 || status === 403) throw new ErrorProveedor('La clave no es válida', false);
  if (status === 429 || status >= 500) throw new ErrorProveedor(OCUPADO, true);
  const e = body?.error, det = (e?.details ?? []).map((d: any) => `${d.field}: ${d.issue}`).join('; ');
  if (e?.code === 'OF-10') throw new ErrorProveedor('Los montos no cuadran: ' + det, false);
  throw new ErrorProveedor(`OpenFactura rechazó el documento: ${e?.message ?? 'error ' + status}${det ? ' (' + det + ')' : ''}`, false);
}
const principal = (acts: any[] = []) => acts.find((a) => a.actividadPrincipal) ?? acts[0] ?? {};

export async function validar(f: typeof fetch, clave: string): Promise<{ ambiente: Ambiente; emisor: Emisor }> {
  for (const ambiente of ['produccion', 'pruebas'] as Ambiente[]) {
    const r = await llamar(f, ambiente, clave, '/v2/dte/organization');
    if (r.status === 401 || r.status === 403) continue;
    if (r.status !== 200) fallar(r.status, r.body);
    const o = r.body, a = principal(o.actividades);
    return { ambiente, emisor: { rut: o.rut, razon: o.razonSocial, giro: a.giro ?? o.glosaDescriptiva ?? '', acteco: Number(a.codigoActividadEconomica) || 0,
      dir: o.direccion ?? '', comuna: o.comuna ?? o.direccionRegional ?? '', sucursal: String(o.cdgSIISucur ?? '') } };
  }
  throw new ErrorProveedor('La clave no es válida', false);
}

export function aDTE(doc: Doc, em: Emisor) {
  const boleta = doc.tipo === 39;
  const IdDoc: Record<string, unknown> = { TipoDTE: doc.tipo, Folio: 0, FchEmis: doc.fecha };
  if (boleta) IdDoc.IndServicio = '3'; else Object.assign(IdDoc, { TpoTranVenta: 1, FmaPago: 1, MntBruto: 1 });
  const Emisor = boleta
    ? { RUTEmisor: em.rut, RznSocEmisor: em.razon, GiroEmisor: em.giro, CdgSIISucur: em.sucursal, DirOrigen: em.dir, CmnaOrigen: em.comuna }
    : { RUTEmisor: em.rut, RznSoc: em.razon, GiroEmis: em.giro, Acteco: em.acteco, DirOrigen: em.dir, CmnaOrigen: em.comuna, CdgSIISucur: em.sucursal };
  const r = doc.receptor;
  const Receptor = boleta ? { RUTRecep: '66666666-6' } : r
    ? { RUTRecep: r.rut, RznSocRecep: r.razon.slice(0, 100), GiroRecep: r.giro.slice(0, 40), DirRecep: r.dir.slice(0, 70), CmnaRecep: r.comuna.slice(0, 20) }
    : { RUTRecep: '66666666-6', RznSocRecep: 'Cliente', GiroRecep: 'Particular', DirRecep: em.dir, CmnaRecep: em.comuna };
  const Totales = boleta
    ? { MntNeto: doc.neto, IVA: doc.iva, MntTotal: doc.total, TotalPeriodo: doc.total, VlrPagar: doc.total }
    : { MntNeto: doc.neto, TasaIVA: '19', IVA: doc.iva, MntTotal: doc.total };
  const dte: Record<string, unknown> = {
    Encabezado: { IdDoc, Emisor, Receptor, Totales },
    Detalle: doc.items.map((i, n) => ({ NroLinDet: n + 1, NmbItem: i.nom.slice(0, 80), QtyItem: i.q, PrcItem: i.pre, MontoItem: i.monto })),
  };
  if (doc.referencia) { const x = doc.referencia;
    dte.Referencia = [{ NroLinRef: 1, TpoDocRef: String(x.tipo), FolioRef: String(x.folio), FchRef: x.fecha, CodRef: '1', RazonRef: x.razon }]; }
  return { response: ['FOLIO', 'PDF', '80MM'], dte, ...(doc.correo ? { sendEmail: { to: doc.correo } } : {}) };
}

export async function emitir(f: typeof fetch, sec: SecOF, doc: Doc, llave: string) {
  const prueba = sec.ambiente !== 'produccion';
  const r = await llamar(f, sec.ambiente, sec.clave, '/v2/dte/document', { method: 'POST', headers: { 'Idempotency-Key': llave }, body: JSON.stringify(aDTE(doc, sec.emisor)) });
  if (r.status === 200) return { folio: Number(r.body.FOLIO), token: String(r.body.TOKEN), prueba, ...(r.body.PDF ? { pdf: String(r.body.PDF) } : {}) };
  if (r.body?.error?.code === 'OF-06') {
    const token = r.body.error.details?.find((d: any) => d.field === 'token')?.issue;
    if (token) {
      const j = await llamar(f, sec.ambiente, sec.clave, `/v2/dte/document/${encodeURIComponent(token)}/json`);
      const folio = Number(j.body?.json?.Encabezado?.IdDoc?.Folio);
      if (j.status === 200 && folio) return { folio, token, prueba };
    }
    throw new ErrorProveedor(OCUPADO, true);
  }
  fallar(r.status, r.body);
}

export async function pdf(f: typeof fetch, sec: SecOF, token: string): Promise<string> {
  const r = await llamar(f, sec.ambiente, sec.clave, `/v2/dte/document/${encodeURIComponent(token)}/pdf`);
  if (r.status !== 200) fallar(r.status, r.body);
  return r.body.pdf;
}

export async function contribuyente(f: typeof fetch, sec: SecOF, rut: string): Promise<Receptor> {
  const r = await llamar(f, sec.ambiente, sec.clave, `/v2/dte/taxpayer/${encodeURIComponent(rut)}`);
  if (r.status === 404) throw new ErrorProveedor('No encontramos ese RUT en el SII', false);
  if (r.status !== 200) fallar(r.status, r.body);
  const o = r.body;
  return { rut: o.rut, razon: o.razonSocial, giro: principal(o.actividades).giro ?? '', dir: o.direccion ?? '', comuna: o.comuna ?? '' };
}
