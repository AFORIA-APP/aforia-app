# Etapa 2 · Pedido por QR en la mesa (solo pedir)

Aprobado por Alonso el 24-12-2026 ("Sí, que lo arme"). Reemplaza, solo para este proyecto, el punto 1 de la Etapa 2 del diseño de plataforma: **por ahora no hay cobro desde el celular**. Pagar con Mercado Pago queda para más adelante, cuando el local tenga más confianza en el sistema.

## Para qué
- El cliente pide desde su celular sin esperar al garzón, y el local mide todo lo que pasa con esos pedidos.
- Alonso quiere **evitar errores y arrepentimientos de los clientes**: pedidos por un toque accidental, cantidades absurdas, bromas desde fuera del local, o un cliente que se arrepiente cuando la cocina ya empezó.
- Éxito: un cliente pide en menos de un minuto, ningún pedido del QR llega a cocina sin que un garzón lo vea, y Analítica muestra cuánto se pide por QR y cuánto tarda el garzón en confirmar.

## Qué entra
1. **Página pública `mesa.html`**, a la que se llega escaneando el QR impreso de la mesa (`mesa.html?l=<local>&m=<mesa>`).
   - Muestra el nombre y el estilo del local (claro o noche), el nombre de la mesa y la carta por categoría.
   - Solo muestra productos activos, con precio. Lo agotado aparece marcado y no se puede agregar.
2. **Código de mesa.** Al sentar una mesa, Aforia le da un código de 4 dígitos que se ve grande en el panel de la mesa, y el garzón se lo dice al cliente.
   - El celular lo pide una sola vez por visita. Sin código, o con la mesa cerrada, no se puede pedir.
   - El código muere cuando la mesa paga o se libera. Una foto del QR de ayer, o alguien desde fuera del local, no puede pedir.
   - El dueño puede apagarlo en Configuración ("Pedir código a la mesa", encendido por defecto). Sin código, igual se pide solo con la mesa abierta.
3. **Revisar antes de enviar.** Un resumen con cantidades, notas por plato, una nota general con alergias destacadas y el total, más un botón grande "Enviar pedido".
4. **Solicitud, no pedido.** Lo que envía el cliente llega como **solicitud** a la pantalla del garzón y no va a cocina.
   - Mientras está pendiente, el cliente puede **editarla o cancelarla** desde su celular.
   - El garzón puede **confirmarla**, ajustar cantidades o quitar platos antes de confirmar, o **rechazarla con un motivo** que el cliente ve.
   - Al confirmar se crea el pedido normal: va a cocina o barra según cada plato y descuenta inventario, igual que hoy.
   - Desde ahí el cliente no la cambia: usa "Llamar al garzón". El garzón anula o usa la devolución con merma que ya existe.
5. **Alertas al garzón** en cada solicitud, para confirmarla con la mesa:
   - 5 o más unidades de un mismo plato;
   - más de 3 platos por persona sentada;
   - la misma solicitud repetida: mismos platos y cantidades que otra de la mesa en los últimos 5 minutos;
   - un plato que se agotó mientras tanto.
6. **Llamar al garzón** y **Pedir la cuenta** desde el celular: avisan en la pantalla del garzón y hacen brillar la mesa en la maqueta 3D hasta que se atienden.
7. **Seguimiento en el celular:** "Esperando confirmación → Confirmado → En preparación → Listo → Servido", o "Rechazado: <motivo>".
   - Si una solicitud lleva más de 3 minutos sin confirmar, sugiere llamar al garzón con la mano.
   - Si el celular no tiene internet: "Sin conexión. Pídele tu pedido al garzón."
8. **QR imprimibles:** Configuración → "Códigos QR de las mesas" genera una hoja con un QR por mesa, con el nombre de la mesa y "Escanea para pedir".
9. **Medición:** tarjeta "Pedidos por QR" en Analítica con:
   - solicitudes, confirmadas, rechazadas y canceladas;
   - % de pedidos que llegan por QR y tiempo promedio que tarda el garzón en confirmar;
   - rechazos por motivo y llamados al garzón con su tiempo de atención.

## Qué no entra (por ahora)
- Pagar desde el celular. La cuenta se sigue cobrando con el garzón.
- Modificadores con precio (punto de la carne, extras con cobro). Las notas libres cubren esto por ahora.
- Fotos de los platos.
- Que los celulares de una misma mesa compartan un carro. Cada celular envía su propia solicitud y el garzón las ve juntas por mesa.
- El modo local sin cuenta: el QR necesita la nube.

## Que no pase nunca (anti-metas)
- Un pedido del QR que llegue a cocina sin que un garzón lo confirme.
- Abrir las tablas al público. La página pública habla solo con una función segura con límite de solicitudes, y el precio lo pone siempre el servidor, nunca el celular.
- Que el QR frene al local: si falla la función o la red, el local sigue atendiendo como siempre.

## Cómo se construye (decisiones mías)
- **Enfoque.** La página pública es un archivo aparte (`mesa.html` con `js/mesa.js`), liviano y sin 3D, que llama a una función segura nueva, `aforia-mesa`. Descarté poner el pedido dentro de `SMR.html`, porque obligaría al celular del cliente a cargar la maqueta 3D, y abrir tablas al público con reglas de acceso, porque es frágil y expone datos.
- **Datos.** Una tabla nueva `solicitudes`, que escribe **solo la función**:
  - los clientes, con la clave pública;
  - el equipo, para confirmar, rechazar o atender, con su sesión y su rol.
  - La app del equipo la lee y la recibe en tiempo real, pero **nunca la sube** como el resto de las colecciones. Así no pisa una edición que el cliente hizo al mismo tiempo.
- **Sin choques.** Cada solicitud lleva un número de versión. Confirmar exige la versión que el garzón tiene en pantalla: si el cliente la editó justo antes, la función responde "El cliente cambió su pedido" y muestra la versión nueva.
- **Límites** con una función de la base (`contar_acceso`) que cuenta por clave y ventana de tiempo:
  - por mesa, 1 envío cada 5 segundos y 20 cada 10 minutos;
  - por celular, 60 consultas por minuto.
  - Topes por solicitud: 10 por plato, 30 platos, notas de 140 caracteres y nota general de 200.
- **Carta y agotados.** La función lee los productos y el inventario del local y calcula los agotados con la misma lógica de `js/inventario.js`. Usa una copia dentro de la función, y una prueba verifica que es idéntica.
- **Celular.** Guarda un identificador al azar en el propio celular. Solo ese celular puede editar o cancelar sus solicitudes.
- **Código QR** generado en el navegador con una librería chica incluida en el proyecto (`js/vendor/qrcode.js`, licencia MIT).
- **La función se publica sin verificación de JWT,** porque los clientes no inician sesión. Ella misma valida el rol cuando la llama el equipo.

- **Quién confirma:** cualquier rol que vea Sala (garzón, anfitrión, cajero, admin y dueño). Queda registrado quién confirmó.
- **Dónde lo ve el garzón:**
  - un aviso en Sala ("🔔 2 solicitudes · 1 llamado") que abre la lista;
  - la sección "Solicitudes del QR" dentro del panel de cada mesa;
  - la mesa brillando en la maqueta 3D.

## Queda al criterio de quien construye
- Textos exactos, colores y disposición de `mesa.html`, siguiendo el estilo del local.
- Cada cuánto consulta el celular el estado: entre 5 y 15 segundos.
- El sonido o aviso visual de una solicitud nueva en la app del equipo.
