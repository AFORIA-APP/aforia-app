# Etapa 1a · Aforia funciona sin internet · Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In cloud mode, Aforia opens without a network, keeps working, never loses an unsent change, and uploads everything as soon as the connection returns.

**Architecture:**
- **Libraries:** three.js and supabase-js are copied to `vendor/`, and a service worker (`sw.js`) caches the app shell.
- **Local backup:** a new module, `js/respaldo.js`, persists the cloud state (`d`), the sync snapshot (`snap`) and the account data per user and local in localStorage. Because `snap` is persisted, the existing diff sync in `Nube.enviar()` automatically uploads whatever was pending after a restart.
- **Tests:** all tests move into the repo and run over a local HTTP server, because ES modules and service workers do not work on `file://`.

**Tech Stack:** Vanilla JS ES modules (no build step), three.js 0.170.0, @supabase/supabase-js 2.121.0 UMD, Service Worker API, Playwright (preinstalled), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-23-aforia-plataforma-design.md` (section "1a. Funcionar sin internet")

## Global Constraints

- **Hosting:** static files on GitHub Pages under `/aforia-app/`. No build step. All paths are relative (`vendor/…`, `js/…`, `sw.js`).
- **Data safety:** never lose a sale because the connection dropped or the page reloaded. Existing locals' data must keep working, and backups are additive.
- **Secrets:** no secret goes into any file the page loads.
- **Language:** UI copy is in Spanish (Chile). Commit messages are in Spanish and end with the session's attribution trailers.
- **Behavior without a network:**
  - Mercado Pago and the real boleta do not work, and must show a clear message instead of hanging.
  - Transbank, cash payments, kitchen, bar and the cash register keep working.

## Review Focus

- **Reload while offline with pending changes:** after reconnecting, the pending changes are uploaded, not lost and not duplicated. Pinned in Task 4.
- **Two devices edit offline, then reconnect:** each device's changes reach the database. Last write wins per row, as today, and no device's whole state overwrites the other. Pinned in Task 4.
- **The backup grows past the localStorage quota (busy local, months of visits):** the app keeps running, warns once, and keeps syncing. Pinned in Task 2.
- **A new version is published while a tablet is open:** the tablet picks it up on the next load, never runs half-old, half-new files, and never caches Supabase API responses. Pinned in Task 3.
- **The user signs out, or another user signs in on the same tablet:** they never see the previous user's backed-up local. Pinned in Task 2.

---

### Task 1: Move the test harness into the repo and serve it over HTTP

**Files:**
- Create: `tests/servidor.mjs`: static file server for the repo root on a given port. It serves `.js`/`.mjs` as `application/javascript`, sends `Service-Worker-Allowed: /`, and needs no dependencies.
- Create: `tests/lib.mjs`: shared Playwright helpers.
- Create: `tests/mocks/supabase-mock.js`: copy of the scratchpad `mock-sb.js`, an in-browser fake Supabase client persisted in `localStorage.MOCK_DB`.
- Create: `tests/mocks/mercadopago-mock.js`: copy of the scratchpad `mock-mp.js`.
- Create: `tests/mocks/agente-transbank.mjs`: copy of the scratchpad `agente-tbk.js`, converted to ESM.
- Create: `tests/e2e/caja.test.mjs`, `tests/e2e/maquinas.test.mjs`, `tests/e2e/nube.test.mjs`: ports of the scratchpad `t-caja.js`, `t-maquina.js` and `t-nube.js`. Each `console.log` check becomes an `assert` on the same values. Example: caja asserts expected cash `36835`, the close toast contains `sobran $3.165`, and `v.pagos[1].vuelto === 3165`.
- Create: `tests/run.sh`: runs `node --test tests/unit/` and then `node --test tests/e2e/`. It exits non-zero on any failure.
- Create: `package.json` (private, no dependencies): `"scripts": {"test": "bash tests/run.sh"}`, `"type": "module"`.

**Interfaces:**
- Produces:
  - `iniciarServidor(puerto: number) → Promise<{url: string, cerrar(): Promise<void>}>` (servidor.mjs).
  - `abrirApp({nube?: boolean, offline?: boolean, ruta?: string}) → Promise<{page, ctx, browser, errores: string[], cerrar()}>` (lib.mjs).
    - `nube: true` injects both mocks and routes `config.js` to `window.SMR_CONFIG={supabaseUrl:'https://x.supabase.co',supabaseKey:'k'}`. Otherwise `config.js` is served empty.
    - Google Fonts requests are aborted.
    - Until Task 3 lands, CDN requests for three.js are routed to `node_modules`.
  - `registrarYCrearLocal(page, {email, negocio, local, plantilla}) → Promise<void>` (lib.mjs), the signup flow used by `nube.test.mjs`.

- [ ] **Step 1:** Write `tests/servidor.mjs` and `tests/lib.mjs`. Then port `caja.test.mjs` so it uses `abrirApp()` against `http://localhost:<port>/SMR.html`.
- [ ] **Step 2:** Run `node --test tests/e2e/caja.test.mjs`. Expected: PASS. This is behavior that already exists; the step proves the harness works.
- [ ] **Step 3:** Port `maquinas.test.mjs` and `nube.test.mjs` the same way, then run `npm test`. Expected: all PASS.
- [ ] **Step 4:** Commit: `git add tests package.json && git commit -m "Pruebas automáticas dentro del repositorio, servidas por HTTP"`.

