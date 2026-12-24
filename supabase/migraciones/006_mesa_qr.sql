-- Aforia · Migración 006: pedidos por QR en la mesa
-- Ejecútala una vez en Supabase → SQL Editor → New query → Run.
-- Se puede ejecutar más de una vez sin problema.
-- Las solicitudes las escribe solo la función aforia-mesa; el equipo del local las lee en tiempo real.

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
