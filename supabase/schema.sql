-- =====================================================================
-- SMR · Etapa 1 · Base en la nube (Supabase)
-- Multi-negocio, locales, usuarios con roles y datos operativos
-- sincronizados en tiempo real.
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Se puede ejecutar más de una vez sin romper nada.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Negocios, miembros, invitaciones y locales
-- ---------------------------------------------------------------------
create table if not exists public.negocios (
  id      uuid primary key default gen_random_uuid(),
  nombre  text not null,
  marca   jsonb not null default '{}'::jsonb,   -- color, logo, etc. (marca blanca)
  creado  timestamptz not null default now()
);

create table if not exists public.miembros (
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  rol        text not null check (rol in ('dueno','admin','cajero','anfitrion','mesero','cocina')),
  nombre     text,
  email      text,
  creado     timestamptz not null default now(),
  primary key (negocio_id, user_id)
);

create table if not exists public.invitaciones (
  id         uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  email      text not null,
  rol        text not null check (rol in ('admin','cajero','anfitrion','mesero','cocina')),
  nombre     text,
  creado     timestamptz not null default now(),
  unique (negocio_id, email)
);

create table if not exists public.locales (
  id         uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  nombre     text not null,
  config     jsonb not null default '{}'::jsonb,  -- horarios, umbrales de alerta
  creado     timestamptz not null default now()
);
create index if not exists locales_negocio_idx on public.locales(negocio_id);

-- ---------------------------------------------------------------------
-- Datos del local. Cada fila guarda el registro completo en "data" (jsonb),
-- igual que lo usa la aplicación. "actualizado" sirve para auditoría.
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['zonas','mesas','productos','personal','reservas','espera','visitas','pedidos','cajas','insumos','movimientos'] loop
    execute format($f$
      create table if not exists public.%1$I (
        local_id        uuid not null references public.locales(id) on delete cascade,
        id              text not null,
        data            jsonb not null,
        actualizado     timestamptz not null default now(),
        actualizado_por uuid default auth.uid(),
        primary key (local_id, id)
      )$f$, t);
  end loop;
end $$;

alter table public.pedidos add column if not exists visita_id text;
create index if not exists pedidos_visita_idx on public.pedidos(local_id, visita_id);

