// Lógica de la función aforia-boletas, sin Supabase: recibe el rol, fetch y el almacén de la clave.
import * as openfactura from './openfactura.ts';
import { ErrorProveedor, type Doc, type Emisor, type Ambiente } from './openfactura.ts';

export type Sec = { proveedor: 'openfactura'; clave: string; ambiente: Ambiente; emisor: Emisor };
export type Ctx = { rol: string; fetch: typeof fetch; leer(): Promise<Sec | null>; guardar(s: Sec): Promise<void>; borrar(): Promise<void> };
type Res = { status: number; body: any };

const CONECTORES = { openfactura } as const;
const ROLES_ADMIN = ['dueno', 'admin'];
const ROLES_COBRO = ['dueno', 'admin', 'cajero', 'mesero', 'anfitrion'];
const ok = (body: unknown): Res => ({ status: 200, body });
const no = (status: number, error: string, extra: Record<string, unknown> = {}): Res => ({ status, body: { error, ...extra } });

export async function manejar(accion: string, p: any, ctx: Ctx): Promise<Res> {
  try {
    if (accion === 'conectar') {
      if (!ROLES_ADMIN.includes(ctx.rol)) return no(403, 'Solo el dueño o un administrador puede conectar la boleta');
      const con = CONECTORES[p.proveedor as keyof typeof CONECTORES];
      if (!con) return no(400, 'Ese proveedor todavía no está conectado a Aforia');
      const clave = String(p.clave ?? '').trim();
      if (!clave) return no(400, 'Pega la clave de tu proveedor');
      const { ambiente, emisor } = await con.validar(ctx.fetch, clave);
      await ctx.guardar({ proveedor: p.proveedor, clave, ambiente, emisor });
      return ok({ ambiente, emisor });
    }
    if (accion === 'desconectar') {
      if (!ROLES_ADMIN.includes(ctx.rol)) return no(403, 'Solo el dueño o un administrador');
      await ctx.borrar(); return ok({ ok: true });
    }
    if (!ROLES_COBRO.includes(ctx.rol)) return no(403, 'Tu rol no puede emitir documentos');
    const sec = await ctx.leer();
    if (!sec) return no(409, 'Conecta tu proveedor de boletas en Configuración');
    const con = CONECTORES[sec.proveedor];
    if (accion === 'emitir') {
      const doc = p.doc as Doc;
      if (![39, 33, 61].includes(doc?.tipo)) return no(400, 'Tipo de documento no válido');
      if (doc.tipo === 61 && !ROLES_ADMIN.includes(ctx.rol)) return no(403, 'Solo el dueño o un administrador puede anular');
      if (!p.llave) return no(400, 'Falta la llave de reintento');
      if (p.verificar) {
        const ya = await con.buscar(ctx.fetch, sec, doc, p.verificar.excluir ?? []);
        if (ya) return ok({ ...ya, recuperado: true });
      }
      return ok(await con.emitir(ctx.fetch, sec, doc, String(p.llave)));
    }
    if (accion === 'pdf') return ok({ pdf: await con.pdf(ctx.fetch, sec, String(p.token)) });
    if (accion === 'contribuyente') return ok(await con.contribuyente(ctx.fetch, sec, String(p.rut)));
    if (accion === 'estado') return ok({ conectado: true, proveedor: sec.proveedor, ambiente: sec.ambiente, emisor: sec.emisor });
    return no(400, 'Acción desconocida');
  } catch (e) {
    if (e instanceof ErrorProveedor) return no(e.reintentar ? 502 : 400, e.message, { reintentar: e.reintentar, incierto: e.incierto });
    throw e;
  }
}
