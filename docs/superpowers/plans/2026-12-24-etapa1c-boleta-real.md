# Etapa 1c · Boleta y factura electrónica real con conectores · Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The local can connect its own electronic-invoice provider with one key, and each payment issues a real boleta (39) or factura (33). It can void with a nota de crédito (61), and a failed issue never blocks the sale.

**Architecture:**
- The pure, provider-neutral document builder lives in `js/dte.js`, shared by the app and the unit tests.
- A new secure Edge Function, `aforia-boletas`, keeps each local's key and issuer data server-side in `integraciones`. It has one adapter per provider; the first is OpenFactura (`openfactura.ts`). Its logic lives in `nucleo.ts`, with injected `fetch` and storage, so it is tested without Supabase.
- `SMR.html` gets the three-mode settings card, issuing at payment, a pending queue with automatic retries, and voiding.

**Tech Stack:** Vanilla JS ES modules, Supabase Edge Functions (Deno + TypeScript), OpenFactura REST API v2, Playwright, `node --test`, `deno test`.

**Spec:** `docs/superpowers/specs/2026-12-23-aforia-plataforma-design.md` (section "1c. Boleta y factura electrónica real (con conectores)")

**Depends on:** plan 1a (offline mode, `Nube`, test harness) and plan 1b, both merged.

## Global Constraints

- **Comfort first:** connecting is one key pasted once. The issuer data comes from the provider, and the user never chooses an environment. Every error the user sees is a plain Spanish sentence, never a provider code alone.
- **A failed or offline issue never blocks a payment.** The payment is saved, and the document stays `pendiente` and is retried.
- **No duplicate documents, ever:** `Idempotency-Key` = `` `${visitaId}-${tipo}` `` (stable across retries and devices).
- **Keys never reach the browser or the local's data.** They are stored only in `integraciones.secreto` (as JSON `{clave, ambiente, emisor}`) and read only by the function's service client.
- **OpenFactura:**
  - Hosts: production `https://api.haulmer.com`, test `https://dev-api.haulmer.com`. Override with `OPENFACTURA_URL_PROD` / `OPENFACTURA_URL_DEV` for tests.
  - Headers: `apikey`, `Idempotency-Key`, `Content-Type: application/json`.
  - Endpoints: `POST /v2/dte/document`, `GET /v2/dte/organization`, `GET /v2/dte/taxpayer/{rut}`, `GET /v2/dte/document/{token}/{json|pdf}`.
  - Public test keys from its docs: Haulmer `928e15a2d14d4a6292345f04960f4bd3` (RUT 76795561-8) and Hosty `41eb78998d444dbaa4922c410ef14057` (RUT 76430498-5).
- **Amounts:** prices include IVA. `neto = round(total / 1.19)`, `iva = total − neto`. The tip (`propina`) is never in a document.
- **Roles:**
  - Issue and retry 39/33: `dueno, admin, cajero, mesero, anfitrion`.
  - Connect, disconnect and nota de crédito: `dueno, admin` only.
- **Copy:** all UI text and commit messages are in Spanish (Chile), with the session trailers.

## Review Focus

- **The response is lost after OpenFactura issued the document** (network cut mid-request): the retry gets `OF-06` and recovers the same folio by token. The local never gets two boletas. Pinned in Task 2.
- **Two tablets retry the same pending boleta:** same `Idempotency-Key`, one document. Pinned in Task 2 (same key gives `OF-06`) and Task 5 (key derived from the visit).
- **RUT typed as `76.430.498-5`, `76430498-5`, `764304985` or with a lowercase `k`:** normalized. An invalid check digit is rejected before calling the provider. Pinned in Task 1.
- **Key pasted with spaces or a line break, or a wrong key:** trimmed. A wrong key shows "La clave no es válida" and nothing is saved. Pinned in Task 2 and Task 3.
- **Total of $0** (everything comped): no document is issued, and nothing stays pending. Pinned in Task 1 and Task 4.

---

### Task 1: Provider-neutral document builder (`js/dte.js`)

