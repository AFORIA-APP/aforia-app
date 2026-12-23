# Conectar la máquina de tarjetas

Con la máquina conectada, Aforia le envía el monto a cobrar. El garzón no digita nada: la persona pasa o acerca la tarjeta, y el pago queda registrado en la cuenta con su N° de operación, la marca y los últimos 4 dígitos.

Sin máquina conectada, Aforia sigue funcionando: se cobra en la máquina y se anota el pago a mano.

---

## Mercado Pago Point

**Qué necesita el local:** una cuenta de Mercado Pago y una máquina **Point Smart 2**.

### Una sola vez, en Supabase (lo hace quien administra Aforia)
1. **SQL Editor → New query**, pega `supabase/migraciones/003_integraciones.sql` y presiona **Run**.
2. **Edge Functions → Deploy a new function → Via Editor.**
   - Nombre: `aforia-pagos`.
   - Pega el contenido de `supabase/functions/aforia-pagos/index.ts` y presiona **Deploy**.

### En cada local
1. En **Mercado Pago Developers** (mercadopago.cl/developers), con la cuenta del local, crea una aplicación de tipo **Point / pagos presenciales**.
2. Copia la **Access Token de producción** (empieza con `APP_USR-`).
3. En la app de Mercado Pago del celular, crea una **tienda** y una **caja**, y asocia la máquina Point escaneando el código QR que muestra la máquina.
4. En Aforia: **Configuración → Máquina de tarjetas → Mercado Pago · Point**. Pega la clave y presiona **Conectar**. La clave queda guardada en el servidor y nadie del equipo puede verla.
5. En cada computador o tablet de caja: **Caja → Máquina de tarjetas de este equipo → Buscar máquinas** y elige la máquina de esa caja.
   - Si dice "UNDEFINED", presiona **Activar modo integrado** y reinicia la máquina.

---

## Transbank · POS Integrado

**Qué necesita el local:** una máquina **POS Integrado** de Transbank. Es distinta del POS normal y se pide a Transbank. Se conecta por USB al computador de la caja.

1. Pide a Transbank que la máquina quede en **modo integrado**.
2. En el computador de la caja, instala y abre el programa gratuito **Agente POS** de Transbank: github.com/TransbankDevelopers/transbank-pos-sdk-web-agent2
3. En Aforia: **Configuración → Máquina de tarjetas → Transbank · POS Integrado**.
4. En ese computador: **Caja → Máquina de tarjetas de este equipo → Probar conexión**.
   - Si no la encuentra sola, escribe el puerto (por ejemplo `COM3` en Windows).

> Transbank solo funciona en el computador que tiene la máquina conectada por cable. Las tablets de los garzones pueden tomar pedidos, pero el cobro con Transbank se hace en esa caja.

---

## Getnet

Getnet no publica su documentación para conectar máquinas. Hay que pedírsela como software de caja, como ya hicieron Toteat y Fudo. Mientras tanto, los pagos con Getnet se anotan a mano con su N° de operación.
