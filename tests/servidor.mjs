// Servidor estático mínimo para las pruebas: sirve la raíz del repositorio por HTTP
// (los módulos ES y el service worker no funcionan con file://).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.mjs': 'application/javascript',
  '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain' };

export function iniciarServidor(puerto = 0) {
  const srv = http.createServer(async (req, res) => {
    let ruta = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    if (ruta.endsWith('/')) ruta += 'index.html';          // como GitHub Pages
    try {
      const cuerpo = await readFile(join(RAIZ, ruta));
      res.writeHead(200, { 'Content-Type': TIPOS[extname(ruta)] || 'application/octet-stream', 'Service-Worker-Allowed': '/', 'Cache-Control': 'no-cache' });
      res.end(cuerpo);
    } catch { res.writeHead(404); res.end('no encontrado'); }
  });
  return new Promise(ok => srv.listen(puerto, '127.0.0.1', () => {
    const url = `http://localhost:${srv.address().port}`;
    ok({ url, cerrar: () => new Promise(r => { srv.closeAllConnections?.(); srv.close(() => r()); }) });
  }));
}
