-- Run after 09_batch_health.sql
alter table public.transactions
  add column if not exists loan_id uuid,
  add column if not exists loan jsonb;
alter table public.transactions drop constraint if exists transactions_type_check;
alter table public.transactions add constraint transactions_type_check check (type in (
  'opening','income','loan_in','loan_open','deposit','saving_out','expense','saving','insurance','installment','withdraw','transfer'));
