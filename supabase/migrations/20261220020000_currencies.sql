-- =============================================================================
-- Shift POS: phase 1 — currencies and exchange rates (see PLAN.md §8)
--
-- * One base currency (USD by default). Everything is priced in it.
-- * Exchange rates are stored as history: units of the currency per 1 base unit
--   (e.g. LBP 89,500). Setting a rate = inserting a row. Rates are never edited.
-- =============================================================================

create table public.currencies (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[A-Z]{3}$'),
  name text not null,
  symbol text not null,
  decimals smallint not null default 2 check (decimals between 0 and 4),
  -- cash is rounded to this step at the till (0.01 USD, 5000 LBP)
  cash_rounding numeric(20, 4) not null default 0.01 check (cash_rounding > 0),
  is_base boolean not null default false,
  is_active boolean not null default true,
  sort integer not null default 0
);

select private.enable_standard_features('public.currencies', 'currencies');

create unique index currencies_code_unique on public.currencies (code) where deleted_at is null;
create unique index currencies_one_base on public.currencies (is_base) where is_base and deleted_at is null;

create or replace function private.tg_currencies_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and not private.is_privileged() then
    if new.code is distinct from old.code then
      raise exception using errcode = '42501', message = 'A currency code cannot be changed.';
    end if;
    if new.is_base is distinct from old.is_base then
      raise exception using errcode = '42501',
        message = 'The base currency is fixed once the business is set up.';
    end if;
    if old.is_base and (new.deleted_at is not null or not new.is_active) then
      raise exception using errcode = '42501', message = 'The base currency cannot be disabled or deleted.';
    end if;
  end if;
  if tg_op = 'INSERT' and new.is_base and not private.is_privileged() then
    raise exception using errcode = '42501', message = 'The base currency is fixed once the business is set up.';
  end if;
  return new;
end;
$$;

create trigger tg_10_currencies_guard
  before insert or update on public.currencies
  for each row execute function private.tg_currencies_guard();

create policy currencies_select on public.currencies
  for select to authenticated using (true);
create policy currencies_insert on public.currencies
  for insert to authenticated with check (private.has_permission('currencies.manage'));
create policy currencies_update on public.currencies
  for update to authenticated
  using (private.has_permission('currencies.manage') or private.has_permission('currencies.delete'))
  with check (private.has_permission('currencies.manage') or private.has_permission('currencies.delete'));

insert into public.currencies (code, name, symbol, decimals, cash_rounding, is_base, sort) values
  ('USD', 'US Dollar', '$', 2, 0.01, true, 0),
  ('LBP', 'Lebanese Pound', 'LBP', 0, 5000, false, 1);

-- -----------------------------------------------------------------------------
-- Exchange rates (append-only history)
-- -----------------------------------------------------------------------------

create table public.exchange_rates (
  id uuid primary key default gen_random_uuid(),
  currency_code text not null,
  rate numeric(20, 6) not null check (rate > 0),
  effective_from timestamptz not null default now(),
  note text
);

comment on column public.exchange_rates.rate is 'Units of this currency per 1 unit of the base currency.';

select private.enable_standard_features('public.exchange_rates', 'rates');

create index exchange_rates_lookup on public.exchange_rates (currency_code, effective_from desc)
  where deleted_at is null;

create or replace function private.tg_exchange_rates_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_currency public.currencies;
begin
  if tg_op = 'UPDATE' then
    if not private.is_privileged() then
      raise exception using errcode = '42501',
        message = 'Exchange rates are history and cannot be changed. Set a new rate instead.';
    end if;
    return new;
  end if;

  select * into v_currency
    from public.currencies
   where code = new.currency_code and deleted_at is null;

  if not found then
    raise exception using errcode = '23503', message = format('Unknown currency %s', new.currency_code);
  end if;
  if v_currency.is_base then
    raise exception using errcode = '22023', message = 'The base currency always has a rate of 1.';
  end if;

  -- Users set rates "as of now"; only the system may backdate (imports).
  if not private.is_privileged() then
    new.effective_from := now();
  end if;

  return new;
end;
$$;

create trigger tg_10_exchange_rates_guard
  before insert or update on public.exchange_rates
  for each row execute function private.tg_exchange_rates_guard();

create policy exchange_rates_select on public.exchange_rates
  for select to authenticated using (true);
create policy exchange_rates_insert on public.exchange_rates
  for insert to authenticated with check (private.has_permission('rates.manage'));

-- Current rate per active currency (base currency included with rate 1).
create view public.current_exchange_rates
with (security_invoker = true)
as
select
  c.code,
  c.name,
  c.symbol,
  c.decimals,
  c.cash_rounding,
  c.is_base,
  case when c.is_base then 1::numeric else r.rate end as rate,
  r.effective_from,
  r.created_by as set_by
from public.currencies c
left join lateral (
  select er.rate, er.effective_from, er.created_by
    from public.exchange_rates er
   where er.currency_code = c.code
     and er.deleted_at is null
   order by er.effective_from desc, er.created_at desc
   limit 1
) r on not c.is_base
where c.deleted_at is null
  and c.is_active;

comment on view public.current_exchange_rates is
  'Latest rate per active currency. rate is null for a currency that has no rate yet.';

-- Starting rate so the till works on day one; managers update it in Settings.
insert into public.exchange_rates (currency_code, rate, note)
values ('LBP', 89500, 'Initial rate');