**Files:**
- Create: `js/dte.js`, `tests/unit/dte.test.mjs`.
- Modify: `sw.js` (add `./js/dte.js` to `NUCLEO`).

**Interfaces:**
- Produces:
  - `normalizarRut(x: string) → string|null`: returns `"76430498-5"` form (no dots, uppercase K). Returns `null` if the format is wrong or the check digit (módulo 11) fails.
  - `armarDocumento(v, {tipo = 39, receptor = null, referencia = null, ahora}) → Doc|null`. It returns `null` when the total is ≤ 0.
    - `Doc = {tipo, fecha: 'AAAA-MM-DD', items: [{nom, q, pre, monto}], neto, iva, total, receptor?: {rut, razon, giro, dir, comuna}, referencia?: {tipo, folio, fecha, razon}}`.
    - Items are grouped by `nom+pre` across all pedidos, as `emitirBoleta` does today. `total` is `v.total ?? sum(items)`, without propina.
    - `tipo 61` copies the referenced document's items and totals and requires `referencia`.

- [ ] **Step 1: Write the failing tests:**
  - `normalizarRut`: `'76.430.498-5' → '76430498-5'`, `'764304985' → '76430498-5'`, `'11.111.111-k'`-style lowercase k is accepted when valid, `'76430498-4' → null`, `'' → null`.
  - `armarDocumento` with 2 × Pisco sour $5.900 and 1 × Ceviche $12.000 and propina $2.380: `{neto: 20000, iva: 3800, total: 23800}`, 2 items, the propina is absent.
  - Tipo 33 requires `receptor` (throws `Error('Falta el receptor')` without one) and keeps it.
  - Tipo 61 without `referencia` throws.
  - A visit whose items total $0 returns `null`.
  - `fecha` comes from `ahora` in local time.
- [ ] **Step 2:** Run `node --test tests/unit/dte.test.mjs`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `js/dte.js` and add it to `sw.js` `NUCLEO`.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit: `Documento tributario neutral y validación de RUT`.

### Task 2: Edge Function `aforia-boletas` with the OpenFactura adapter

**Files:**
- Create:
  - `supabase/functions/aforia-boletas/index.ts`: HTTP, CORS, Supabase clients and role lookup, copying `aforia-pagos`.
  - `supabase/functions/aforia-boletas/nucleo.ts`: `manejar()`.
  - `supabase/functions/aforia-boletas/openfactura.ts`: the adapter.
  - `supabase/functions/aforia-boletas/nucleo.test.ts`.
  - `supabase/functions/aforia-boletas/vivo.test.ts`: live test, opt-in.
  - `supabase/migraciones/005_boletas.sql`.
- Modify:
  - `supabase/schema.sql`: widen the `integraciones.proveedor` check to `('mercadopago','openfactura')`.
  - `package.json`: devDependency `deno`; script `"test:openfactura": "deno test --allow-net --allow-env supabase/functions/aforia-boletas/vivo.test.ts"`.
  - `tests/run.sh`: also runs `npx deno test supabase/functions/aforia-boletas/nucleo.test.ts`.

**Interfaces:**
- **Adapter interface** (`openfactura.ts`, each method takes `f: typeof fetch` first):
  - `validar(f, clave) → {ambiente: 'produccion'|'pruebas', emisor: Emisor}`. It tries production `/organization`; on 401 it tries test; if both return 401 it throws `ErrorProveedor('La clave no es válida', false)`.
    - `Emisor = {rut, razon, giro, acteco, dir, comuna, sucursal}`, mapped from `rut`, `razonSocial`, `actividades[actividadPrincipal].giro`, `codigoActividadEconomica` (number), `direccion`, `comuna` and `cdgSIISucur`.
  - `emitir(f, sec, doc, llave) → {folio, token, prueba: boolean}`.
  - `pdf(f, sec, token) → string` (base64).
  - `contribuyente(f, sec, rut) → {rut, razon, giro, dir, comuna}`.
  - `class ErrorProveedor extends Error { reintentar: boolean }`.
