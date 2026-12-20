-- Phase 1: currencies and exchange rates.
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

select is((select code from public.currencies where is_base), 'USD', 'USD is the base currency');
select is(
  (select cash_rounding from public.currencies where code = 'LBP'),
  5000::numeric(20, 4),
  'LBP cash rounds to 5,000 by default'
);
select is(
  (select rate from public.current_exchange_rates where code = 'USD'),
  1::numeric,
  'the base currency rate is 1'
);
select ok(
  (select rate from public.current_exchange_rates where code = 'LBP') > 0,
  'LBP has a starting rate'
);

-- As a manager with rates.manage
set local role authenticated;
select set_config('request.jwt.claims', json_build_object(
  'sub', 'a0000000-0000-0000-0000-000000000002', 'role', 'authenticated',
  'app_permissions', json_build_array('rates.manage')
)::text, true);

insert into public.exchange_rates (currency_code, rate, effective_from, note)
values ('LBP', 90000, '2001-01-01', 'Morning rate');

select is(
  (select rate from public.current_exchange_rates where code = 'LBP'),
  90000::numeric(20, 6),
  'a new rate becomes the current rate'
);
select is(
  (select set_by from public.current_exchange_rates where code = 'LBP'),
  'a0000000-0000-0000-0000-000000000002'::uuid,
  'the current rate shows who set it'
);
select ok(
  (select effective_from > '2001-01-01' from public.exchange_rates where note = 'Morning rate'),
  'users cannot backdate a rate'
);
select ok(
  (select count(*) >= 2 from public.exchange_rates where currency_code = 'LBP'),
  'older rates are kept as history'
);
update public.exchange_rates set rate = 1 where note = 'Morning rate';
select is(
  (select rate from public.exchange_rates where note = 'Morning rate'),
  90000::numeric(20, 6),
  'rates cannot be edited (no update policy)'
);
select throws_ok(
  $$ insert into public.exchange_rates (currency_code, rate) values ('USD', 2) $$,
  '22023', 'The base currency always has a rate of 1.',
  'the base currency has no rate rows'
);
select throws_ok(
  $$ insert into public.exchange_rates (currency_code, rate) values ('EUR', 0.9) $$,
  '23503', 'Unknown currency EUR',
  'rates need a known currency'
);
select throws_ok(
  $$ insert into public.exchange_rates (currency_code, rate) values ('LBP', 0) $$,
  '23514', null,
  'rates must be positive'
);

-- Without rates.manage
select set_config('request.jwt.claims', json_build_object(
  'sub', 'a0000000-0000-0000-0000-000000000003', 'role', 'authenticated',
  'app_permissions', json_build_array('pos.sell')
)::text, true);

select throws_ok(
  $$ insert into public.exchange_rates (currency_code, rate) values ('LBP', 1) $$,
  '42501', null,
  'setting a rate needs rates.manage'
);

-- Admin cannot change the base currency
select set_config('request.jwt.claims', json_build_object(
  'sub', 'a0000000-0000-0000-0000-000000000001', 'role', 'authenticated',
  'app_permissions', json_build_array('*')
)::text, true);

select throws_ok(
  $$ update public.currencies set is_active = false where code = 'USD' $$,
  '42501', 'The base currency cannot be disabled or deleted.',
  'the base currency cannot be disabled'
);

select * from finish();
rollback;