### Task 2: Local backup module (`js/respaldo.js`)

**Files:**
- Create: `js/respaldo.js`. It is a pure module: storage is injected, there are no DOM calls.
- Test: `tests/unit/respaldo.test.mjs`. It uses a fake `Storage` (a Map-backed object with `getItem`/`setItem`/`removeItem`/`key`/`length`) whose `setItem` can be made to throw `QuotaExceededError`.

**Interfaces:**
- Produces, all taking `almacen` (a Storage) as the first parameter:
  - `guardarRespaldo(almacen, usuarioId: string, localId: string, datos: {d: object, snap: Array<[string,string]>, cfgSnap: string, rol: string, local: object, negocio: object}) → {ok: boolean, motivo?: 'cuota'}`
    - Key: `AFORIA_R_${usuarioId}_${localId}`.
    - Adds `ts: Date.now()`.
    - On a quota error, it first tries again without `d.visitas` that are closed (`v.t.limpia`) and older than 2 days, and never drops one that has a pending snap difference. If that still fails, it returns `{ok:false, motivo:'cuota'}`.
  - `leerRespaldo(almacen, usuarioId, localId) → datos | null`.
  - `guardarCuenta(almacen, usuarioId, {miembros, locales}) → void`, with key `AFORIA_C_${usuarioId}`.
  - `leerCuenta(almacen, usuarioId) → {miembros, locales} | null`.
  - `borrarDeOtros(almacen, usuarioId) → number`: removes every `AFORIA_R_*`/`AFORIA_C_*` key that does not belong to `usuarioId` and returns how many it removed.
  - `esErrorDeRed(e: unknown) → boolean`: true for `TypeError: Failed to fetch`, messages matching `/fetch|network|Load failed|ERR_INTERNET/i`, or when `navigator.onLine === false`.

- [ ] **Step 1: Write the failing tests:**
  - `guarda y lee el respaldo por usuario y local`: round-trip, and a different user or local gets `null`.
  - `con cuota llena descarta visitas cerradas antiguas y conserva las pendientes`.
  - `devuelve motivo cuota si ni así cabe`.
  - `borrarDeOtros no toca las claves del usuario actual`.
  - `esErrorDeRed reconoce Failed to fetch y no un error 403`.
- [ ] **Step 2:** Run `node --test tests/unit/respaldo.test.mjs`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `js/respaldo.js` with the signatures above.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit: `git add js/respaldo.js tests/unit/respaldo.test.mjs && git commit -m "Módulo de respaldo local por usuario y local"`.

### Task 3: Local copies of the libraries + service worker

**Files:**
- Create: `vendor/three-0.170.0/three.module.js`, `vendor/three-0.170.0/addons/controls/OrbitControls.js` and `vendor/three-0.170.0/addons/renderers/CSS2DRenderer.js`, copied from the npm package `three@0.170.0`. Add `vendor/LICENSE-three.txt` (MIT).
- Create: `vendor/supabase-js-2.121.0.js` (the UMD build `dist/umd/supabase.js`). Add `vendor/LICENSE-supabase-js.txt` (MIT).
- Create: `sw.js`.
- Modify: `SMR.html`:
  - Point the importmap at `vendor/three-0.170.0/…`.
  - Replace `cargarScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js')` with `cargarScript('vendor/supabase-js-2.121.0.js')`.
  - Register `sw.js` on `load` when `'serviceWorker' in navigator` and `location.protocol === 'https:' || location.hostname === 'localhost'`.