- **DTE mapping (`aDTE(doc, emisor)`):**
  - **Boleta 39:** `IdDoc {TipoDTE:39, Folio:0, FchEmis, IndServicio:'3'}`; `Emisor {RUTEmisor, RznSocEmisor, GiroEmisor, CdgSIISucur, DirOrigen, CmnaOrigen}`; `Receptor {RUTRecep:'66666666-6'}`; `Totales {MntNeto, IVA, MntTotal, TotalPeriodo, VlrPagar}`; `Detalle` with gross `PrcItem`/`MontoItem`.
  - **Factura 33 and nota 61:** `Emisor {RUTEmisor, RznSoc, GiroEmis, Acteco, DirOrigen, CmnaOrigen, CdgSIISucur}`; `IdDoc` adds `TpoTranVenta:1, FmaPago:1, MntBruto:1` (gross detail amounts); `Receptor {RUTRecep, RznSocRecep, GiroRecep, DirRecep, CmnaRecep}`; `Totales {MntNeto, TasaIVA:'19', IVA, MntTotal}`.
    - A 61 for a boleta uses receptor `66666666-6` / `"Cliente"` / `"Particular"` / emisor address.
    - `Referencia [{NroLinRef:1, TpoDocRef:String(ref.tipo), FolioRef:String(ref.folio), FchRef, CodRef:'1', RazonRef:'Anula documento'}]`.
  - The `MntBruto:1` mapping is confirmed by the live test. If OpenFactura rejects it, rule in the ledger and send net `PrcItem` with the rounding difference on the last line.
  - `doc.correo` adds `sendEmail: {to}`. `response: ['FOLIO']`.
- **Error translation in `emitir`:**
  - `OF-06`: `GET /document/{details.token}/json` and return its folio as success.
  - `OF-10`: `ErrorProveedor('Los montos no cuadran: ' + details, false)`.
  - 401: `'La clave no es válida', false`.
  - 429, ≥ 500 or a network error: `'OpenFactura está ocupado o no responde; se reintentará', true`.
- **`manejar(accion, p, ctx) → {status, body}`**, where `ctx = {rol, fetch, leer(): Promise<Sec|null>, guardar(sec), borrar()}` and `Sec = {proveedor, clave, ambiente, emisor}`:
  - `conectar {proveedor:'openfactura', clave}` (admin): trims the key, runs `validar`, saves it and returns `{ambiente, emisor}`.
  - `desconectar` (admin).
  - `emitir {doc, llave}`: 61 is admin-only; 39 and 33 need a cobro role. It returns `{folio, token, prueba}`, or `{error, reintentar}` with status 502/400.
  - `pdf {token}`, `contribuyente {rut}` (cobro roles).
  - With no connection, it returns 409 `'Conecta tu proveedor de boletas en Configuración'`. The key is never in any response body.
- **Migration `005_boletas.sql`:** `alter table integraciones drop constraint if exists integraciones_proveedor_check; add constraint … check (proveedor in ('mercadopago','openfactura'))`. Safe to run twice.

- [ ] **Step 1: Write the failing tests** (`nucleo.test.ts`, with a fake `fetch` that records requests and replies per URL):
  - `conectar con clave de pruebas`: the production 401 then the test 200 give `ambiente:'pruebas'` and the emisor mapped from the documented `/organization` example. The saved key is trimmed (`'  abc \n'` → `'abc'`), and the response has no `clave`.
  - `clave inválida`: both return 401, so status 400, `'La clave no es válida'` and `guardar` is not called.
  - `emitir boleta`: one POST to `{dev}/v2/dte/document` with headers `apikey` and `Idempotency-Key = llave`, and a body matching the 39 mapping with `MntNeto 20000, IVA 3800, MntTotal 23800` and no propina. The reply `{TOKEN, FOLIO: 752954}` returns `{folio: 752954, token, prueba: true}`.
  - `respuesta perdida`: the reply `400 {error:{code:'OF-06', details:[{field:'token', issue:'tok1'}]}}` and then `GET …/tok1/json → {FOLIO: 77}` return `{folio: 77}`.
  - `OF-10`: `reintentar:false` with a message that starts `Los montos no cuadran`. A 503 gives `reintentar:true`.
  - `roles`: a mesero can issue 39, but 61 and `conectar` return 403.
  - `factura`: the body has `Receptor.RUTRecep`, `IdDoc.MntBruto = 1` and `Emisor.Acteco`.
