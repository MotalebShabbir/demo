-- 05_batch_status.sql
-- C1 (Batch Active / Closed): add status to batches.
-- Run after 04_power_rate_mode.sql in Supabase SQL Editor.

alter table public.batches
  add column if not exists status text not null default 'active'
  check (status in ('active', 'closed'));
