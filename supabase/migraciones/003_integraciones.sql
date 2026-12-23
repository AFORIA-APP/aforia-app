-- Aforia · Migración 003: claves de integraciones de pago (Mercado Pago Point).
-- Ejecútala una vez en Supabase → SQL Editor → New query → Run.
-- La tabla queda cerrada: ningún usuario de la app puede leerla ni escribirla.
-- Solo la función segura "aforia-pagos" (con la clave de servicio) accede a ella.

create table if not exists public.integraciones (
  local_id    uuid not null references public.locales(id) on delete cascade,
  proveedor   text not null check (proveedor in ('mercadopago')),
  secreto     text not null,
  actualizado timestamptz not null default now(),
  primary key (local_id, proveedor)
);

alter table public.integraciones enable row level security;
revoke all on public.integraciones from anon, authenticated;
