# Pedido por QR en la mesa · Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que el cliente pida desde su celular escaneando el QR de la mesa. Lo que envía llega como solicitud que el garzón confirma antes de que pase a cocina, con medidas contra errores y arrepentimientos.

**Architecture:**
- Una página pública liviana (`mesa.html` + `js/mesa.js`) llama a una función segura nueva, `aforia-mesa`. La lógica vive en `nucleo.js`, JavaScript puro que usan tanto Deno como el simulador del navegador en las pruebas.
- La función es la única que escribe la tabla `solicitudes`.
- La app del equipo (`SMR.html`) la lee y la recibe en tiempo real, pero nunca la sube. Para confirmar, rechazar o atender llama a la misma función con su sesión.
- Al confirmar, la app crea el pedido normal: cocina o barra según el plato, más el inventario.

**Tech Stack:**
- HTML y JS sin compilar; Supabase (Postgres, Realtime, Edge Functions en Deno);
- Playwright con `node --test`; Deno test;
- librería QR de MIT incluida en `js/vendor/qrcode.js`.

**Spec:** `docs/superpowers/specs/2026-12-24-pedido-qr-design.md`

## Global Constraints
- **Sin cobro desde el celular.** No hay Mercado Pago en esta etapa.
- **Ningún pedido del QR llega a cocina sin que un garzón lo confirme.**
- **Nunca se abren tablas al público.** Las acciones públicas pasan por `aforia-mesa`, y el precio y el nombre de cada plato los pone siempre el servidor, desde `productos`.
- **Límites:**
  - por mesa, 1 envío cada 5 s y 20 envíos cada 600 s;
  - por celular, 60 consultas cada 60 s;
  - 10 por plato, 30 platos por solicitud, nota por plato de hasta 140 caracteres y nota general de hasta 200.
- **Código de mesa:** 4 dígitos por visita. Configurable con `config.qrCodigo` (encendido salvo `=== false`). Muere cuando la visita se paga, se cierra o se anula.
- **Alertas:**
  - 5 o más de un mismo plato;
  - más de 3 platos por persona;
  - igual a otra solicitud de la mesa en los últimos 5 minutos;
  - un plato agotado.
- **Seguimiento:** sugerencia de llamar al garzón con más de 3 minutos sin confirmar. Sin red en el celular: "Sin conexión. Pídele tu pedido al garzón."
- **Quién resuelve:** los roles de Sala, `dueno`, `admin`, `cajero`, `anfitrion` y `mesero`. Queda registrado quién resolvió.
- **Textos en español de Chile.** Nada de identificadores de modelos en commits ni en el código.

## Review Focus
1. **El cliente edita mientras el garzón confirma.** Debe ganar la versión que el garzón vio, con el aviso "El cliente cambió su pedido" y la versión nueva en pantalla; no debe confirmarse un pedido viejo. Prueba: Task 3, `resolver con versión vieja responde 409 con la solicitud nueva`.
2. **Un celular intenta editar o cancelar la solicitud de otro celular de la misma mesa.** Debe responder 403. Prueba: Task 2, `solo el mismo celular edita o cancela`.
3. **Se paga la mesa y se vuelve a sentar a otro grupo.** El celular del grupo anterior no puede pedir con el código viejo. Prueba: Task 2, `con la visita nueva el código viejo no sirve`.
4. **El celular manda precios o nombres falsos, o un `pid` inexistente o inactivo.** Se ignoran los precios y nombres del celular, y un producto inválido da 400. Prueba: Task 2, `el precio lo pone el servidor y rechaza productos inválidos`.
5. **Dos solicitudes de "llamar al garzón" seguidas.** No duplican el aviso: devuelven la pendiente. Prueba: Task 2, `llamar dos veces no duplica`.

---

### Task 1: Base de datos para solicitudes y límites

**Files:**
- Create: `supabase/migraciones/006_mesa_qr.sql`
- Modify: `supabase/schema.sql` (mismo contenido, en su lugar)

