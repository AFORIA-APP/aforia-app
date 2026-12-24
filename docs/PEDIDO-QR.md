# Pedido por QR en Aforia

Cada mesa tiene su QR. El cliente lo escanea, ve la carta con los precios del local y pide desde su celular, sin instalar nada ni crear cuenta. **Nada llega a cocina hasta que el garzón lo confirma**: así se filtran los errores y los arrepentimientos antes de que cuesten plata. El cobro sigue siendo con el garzón, como siempre.

## Cómo se evitan errores y arrepentimientos

- **Código de la mesa.** Al sentar a los clientes, el panel de la mesa muestra un código de 4 números. El garzón se lo dice a la mesa y el celular lo pide una sola vez. Así nadie puede pedir desde fuera del local ni con la foto de un QR. Se puede desactivar en **Configuración → Pedidos por QR**.
- **Revisar antes de enviar.** El cliente ve su pedido completo, con el total, puede cambiar cantidades y escribir una nota por plato y otra para la cocina (alergias o indicaciones).
- **Cambiar o cancelar mientras espera.** Hasta que el garzón confirma, el cliente puede cambiar o cancelar su pedido desde el celular. Una vez confirmado, ya no: cualquier cambio se conversa con el garzón.
- **El garzón ve alertas antes de confirmar**: 5 o más unidades de un mismo plato, más de 3 platos por persona, un pedido igual a otro reciente de la misma mesa o un plato que se agotó.
- **Ajustar o rechazar.** El garzón puede bajar cantidades o quitar platos antes de confirmar, o rechazar con un motivo que el cliente ve en su celular.
- **Precios seguros.** El celular nunca manda precios: los toma el servidor de la carta del local. Lo agotado no se puede pedir.
- **Límites.** Máximo 10 unidades de un plato y 30 por pedido, y un envío cada 5 segundos por mesa.

## En el día a día

1. **Sentar a la mesa** como siempre. En el panel aparece el **Código para pedir**: díselo a los clientes.
2. Cuando piden, aparece un aviso en pantalla, arriba se enciende el botón **🔔 1 solicitud** y la mesa brilla en ámbar con 🔔 en la maqueta 3D. Presiona el botón o la mesa para abrirla.
3. En **Solicitudes del QR** revisa el pedido y sus alertas. Ajusta con − / + / ✕ si hace falta y presiona **✅ Confirmar**: el pedido pasa a cocina o barra y descuenta el inventario, igual que si lo hubieras ingresado tú. O presiona **Rechazar** y elige el motivo.
4. Si el cliente cambió su pedido justo cuando ibas a confirmar, Aforia te muestra la versión nueva y no envía nada a cocina hasta que la confirmes.
5. **Llamar al garzón** y **Pedir la cuenta** también llegan como aviso. Presiona **Atendido** cuando vayas.
6. El cliente ve en su celular si su pedido está esperando, en preparación, listo o servido.

En **Analítica → Pedidos por QR** se ven las solicitudes, cuántas se confirmaron o rechazaron (y por qué), el porcentaje de pedidos que vino del QR y cuánto tarda el equipo en confirmar y en atender los llamados.

## Instalación en Supabase (una sola vez)

1. **SQL Editor → New query**: pega `supabase/migraciones/006_mesa_qr.sql` y presiona **Run**. Se puede ejecutar de nuevo sin problema.
2. **Edge Functions → Deploy a new function → Via Editor**, con el nombre `aforia-mesa`. Crea tres archivos con el contenido de `supabase/functions/aforia-mesa/`: `index.ts`, `nucleo.js` e `inventario.js`. Luego presiona **Deploy**.
3. En la función recién creada, entra a **Details** (o **Settings**) y **desactiva "Verify JWT with legacy secret"** (o "Enforce JWT verification"), y guarda. Es necesario porque los clientes piden sin iniciar sesión. La función revisa por su cuenta quién es del equipo y qué puede hacer cada celular.

## Imprimir los QR

1. Entra a **Configuración → Pedidos por QR** y presiona **🖨 Imprimir QR de las mesas**. Se abre una hoja con un QR por mesa.
2. Presiona **Imprimir**, recorta cada QR y ponlo en su mesa (un acrílico o una tarjeta plastificada funciona bien).
3. Si creas una mesa nueva, imprime de nuevo y recorta solo la de esa mesa. Mover mesas en el plano no cambia su QR.

El QR abre la dirección de tu Aforia publicada (por ejemplo `https://aforia-app.github.io/aforia-app/mesa.html?...`). Imprímelos desde esa dirección, no desde una copia del archivo en tu computador.
