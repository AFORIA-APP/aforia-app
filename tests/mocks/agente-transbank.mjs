// Simula el "Agente POS" de Transbank: servidor socket.io que responde como la máquina.
import { createRequire } from "node:module";
const { Server } = createRequire(import.meta.url)("socket.io");
const io = new Server(+process.argv[2] || 8091, { cors: { origin: true, credentials: true }, allowEIO3: true });
io.on('connection', s => {
  s.onAny((ev, params = {}) => {
    const out = (ok, response, message) => s.emit(params.eventName, { success: ok, response, message });
    if (ev === 'autoconnect') return out(true, '/dev/ttyACM0');
    if (ev === 'openPort') return out(true, true);
    if (ev === 'poll') return out(true, true);
    if (ev === 'sale') {
      s.emit('sale_status.response', { responseMessage: 'Esperando tarjeta…' });
      setTimeout(() => params.amount === 7777
        ? out(true, { responseCode: 5, responseMessage: 'Transacción rechazada', amount: params.amount })
        : out(true, { functionCode: 210, responseCode: 0, responseMessage: 'Aprobado', amount: params.amount, ticket: params.ticket, authorizationCode: 'A1B2C3', operationNumber: 1234, last4Digits: 4321, cardType: 'DB', cardBrand: 'VI' }), 600);
      return;
    }
    out(false, null, 'no implementado: ' + ev);
  });
});
console.log('agente listo');
