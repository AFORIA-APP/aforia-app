# Etapa 1b · Inventario con recetas · Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each product can have a recipe. Sending an order to kitchen or bar deducts its ingredients, low stock raises alerts, products run out automatically, and Analítica shows cost and margin per dish.

**Architecture:**
- Stock is never stored. It is the sum of append-only movements (`d.movs`), so two devices deducting at the same time can never overwrite each other.
- Pure inventory logic lives in `js/inventario.js` and is unit-tested with `node --test`.
- `SMR.html` wires it into ordering, voiding, the cart, a new "Inventario" view, the carta editor and Analítica.
- In the cloud, there are two new operational tables, `insumos` and `movimientos`, with the same row format as `visitas`. Both are optional at runtime, the way `cajas` is today.

**Tech Stack:** Vanilla JS ES modules, Supabase (Postgres + RLS + realtime), Playwright, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-23-aforia-plataforma-design.md` (section "1b. Inventario con recetas")

**Depends on:** `docs/superpowers/plans/2026-12-23-etapa1a-sin-internet.md`, Task 1 (test harness over HTTP: `abrirApp`, `registrarYCrearLocal`, `npm test`) and Task 4 (`Nube.diferencias`).

## Global Constraints

- **Units:** exactly `kg`, `g`, `l`, `ml`, `unidad`. A recipe quantity is expressed in the ingredient's own unit. No unit conversion.
- **Movement types:** exactly `compra`, `venta`, `merma`, `ajuste`, `devolucion`.
  - Sign of `cant`: `compra` and `devolucion` are positive and `venta` and `merma` are negative. `ajuste` is either.
- **When stock is deducted:** when an order is **sent** to cocina or barra, not when it is paid. Voiding a visita creates `devolucion` movements for all of its `venta` movements.
- **Products without a recipe** never deduct anything and never run out.
- **Roles:** the "Inventario" view is visible to `dueno`, `admin` and `cajero`. Any member may create movements. Only `dueno`/`admin` may create, edit or delete insumos and recipes.
- **Migration:** `supabase/migraciones/004_inventario.sql` must be safe to run twice. The same tables are appended to `supabase/schema.sql` loops.
- **Language:** UI copy is in Spanish (Chile), and so are commit messages, with the session trailers.

## Review Focus

- **Recipe quantity typed with a comma (`0,25`) or left empty:** it parses to `0.25`, or the line is ignored, and never deducts `NaN`. Pinned in Task 1 (`normalizarCantidad`).
- **An ingredient that is deleted while recipes still use it:** recipes drop the line silently in calculations, the editor shows "insumo eliminado", and nothing crashes. Pinned in Task 1 and Task 3.
- **The same order synced twice, or a reload right after sending:** sales movements are not duplicated, because they are keyed by `pedidoId` + `insumoId`. Pinned in Task 1 (`movsVenta` is idempotent given existing movs).
- **Stock going negative because the physical count was wrong:** sales are still allowed, the product shows "Agotado" but the waiter can still add it after confirming, and the ingredient shows a negative stock in red. Pinned in Task 2.
- **Missing cloud tables because migration 004 was not run yet:** the app keeps working, inventory stays on that device, and a single warning appears in the console and in the Inventario view. Pinned in Task 4.

---

### Task 1: Pure inventory logic (`js/inventario.js`)

**Files:**
- Create: `js/inventario.js`.
- Test: `tests/unit/inventario.test.mjs`.

**Interfaces:**
- **Data shapes:**
  - `Insumo = {id, nombre, unidad, minimo: number, costo: number /* CLP por unidad */}`
  - `Mov = {id, ts, insumoId, tipo, cant: number, costo?: number, usuario?: string, motivo?: string, pedidoId?: string}`
  - `Producto.receta?: Array<{insumoId, cant}>`
- **Produces:**
  - `normalizarCantidad(x: string|number) → number|null`: accepts a comma or a dot as the decimal separator. Returns `null` for an empty value, `NaN` or a value ≤ 0.
  - `stockMap(d) → Map<insumoId, number>`: sum of `d.movs[].cant`, rounded to 3 decimals.
  - `movsVenta(d, pedido, usuario: string, ts: number) → Mov[]`: for each item with a recipe, one movement per recipe line, with `cant = -(linea.cant * item.q)`, `tipo:'venta'` and `pedidoId: pedido.id`.
    - It skips lines whose ingredient no longer exists.
    - It returns `[]` if `d.movs` already contains any `venta` for this `pedido.id`.
    - Each movement's `id` is `` `v_${pedido.id}_${insumoId}` ``.
  - `movsDevolucion(d, pedidoIds: string[], ts) → Mov[]`: for every `venta` with a `pedidoId` in the list, a `devolucion` with `+|cant|`, unless one already exists. Its `id` is `` `d_${pedidoId}_${insumoId}` ``.
  - `faltantes(d, producto, q: number, stock: Map) → Array<{insumo, necesita, hay}>`: lines where `stock < linea.cant * q`.
  - `costoProducto(d, producto) → number`: Σ `linea.cant * insumo.costo` over existing ingredients, rounded to whole CLP.
  - `bajoMinimo(d, stock: Map) → Insumo[]`: insumos where `stock ≤ minimo`.
  - `consumoPeriodo(d, desde: number, hasta: number) → {costoVendido: number, porInsumo: Map<insumoId, number>}`: the net of `venta` and `devolucion` movements inside the range, valued at the ingredient's current cost.

- [ ] **Step 1: Write the failing tests:**
  - `normalizarCantidad("0,25") === 0.25`, `normalizarCantidad("") === null` and `normalizarCantidad("-1") === null`.
  - `stockMap`: compra 10 + venta −2.5 + merma −0.5 equals 7.
  - `movsVenta`: an order of 2 × "Pisco sour", whose recipe is pisco 0.09 l plus limón 0.03 kg, produces exactly two movements: −0.18 and −0.06.
  - Calling `movsVenta` again after pushing those movements returns `[]`.
  - A product without a recipe produces `[]`.
  - A recipe line for a deleted ingredient is skipped.
  - `movsDevolucion` of that order produces +0.18 and +0.06. Calling it again returns `[]`.
  - `faltantes`: when only 0.1 l of pisco is left, 2 × Pisco sour reports pisco `{necesita: 0.18, hay: 0.1}`.
  - `costoProducto`: pisco at $12.000/l and limón at $2.000/kg give 0.09 × 12000 + 0.03 × 2000 = $1.140.
  - `bajoMinimo` includes an ingredient whose stock equals its minimum.
  - `consumoPeriodo` excludes movements outside the range.
- [ ] **Step 2:** Run `node --test tests/unit/inventario.test.mjs`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `js/inventario.js`.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit: `git add js/inventario.js tests/unit/inventario.test.mjs && git commit -m "Lógica de inventario con recetas (stock por movimientos)"`.

### Task 2: Deduct on send, return on void, "Agotado" in the cart

**Files:**
- Modify: `SMR.html`:
  - Import Task 1's functions.
  - `sedeBase()` gains `insumos: [], movs: []`.
  - Every place that reads `d.insumos`/`d.movs` guards with `||= []` for older states.
  - `UI.enviarPedido()`: after each `A.pedido(...)`, push `movsVenta(d, pedido, quienSoy(), now)` into `d.movs`. If an ingredient that was above its minimum is now at or below it, show `toast('⚠️ Queda poco: ' + nombres)` once per order.
  - `UI.anularVisita()`: before removing the visita, push `movsDevolucion(d, v.pedidos.map(p => p.id), Clock.now())`.
  - `renderCartParts()`: compute `stockMap(d)` once.
    - For a product where `faltantes(d, p, (CART.items[p.id]||0) + 1, stock).length`, add the CSS class `agotado` and the label `Agotado`.
    - `UI.cartAdd()` on an `agotado` product asks `confirm('Sin stock suficiente de …. ¿Agregar igual?')`.
  - CSS: `.prod.agotado{opacity:.55}` plus a small red `Agotado` tag.
- Test: `tests/e2e/inventario.test.mjs` (local mode, sede `piso21`, seeded through `page.evaluate` on `SMR.S().sedes.piso21` and then `SMR.changed()`).
  - If `changed` is not exposed on `window.SMR`, expose it.

**Interfaces:**
- Consumes: Task 1's `movsVenta`, `movsDevolucion`, `stockMap`, `faltantes` and `bajoMinimo`; `abrirApp()` from plan 1a, Task 1.

- [ ] **Step 1: Write the failing test:** `enviar un pedido descuenta la receta y anular la visita la devuelve`.
  - Seed pisco (compra 1 l) and give "Pisco sour" a recipe of 0.09 l.
  - Seat a table, add 2 × Pisco sour and send the order. Assert `stockMap` pisco = 0.82.
  - Void the visita. Assert pisco = 1.
- [ ] **Step 2: Write the failing test:** `producto sin stock aparece Agotado y se puede agregar confirmando`.
  - With pisco at 0.05 l, assert `#cart-prods .prod.agotado` contains "Pisco sour".
  - Accept the confirm dialog and assert the cart has 1 Pisco sour.
  - After sending, assert the stock is negative (−0.04).
