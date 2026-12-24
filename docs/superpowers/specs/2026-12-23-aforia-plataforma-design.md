# Aforia: plataforma para superar a Toteat y Fudo · Diseño

Fecha: 2026-12-23 · Estado: aprobado por Alonso ("Partamos!") a partir del diseño en tres etapas propuesto en la conversación.

## Intención

Alonso quiere vender Aforia como servicio en Chile, partiendo por Iquique, y que un local que hoy usa Toteat o Fudo tenga razones claras para cambiarse. Pidió "un monstruo insuperable" con dos productos sobre una misma plataforma:

1. **Aforia** para restaurantes, bares y cafeterías: el sistema actual, mejorado con todo lo que le falta.
2. **Una plataforma para discotecas, eventos y vida nocturna**: entradas, listas y mesas VIP. Se construye en paralelo o justo después.

Todo 100% digital, sin papel.

## Metas

- **Paridad:** cerrar las brechas que hoy impiden que un local reemplace a Toteat o Fudo: funcionar sin internet, inventario con recetas y boleta SII real.
- **Ventaja:** ofrecer lo que ellos no tienen:
  - pedir y pagar con QR en la mesa;
  - reservas online con abono;
  - clientes frecuentes;
  - copiloto en vivo;
  - mapa de calor 3D.
  Esto se suma a lo que Aforia ya tiene: salón 3D, tiempos de cada etapa, marca propia y precio fijo.
- **Noche:** un producto para discotecas y eventos (Etapa 3), sobre la misma base.

## Lo que no se busca ahora

- Delivery (PedidosYa, Uber Eats). Sus integraciones exigen aprobación de cada plataforma como socio. Queda como línea de investigación, sin construcción hasta tener ese acceso.
- Contabilidad completa y remuneraciones.
- Apps nativas de tienda. Todo es web instalable (PWA).

## Cosas que harían fracasar el proyecto aunque funcione

- Perder una venta porque se cortó internet o se recargó la página.
- Exponer una clave de proveedor (Mercado Pago, boletas) en la página.
- Romper los datos de los locales que ya existen. Todo cambio de datos debe ser aditivo y con migraciones que se puedan ejecutar más de una vez.
- Volver a introducir papel.

## Restricciones

- Hosting estático en GitHub Pages (`AFORIA-APP/aforia-app`) + Supabase (base de datos, login, tiempo real y funciones seguras). No hay servidor propio.
- Las claves de proveedores viven solo en funciones seguras de Supabase. Se usa el patrón ya probado de `aforia-pagos` + la tabla cerrada `integraciones`.
- Los cambios de esquema se entregan como `supabase/migraciones/NNN_*.sql`, que Alonso ejecuta en el SQL Editor.
- La boleta real la emite **cada local** con su RUT y su proveedor. Aforia no necesita inicio de actividades propio.
- Se debe seguir probando con Playwright contra `SMR.html` y con simuladores de los proveedores.

## Enfoques considerados

Para el código:

1. **Seguir todo en `SMR.html`** (hoy ~2.500 líneas). Es lo más rápido para cada cambio, pero con QR, reservas online, inventario y modo sin internet el archivo se vuelve inmanejable y frágil.
2. **Migrar a una app con compilación (Vite + GitHub Actions).** Es lo más ordenado, pero obliga a reescribir antes de agregar valor y cambia toda la forma de probar y publicar.
3. **(Elegido) Crecimiento modular sin compilación.** `SMR.html` sigue siendo la app del equipo. Lo nuevo va en módulos JS nativos (`js/*.js`) y en páginas separadas para clientes (`mesa.html`, `reservar.html`). GitHub Pages lo sirve tal cual, y se puede mover código antiguo a módulos de a poco.

Para la vida nocturna:

1. **Un sistema aparte** con su propia base. Duplica el login, los pagos y las boletas.
2. **(Elegido) Un segundo producto sobre la misma plataforma:** mismo login, negocios, locales, roles, pagos, boleta y analítica. Cada local tiene un **tipo** (restaurante, bar, café, discoteca, evento) que decide qué módulos ve. Un bar con pista puede usar ambos.

Las dos elecciones son decisiones de Claude: Alonso habló de resultados, no del cómo.

## Etapa 1 · Paridad (primer proyecto, detallado)

### 1a. Funcionar sin internet
Hoy, en modo nube, nada se guarda en el equipo. Si se corta internet y se recarga la página, se pierden los cambios no enviados. Además, la app no abre sin red, porque carga three.js y supabase-js desde servidores externos.