- [ ] **Step 2:** Run `npx deno test supabase/functions/aforia-boletas/nucleo.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `openfactura.ts`, `nucleo.ts` and `index.ts`, the migration and the schema change. Add the deno devDependency and the `run.sh` line.
- [ ] **Step 4:** Run the same command, then `npx deno check supabase/functions/aforia-boletas/index.ts`. Expected: PASS and no type errors.
- [ ] **Step 5: Live test** (`vivo.test.ts`, skipped unless `LIVE=1`), with the public Haulmer test key against `dev-api.haulmer.com`:
  - `conectar` → `ambiente:'pruebas'`;
  - issue 39 → a folio;
  - issue 33 to Hosty `76430498-5` (looked up with `contribuyente`) → a folio;
  - issue 61 referencing the 39 → a folio;
  - repeat the 39 with the same `llave` → the same folio.

  Run `LIVE=1 npm run test:openfactura`. Expected: PASS.
- [ ] **Step 6: Validate the SQL** on a scratch Postgres 16 with `stub.sql`: `schema.sql` twice, then `005_boletas.sql` twice. Expected: no errors; inserting `proveedor='openfactura'` succeeds and `'otro'` fails.
- [ ] **Step 7:** Commit: `Función segura aforia-boletas con conector OpenFactura`.

### Task 3: Settings: three modes and one-key connection

**Files:**
- Modify: `SMR.html` (`renderConfig` "Boleta electrónica" card, `cfgBoleta`, `UI.bol*`).
- Create: `tests/mocks/boletas-mock.js`. It wraps `createClient` like `mercadopago-mock.js`, and `functions.invoke('aforia-boletas', …)` simulates `manejar`, with state in `window.__bol` (`calls`, `fallar`, `emitidos`).
- Modify: `tests/lib.mjs` (inject the mock when `nube`).
- Test: `tests/e2e/boletas.test.mjs`.

**Interfaces:**
- Consumes: Task 2's actions and the shapes they return.
- Produces: `cfgBoleta(d) → {modo: 'prueba'|'externo'|'proveedor', prov: 'openfactura', conectado: boolean, ambiente, emisor, pedido?: string, folio, rut, razon, giro, dir, comuna}`.
  - Old states without `modo` read as `'prueba'`.
  - The issuer fields of the test mode stay editable in mode `prueba`.

- [ ] **Step 1: Write the failing tests:**
  - `conectar OpenFactura con una sola clave`:
    1. Choose "Conectar mi proveedor", then OpenFactura, and paste `' 928e15a2… '`.
    2. Press `bolConectar`.
    3. The card shows `Conectado a OpenFactura`, the razón social and RUT from the mock, and `Pruebas`.
    4. `config.boleta` has `emisor.rut` and `conectado:true`, and `JSON.stringify(SMR.S())` does not contain the key.
  - `clave mala`: the mock returns 400 `La clave no es válida`. The toast shows it and `conectado` stays false.
  - `proveedor aún no conectado`: choosing Bsale shows `Todavía no conectamos Bsale` and a button that switches to "Emito en otro sistema". `config.boleta.pedido === 'bsale'`.
  - `sin modo nube`: in local mode, option 3 is disabled with the text `Necesita iniciar sesión`.
- [ ] **Step 2:** Run `node --test tests/e2e/boletas.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** Implement the card. Use three option cards with radio buttons (`data-chg="bolModo"`); the provider select is `bolProv`, the key input `#bol-clave` (type password), and the buttons `bolConectar` and `bolDesconectar` (with confirm). Show a `Desconectar` link once connected.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `Configuración de boleta: tres modos y conexión con una sola clave`.

### Task 4: Issuing at payment: boleta, factura, external folio