**Interfaces:**
- Produces:
  - tabla `public.solicitudes (local_id uuid → locales, id text, visita_id text, data jsonb, actualizado timestamptz default now(), primary key (local_id,id))`, con índice `(local_id, visita_id)`;
  - RLS: los miembros del local (`mi_rol_local(local_id) is not null`) solo pueden **leer**; sin políticas de insert, update ni delete;
  - agregada a la publicación `supabase_realtime`;
  - tabla `public.accesos (clave text primary key, ventana timestamptz not null, n int not null)`, con RLS activado y sin políticas;
  - función `public.contar_acceso(p_clave text, p_max int, p_seg int) returns boolean`, security definer, atómica con `insert … on conflict … do update`. Reinicia el contador si la ventana venció y devuelve `false` cuando `n > p_max`. `revoke execute … from public, anon, authenticated`; `grant` a `service_role`.

- [ ] **Step 1: Validar en PostgreSQL 16**

  Arranca con `pg_ctlcluster 16 main start` y copia los archivos a `/var/lib/postgresql/qr/`. Ejecuta el stub (`sed '1d' scratchpad/stub.sql`), luego `schema.sql`, luego la migración **dos veces**. Después:
  `select contar_acceso('k',2,60)` ×3 → `t,t,f`. Con `set role authenticated; insert into solicitudes …` → error de RLS. Con `set role anon; select contar_acceso('k',1,1)` → permiso denegado.
  Expected: todo lo anterior, sin errores en la segunda ejecución.

- [ ] **Step 2: Commit** `Base de datos para pedidos por QR: solicitudes y límites`

### Task 2: Función `aforia-mesa`, acciones públicas

**Files:**
- Create: `supabase/functions/aforia-mesa/nucleo.js`, `supabase/functions/aforia-mesa/inventario.js` (copia exacta de `js/inventario.js`), `supabase/functions/aforia-mesa/nucleo.test.ts`
- Modify: `tests/run.sh` (agrega `npx deno test --quiet supabase/functions/aforia-mesa/nucleo.test.ts`), `tests/unit/inventario.test.mjs` (la copia es idéntica)

**Interfaces:**
- Produces `export async function manejar(accion, p, ctx) → { status:number, body:object }`. Los errores son `{ error:string, codigo?:string, ... }`.
- `ctx` contiene:
  - `ahora(): number` (ms);
  - `limitar(clave, max, seg): Promise<boolean>`;
  - `local(l): Promise<{id, nombre, config}|null>`;
  - `mesa(l, m): Promise<mesa|null>`;
  - `visitaAbierta(l, m): Promise<visita|null>`: `estado === 'activa'` y sin `t.pago`;
  - `productos(l): Promise<producto[]>`;
  - `inventario(l): Promise<{insumos, movs}>`;
  - `solicitudes(l, visitaId): Promise<sol[]>`;
  - `guardar(l, sol): Promise<void>` (upsert);
  - `guardarSi(l, sol, versionPrevia): Promise<boolean>` (actualiza solo si `data.version` sigue igual);
  - `pedidos(l, visitaId): Promise<pedido[]>`;
  - `rol: string|null` y `usuario: string|null`, que usa la Task 3.
