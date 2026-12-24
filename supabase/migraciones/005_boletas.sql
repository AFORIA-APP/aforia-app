-- Aforia · Migración 005: permite guardar la clave del proveedor de boletas (OpenFactura).
-- Ejecutar en Supabase → SQL Editor → New query → pegar → Run. Se puede ejecutar más de una vez.
alter table public.integraciones drop constraint if exists integraciones_proveedor_check;
alter table public.integraciones add constraint integraciones_proveedor_check check (proveedor in ('mercadopago', 'openfactura'));
