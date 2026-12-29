-- 03_power.sql
-- Power module (Brooder Power Log): tables, constraints, indexes, triggers, RLS, and GRANTs.
-- Run after 01_tables.sql and 02_security.sql in Supabase SQL Editor.

-- 1. Brooders
create table if not exists public.brooders (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  batch_id uuid references public.batches (id) on delete set null,
  batch_name text not null check (length(btrim(batch_name)) > 0),
  watts numeric(12, 4) not null check (watts >= 0),
  hours numeric(6, 4) not null check (hours >= 0 and hours <= 24),
  chicks integer not null default 0 check (chicks >= 0),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);

-- 2. Meter readings (at = local wall-clock time without timezone conversion)
create table if not exists public.meter_readings (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms (id) on delete cascade,
  at timestamp without time zone not null,
  kwh numeric(14, 4) not null check (kwh >= 0),
  rate numeric(10, 4) not null check (rate > 0),
  mode text not null check (mode in ('shared', 'farm')),
  snapshot jsonb not null default '[]'::jsonb check (jsonb_typeof(snapshot) = 'array'),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);

-- 3. Power settings (one row per farm; id = farm_id)
create table if not exists public.power_settings (
  id uuid primary key references public.farms (id) on delete cascade,
  farm_id uuid not null unique references public.farms (id) on delete cascade,
  rate numeric(10, 4) not null default 8.93 check (rate > 0),
  meter_mode text not null default 'shared' check (meter_mode in ('shared', 'farm')),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  check (id = farm_id)
);

-- 4. Indexes (sync cursors, FKs, and chronological readings)
create index if not exists brooders_farm_updated_idx
  on public.brooders (farm_id, updated_at, id);

create index if not exists brooders_batch_id_idx
  on public.brooders (batch_id)
  where batch_id is not null;

create index if not exists meter_readings_farm_updated_idx
  on public.meter_readings (farm_id, updated_at, id);

create index if not exists meter_readings_farm_at_idx
  on public.meter_readings (farm_id, at);

create index if not exists power_settings_farm_updated_idx
  on public.power_settings (farm_id, updated_at, id);

-- 5. Server-side updated_at triggers (reuses public.set_updated_at from 01_tables.sql)
drop trigger if exists brooders_set_updated_at on public.brooders;
create trigger brooders_set_updated_at
  before insert or update on public.brooders
  for each row
  execute function public.set_updated_at();

drop trigger if exists meter_readings_set_updated_at on public.meter_readings;
create trigger meter_readings_set_updated_at
  before insert or update on public.meter_readings
  for each row
  execute function public.set_updated_at();

drop trigger if exists power_settings_set_updated_at on public.power_settings;
create trigger power_settings_set_updated_at
  before insert or update on public.power_settings
  for each row
  execute function public.set_updated_at();

-- 6. Brooder integrity trigger (batch_id must belong to the same farm)
create or replace function public.check_brooder_integrity()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_batch_farm_id uuid;
begin
  if new.batch_id is not null then
    select b.farm_id into v_batch_farm_id
    from public.batches b
    where b.id = new.batch_id;

    if v_batch_farm_id is null or v_batch_farm_id <> new.farm_id then
      raise exception 'batch_id must belong to the same farm';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists brooders_check_integrity on public.brooders;
create trigger brooders_check_integrity
  before insert or update on public.brooders
  for each row
  execute function public.check_brooder_integrity();

-- 7. Enable RLS and set explicit GRANTs (nothing to anon; soft delete only)
alter table public.brooders enable row level security;
alter table public.meter_readings enable row level security;
alter table public.power_settings enable row level security;

revoke all on table public.brooders from public, anon, authenticated;
revoke all on table public.meter_readings from public, anon, authenticated;
revoke all on table public.power_settings from public, anon, authenticated;

grant select, insert, update on table public.brooders to authenticated;
grant select, insert, update on table public.meter_readings to authenticated;
grant select, insert, update on table public.power_settings to authenticated;

revoke execute on function public.check_brooder_integrity() from public, anon;
grant execute on function public.check_brooder_integrity() to authenticated;

-- 8. RLS policies: own farm only
drop policy if exists brooders_select_own on public.brooders;
create policy brooders_select_own on public.brooders for select to authenticated
  using (farm_id in (select f.id from public.farms f where f.owner_id = (select auth.uid())));

drop policy if exists brooders_insert_own on public.brooders;
create policy brooders_insert_own on public.brooders for insert to authenticated
  with check (farm_id in (select f.id from public.farms f where f.owner_id = (select auth.uid())));

drop policy if exists brooders_update_own on public.brooders;
create policy brooders_update_own on public.brooders for update to authenticated
  using (farm_id in (select f.id from public.farms f where f.owner_id = (select auth.uid())))
  with check (farm_id in (select f.id from public.farms f where f.owner_id = (select auth.uid())));

drop policy if exists meter_readings_select_own on public.meter_readings;
create policy meter_readings_select_own on public.meter_readings for select to authenticated
  using (farm_id in (select f.id from public.farms f where f.owner_id = (select auth.uid())));

drop policy if exists meter_readings_insert_own on public.meter_readings;
create policy meter_readings_insert_own on public.meter_readings for insert to authenticated
  with check (farm_id in (select f.id from public.farms f where f.owner_id = (select auth.uid())));

drop policy if exists meter_readings_update_own on public.meter_readings;
create policy meter_readings_update_own on public.meter_readings for update to authenticated
  using (farm_id in (select f.id from public.farms f where f.owner_id = (select auth.uid())))
  with check (farm_id in (select f.id from public.farms f where f.owner_id = (select auth.uid())));

drop policy if exists power_settings_select_own on public.power_settings;
create policy power_settings_select_own on public.power_settings for select to authenticated
  using (farm_id in (select f.id from public.farms f where f.owner_id = (select auth.uid())));

drop policy if exists power_settings_insert_own on public.power_settings;
create policy power_settings_insert_own on public.power_settings for insert to authenticated
  with check (farm_id in (select f.id from public.farms f where f.owner_id = (select auth.uid())));

drop policy if exists power_settings_update_own on public.power_settings;
create policy power_settings_update_own on public.power_settings for update to authenticated
  using (farm_id in (select f.id from public.farms f where f.owner_id = (select auth.uid())))
  with check (farm_id in (select f.id from public.farms f where f.owner_id = (select auth.uid())));
