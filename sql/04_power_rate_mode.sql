-- 04_power_rate_mode.sql
-- R1 (Auto rate): add rate_mode to meter_readings and power_settings.
-- Run after 03_power.sql in Supabase SQL Editor.

alter table public.meter_readings
  add column if not exists rate_mode text not null default 'fixed'
  check (rate_mode in ('fixed', 'auto'));

alter table public.power_settings
  add column if not exists rate_mode text not null default 'fixed'
  check (rate_mode in ('fixed', 'auto'));