- Solicitud (`data` de la fila): `{ id, visitaId, mesaId, tipo:'pedido'|'mozo'|'cuenta', dispositivo, items:[{pid, nom, pre, q, nota}], nota, estado:'pendiente'|'confirmada'|'rechazada'|'cancelada'|'atendida', version:int, ts, editada?, resuelta?, por?, motivo?, pedidoId?, ajustada? }`.
- Acciones públicas. Todas reciben `{l, m, disp}` y las que modifican también `codigo`:
  - `carta` → `{ local:{nombre, noche}, mesa:{nombre}, abierta, pideCodigo, productos:[{id, nom, cat, pre, agotado}] }`. Solo productos `activo !== false`. `agotado` usa `faltantes(d, prod, 1, stockMap(d)).length > 0`.
  - `enviar {items:[{pid,q,nota}], nota}` → `{ solicitud }`.
  - `editar {id, version, items, nota}` → `{ solicitud }`. Sube `version` y marca `editada`.
  - `cancelar {id}` → `{ solicitud }`.
  - `llamar {tipo:'mozo'|'cuenta'}` → `{ solicitud }`.
  - `estado` → `{ solicitudes:[vistaPublica] }`, solo las de ese `disp`. `vistaPublica` agrega `progreso:'esperando'|'confirmado'|'preparacion'|'listo'|'servido'|'rechazado'|'cancelado'`. Para una confirmada se calcula desde el pedido `pedidoId`: sin `listo` es `preparacion`, con `listo` es `listo`, con `entregado` es `servido`.
- Errores:
  - 404 `Mesa no encontrada`;
  - 409 `La mesa no está abierta. Pídele al garzón que la abra.` con `codigo:'cerrada'`;
  - 403 `Código incorrecto` con `codigo:'codigo'`;
  - 429 `Vas muy rápido; espera unos segundos` con `codigo:'limite'`;
  - 409 `Se agotó: <nombres>` con `agotados:[pid]`;
  - 409 `Ya no se puede cambiar: el garzón ya lo vio` cuando no está pendiente;
  - 403 `Esta solicitud es de otro celular`;
  - 400 para lo demás.

- [ ] **Step 1: Escribir las pruebas (Deno), con un `ctx` falso en memoria**

  - `carta muestra solo productos activos y marca agotados`;
  - `sin código o con código incorrecto no se puede pedir`: 403 `codigo`. Con `config.qrCodigo === false` se puede pedir sin código;
  - `con la mesa cerrada no se puede pedir`: 409 `cerrada`;
  - `con la visita nueva el código viejo no sirve`;
  - `el precio lo pone el servidor y rechaza productos inválidos`: `pre` y `nom` enviados se ignoran, y un `pid` desconocido o inactivo da 400;
  - `respeta los topes`: `q` 11 da 400; 31 platos dan 400; las notas se recortan a 140 y 200; `q` se normaliza a un entero ≥ 1;
  - `un plato agotado se rechaza con su nombre`;
  - `límite por mesa: un segundo envío dentro de 5 s da 429`. `ctx.limitar` es falso y registra las claves `envio5:<l>:<m>`, `envio600:<l>:<m>` y `disp:<disp>`;
  - `solo el mismo celular edita o cancela`, y `editar sube la versión`;
  - `ya confirmada no se puede editar ni cancelar`;
  - `llamar dos veces no duplica`;
  - `estado muestra el progreso desde el pedido`.

- [ ] **Step 2: Ejecutarlas y verlas fallar.** `npx deno test --quiet supabase/functions/aforia-mesa/nucleo.test.ts`. Expected: falla porque no existe `nucleo.js`.
- [ ] **Step 3: Implementar `manejar` en `nucleo.js`.** Usa `uid` con `crypto.randomUUID()`. El código se compara con `visita.codigo`.
- [ ] **Step 4: Agregar a `tests/unit/inventario.test.mjs` la prueba `la copia de inventario.js en la función es idéntica`** (compara los bytes de los dos archivos).
- [ ] **Step 5: Ejecutar** las pruebas de Deno y `node --test tests/unit/inventario.test.mjs`. Expected: todo pasa.
- [ ] **Step 6: Commit** `Función aforia-mesa: carta, envío, edición y llamados desde el celular`

### Task 3: Acciones del equipo, servidor HTTP y simulador para pruebas