**Files:**
- Modify: `SMR.html` (`renderPago`, `UI.cobrar`, `emitirBoleta`, `verBoleta`, `textoBoleta`, `UI.bolEnviar`, the Boletas CSV exporter).
- Test: `tests/e2e/boletas.test.mjs`.

**Interfaces:**
- Consumes:
  - Task 1's `armarDocumento` and `normalizarRut`.
  - Task 2's `emitir`, `pdf` and `contribuyente`.
  - Task 3's `cfgBoleta`.
- Produces:
  - `v.boleta = {modo, tipo: 39|33, folio: number|null, ts, items, neto, iva, total, propina, metodo, estado: 'emitida'|'pendiente', token?, prueba?, receptor?, correo?, error?, intentos?}`.
  - `Boletas.emitir(v) → Promise<void>`. It updates `v.boleta` in place, calls `changed()`, and never throws.

- [ ] **Step 1: Write the failing tests:**
  - `cobrar emite la boleta real`: in proveedor mode, pay $23.800 with the correo `ana@test.cl`.
    - `__bol.calls` has `emitir` with `doc.tipo 39`, `doc.total 23800`, `doc.correo 'ana@test.cl'` and `llave = v.id + '-39'`.
    - `v.boleta` is `{estado:'emitida', folio:752954}`, and the overlay shows `N° 752954` and `PRUEBA`.
  - `factura con RUT autocompletado`:
    1. Turn on `#pg-factura` and type `76.430.498-5`, then press `bolBuscarRut`.
    2. The razón social `HOSTY SPA` appears.
    3. Pay. `doc.tipo 33` and `doc.receptor.rut '76430498-5'`.
    - An invalid RUT `76430498-4` shows `RUT no válido` and makes no call.
  - `emito en otro sistema`: in mode `externo`, type `#pg-folio` 1234 and pay. Then `v.boleta = {modo:'externo', folio:1234}`, with no function call.
  - `total cero no emite`: comp every item to $0 and pay. `v.boleta` is absent and there is no call.
  - The existing `caja` and `maquinas` tests still pass in mode `prueba`.
- [ ] **Step 2:** Run them. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement:
  - In proveedor mode, `cobrar` saves the payment first, then sets `v.boleta.estado='pendiente'` and calls `Boletas.emitir(v)`.
  - The overlay shows `Emitiendo boleta…` until it resolves. The "Descargar PDF" button calls `pdf` and downloads the file.
  - WhatsApp sends text with the type, folio and total.
- [ ] **Step 4:** Run `npm test`. Expected: all PASS.
- [ ] **Step 5:** Commit: `Al cobrar se emite la boleta o factura real, o se anota el folio de otro sistema`.

### Task 5: Pending documents never get lost

**Files:**
- Modify: `SMR.html` (`Boletas`, `renderCaja`, `UI.cajaCerrar`, `Nube.reconectar`, the timer at the end of the script).
- Test: `tests/e2e/boletas.test.mjs`.

**Interfaces:**
- Consumes: Task 4's `Boletas.emitir` and `v.boleta.estado`.
- Produces:
  - `Boletas.pendientes(d) → Visita[]`.
  - `Boletas.reintentar(todas = true) → Promise<number>` (the count issued). It skips visits already in flight (`Boletas.enCurso: Set<visitaId>`).

- [ ] **Step 1: Write the failing tests:**
  - `si el proveedor falla queda pendiente y se reintenta`:
    1. Set `__bol.fallar = {status: 503, reintentar: true}` and pay.
    2. `v.boleta.estado === 'pendiente'`, and the toast says `La boleta quedó pendiente` and `se reintentará`.
    3. The Caja view lists it with its reason. Press `bolReintentar`, with failure off: `emitida`.
  - `cerrar caja con pendientes avisa`: `cajaCerrar` shows a confirm with `Quedan 1 boleta(s) pendiente(s)`; dismissing it keeps the caja open.
  - `sin internet queda pendiente y se emite al volver`, using plan 1a's `sinRed`/`conRed` helpers:
    1. Pay offline: `pendiente`, with no call.
    2. Reconnect: `emitida` with the same `llave`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement the triggers that call `Boletas.reintentar()`:
  - after a successful `Nube.reconectar()`;
  - every 180 s when `pendientes().length`;
  - when the local opens.

  A `reintentar:false` error stays pending with its reason and is not retried automatically. It is shown with "Revisar" in Caja.