- **Copia local de la app:** three.js y supabase-js se copian a `vendor/`. Un service worker (`sw.js`) guarda la app para abrirla sin red, y se actualiza solo cuando hay una versión nueva.
- **Datos de respaldo:** el estado del local en modo nube se guarda también en el equipo, por usuario y local. Al abrir sin red, se usa esa copia y la sesión guardada de Supabase.
- **Cola de cambios:** la sincronización por diferencias que ya existe sigue reintentando. Se agrega:
  - indicador visible "Sin conexión · N cambios por subir";
  - detección de `online`/`offline`;
  - subir todo apenas vuelve la red.
  Ante conflictos, gana el último cambio, como hoy.
- **Qué funciona sin red:** salón, pedidos, cocina, barra, efectivo, Transbank (es local) y caja.
- **Qué no funciona sin red:** Mercado Pago y la boleta real. La boleta queda pendiente y se emite al volver la conexión, con aviso. Se debe confirmar con el proveedor cómo trata las boletas emitidas con atraso, porque el SII exige emitirlas al momento de la venta.

### 1b. Inventario con recetas
- **Insumos:** nombre, unidad (kg, g, l, ml, unidad), stock actual, stock mínimo y costo por unidad.
- **Receta por producto de la carta:** lista de insumo + cantidad. Es opcional. Un producto sin receta no descuenta nada.
- **Movimientos:** compra, venta, merma, ajuste o devolución, con fecha, usuario y motivo.
  - **Venta:** se descuenta al **enviar el pedido** a cocina o barra, que es cuando se consume.
  - **Anulación:** al anular un pedido o una visita, se genera la devolución.
- **Alertas:** cuando un insumo baja de su mínimo, aviso en pantalla y aviso en el menú.
- **Productos agotados:** un producto queda marcado "agotado" en la comanda si algún insumo de su receta llega a 0.
- **Costos y márgenes:** costo de cada plato según la receta y margen en Analítica. También costo de lo vendido por período.
- **Nueva vista "Inventario":** para dueño, admin y cajero. Tiene insumos, compras, conteo físico rápido y exportación CSV.
- **Datos nuevos:** tablas operativas `insumos` y `movimientos` (mismo formato `local_id, id, data jsonb`), editables por cualquier miembro, y la migración `004_inventario.sql`. La receta vive dentro del producto (`productos.data.receta`).

### 1c. Boleta y factura electrónica real (con conectores)

**Regla principal: conectar debe ser cómodo y no darle problemas al local.** El local no cambia de proveedor ni contrata nada nuevo para usar Aforia: si ya tiene proveedor, se conecta; si no, sigue emitiendo donde siempre. Una boleta que falla nunca frena la venta.

- **Configuración → Boleta electrónica**, tres opciones con lenguaje simple:
  1. **Modo prueba** (el actual): boleta interna sin validez tributaria.
  2. **Emito en otro sistema:** al cobrar aparece un campo opcional "N° de boleta" para anotar el folio que dio el otro sistema (por ejemplo, la app del SII). Aforia no emite nada.
  3. **Conectar mi proveedor:** el dueño elige su proveedor y pega **una sola clave**.
     - Aforia la valida y **completa solo** RUT, razón social, giro, dirección, comuna y sucursal con los datos del proveedor (OpenFactura: `GET /v2/dte/organization`). El dueño solo revisa y confirma.
     - **No hay que elegir ambiente:** Aforia prueba la clave en producción y, si no sirve, en el ambiente de pruebas, y recuerda cuál funcionó. Las boletas hechas con claves de prueba se marcan "PRUEBA".
     - Si el proveedor del local aún no está, lo puede elegir en la lista ("Bsale", "Simple API", "LibreDTE", "Otro…"). Aforia le dice con honestidad que todavía no está conectado y le ofrece usar la opción 2 mientras tanto; así se registra qué proveedores piden los clientes.
- **Conectores:** función segura `aforia-boletas`, con un adaptador por proveedor y la misma interfaz: `validar(clave)`, `emitir(documento)`, `pdf(token)`, `contribuyente(rut)`.
  - El primero es **OpenFactura (Haulmer)**: `POST /v2/dte/document` con cabeceras `apikey` e `Idempotency-Key`. Producción en `api.haulmer.com` y pruebas en `dev-api.haulmer.com`, con claves públicas de prueba en su documentación.
  - Agregar un proveedor nuevo es escribir un adaptador; la app no cambia.
  - La clave de cada local se guarda solo en el servidor (tabla `integraciones`), nunca en los datos del local ni en la página, igual que la de Mercado Pago. Una migración amplía el `check` de `proveedor`.