**Files:**
- Modify: `supabase/functions/aforia-mesa/nucleo.js`, `nucleo.test.ts`
- Create: `supabase/functions/aforia-mesa/index.ts`, `tests/mocks/mesa-mock.js`
- Modify: `tests/mocks/supabase-mock.js` (emite cambios entre pestañas), `tests/lib.mjs` (inyecta `mesa-mock.js` cuando `nube`; nuevo helper `abrirMesa(ctx, url, {l, m})`)

**Interfaces:**
- Produces, acciones del equipo (exigen `ctx.rol` entre los roles de Sala; si no, 403 `No perteneces a este local`):
  - `resolver {id, version, decision:'confirmar'|'rechazar', items?, motivo?, pedidoId}` → `{ solicitud }`. Con la versión vieja responde 409 `El cliente cambió su pedido` con la `solicitud` actual. Si la solicitud ya no está pendiente, 409 `Ya fue resuelta`. Al confirmar con `items`, el servidor recalcula precio y nombre desde `productos` y marca `ajustada`. Guarda `resuelta`, `por: ctx.usuario` y, al rechazar, `motivo`, que es obligatorio.
  - `atender {id}` → `{ solicitud }`, con estado `atendida` para `mozo` y `cuenta`.
- `index.ts`:
  - publicar sin verificación de JWT;
  - las acciones públicas no piden sesión;
  - las del equipo leen el rol con `mi_rol_local` usando el `Authorization` del usuario;
  - `limitar` llama a `rpc('contar_acceso')` con el cliente de servicio;
  - `visitaAbierta` lee `visitas` filtrando `data->>mesaId`;
  - `guardarSi` usa `update … eq('data->>version', String(prev)).select('id')` y devuelve `true` si cambió una fila;
  - CORS igual que `aforia-boletas`;
  - para las acciones del equipo, el local llega como `local_id` y no como `l`.
- `tests/mocks/mesa-mock.js`: intercepta `functions.invoke('aforia-mesa')`, encadenado al wrapper de `mercadopago-mock.js` igual que hoy se deriva `aforia-boletas`. Carga `/supabase/functions/aforia-mesa/nucleo.js` con `import()` y ejecuta `manejar` contra `localStorage.MOCK_DB`:
  - las tablas son `visitas`, `productos`, `mesas`, `locales`, `insumos`, `movimientos`, `pedidos` y `solicitudes`;
  - `rol` sale de `miembros` del usuario de `sessionStorage.MOCK_USER`;
  - `limitar` se aprueba siempre, salvo `window.__mesaLimite = true`;
  - `window.__mesa.calls` registra las acciones.
- `supabase-mock.js`: escucha `storage` en `MOCK_DB` y emite `INSERT` o `UPDATE` a sus canales por cada fila nueva o cambiada de las tablas suscritas, para que una pestaña vea lo que escribió otra.

- [ ] **Step 1: Pruebas de Deno:**
  - `resolver con versión vieja responde 409 con la solicitud nueva`;
  - `confirmar guarda quién y cuándo, y con ítems ajustados recalcula precios`;
  - `rechazar exige motivo`;
  - `un usuario sin rol de Sala no puede resolver`;
  - `atender marca el llamado`.
- [ ] **Step 2: Verlas fallar, implementar y verlas pasar** (mismo comando que la Task 2).
- [ ] **Step 3: Revisar `index.ts` con** `npx deno check --node-modules-dir=none supabase/functions/aforia-mesa/index.ts`. Expected: sin errores.
- [ ] **Step 4: Commit** `aforia-mesa: confirmar, rechazar y atender desde el equipo; simulador de pruebas`

### Task 4: Solicitudes en la app del equipo (ver y alertar)

**Files:**
- Create: `js/solicitudes.js`, `tests/unit/solicitudes.test.mjs`, `tests/e2e/qr-equipo.test.mjs`
- Modify: `SMR.html`, `sw.js` (agrega `js/solicitudes.js` a `NUCLEO`)

