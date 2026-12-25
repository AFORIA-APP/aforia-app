# Aforia · Gestión 3D para locales

Plataforma de reservas, operación y POS para restaurantes, bares, cafés, discotecas y eventos, con el salón representado como **maqueta 3D** (Three.js) y registro de **cada hito de tiempo** para análisis.

La aplicación es el archivo `SMR.html` (`index.html` solo redirige a él). Funciona de dos maneras:

- **Modo local** (sin `config.js` configurado): los datos se guardan en el navegador (localStorage) y se pueden exportar.
- **Modo nube** (con Supabase): cuentas de usuario, negocios con varios locales, roles y sincronización en tiempo real entre todos los equipos.

## Qué mide

Cada visita a una mesa registra: llegada → sentado → cada pedido (enviado / listo en cocina / entregado) → cuenta pedida → pago → clientes salen → mesa limpia.

Con eso se calcula:

| Área | Métricas |
|---|---|
| Ventas | ventas, ticket promedio, gasto por persona, propina %, visitas, rotación por mesa, RevPASH, ocupación de asientos |
| Tiempos | espera en fila, abandono de fila, error de cotización de espera, sentado→pedido, tiempo de cocina, listo→entregado, ocupación de mesa, cuenta→pago, limpieza, ciclo completo |
| Reservas | no-show, cancelación, puntualidad, anticipación, canal, origen de las visitas (reserva / fila / directo) |
| Desglose | ventas por día, mapa de calor de ocupación (día × hora), llegadas por hora, distribución de la duración, ventas por categoría, top productos, rendimiento por mesero, por mesa y por tamaño de grupo |

Exportación CSV (separador `;`, listo para Excel) de visitas, ítems, reservas y lista de espera.

## Módulos

- **Sala 3D**: maqueta con mesas, sillas, personas y platos según el estado; color por etapa y temporizador con alerta (amarillo/rojo) según los umbrales configurados. Clic en una mesa abre su ficha: sentar, comanda, línea de tiempo, cuenta, cobro, liberar, limpiar.
- **Editar plano**: arrastrar mesas, agregar (cuadrada, redonda, larga), rotar, duplicar, capacidad, zonas (tamaño, piso, terraza, barra).
- **Reservas**: alta con canal, asignación automática de mesa, confirmación, check-in, no-show, cancelación y diagrama de ocupación del día por mesa.
- **Lista de espera**: tiempo cotizado automático vs. tiempo real, sentar en mesa libre, abandono.
- **Cocina (KDS)**: pedidos en preparación y listos para servir, con alertas por tiempo de preparación.
- **Inventario**: insumos con stock, mínimo y costo; compras, mermas, ajustes y conteo físico. Cada producto puede tener receta: al enviar el pedido a cocina o barra se descuentan sus insumos, y si no alcanza aparece "Agotado" en la comanda.
- **Boleta y factura electrónica**: tres modos a elección del local: prueba, "emito en otro sistema" (se anota el N°) o "conectar mi proveedor" (hoy OpenFactura). Con proveedor, al cobrar sale la boleta o la factura (el RUT de la empresa completa sus datos solo) y se anula con nota de crédito. Si falla o no hay internet, el pago se guarda y la boleta queda pendiente hasta emitirse, sin duplicarse. Guía: `docs/BOLETA-ELECTRONICA.md`.
- **Pedido por QR**: cada mesa tiene su QR; el cliente ve la carta y pide desde su celular, y el garzón confirma, ajusta o rechaza antes de que llegue a cocina. Código de mesa, cambios y cancelación mientras espera, alertas de pedidos raros, llamar al garzón y pedir la cuenta. Guía en `docs/PEDIDO-QR.md`.
- **Analítica**: todos los indicadores por rango de fechas, incluido el costo y el margen de cada producto con receta.
- **Configuración**: carta (precio y tiempo de preparación), meseros, horario, umbrales, respaldo y restauración en JSON, y datos de demostración.

## Plantillas por tipo de negocio

Al crear un local se elige cómo empezar: **restaurante**, **bar / pub**, **sky bar / terraza**, **cafetería** o **en blanco**. Cada plantilla trae su plano 3D, una carta genérica para editar, horarios, ambiente (día o noche) y tiempos de alerta propios (en una cafetería todo es más rápido). Ninguna trae nombres ni cartas de otro negocio.

## Demo en vivo

