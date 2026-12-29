-- Run after 08_accounts.sql
alter table public.batches
  add column if not exists infertile_count integer check (infertile_count >= 0 and infertile_count <= egg_count),
  add column if not exists deaths jsonb not null default '[]' check (jsonb_typeof(deaths) = 'array');
