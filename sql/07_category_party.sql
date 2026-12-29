-- Run after 06_transaction_group.sql
alter table public.transactions
  add column if not exists category text check (category is null or char_length(category) <= 40),
  add column if not exists party text check (party is null or char_length(party) <= 80);
