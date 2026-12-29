-- Run after 07_category_party.sql
alter table public.transactions
  add column if not exists account text check (account in ('cash','bank','bkash','nagad')),
  add column if not exists to_account text check (to_account in ('cash','bank','bkash','nagad'));

alter table public.transactions drop constraint if exists transactions_type_check;
alter table public.transactions add constraint transactions_type_check check (type in (
  'opening','income','loan_in','deposit','saving_out','expense','saving','insurance','installment','withdraw','transfer'));

alter table public.transactions drop constraint if exists transactions_transfer_check;
alter table public.transactions add constraint transactions_transfer_check check (
  (type = 'transfer') = (to_account is not null)
  and (to_account is null or to_account <> coalesce(account, 'cash')));