- [ ] **Step 3:** Run `node --test tests/e2e/inventario.test.mjs`. Expected: FAIL.
- [ ] **Step 4:** Implement the `SMR.html` changes.
- [ ] **Step 5:** Run `npm test`. Expected: all PASS.
- [ ] **Step 6:** Commit: `git add SMR.html tests && git commit -m "Pedidos descuentan inventario y productos agotados en la comanda"`.

### Task 3: "Inventario" view, recipe editor, cost and margin in Analítica

**Files:**
- Modify: `SMR.html`.
  - **New view `inventario`:**
    - Nav button `📦 Inventario` with badge `#bd-inv` showing the count from `bajoMinimo()`. It goes between Caja and Analítica.
    - `TITULOS.inventario = 'Inventario · Insumos y recetas'`.
    - Add it to `TODAS_VISTAS` and to `VISTAS_ROL` for dueno, admin and cajero.
    - `RENDER.inventario = () => renderInventario()`, inside `<section class="view" id="v-inventario">`.
  - **`renderInventario()`:**
    - **Insumos table:** columns nombre, stock (red when ≤ mínimo, `-` sign kept), unidad, mínimo, costo/unidad and the value of the stock.
      - Admin can edit nombre, unidad, mínimo and costo inline (`data-chg="insProp"`) and delete an ingredient (`insDel`, with confirm). Movements are kept.
      - A "＋ Insumo" form (`insAdd`) is visible only to admin.
    - **"Registrar movimiento" card:** select insumo, tipo (compra/merma/ajuste), cantidad, costo total (compra only) and motivo. The button is `movAdd`.
      - A compra with a total cost updates `insumo.costo = round(costoTotal / cantidad)`.
      - The sign follows the Global Constraints. For `ajuste`, the entered number is the signed difference.
    - **"Conteo físico" button (`conteo`):** turns the stock column into inputs. "Guardar conteo" (`conteoGuardar`) creates one `ajuste` per changed ingredient, with `cant = contado − stock` and `motivo:'Conteo físico'`.
    - **Last 50 movements:** columns fecha, insumo, tipo, cantidad, usuario and motivo.
    - **"⬇ Movimientos CSV" (`movCSV`):** reuses `descargar()` and `csv()`. Columns: `fecha, insumo, unidad, tipo, cantidad, costo, usuario, motivo, pedido_id`.
  - **Carta editor in `renderConfig()`:**
    - New column "Receta" with a button `🧾 ${n} insumo(s)` (`recetaAbrir`, `data-id`). It opens a modal (reuse the `#boleta-ov` overlay style with a new `#receta-ov`).
    - The modal lists each line: insumo select, cantidad (parsed with `normalizarCantidad`) and ✕. It also has "＋ Línea" and shows the live `costoProducto` and `margen = pre − costo` (and %).
    - Lines pointing to a deleted ingredient show "insumo eliminado".
    - Admin only.
  - **Analítica (`renderAnalitica`):**
    - New card "Costos y márgenes" for the selected range. It shows `costoVendido` from `consumoPeriodo` and the gross margin = sales − cost.
    - A table of products with a recipe: product, price, cost, margin $ and margin %, sorted by margin % ascending.
