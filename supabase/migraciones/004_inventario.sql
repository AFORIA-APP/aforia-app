-- Aforia · Migración 004: inventario (insumos y movimientos de stock)
-- Ejecútala una vez en Supabase → SQL Editor → New query → Run.
-- Se puede ejecutar más de una vez sin problema.
-- El stock no se guarda: es la suma de los movimientos, así dos equipos que descuentan a la vez no se pisan.

-- insumos
create table if not exists public.insumos (
  local_id        uuid not null references public.locales(id) on delete cascade,
  id              text not null,
  data            jsonb not null,
  actualizado     timestamptz not null default now(),
  actualizado_por uuid default auth.uid(),
  primary key (local_id, id)
);

drop trigger if exists marcar_actualizado on public.insumos;
create trigger marcar_actualizado before insert or update on public.insumos
  for each row execute function public.marcar_actualizado();

-- Cualquier miembro registra compras, mermas y ventas; la vista limita a dueño/admin crear o borrar insumos
alter table public.insumos enable row level security;
drop policy if exists operar on public.insumos;
create policy operar on public.insumos for all to authenticated
  using (mi_rol_local(local_id) is not null) with check (mi_rol_local(local_id) is not null);

grant select, insert, update, delete on public.insumos to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.insumos;
exception when duplicate_object then null;
end $$;

-- movimientos
create table if not exists public.movimientos (
  local_id        uuid not null references public.locales(id) on delete cascade,
  id              text not null,
  data            jsonb not null,
  actualizado     timestamptz not null default now(),
  actualizado_por uuid default auth.uid(),
  primary key (local_id, id)
);

drop trigger if exists marcar_actualizado on public.movimientos;
create trigger marcar_actualizado before insert or update on public.movimientos
  for each row execute function public.marcar_actualizado();

-- Cualquier miembro registra compras, mermas y ventas; la vista limita a dueño/admin crear o borrar insumos
alter table public.movimientos enable row level security;
drop policy if exists operar on public.movimientos;
create policy operar on public.movimientos for all to authenticated
  using (mi_rol_local(local_id) is not null) with check (mi_rol_local(local_id) is not null);

grant select, insert, update, delete on public.movimientos to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.movimientos;
exception when duplicate_object then null;
end $$;