`demo/` arma una página para mostrar Aforia a un local: el panel del garzón y el celular del cliente conectados, con datos de ejemplo y sin tocar la base real. Ver `demo/LEEME.md`.

## Simulación y datos demo

- **▶ Simular servicio** genera clientes, reservas, pedidos y pagos en vivo, con el reloj acelerado (x10 a x120). **⏭ Próximo servicio** adelanta el reloj al siguiente almuerzo o cena.
- La primera vez se generan 21 días de historial demo para que la analítica tenga datos. Se pueden borrar o regenerar en Configuración (los registros reales se conservan).

## Uso

Abre `SMR.html` (o `index.html`) en un navegador moderno. Three.js y supabase-js vienen incluidos en `vendor/`, así que no depende de servicios externos para cargar. Si existían datos de la versión 2D anterior (`SMR_MASTER_V3`), se importan la carta y la posición de las mesas.

**Sin internet:** Aforia sigue funcionando y sube los cambios al volver la conexión. Mercado Pago necesita internet; la boleta real queda pendiente y se emite sola al volver la red.
- Después de abrirla una vez con internet, la app queda guardada en el equipo (`sw.js`) y abre aunque no haya red.
- En modo nube, cada equipo guarda una copia del local. Sin red se puede seguir sentando, pidiendo y cobrando con efectivo o Transbank; arriba aparece "📴 Sin conexión · N cambios por subir".
- Al volver la red, sube lo pendiente y trae lo que hicieron los otros equipos.
- Los cambios publicados llegan solos en la siguiente carga con internet. Si agregas un archivo nuevo a la app, súmalo también a `NUCLEO` en `sw.js` para que quede guardado desde la instalación.

## Pruebas

`npm install` y luego `npm test`. Las pruebas usan Playwright y simulan Supabase, Mercado Pago, OpenFactura y el agente de Transbank (`tests/mocks/`). La función `aforia-boletas` se prueba con Deno (incluido en `npm install`). `LIVE=1 npm run test:openfactura` emite documentos reales en el ambiente de pruebas de OpenFactura.

## Modo nube (Supabase)

1. En Supabase, abre **SQL Editor → New query**, pega el contenido de `supabase/schema.sql` y presiona **Run**. Se puede ejecutar de nuevo sin perder datos.
   - Si tu proyecto se creó antes de la caja (diciembre de 2026), ejecuta también `supabase/migraciones/002_cajas.sql` para guardar los turnos de caja en la nube.
   - Para guardar el inventario en la nube, ejecuta también `supabase/migraciones/004_inventario.sql`. Sin ella, el inventario queda solo en el equipo donde se registra.
   - Para la boleta y factura electrónica real, ejecuta `supabase/migraciones/005_boletas.sql` y publica la función `aforia-boletas`: los pasos están en `docs/BOLETA-ELECTRONICA.md`.
   - Para el pedido por QR, ejecuta `supabase/migraciones/006_mesa_qr.sql` y publica la función `aforia-mesa` sin verificación de JWT: los pasos están en `docs/PEDIDO-QR.md`.
   - Para conectar máquinas de tarjetas (Mercado Pago Point o Transbank POS Integrado), sigue `docs/MAQUINAS-DE-TARJETAS.md`.
2. En **Authentication → URL Configuration**, pon como *Site URL* la dirección donde publicas la app (por ejemplo la de GitHub Pages).
3. En **Project Settings → API** copia la *Project URL* y la clave pública (*anon* o *publishable*) en `config.js`. Nunca uses la clave `service_role` / `secret`: esa da acceso total y no debe estar en el navegador.
4. Abre la app, crea tu cuenta y tu negocio. El primer local se crea con un plano y una carta de ejemplo.

### Roles

| Rol | Ve |
|---|---|
| Dueño / Administrador | todo, incluido editar plano, carta, equipo y marca |
| Cajero | sala, reservas, lista de espera, cocina y analítica |
| Anfitrión | sala, reservas y lista de espera |
| Mesero | sala, lista de espera y cocina |
| Cocina | cocina |

El equipo se invita desde **Configuración → Equipo y accesos** con su correo: al crear su cuenta con ese correo entra directo al negocio con el rol asignado. La seguridad se aplica en la base de datos (Row Level Security): cada persona solo puede leer y escribir los locales de sus negocios, y solo dueño y administradores cambian la configuración.
