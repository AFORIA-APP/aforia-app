-- Aforia · Migración 002: turnos de caja (apertura, retiros y cierre)
-- Ejecútala una vez en Supabase → SQL Editor → New query → Run.
-- Se puede ejecutar más de una vez sin problema.

create table if not exists public.cajas (
  local_id        uuid not null references public.locales(id) on delete cascade,
  id              text not null,
  data            jsonb not null,
  actualizado     timestamptz not null default now(),
  actualizado_por uuid default auth.uid(),
  primary key (local_id, id)
);

drop trigger if exists marcar_actualizado on public.cajas;
create trigger marcar_actualizado before insert or update on public.cajas
  for each row execute function public.marcar_actualizado();

-- Cualquier miembro del local puede operar la caja (igual que visitas y pedidos)
alter table public.cajas enable row level security;
drop policy if exists operar on public.cajas;
create policy operar on public.cajas for all to authenticated
  using (mi_rol_local(local_id) is not null) with check (mi_rol_local(local_id) is not null);

grant select, insert, update, delete on public.cajas to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.cajas;
exception when duplicate_object then null;
end $$;