- Modify: `tests/lib.mjs`: remove the CDN routing from Task 1.
- Test: `tests/e2e/sin-internet.test.mjs`.

**Interfaces:**
- Produces:
  - `sw.js` exports nothing.
  - `const VERSION = 'aforia-v1'`. Every later release that changes shell files bumps it.
  - App shell list `NUCLEO`: `./SMR.html`, `./index.html`, `./config.js`, `./sw.js` excluded, all files under `vendor/` listed explicitly, and `./js/respaldo.js`. Later plans append their own `js/*.js` files to this list.
- **Caching rules:**
  - **install:** precache `NUCLEO`.
  - **activate:** delete caches whose name is not `VERSION`, then `clients.claim()`.
  - **fetch:**
    - Same-origin GET for shell paths: network-first with a 3-second timeout, then fall back to the cache, and update the cache on success.
    - `fonts.googleapis.com`/`fonts.gstatic.com`: cache-first.
    - Everything else, including any `*.supabase.co` and `api.mercadopago.com`: pass through, never cached.

- [ ] **Step 1: Write the failing test:** `abre la app sin internet después de una primera visita`.
  - Open `SMR.html` over HTTP and wait for `navigator.serviceWorker.ready`.
  - Call `ctx.setOffline(true)` and reload.
  - Assert that `#app` renders the sede picker (local mode), that there is no `pageerror`, and that `window.THREE`-dependent canvas `#c3d` exists.
- [ ] **Step 2: Write the failing test:** `no guarda en caché respuestas de Supabase`.
  - Route `https://x.supabase.co/**` to return a counter in the body, then fetch it twice through the page.
  - Assert that both requests reached the route: the counter is 2.
- [ ] **Step 3:** Run `node --test tests/e2e/sin-internet.test.mjs`. Expected: FAIL (offline reload shows the browser error page).
- [ ] **Step 4:** Copy the vendor files, write `sw.js` and update `SMR.html` as specified.
- [ ] **Step 5:** Run `npm test`. Expected: all PASS.
- [ ] **Step 6:** Commit: `git add vendor sw.js SMR.html tests && git commit -m "La app abre sin internet: librerías locales y service worker"`.

### Task 4: Cloud mode keeps working offline and uploads on reconnect

**Files:**
- Modify: `SMR.html` (the `Nube` object and `pantallaLocales`):
  - Import from `./js/respaldo.js` at the top of the existing `<script type="module">`.
  - Extract the diff computation from `Nube.enviar()` into `Nube.diferencias(d) → {up: {[tabla]: Array<{fila, c}>}, del: {[tabla]: string[]}, cfg: string|null}`, keeping the existing rules for `TABLAS_CONFIG`/non-admin and `sinCajas`. `enviar()` then uses it.
  - Add `Nube.pendientes() → number`: the count of rows in `up` plus `del`, plus 1 if `cfg`.
  - Add `Nube.respaldar()`, throttled to at most once every 2 s. It is called from `save()` in cloud mode and after every successful `enviar()`. It calls `guardarRespaldo(localStorage, this.user.id, this.local.id, {d: D(), snap: [...this.snap], cfgSnap: this.cfgSnap, rol: this.rol, local: this.local, negocio: this.negocio})`. On `motivo:'cuota'`, it shows one toast per session.
  - **`despuesLogin()`:** on success, call `guardarCuenta()` and `borrarDeOtros()`. On an error where `esErrorDeRed(e)` is true and `leerCuenta()` exists, continue with the stored `miembros`/`locales`, set `this.sinRed = true` and show `pantallaLocales()`.
  - **`cargarLocal(id)`:** if `traer` fails with `esErrorDeRed` and `leerRespaldo()` exists:
    - restore `d`, `snap` (`new Map(datos.snap)`), `cfgSnap`, `rol`, `local` and `negocio` from the backup;
    - skip the template picker;
    - set `this.desdeRespaldo = true`;
    - do not subscribe to realtime yet.
  - **`setEstado`:** add the state `'offline'` with the text `📴 Sin conexión · ${n} cambio(s) por subir`, using `n = Nube.pendientes()`, and the CSS class `err`. When `n === 0` the text is `📴 Sin conexión`.
  - **`enviar()` failure:** if `esErrorDeRed(e)`, use `setEstado('offline')` instead of `'err'`, and keep the retry with a delay of 5000 ms, as today.
  - **`window` `online` handler:** call `Nube.reconectar()`, which:
    1. runs `await this.enviar()`;
    2. if `this.desdeRespaldo`, reloads remote data. It calls `cargarLocal(this.local.id)`, keeping the current `zonaActual` and the open drawer, and then runs `rebuildAct()` and a full render;
    3. calls `suscribir(this.local.id)`;
    4. runs `setEstado('ok')` and `toast('Conexión recuperada · todo sincronizado')`.
  - **`window` `offline` handler:** run `setEstado('offline')`.
  - **Mercado Pago and real boleta without a network:** in `Maquina.mp()` and in any provider call, when `!navigator.onLine`, throw `new Error('Sin conexión: cobra con Transbank, efectivo o anótalo a mano.')` before calling `functions.invoke`.