**Interfaces:**
- Produces, en `js/solicitudes.js`:
  - `codigoMesa(): string`, 4 dígitos entre `0000` y `9999`;
  - `alertasSolicitud(sol, { pax, otras, agotados, ahora }) → string[]`, con los textos exactos:
    - `5 o más de <nom>`;
    - `Más de 3 platos por persona`;
    - `Igual a otra solicitud de hace <n> min`: `otras` son solicitudes de tipo `pedido` de la misma visita, que no estén canceladas ni rechazadas, con los mismos `pid` y `q`, dentro de los 5 minutos;
    - `Se agotó: <nom>`, para cada `pid` presente en el `Set` `agotados`.
  - `pendientesDe(d, visitaId) → sol[]`, con estado `pendiente` de cualquier tipo, ordenadas por `ts`.
- En `SMR.html`:
  - `A.sentar` agrega `v.codigo = codigoMesa()`;
  - `solicitudes` entra a `COLECCIONES` (colección `solicitudes`), a `TABLAS_LOCAL` y a `OPCIONALES` (`006_mesa_qr.sql`);
  - un `Set SOLO_LECTURA = new Set(['solicitudes'])` hace que `Nube.enviar` y el cálculo de cambios no las suban nunca;
  - el objeto `Mesa` tiene `fn(accion, extra)`, que llama a `functions.invoke('aforia-mesa', { body: { accion, local_id, ...extra } })` y lanza un `Error` con el mensaje del servidor y `.solicitud` si viene;
  - el panel de la mesa muestra `Código para pedir: <b>4821</b>` cuando `NUBE` y `config.qrCodigo !== false`, y la sección `#dr-sol` "Solicitudes del QR" con cada pendiente (ítems, notas, alertas en rojo, hora);
  - Sala tiene el botón `#qr-aviso` ("🔔 N solicitudes · M llamados", oculto si no hay). Al hacer clic abre el panel de la mesa con la solicitud más antigua;
  - en 3D, una mesa con pendientes brilla en ámbar (`emissive #f59e0b`, intensidad .45, salvo seleccionada) y su etiqueta lleva `🔔`. La clave de `actualizar3D` incluye el número de pendientes.

- [ ] **Step 1: Unitarias** de `codigoMesa` y de cada alerta, con sus textos exactos.
- [ ] **Step 2: e2e `qr-equipo.test.mjs`:**
  - `al sentar la mesa se ve su código`;
  - `una solicitud creada por el celular aparece en vivo con sus alertas, el aviso de Sala y el brillo`. La solicitud se crea con `abrirMesa`, en otra pestaña del mismo contexto, llamando `enviar` con 6 del primer producto. Se espera `#qr-aviso` con "1 solicitud", `#dr-sol` con `5 o más de` y `__solPend` de esa mesa igual a 1 (expón `SMR.solPendMesa(id)`);
  - `las solicitudes nunca se suben desde la app`: ningún `upsert:solicitudes` en `__mockCalls`.
- [ ] **Step 3: Verlas fallar, implementar y verlas pasar.** `node --test tests/unit/solicitudes.test.mjs tests/e2e/qr-equipo.test.mjs`
- [ ] **Step 4: Commit** `Solicitudes del QR en vivo para el garzón, con alertas, aviso y brillo en 3D`

### Task 5: Confirmar, ajustar, rechazar y atender

**Files:**
- Modify: `SMR.html`, `tests/e2e/qr-equipo.test.mjs`

**Interfaces:**
- Consumes `Mesa.fn('resolver'|'atender', …)` y `alertasSolicitud`.
- En cada solicitud de `#dr-sol`:
  - botones `[data-act="solMenos"|"solMas"|"solQuitar"][data-s][data-i]`, que ajustan una copia local en `SOLAJ`;
  - `[data-act="solConfirmar"][data-s]`;
  - `[data-act="solRechazar"][data-s]`, que abre `#solrech-ov` con los motivos `Producto no disponible`, `Pedido duplicado`, `Mesa equivocada`, `Lo pidió al garzón` y `Otro` (radios `name="solmot"`), y luego `[data-act="solRechazarConfirmar"]`;
  - los llamados tienen `[data-act="solAtender"][data-s]`.
