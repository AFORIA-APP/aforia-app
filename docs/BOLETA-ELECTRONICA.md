# Boleta y factura electrónica en Aforia

Aforia no obliga a ningún local a cambiar de proveedor. Cada local elige en **Configuración → Boleta electrónica** una de tres opciones, y puede cambiarla cuando quiera.

| Opción | Para quién | Qué pasa al cobrar |
|---|---|---|
| **Modo prueba** | Locales que están conociendo Aforia | Boleta digital interna, sin validez tributaria. |
| **Emito en otro sistema** | Locales que ya emiten en otro lado (por ejemplo, en la app del SII) y no quieren cambiar nada | Aparece el campo **N° de boleta** para anotar el folio. Aforia no emite nada; solo lo guarda junto a la venta. |
| **Conectar mi proveedor** | Locales con un proveedor autorizado por el SII | La boleta o factura sale sola, con el folio real, y se envía al cliente. |

## Conectar el proveedor en 1 minuto (dueño o administrador)

1. Entra a **Configuración → Boleta electrónica** y elige **Conectar mi proveedor**.
2. Elige tu proveedor y pega su **clave (API Key)**. En OpenFactura está en tu cuenta; si no la encuentras, pídela a su soporte.
3. Presiona **Conectar**. Aforia revisa la clave y completa solo el RUT, la razón social, el giro y la dirección. No hay que elegir entre "pruebas" y "producción": Aforia lo detecta.

La clave queda guardada en el servidor, igual que la de Mercado Pago. Nadie del equipo puede verla y no queda en los datos del local.

**¿Tu proveedor no aparece como conectado?** Hoy está conectado OpenFactura (Haulmer). Si eliges otro (Bsale, Simple API, LibreDTE u otro), Aforia lo anota para priorizarlo y te ofrece usar **Emito en otro sistema** mientras tanto, sin cambiar nada en tu local.

## Al cobrar

- **Boleta** por defecto. Si el cliente pide **factura**, marca "Factura para empresa", escribe el RUT y presiona **Buscar**: los datos de la empresa se completan solos. Sin internet se pueden escribir a mano.
- Si escribes el **correo del cliente**, el proveedor le envía el documento. También se puede enviar por WhatsApp y descargar el PDF.
- La **propina** nunca va en la boleta.

## Si algo falla, la venta sigue

- El pago siempre se guarda. Si el proveedor no responde o no hay internet, la boleta queda **pendiente** y se reintenta sola al volver la red y cada pocos minutos.
- Nunca se emite dos veces: cada venta tiene una llave única, y si un reintento llega a un documento ya emitido, el proveedor devuelve ese mismo folio.
- Si un envío quedó en duda (se cortó la red justo al emitir) y la boleta sigue pendiente al día siguiente, cuando el proveedor ya olvidó esa llave, Aforia busca primero entre los documentos emitidos ese día uno igual (mismo tipo, cliente, total y detalle) y lo recupera en vez de emitir otro.
- **Caja** muestra las pendientes con el motivo en palabras simples y un botón **Reintentar todas**. El cierre de caja avisa si quedan.
- **Caja → Documentos de hoy** lista las boletas y facturas del día para reenviarlas, descargarlas o anularlas, aunque la mesa ya esté libre.

## Anular

El dueño o un administrador abre la boleta y presiona **Anular boleta con nota de crédito**. La nota hace referencia al documento original y lo anula ante el SII. Una visita con boleta emitida no se puede borrar sin anular primero la boleta.

## Instalación en Supabase (una sola vez)

1. **SQL Editor → New query**: pega `supabase/migraciones/005_boletas.sql` y presiona **Run**. Se puede ejecutar de nuevo sin problema.
2. **Edge Functions → Deploy a new function → Via Editor**, con el nombre `aforia-boletas`. Crea tres archivos con el contenido de `supabase/functions/aforia-boletas/`: `index.ts`, `nucleo.ts` y `openfactura.ts`. Luego presiona **Deploy**.

## Para desarrolladores: agregar un proveedor

Cada proveedor es un conector en `supabase/functions/aforia-boletas/` con las mismas cuatro funciones: `validar(clave)`, `emitir(documento, llave)`, `pdf(token)` y `contribuyente(rut)`. El documento que recibe es neutral (`js/dte.js`), así que la app no cambia. Para agregar uno nuevo, se escribe el conector, se registra en `CONECTORES` (`nucleo.ts`), se suma al `check` de `integraciones.proveedor` y se quita la marca "todavía no conectado" en la app.
