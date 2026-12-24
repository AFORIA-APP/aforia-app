// Prueba en vivo contra el ambiente de pruebas de OpenFactura, con la clave pública de su documentación.
// Ejecutar: LIVE=1 npm run test:openfactura
import { assertEquals, assert } from 'jsr:@std/assert@1';
import { manejar, type Sec } from './nucleo.ts';

const CLAVE = '928e15a2d14d4a6292345f04960f4bd3';
const vivo = Deno.env.get('LIVE') === '1';
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' });
const unico = crypto.randomUUID().slice(0, 8);
const DOC = { tipo: 39 as const, fecha: hoy, items: [{ nom: 'Pisco sour ' + unico, q: 2, pre: 5900, monto: 11800 }, { nom: 'Ceviche', q: 1, pre: 12000, monto: 12000 }], neto: 20000, iva: 3800, total: 23800 };

// OpenFactura permite 3 consultas por segundo: la prueba espera entre llamadas.
const pausa = () => new Promise((r) => setTimeout(r, 1200));

Deno.test({ name: 'OpenFactura en vivo: conectar, boleta, factura, nota de crédito y reintento', ignore: !vivo, async fn() {
  let sec: Sec | null = null;
  const lento = (async (u: string, i?: RequestInit) => { await pausa(); return fetch(u, i); }) as typeof fetch;
  const ctx = { rol: 'dueno', fetch: lento, leer: async () => sec, guardar: async (s: Sec) => { sec = s; }, borrar: async () => { sec = null; } };
  const c = await manejar('conectar', { proveedor: 'openfactura', clave: ` ${CLAVE}\n` }, ctx);
  assertEquals(c.status, 200, JSON.stringify(c.body)); assertEquals(c.body.ambiente, 'pruebas'); assertEquals(c.body.emisor.rut, '76795561-8');
  const llave = crypto.randomUUID();
  const b = await manejar('emitir', { doc: DOC, llave: llave + '-39' }, ctx);
  assertEquals(b.status, 200, JSON.stringify(b.body)); assert(b.body.folio > 0); assertEquals(b.body.prueba, true); assert(String(b.body.pdf).startsWith('JVBER'));
  const rep = await manejar('emitir', { doc: DOC, llave: llave + '-39' }, ctx);
  assertEquals(rep.status, 200, JSON.stringify(rep.body)); assertEquals(rep.body.folio, b.body.folio);
  // Pasadas 24 horas la llave ya no sirve: la búsqueda encuentra la misma boleta y no emite otra.
  const ver = await manejar('emitir', { doc: DOC, llave: crypto.randomUUID(), verificar: { excluir: [] } }, ctx);
  assertEquals(ver.status, 200, JSON.stringify(ver.body)); assertEquals(ver.body.folio, b.body.folio); assertEquals(ver.body.recuperado, true);
  const rec = await manejar('contribuyente', { rut: '76430498-5' }, ctx);
  assertEquals(rec.status, 200, JSON.stringify(rec.body)); assert(rec.body.razon);
  const f = await manejar('emitir', { doc: { ...DOC, tipo: 33, receptor: rec.body }, llave: llave + '-33' }, ctx);
  assertEquals(f.status, 200, JSON.stringify(f.body)); assert(f.body.folio > 0);
  const n = await manejar('emitir', { doc: { ...DOC, tipo: 61, referencia: { tipo: 39, folio: b.body.folio, fecha: hoy, razon: 'Anula documento' } }, llave: llave + '-61' }, ctx);
  assertEquals(n.status, 200, JSON.stringify(n.body)); assert(n.body.folio > 0);
} });