- Confirmar:
  1. `pedidoId = uid()`, luego `Mesa.fn('resolver', { id, version, decision:'confirmar', items: ajustados?, pedidoId })`.
  2. Con éxito: `ped = A.pedido(v, items con cat/est/prep de la carta, now)`, `ped.id = pedidoId`, `ped.origen = 'qr'`, `ped.solicitudId = id`, `ped.est = estPed(ped)`, más `movsVenta`, luego `changed()` y el toast `✅ Pedido enviado a cocina`.
  3. Con el error `El cliente cambió su pedido`, reemplaza la solicitud local por `e.solicitud` y avisa con un toast.
  4. Sin red: toast `Sin conexión: confirma cuando vuelva la red`. No se crea el pedido.

- [ ] **Step 1: e2e:**
  - `confirmar crea el pedido en cocina y descuenta inventario`;
  - `ajustar cantidades antes de confirmar`, que queda `ajustada` y con el total correcto;
  - `rechazar con motivo`;
  - `si el cliente editó, se muestra la versión nueva y no se crea el pedido`: la solicitud se edita desde la pestaña del celular antes de confirmar;
  - `atender un llamado apaga el aviso y el brillo`.
- [ ] **Step 2: Verlas fallar, implementar y verlas pasar.** `node --test tests/e2e/qr-equipo.test.mjs`
- [ ] **Step 3: Commit** `El garzón confirma, ajusta o rechaza los pedidos del QR`

### Task 6: Página del cliente `mesa.html`

**Files:**
- Create: `mesa.html`, `js/mesa.js`, `tests/e2e/qr-cliente.test.mjs`

**Interfaces:**
- Consumes las acciones públicas de la Task 2.
- `mesa.html` carga `config.js` y `vendor/supabase-js-2.121.0.js`, sin 3D. Se adapta al celular (ancho de 390 px) y usa colores claros, u oscuros si `local.noche`.
- `localStorage`:
  - `aforia.disp`: identificador del celular, `crypto.randomUUID()`;
  - `aforia.codigo.<l>.<m>`: el código. Se borra y se vuelve a pedir ante el error `codigo`.
- Pantallas e ids:
  - `#m-codigo`: input de 4 dígitos y `[data-a="entrar"]`;
  - `#m-carta`: pestañas de categoría `[data-a="cat"]` y productos `[data-a="add"][data-p]`. Un agotado lleva la clase `agotado` y no se agrega;
  - `#m-carro`: barra fija, "Ver pedido (N) $total";
  - `#m-revisar`: líneas con −/+ y una nota por línea (`[data-nota]`), la nota general `#m-nota` ("Alergias o indicaciones"), el total y `[data-a="enviar"]` "Enviar pedido";
  - `#m-seguir`: cada solicitud del celular con su progreso. Si está pendiente, tiene `[data-a="editar"][data-s]`, que vuelve a `#m-revisar` con esos ítems y al enviar llama `editar`, y `[data-a="cancelar"][data-s]` con confirmación;
  - botones fijos `[data-a="mozo"]` "Llamar al garzón" y `[data-a="cuenta"]` "Pedir la cuenta".
- Consulta `estado` cada 8 s mientras haya algo sin servir.
- Más de 3 minutos en `esperando`: muestra `¿Nadie confirma? Llama al garzón con la mano.`
- Con un error de red, o `navigator.onLine === false`: muestra `#m-offline` "Sin conexión. Pídele tu pedido al garzón."
- `codigo:'cerrada'`: muestra "La mesa no está abierta. Pídele al garzón que la abra."
- `Se agotó`: lo marca en la carta y en `#m-revisar`, y quita esos platos tras avisar.