- Test: extend `tests/e2e/inventario.test.mjs`.

**Interfaces:**
- Consumes: all of Task 1's functions.

- [ ] **Step 1: Write the failing test:** `crear insumo, registrar compra con costo y ver el costo del plato`.
  - In the Inventario view, add "Pisco" (l, mínimo 0.5) and register a compra of 2 l with a total cost of $24.000.
  - Assert costo/unidad shows `$12.000`.
  - Open the recipe for "Pisco sour" and add a line of `0,09` pisco. Assert the modal shows cost `$1.080`.
- [ ] **Step 2: Write the failing test:** `conteo físico crea ajustes`.
  - With a stock of 2 l, count 1.7. Assert a movement `{tipo:'ajuste', cant:-0.3}` exists and the stock shows 1.7.
- [ ] **Step 3: Write the failing test:** `analítica muestra margen`.
  - After selling 2 × Pisco sour at $5.900 with a cost of $1.080, assert that the Analítica margin table row for Pisco sour shows `$4.820` and `82%`.
- [ ] **Step 4: Write the failing test:** `el cajero ve inventario pero no puede crear insumos` (cloud mock, with an invited user who has the cajero role).
  - Assert the nav includes inventario and that the "＋ Insumo" form is absent.
- [ ] **Step 5:** Run `node --test tests/e2e/inventario.test.mjs`. Expected: FAIL on the new tests.
- [ ] **Step 6:** Implement.
- [ ] **Step 7:** Run `npm test`. Expected: all PASS.
- [ ] **Step 8:** Commit: `git add SMR.html tests && git commit -m "Vista Inventario, editor de recetas y márgenes en Analítica"`.