- **Documentos:**
  - **Boleta (39)**, por defecto. Los precios incluyen IVA: neto = total / 1,19 redondeado, IVA = total − neto. La propina queda fuera del documento.
  - **Factura (33)**, con un interruptor "Factura" al cobrar. Se escribe el RUT de la empresa y Aforia completa razón social, giro y dirección (`GET /v2/dte/taxpayer/{rut}`).
  - **Nota de crédito (61)**, con el botón "Anular boleta" o "Anular factura" en la ficha de una visita pagada. Hace referencia al documento original y lo anula.
- **Envío al cliente:** con correo, el proveedor lo envía (`sendEmail`). Por WhatsApp va un mensaje con el número de documento y el total. En la ficha hay "Descargar PDF".
- **Nunca se pierde ni se duplica:**
  - La emisión usa una llave de reintento estable (`Idempotency-Key` = visita + tipo de documento). Reintentar, aunque se haya cortado la red a medio camino, nunca emite dos veces: el proveedor responde con el documento ya emitido.
  - Si falla o no hay internet, el pago se registra igual y el documento queda **"pendiente"**. Se reintenta solo al volver la red y cada pocos minutos.
  - Caja muestra la lista de pendientes con "Reintentar" y el motivo en palabras simples, y el cierre de caja avisa si quedan.
  - Los errores del proveedor se traducen a mensajes claros: "La clave no es válida", "Los montos no cuadran", "OpenFactura está ocupado, se reintentará".
- **Roles:** cualquier rol que cobre emite y reintenta; solo dueño y admin conectan, desconectan o anulan.

## Etapa 2 · Ventaja (proyectos siguientes, en este orden)

1. **QR en la mesa: pedir y pagar desde el celular.**
   - Página pública `mesa.html` con carta, pedido y pago.
   - El pedido entra como "solicitud" que el garzón confirma; no va directo a cocina.
   - El pago es con Mercado Pago Checkout, a través de una función segura.
   - El acceso público pasa siempre por funciones seguras con límite de solicitudes, nunca abriendo tablas al público.
2. **Reservas online con abono.**
   - Página `reservar.html` con la marca del local, horarios y disponibilidad reales.
   - Abono opcional con Mercado Pago, que se descuenta de la cuenta.
   - Confirmación y recordatorio por correo o WhatsApp (enlace).
3. **Clientes frecuentes:** ficha por teléfono o correo con visitas, gasto, gustos, alergias y cumpleaños. Se reconoce al cliente al reservar o al sentarlo.
4. **Copiloto en vivo, con reglas sobre el historial y sin IA al inicio:**
   - cuándo se libera cada mesa, según la duración promedio por tamaño de grupo y horario;
   - pedidos atrasados;
   - personal sugerido para mañana, según cubiertos históricos por día y hora;
   - insumos que se acabarán en el servicio.
5. **Mapa de calor 3D:** colorea las mesas por venta, rotación o tiempo de ocupación del período elegido.

## Etapa 3 · Vida nocturna (diseño aparte)

Se diseña en su propia conversación antes de construir. Alcance inicial que anotó Claude:
- **Entradas y preventa:** tipos de entrada, cupos y precio por fecha, pago con Mercado Pago y entrada con QR.
- **Puerta:** control de acceso escaneando el QR con el celular, aforo en vivo y listas de invitados por relacionador.
- **Mesas VIP:** botellas, consumo mínimo y reserva con abono. Usa el salón 3D y el POS de barra existentes.

## Lo que decide quien construya

- Nombres internos, estructura de los módulos en `js/` y estrategia exacta del service worker.
- Cómo se ven las pantallas nuevas, siguiendo el estilo actual de Aforia.
- Los campos exactos de la API de OpenFactura, una vez confirmados en su documentación oficial.

## Decisiones de Claude, para que Alonso las revise

- Dos productos sobre una plataforma, con un tipo por local.
- Crecimiento modular sin compilación.
- El inventario se descuenta al enviar el pedido, no al pagar.
- OpenFactura como primer proveedor de boleta.
- Delivery fuera de alcance hasta tener acceso como socio.
- Orden de la Etapa 1: primero sin internet, luego inventario y al final la boleta real.
