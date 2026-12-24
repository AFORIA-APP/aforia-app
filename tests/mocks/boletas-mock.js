// Imita la función segura "aforia-boletas" (OpenFactura) para las pruebas. Estado en window.__bol.
(() => {
  const EMISOR = { rut: '76795561-8', razon: 'HAULMER CHILE SPA', giro: 'PRODUCTOS Y SERVICIOS RELACIONADOS CON INTERNET', acteco: 641990, dir: 'A PRAT 545 DP 2', comuna: 'Curicó', sucursal: '81303347' };
  const err = (status, body) => ({ data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { status, json: async () => body } } });
  window.__bol = { calls: [], fallar: null, folio: 752954, emitidos: {} };
  window.__boletas = async (body) => {
    const B = window.__bol; B.calls.push(JSON.parse(JSON.stringify(body)));
    const { accion } = body;
    if (accion === 'conectar') return String(body.clave).trim() === '928e15a2d14d4a6292345f04960f4bd3'
      ? { data: { ambiente: 'pruebas', emisor: EMISOR }, error: null } : err(400, { error: 'La clave no es válida', reintentar: false });
    if (accion === 'desconectar') return { data: { ok: true }, error: null };
    if (accion === 'emitir') {
      if (B.fallar) return err(B.fallar.status, { error: B.fallar.error || 'OpenFactura está ocupado o no responde; se reintentará', reintentar: B.fallar.reintentar, incierto: !!B.fallar.incierto });
      if (body.verificar && B.recuperar) return { data: { ...B.recuperar, recuperado: true }, error: null };
      const e = B.emitidos[body.llave] ||= { folio: B.folio++, token: 'tok' + Object.keys(B.emitidos).length, prueba: true, pdf: 'JVBERi0x' };
      return { data: e, error: null };
    }
    if (accion === 'contribuyente') return body.rut === '76430498-5'
      ? { data: { rut: '76430498-5', razon: 'HOSTY SPA', giro: 'EMPRESAS DE SERVICIOS INTEGRALES DE INFORMATICA', dir: 'ARTURO PRAT 527', comuna: 'Curicó' }, error: null }
      : err(400, { error: 'No encontramos ese RUT en el SII', reintentar: false });
    if (accion === 'pdf') return { data: { pdf: 'JVBERi0x' }, error: null };
    return err(400, { error: 'Acción desconocida' });
  };
})();