### Task 4: Cloud tables and sync

**Files:**
- Create: `supabase/migraciones/004_inventario.sql`.
  - It creates `public.insumos` and `public.movimientos` with `(local_id uuid references locales on delete cascade, id text, data jsonb not null, actualizado timestamptz default now(), actualizado_por uuid default auth.uid(), primary key(local_id,id))`.
  - It adds the `marcar_actualizado` trigger.
  - RLS: an `operar` policy `for all to authenticated using (mi_rol_local(local_id) is not null) with check (same)`.
  - Grants and the `supabase_realtime` publication are guarded with `duplicate_object`. Copy the structure of `002_cajas.sql`.
- Modify: `supabase/schema.sql`: add `'insumos','movimientos'` to the create-table, trigger, operational-policy, grant and realtime lists.
- Modify: `SMR.html`:
  - `COLECCIONES` gains `['insumos','insumos'], ['movs','movimientos']`.
  - Generalize `sinCajas` into `this.faltan = new Set()`, used for the optional tables `['cajas','insumos','movimientos']`:
    - `traer()` adds the table on error and returns `[]`;
    - `diferencias()` skips it;
    - `suscribir()` leaves it out.
  - `cargarLocal()` and `suscribir()` lists include the new tables.
  - `cargarLocal()` maps `R.insumos` → `d.insumos` and `R.movimientos` → `d.movs`.
  - When `this.faltan.has('insumos')`, `renderInventario()` shows one line: "⚠️ El inventario se guarda solo en este equipo hasta ejecutar supabase/migraciones/004_inventario.sql".
- Test: extend `tests/e2e/inventario.test.mjs` (cloud mock) and validate the SQL on a local Postgres.

**Interfaces:**
- Consumes: plan 1a, Task 4's `Nube.diferencias(d)`.

- [ ] **Step 1: Write the failing test:** `inventario se sincroniza en la nube`.
  - Mock cloud: create an ingredient and send an order with a recipe, then wait for `☁️ Sincronizado`.
  - Assert `MOCK_DB.tables.insumos.length === 1` and `tables.movimientos` contains the `v_<pedidoId>_<insumoId>` row.
  - Reload. Assert the stock is the same.
- [ ] **Step 2: Write the failing test:** `sin la migración 004 la app sigue funcionando`.
  - Make the mock return `{error:{message:'relation does not exist'}}` for `insumos`/`movimientos`.
  - Assert the visit still syncs and the Inventario view shows the ⚠️ line.
- [ ] **Step 3:** Run `node --test tests/e2e/inventario.test.mjs`. Expected: FAIL.
- [ ] **Step 4:** Write the migration, update the schema and update `SMR.html`.
- [ ] **Step 5:** Validate the SQL. In a scratch Postgres 16 (`initdb` under the scratchpad, with the existing `stub.sql` that defines `auth.uid()`, roles and the `supabase_realtime` publication), run `schema.sql` twice, then `004_inventario.sql` twice. Expected: no errors. `select polname from pg_policy where polrelid='public.movimientos'::regclass` returns `operar`.
- [ ] **Step 6:** Run `npm test`. Expected: all PASS.
- [ ] **Step 7:** Update `README.md`: add the 004 migration to the setup list and give the Inventario view one line in the features list.
- [ ] **Step 8:** Commit, push, open a PR to `main`, merge it and wait for Pages `completed success`. Then tell Alonso to run `004_inventario.sql` in the Supabase SQL Editor.
