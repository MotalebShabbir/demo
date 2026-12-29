-- 06_transaction_group.sql
-- S1 (Split entry): add nullable group_id to transactions, indexes, and update integrity trigger.
-- Run after 05_batch_status.sql in Supabase SQL Editor.

-- 1. Nullable group_id column (existing and non-split rows remain null)
alter table public.transactions
  add column if not exists group_id uuid;

-- 2. Partial index for group lookups (matches transactions_batch_id_idx style)
create index if not exists transactions_group_id_idx
  on public.transactions (group_id)
  where group_id is not null;

-- 3. Prevent duplicate batch rows within the same split group (reversals excluded)
create unique index if not exists transactions_group_batch_orig_uidx
  on public.transactions (group_id, batch_id)
  where group_id is not null and batch_id is not null and reverses_id is null;

-- 4. Update transaction integrity trigger (security invoker; preserves existing GRANT/REVOKE)
create or replace function public.check_transaction_integrity()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_batch_farm_id uuid;
  v_orig record;
  v_group record;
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
    select t.farm_id, t.type, t.amount, t.date, t.is_asset, t.reverses_id, t.batch_id, t.group_id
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
      or v_orig.batch_id is distinct from new.batch_id
      or v_orig.group_id is distinct from new.group_id then
      raise exception 'reversal must match original type, amount, date, is_asset, batch_id, and group_id';
    end if;
  end if;

  if new.group_id is not null then
    select t.farm_id, t.date, t.type, t.is_asset
    into v_group
    from public.transactions t
    where t.group_id = new.group_id
    limit 1;

    if found then
      if v_group.farm_id <> new.farm_id then
        raise exception 'group_id must belong to the same farm';
      end if;
      if v_group.date <> new.date
        or v_group.type <> new.type
        or v_group.is_asset <> new.is_asset then
        raise exception 'split group entries must match date, type, and is_asset';
      end if;
    end if;
  end if;

  return new;
end;
$$;