- [ ] **Step 4:** Run `npm test`. Expected: all PASS.
- [ ] **Step 5:** Commit: `Boletas pendientes: reintento automático, lista en Caja y aviso al cerrar`.

### Task 6: Nota de crédito, docs and publish

**Files:**
- Modify: `SMR.html` (the visit drawer for paid visits, `UI.anularVisita`).
- Create: `docs/BOLETA-ELECTRONICA.md`, a guide for the local: "Conecta tu boleta en 1 minuto", plus what to do if a provider is missing.
- Modify: `README.md`.
- Test: `tests/e2e/boletas.test.mjs`.

**Interfaces:**
- Consumes: Tasks 1, 2 and 4.
- Produces: `v.nota = {tipo: 61, folio, token, ts, estado}`.

- [ ] **Step 1: Write the failing tests:**
  - `anular boleta emite nota de crédito`: an admin presses `bolAnular` and confirms. `emitir` is called with `doc.tipo 61`, `doc.referencia {tipo:39, folio:752954}` and `llave = v.id + '-61'`. `v.nota.folio` is set and the drawer shows `Anulada con nota de crédito N°`.
  - `el mesero no puede anular`: the button is absent for the mesero role.
  - `no se puede anular la visita con boleta emitida`: `anularVisita` shows `Primero anula la boleta` and keeps the visit.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. Write the guide, and add the README lines: migration 005, deploying `aforia-boletas`, and the three modes.
- [ ] **Step 4:** Run `npm test` and `LIVE=1 npm run test:openfactura`. Expected: all PASS.
- [ ] **Step 5:** Commit, push, open a PR to `main`, merge it and wait for Pages `completed success`.

### Task 7: Returned dishes and waste (added 2026-12-24 at the user's request)

The user asked what happens to the ingredients when a dish is returned. Before this task, the only option was "Anular visita", which returns all of the stock; there was no per-dish return.

**Files:**
- Modify: `js/inventario.js` (new `movsDevolucionItem`, `resumenMermas`; `movsDevolucion` subtracts returns already recorded).
- Modify: `SMR.html` (a ↩ button per item in the comanda before payment, the `#dev-ov` modal, `A.devolver`, and the Analítica card "Devoluciones y mermas").
- Test: `tests/unit/inventario.test.mjs`, `tests/e2e/devoluciones.test.mjs`.

**Interfaces:**
- `movsDevolucionItem(d, item, {pedidoId, devId, destino: 'merma'|'stock', motivo, ts, usuario}) → Mov[]`.
  - Per recipe line, a `devolucion` movement (+cant) with id `di_${pedidoId}_${devId}_${insumo}`.
  - For `merma`, a second `merma` movement (−cant) with id `dm_…` and `motivo: 'Plato devuelto: ' + motivo`. The stock stays deducted, but the cost moves from "sold" to "waste".
- `resumenMermas(d, desde, hasta) → {costo, porMotivo: [{motivo, costo, n}]}`, which includes manual mermas.
- `p.devs = [{id, pid, nom, pre, q, motivo, destino, ts, usuario}]`. The returned quantity leaves `p.items`, so it is not charged or included in the boleta.

- [ ] **Step 1: Write the failing tests:**
  - **Unit:** merma pair nets zero stock; stock destination returns the recipe × q; `movsDevolucion` after a partial return returns only the remainder; `resumenMermas` groups by reason.
  - **e2e:**
    - a returned dish marked "se botó" is not charged and leaves a merma with its reason;
    - "no se alcanzó a preparar" restores the stock;
    - "preparar uno nuevo" sends a replacement to the kitchen and the total stays the same;
    - the Analítica card lists the reason.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test`. Expected: all PASS.
- [ ] **Step 5:** Commit: `Platos devueltos: merma o vuelta al inventario, con motivo y análisis`.
