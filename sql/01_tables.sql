-- 01_tables.sql
-- Farm batch & cash ledger: tables, constraints, indexes, and triggers.
-- Run first in Supabase SQL Editor, then run 02_security.sql.

-- 1. Farms (one per user)
create table if not exists public.farms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0)
); 

-- 2. Incubation batches
create table if not exists public.batches (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  species text not null check (species in ('chicken', 'quail', 'duck')),
  egg_count integer not null check (egg_count > 0),
  set_date date not null,
  hatched_count integer check (hatched_count >= 0 and hatched_count <= egg_count),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);

-- 3. Ledger transactions (immutable; correct with a reversal entry via reverses_id)
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms (id) on delete cascade,
  date date not null,
  description text not null check (length(btrim(description)) > 0),
  type text not null check (
    type in (
      'opening', 'income', 'loan_in', 'deposit', 'saving_out',
      'expense', 'saving', 'insurance', 'installment', 'withdraw'
    )
  ),
  amount numeric(14, 2) not null check (amount > 0),
  is_asset boolean not null default false check (not is_asset or type = 'expense'),
  batch_id uuid references public.batches (id) on delete set null,
  reverses_id uuid unique references public.transactions (id) on delete restrict,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);

-- 4. Indexes (FKs, date filters, sync cursor, and per-batch totals)
create index if not exists batches_farm_updated_idx
  on public.batches (farm_id, updated_at, id);

create index if not exists transactions_farm_updated_idx
  on public.transactions (farm_id, updated_at, id);

create index if not exists transactions_farm_date_idx
  on public.transactions (farm_id, date);

create index if not exists transactions_batch_id_idx
  on public.transactions (batch_id)
  where batch_id is not null;

-- 5. Server-side updated_at trigger (independent of client clock)
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists batches_set_updated_at on public.batches;
create trigger batches_set_updated_at
  before insert or update on public.batches
  for each row
  execute function public.set_updated_at();

drop trigger if exists transactions_set_updated_at on public.transactions;
create trigger transactions_set_updated_at
  before insert or update on public.transactions
  for each row
  execute function public.set_updated_at();

-- 6. Transaction integrity trigger (same-farm batch and valid reversal)
create or replace function public.check_transaction_integrity()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_batch_farm_id uuid;
  v_orig record;
begin
  if new.batch_id is not null then
    select b.farm_id into v_batch_farm_id
    from public.batches b
    where b.id = new.batch_id;

    if v_batch_farm_id is null or v_batch_farm_id <> new.farm_id then
      raise exception 'batch_id must belong to the same farm';
    end if;
  end if;

  if new.reverses_id is not null then
    select t.farm_id, t.type, t.amount, t.date, t.is_asset, t.reverses_id, t.batch_id
    into v_orig
    from public.transactions t
    where t.id = new.reverses_id;

    if not found or v_orig.farm_id <> new.farm_id then
      raise exception 'reversed transaction must belong to the same farm';
    end if;
    if v_orig.reverses_id is not null then
      raise exception 'cannot reverse a reversal transaction';
    end if;
    if v_orig.type <> new.type or v_orig.amount <> new.amount
      or v_orig.date <> new.date or v_orig.is_asset <> new.is_asset
      or v_orig.batch_id is distinct from new.batch_id then
      raise exception 'reversal must match original type, amount, date, is_asset, and batch_id';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists transactions_check_integrity on public.transactions;
create trigger transactions_check_integrity
  before insert on public.transactions
  for each row
  execute function public.check_transaction_integrity();