- [ ] **Step 1: e2e** (pestaña del equipo y pestaña del celular en el mismo contexto; la del celular, con 390×800):
  - `pedir con código: revisar, enviar y ver Esperando confirmación`;
  - `código incorrecto lo vuelve a pedir`;
  - `editar y cancelar mientras está pendiente`;
  - `después de confirmado ya no se puede editar y se ve En preparación`;
  - `lo agotado no se puede agregar`;
  - `llamar al garzón y pedir la cuenta llegan al equipo`;
  - `sin conexión muestra el aviso`;
  - `con la mesa cerrada no deja pedir`.
- [ ] **Step 2: Verlas fallar, implementar y verlas pasar.** `node --test tests/e2e/qr-cliente.test.mjs`
- [ ] **Step 3: Commit** `Página del cliente para pedir desde la mesa`

### Task 7: QR imprimibles y opción del código

**Files:**
- Create: `js/vendor/qrcode.js` (qrcode-generator, MIT, con el aviso de licencia en la cabecera)
- Modify: `SMR.html`, `tests/e2e/qr-equipo.test.mjs`

**Interfaces:**
- Configuración tiene la tarjeta `#cfg-qr` "Pedidos por QR":
  - el checkbox `#qr-codigo` "Pedir código a la mesa" (`config.qrCodigo`);
  - el botón `[data-act="qrImprimir"]`, que abre una ventana con un QR por mesa (svg de `qrcode(0,'M')`), el nombre de la mesa y "Escanea para pedir";
  - sin `NUBE`, el texto "Necesita iniciar sesión".
- La URL del QR es `new URL('mesa.html', location.href)` con `?l=<local_id>&m=<mesa_id>`.

- [ ] **Step 1: e2e:**
  - `la hoja de QR tiene una por mesa con la dirección correcta`: decodifica el contenido esperado desde el atributo `data-url` de cada QR;
  - `sin código, el panel no lo muestra y el celular pide sin código`.
- [ ] **Step 2: Verlas fallar, implementar y verlas pasar.** `node --test tests/e2e/qr-equipo.test.mjs`
- [ ] **Step 3: Commit** `QR imprimibles por mesa y opción de pedir código`

### Task 8: Medición en Analítica y guía

**Files:**
- Modify: `js/solicitudes.js`, `tests/unit/solicitudes.test.mjs`, `SMR.html`, `tests/e2e/qr-equipo.test.mjs`, `README.md`
- Create: `docs/PEDIDO-QR.md`

**Interfaces:**
- `resumenQR(sols, pedidos, t0, t1) → { solicitudes, confirmadas, rechazadas, canceladas, pctQR, confirmacionMs, porMotivo:[{motivo,n}], llamados, atencionMs }`:
  - solo cuenta las de tipo `pedido`, salvo `llamados` y `atencionMs`;
  - `pctQR` son los pedidos con `origen === 'qr'` sobre todos los pedidos del período, de 0 a 100 y redondeado;
  - los promedios son de `resuelta − ts`.
- La tarjeta `#an-qr` "Pedidos por QR" va en Analítica, junto a "Devoluciones y mermas", con indicadores y una tabla de rechazos por motivo.
- `docs/PEDIDO-QR.md` explica:
  1. ejecutar `006_mesa_qr.sql`;
  2. publicar `aforia-mesa` con `index.ts`, `nucleo.js` e `inventario.js` y **sin verificar JWT**;
  3. imprimir los QR;
  4. el uso diario.

  `README.md` lo enlaza.

- [ ] **Step 1: Unitarias de `resumenQR` y e2e `Analítica muestra los pedidos por QR`.**
- [ ] **Step 2: Verlas fallar, implementar y verlas pasar.**
- [ ] **Step 3: Suite completa** `npm test`. Expected: exit 0.
- [ ] **Step 4: Commit** `Analítica de pedidos por QR y guía de instalación`