-- "actualizado" y "actualizado_por" siempre los pone el servidor
create or replace function public.marcar_actualizado() returns trigger
language plpgsql as $$
begin
  new.actualizado := now();
  new.actualizado_por := auth.uid();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['zonas','mesas','productos','personal','reservas','espera','visitas','pedidos','cajas','insumos','movimientos'] loop
    execute format('drop trigger if exists marcar_actualizado on public.%I', t);
    execute format('create trigger marcar_actualizado before insert or update on public.%I
                    for each row execute function public.marcar_actualizado()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Funciones de permisos
-- ---------------------------------------------------------------------
create or replace function public.mi_rol(p_negocio uuid) returns text
language sql stable security definer set search_path = public as $$
  select rol from miembros where negocio_id = p_negocio and user_id = auth.uid()
$$;

create or replace function public.mi_rol_local(p_local uuid) returns text
language sql stable security definer set search_path = public as $$
  select m.rol from locales l
  join miembros m on m.negocio_id = l.negocio_id and m.user_id = auth.uid()
  where l.id = p_local
$$;

-- Crea un negocio con su primer local; quien lo crea queda como dueño
create or replace function public.crear_negocio(p_nombre text, p_local text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare n uuid;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
  if coalesce(trim(p_nombre), '') = '' then raise exception 'El nombre es obligatorio'; end if;
  insert into negocios(nombre) values (trim(p_nombre)) returning id into n;
  insert into miembros(negocio_id, user_id, rol, email)
    values (n, auth.uid(), 'dueno', auth.jwt() ->> 'email');
  insert into locales(negocio_id, nombre) values (n, coalesce(nullif(trim(p_local), ''), trim(p_nombre)));
  return n;
end $$;

-- Convierte las invitaciones pendientes del correo del usuario en membresías
create or replace function public.aceptar_invitaciones() returns integer
language plpgsql security definer set search_path = public as $$
declare mail text := lower(auth.jwt() ->> 'email'); n integer;
begin
  if auth.uid() is null or mail is null then return 0; end if;
  insert into miembros(negocio_id, user_id, rol, nombre, email)
    select negocio_id, auth.uid(), rol, nombre, mail from invitaciones where lower(email) = mail
    on conflict (negocio_id, user_id) do nothing;
  get diagnostics n = row_count;
  delete from invitaciones where lower(email) = mail;
  return n;
end $$;

revoke all on function public.crear_negocio(text, text) from public, anon;
revoke all on function public.aceptar_invitaciones() from public, anon;
grant execute on function public.crear_negocio(text, text) to authenticated;
grant execute on function public.aceptar_invitaciones() to authenticated;
grant execute on function public.mi_rol(uuid) to authenticated;
grant execute on function public.mi_rol_local(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Seguridad por filas (RLS): cada negocio solo ve sus datos
-- ---------------------------------------------------------------------
alter table public.negocios     enable row level security;
alter table public.miembros     enable row level security;
alter table public.invitaciones enable row level security;
alter table public.locales      enable row level security;

drop policy if exists negocios_ver on public.negocios;
create policy negocios_ver on public.negocios for select to authenticated using (mi_rol(id) is not null);
drop policy if exists negocios_editar on public.negocios;
create policy negocios_editar on public.negocios for update to authenticated
  using (mi_rol(id) in ('dueno','admin')) with check (mi_rol(id) in ('dueno','admin'));

drop policy if exists miembros_ver on public.miembros;
create policy miembros_ver on public.miembros for select to authenticated using (mi_rol(negocio_id) is not null);
drop policy if exists miembros_editar on public.miembros;
create policy miembros_editar on public.miembros for update to authenticated
  using (mi_rol(negocio_id) in ('dueno','admin') and rol <> 'dueno')
  with check (mi_rol(negocio_id) in ('dueno','admin') and rol <> 'dueno');
drop policy if exists miembros_quitar on public.miembros;
create policy miembros_quitar on public.miembros for delete to authenticated
  using (mi_rol(negocio_id) in ('dueno','admin') and rol <> 'dueno');

drop policy if exists invitaciones_admin on public.invitaciones;
create policy invitaciones_admin on public.invitaciones for all to authenticated
  using (mi_rol(negocio_id) in ('dueno','admin')) with check (mi_rol(negocio_id) in ('dueno','admin'));

drop policy if exists locales_ver on public.locales;
create policy locales_ver on public.locales for select to authenticated using (mi_rol(negocio_id) is not null);
drop policy if exists locales_admin_insert on public.locales;
create policy locales_admin_insert on public.locales for insert to authenticated with check (mi_rol(negocio_id) in ('dueno','admin'));
drop policy if exists locales_admin_update on public.locales;
create policy locales_admin_update on public.locales for update to authenticated
  using (mi_rol(negocio_id) in ('dueno','admin')) with check (mi_rol(negocio_id) in ('dueno','admin'));
drop policy if exists locales_admin_delete on public.locales;
create policy locales_admin_delete on public.locales for delete to authenticated using (mi_rol(negocio_id) = 'dueno');

-- Plano, carta y personal: todos los miembros leen; dueño y administrador editan
do $$
declare t text;
begin
  foreach t in array array['zonas','mesas','productos','personal'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists ver on public.%I', t);
    execute format('create policy ver on public.%I for select to authenticated using (mi_rol_local(local_id) is not null)', t);
    execute format('drop policy if exists editar on public.%I', t);
    execute format($p$create policy editar on public.%I for all to authenticated
                     using (mi_rol_local(local_id) in ('dueno','admin'))
                     with check (mi_rol_local(local_id) in ('dueno','admin'))$p$, t);
  end loop;
end $$;

-- Operación diaria (reservas, fila, visitas, pedidos, cajas): cualquier miembro del negocio
do $$
declare t text;
begin
  foreach t in array array['reservas','espera','visitas','pedidos','cajas','insumos','movimientos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists ver on public.%I', t);
    execute format('drop policy if exists editar on public.%I', t);
    execute format('drop policy if exists operar on public.%I', t);
    execute format('create policy operar on public.%I for all to authenticated
                    using (mi_rol_local(local_id) is not null) with check (mi_rol_local(local_id) is not null)', t);
  end loop;
end $$;

grant select, insert, update, delete on
  public.negocios, public.miembros, public.invitaciones, public.locales,
  public.zonas, public.mesas, public.productos, public.personal,
  public.reservas, public.espera, public.visitas, public.pedidos, public.cajas
  to authenticated;

-- ---------------------------------------------------------------------
-- Tiempo real: la app escucha los cambios de estas tablas
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['locales','zonas','mesas','productos','personal','reservas','espera','visitas','pedidos','cajas','insumos','movimientos'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ---------- Claves de integraciones de pago (solo la función aforia-pagos las lee) ----------

create table if not exists public.integraciones (
  local_id    uuid not null references public.locales(id) on delete cascade,
  proveedor   text not null check (proveedor in ('mercadopago', 'openfactura')),
  secreto     text not null,
  actualizado timestamptz not null default now(),
  primary key (local_id, proveedor)
);

alter table public.integraciones enable row level security;
revoke all on public.integraciones from anon, authenticated;

-- ---------- Pedidos por QR (ver migraciones/006_mesa_qr.sql) ----------

create table if not exists public.solicitudes (
  local_id    uuid not null references public.locales(id) on delete cascade,
  id          text not null,
  visita_id   text,
  data        jsonb not null,
  actualizado timestamptz not null default now(),
  primary key (local_id, id)
);
create index if not exists solicitudes_visita_idx on public.solicitudes(local_id, visita_id);

alter table public.solicitudes enable row level security;
drop policy if exists ver on public.solicitudes;
create policy ver on public.solicitudes for select to authenticated using (mi_rol_local(local_id) is not null);
-- Sin políticas de insert, update ni delete: solo la función (con la llave de servicio) escribe.
revoke all on public.solicitudes from anon, authenticated;
grant select on public.solicitudes to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.solicitudes;
exception when duplicate_object then null;
end $$;

-- Límite de solicitudes por clave y ventana de tiempo (lo usa la función aforia-mesa)
create table if not exists public.accesos (
  clave   text primary key,
  ventana timestamptz not null,
  n       int not null
);
alter table public.accesos enable row level security;
revoke all on public.accesos from anon, authenticated;

create or replace function public.contar_acceso(p_clave text, p_max int, p_seg int) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  insert into accesos as a (clave, ventana, n) values (p_clave, now(), 1)
  on conflict (clave) do update
    set n = case when a.ventana < now() - make_interval(secs => p_seg) then 1 else a.n + 1 end,
        ventana = case when a.ventana < now() - make_interval(secs => p_seg) then now() else a.ventana end
  returning n into v_n;
  return v_n <= p_max;
end $$;
revoke execute on function public.contar_acceso(text, int, int) from public, anon, authenticated;
grant execute on function public.contar_acceso(text, int, int) to service_role;