- Modify: `sw.js`: no change unless new files are added.
- Test: `tests/e2e/nube-sin-internet.test.mjs`.

**Interfaces:**
- Consumes: Task 2's functions; Task 1's `abrirApp({nube:true})` and `registrarYCrearLocal()`.
- Produces: `Nube.diferencias(d)`, `Nube.pendientes()`, `Nube.respaldar()`, `Nube.reconectar()`. The inventory plan uses `Nube.diferencias` for its new tables.
- **Mock hooks:** offline must be simulated inside the fake Supabase client. Add `window.__mockOffline = true` to `tests/mocks/supabase-mock.js`: while it is true, every `from().select/upsert/delete`, `rpc` and `functions.invoke` rejects with `new TypeError('Failed to fetch')`. Tests also call `ctx.setOffline(true)` so that `navigator.onLine` and the `online`/`offline` events are real.

- [ ] **Step 1: Write the failing test:** `vende sin internet, recarga y sube todo al volver`.
  - Sign up and create a local (mirador).
  - Go offline (both hooks). Seat a table, send an order and charge in Efectivo.
  - Assert the pill text matches `/Sin conexión · \d+ cambio/`.
  - Reload the page while still offline. Assert the same visit is visible and active or paid in `SMR.S()`.
  - Go online and fire `online`. Wait for `☁️ Sincronizado`.
  - Assert `MOCK_DB.tables.visitas` contains that visit exactly once and `tables.pedidos` contains its order exactly once.
- [ ] **Step 2: Write the failing test:** `dos equipos sin internet no se pisan`.
  - Two browser contexts share the same `MOCK_DB` via `addInitScript` that copies a shared JSON from the test process before load, and the test merges it back via `page.evaluate` after each step.
  - Both go offline and each seats a different table, then both come back online.
  - Assert `tables.visitas` has both visits.
- [ ] **Step 3: Write the failing test:** `Mercado Pago sin internet muestra el aviso sin quedarse esperando`.
  - With provider `mercadopago` and offline, click `Cobrar en la máquina`.
  - Assert within 1 s that `#maq-ov` contains `Sin conexión`.
- [ ] **Step 4: Write the failing test:** `otro usuario en el mismo equipo no ve el respaldo anterior`.
  - User A creates a local and goes offline with a pending change, then signs out.
  - User B signs in. Assert that no `AFORIA_R_` key for user A remains and that B's local list does not include A's local.
- [ ] **Step 5:** Run `node --test tests/e2e/nube-sin-internet.test.mjs`. Expected: FAIL.
- [ ] **Step 6:** Implement the `SMR.html` changes listed above.
- [ ] **Step 7:** Run `npm test`. Expected: all PASS, including the earlier `nube.test.mjs`.
- [ ] **Step 8:** Commit: `git add SMR.html tests js && git commit -m "Modo nube sin internet: respaldo local, cola de cambios y reconexión"`.

### Task 5: Publish and verify

- [ ] **Step 1:** Update `README.md` with one paragraph under the usage section: "Sin internet: Aforia sigue funcionando y sube los cambios al volver la conexión. Mercado Pago y la boleta real necesitan internet."
- [ ] **Step 2:** Run `npm test`. Expected: all PASS.
- [ ] **Step 3:** Commit, push the branch, open a PR to `main` and merge it.
- [ ] **Step 4:** Wait for the Pages workflow on the merge commit. Expected: `completed success`.
