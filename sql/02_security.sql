-- 02_security.sql
-- Farm batch & cash ledger: RLS, policies, and explicit GRANTs.
-- Run after 01_tables.sql.

-- 1. Enable RLS on all tables
alter table public.farms enable row level security;
alter table public.batches enable row level security;
alter table public.transactions enable row level security;

-- 2. Revoke default privileges and grant minimum access (nothing to anon)
revoke all on table public.farms from public, anon, authenticated;
revoke all on table public.batches from public, anon, authenticated;
revoke all on table public.transactions from public, anon, authenticated;

grant select, insert, update on table public.farms to authenticated;
grant select, insert, update on table public.batches to authenticated;
-- Transactions are immutable; sync uses upsert with ignoreDuplicates
grant select, insert on table public.transactions to authenticated;

revoke execute on function public.set_updated_at() from public, anon;
grant execute on function public.set_updated_at() to authenticated;

revoke execute on function public.check_transaction_integrity() from public, anon;
grant execute on function public.check_transaction_integrity() to authenticated;

-- 3. farms policies: own farm only
drop policy if exists farms_select_own on public.farms;
create policy farms_select_own
  on public.farms for select
  to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists farms_insert_own on public.farms;
create policy farms_insert_own
  on public.farms for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

drop policy if exists farms_update_own on public.farms;
create policy farms_update_own
  on public.farms for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- 4. batches policies: own farm's batches only (soft delete via deleted = true)
drop policy if exists batches_select_own on public.batches;
create policy batches_select_own
  on public.batches for select
  to authenticated
  using (
    farm_id in (
      select f.id from public.farms f where f.owner_id = (select auth.uid())
    )
  );

drop policy if exists batches_insert_own on public.batches;
create policy batches_insert_own
  on public.batches for insert
  to authenticated
  with check (
    farm_id in (
      select f.id from public.farms f where f.owner_id = (select auth.uid())
    )
  );

drop policy if exists batches_update_own on public.batches;
create policy batches_update_own
  on public.batches for update
  to authenticated
  using (
    farm_id in (
      select f.id from public.farms f where f.owner_id = (select auth.uid())
    )
  )
  with check (
    farm_id in (
      select f.id from public.farms f where f.owner_id = (select auth.uid())
    )
  );

-- 5. transactions policies: select and insert only (no update/delete)
drop policy if exists transactions_select_own on public.transactions;
create policy transactions_select_own
  on public.transactions for select
  to authenticated
  using (
    farm_id in (
      select f.id from public.farms f where f.owner_id = (select auth.uid())
    )
  );

drop policy if exists transactions_insert_own on public.transactions;
create policy transactions_insert_own
  on public.transactions for insert
  to authenticated
  with check (
    farm_id in (
      select f.id from public.farms f where f.owner_id = (select auth.uid())
    )
  );
