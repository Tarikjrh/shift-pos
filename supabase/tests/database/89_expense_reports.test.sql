-- Phase 9b: expense reports, profit & loss and the dashboard's expense card.
-- Fixtures live at their own stores (the dev project has real data): report calls are
-- limited to them by the location filter or by the caller's locations.
begin;

create extension if not exists pgtap with schema extensions;

select plan(29);

create or replace function pg_temp.act_as(p_permissions text[], p_locations text[],
                                          p_staff uuid default 'c8900000-0000-0000-0000-0000000000aa')
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', 'c0000000-0000-0000-0000-000000000089', 'role', 'authenticated',
    'app_permissions', p_permissions, 'location_ids', p_locations, 'staff_id', p_staff
  )::text, true);
$$;

-- rows of a report over the fixtures' days at store A (+ extra filters)
create or replace function pg_temp.r(p_report text, p_extra jsonb default '{}')
returns jsonb language sql as $$
  select public.run_report(p_report, jsonb_build_object('limit', 5000, 'filters',
    jsonb_build_object('from', private.local_date(now()) - 40, 'to', private.local_date(now()),
                       'location_id', 'f8900000-0000-0000-0000-000000000001') || p_extra)) -> 'rows';
$$;

create or replace function pg_temp.row(p_rows jsonb, p_field text, p_value text)
returns jsonb language sql as $$
  select x from jsonb_array_elements(p_rows) x where x ->> p_field = p_value limit 1;
$$;

-- business-wide expenses over the fixtures' days, whoever recorded them
create or replace function pg_temp.business_expenses()
returns numeric language sql security definer as $$
  select trim_scale(coalesce(sum(base_amount), 0)) from public.expenses
   where location_id is null and status <> 'void' and deleted_at is null
     and spent_on between private.local_date(now()) - 40 and private.local_date(now());
$$;

create or replace function pg_temp.today() returns date language sql as $$ select private.local_date(now()) $$;

-- ---------------------------------------------------------------------------
-- Fixtures (as the system)
-- ---------------------------------------------------------------------------
update public.business set tax_enabled = false, allow_negative_stock = true, require_discount_reason = false
 where singleton;

insert into public.currencies (code, name, symbol, decimals, cash_rounding, is_base)
values ('ZZX', 'Report Expense Pound', 'XP', 0, 1000, false);
insert into public.exchange_rates (currency_code, rate, effective_from, note) values ('ZZX', 1000, now() - interval '60 days', 'zz89');

insert into public.locations (id, name, code, type) values
  ('f8900000-0000-0000-0000-000000000001', 'zz ExpRep Store A', 'ZXA', 'store'),
  ('f8900000-0000-0000-0000-000000000002', 'zz ExpRep Store B', 'ZXB', 'store');
insert into public.registers (id, location_id, name) values
  ('f8910000-0000-0000-0000-000000000001', 'f8900000-0000-0000-0000-000000000001', 'zz ExpRep Counter');
insert into private.register_tokens (register_id, token_hash) values
  ('f8910000-0000-0000-0000-000000000001', encode(extensions.digest('zz-exprep-token', 'sha256'), 'hex'));
insert into public.staff (id, first_name, role_id) values
  ('c8900000-0000-0000-0000-0000000000aa', 'zz89 Cashier', (select id from public.roles where key = 'staff'));

insert into public.products (id, type, name, track_stock) values
  ('a8900000-0000-0000-0000-000000000001', 'product', 'zz89 Item', true);
insert into public.product_variants (id, product_id, sku, price, cost) values
  ('e8900000-0000-0000-0000-000000000001', 'a8900000-0000-0000-0000-000000000001', 'ZZ89-1', 100, 40);
select private.post_stock_movement('e8900000-0000-0000-0000-000000000001', 'f8900000-0000-0000-0000-000000000001', 10, 'adjustment', null, null);

insert into public.expense_categories (id, parent_id, name) values
  ('e8920000-0000-0000-0000-000000000001', null, 'zz89 Utilities'),
  ('e8920000-0000-0000-0000-000000000002', 'e8920000-0000-0000-0000-000000000001', 'zz89 Generator'),
  ('e8920000-0000-0000-0000-000000000003', null, 'zz89 Rent');

-- A: rent 500 USD (paid), generator 200,000 ZZX = 200 USD (unpaid, overdue), a void one;
-- B: rent 300 USD; whole business: marketing 100 USD
insert into public.expenses (id, number, status, location_id, category_id, payee, spent_on, due_on, currency, amount,
                             exchange_rate, base_amount, paid_on, paid_method, paid_currency, paid_amount, paid_rate,
                             voided_at, void_reason)
values
  ('e8930000-0000-0000-0000-000000000001', 'ZZ89-1', 'paid', 'f8900000-0000-0000-0000-000000000001',
   'e8920000-0000-0000-0000-000000000003', 'zz89 Landlord', pg_temp.today() - 10, pg_temp.today() - 10, 'USD', 500,
   1, 500, pg_temp.today() - 10, 'transfer', 'USD', 500, 1, null, null),
  ('e8930000-0000-0000-0000-000000000002', 'ZZ89-2', 'unpaid', 'f8900000-0000-0000-0000-000000000001',
   'e8920000-0000-0000-0000-000000000002', 'zz89 Gen Co', pg_temp.today() - 5, pg_temp.today() - 2, 'ZZX', 200000,
   1000, 200, null, null, null, null, null, null, null),
  ('e8930000-0000-0000-0000-000000000003', 'ZZ89-3', 'void', 'f8900000-0000-0000-0000-000000000001',
   'e8920000-0000-0000-0000-000000000003', 'zz89 Landlord', pg_temp.today() - 3, pg_temp.today() - 3, 'USD', 999,
   1, 999, null, null, null, null, null, now(), 'twice'),
  ('e8930000-0000-0000-0000-000000000004', 'ZZ89-4', 'unpaid', 'f8900000-0000-0000-0000-000000000002',
   'e8920000-0000-0000-0000-000000000003', 'zz89 Landlord', pg_temp.today() - 4, pg_temp.today() + 5, 'USD', 300,
   1, 300, null, null, null, null, null, null, null),
  ('e8930000-0000-0000-0000-000000000005', 'ZZ89-5', 'unpaid', null,
   'e8920000-0000-0000-0000-000000000001', 'zz89 Agency', pg_temp.today() - 4, pg_temp.today() + 5, 'USD', 100,
   1, 100, null, null, null, null, null, null, null);

set local role authenticated;

-- a sale at A: 2 × 100 (cost 40 each)
select pg_temp.act_as((select permissions from public.roles where key = 'staff'), '{f8900000-0000-0000-0000-000000000001}');
select public.open_register_session('zz-exprep-token', '[{"currency":"USD","amount":0}]');
select public.complete_sale('zz-exprep-token', '{"id":"d8900000-0000-0000-0000-000000000001",
  "items":[{"variant_id":"e8900000-0000-0000-0000-000000000001","quantity":2}],
  "payments":[{"method":"cash","currency":"USD","amount":200}],"expected_total":200}');

-- ---------------------------------------------------------------------------
-- Who may run them
-- ---------------------------------------------------------------------------
select ok(not (public.available_reports() && array['expenses_by_category', 'profit_and_loss']),
  'a cashier has no expense reports');

select pg_temp.act_as(array['reports.view'], '{f8900000-0000-0000-0000-000000000001}');
select ok(not ('expenses_by_category' = any (public.available_reports())), 'reports.view alone: no expense reports');

select pg_temp.act_as((select permissions from public.roles where key = 'manager'), '{f8900000-0000-0000-0000-000000000001}');
select ok(public.available_reports() @> array['expenses_by_category', 'expenses_by_period', 'expenses_by_location',
                                              'expenses_by_payee', 'unpaid_expenses'],
  'a manager (reports.view + expenses.view) runs the expense reports');
select ok(not ('profit_and_loss' = any (public.available_reports())), '... but not profit & loss');
select throws_ok($$ select public.run_report('profit_and_loss', '{}') $$, '42501', 'You don''t have access to this report.',
  'profit & loss needs reports.financial');

select pg_temp.act_as(array['reports.financial'], '{*}');
select is(cardinality(public.available_reports()), 41, 'reports.financial runs every report (41)');

-- ---------------------------------------------------------------------------
-- Expenses by category / period / location / payee
-- ---------------------------------------------------------------------------
select pg_temp.act_as((select permissions from public.roles where key = 'manager'), '{f8900000-0000-0000-0000-000000000001}');

select is(jsonb_array_length(pg_temp.r('expenses_by_category')), 2, 'two categories at A (the void one doesn''t count)');
select is(
  (select array[x ->> 'label', x ->> 'expenses', x ->> 'amount', x ->> 'unpaid', x ->> 'share']
     from jsonb_array_elements(pg_temp.r('expenses_by_category')) x
    where x ->> 'key' = 'e8920000-0000-0000-0000-000000000002'),
  array['zz89 Utilities › zz89 Generator', '1', '200', '200', '28.6'],
  'by category: the path, count, base amount at the day''s rate, unpaid, share'
);
select is(
  (pg_temp.r('expenses_by_category', '{"expense_category_id": "e8920000-0000-0000-0000-000000000001"}') -> 0 ->> 'amount'),
  '200', 'a category filter takes its subcategories');
select is(
  jsonb_array_length(pg_temp.r('expenses_by_category', '{"currency": "ZZX"}')), 1, 'a currency filter');

select is(
  (select sum((x ->> 'amount')::numeric) from jsonb_array_elements(pg_temp.r('expenses_by_period', '{"group": "day"}')) x),
  700::numeric, 'by period: 700 over the days');
select is(jsonb_array_length(pg_temp.r('expenses_by_period', '{"group": "day"}')), 41,
  'by period: every day of the period, empty ones too');
select is(
  pg_temp.row(pg_temp.r('expenses_by_period', '{"group": "day"}'), 'key', (pg_temp.today() - 5)::text) ->> 'unpaid',
  '200', 'the unpaid amount per day');

select is(
  (select array_agg(x ->> 'key' order by x ->> 'key') from jsonb_array_elements(pg_temp.r('expenses_by_location', '{"location_id": ""}')) x),
  array['f8900000-0000-0000-0000-000000000001'], 'a store manager: their store only (no B, no whole business)');

select pg_temp.act_as((select permissions from public.roles where key = 'manager'), '{*}');
select is(
  (select jsonb_object_agg(x ->> 'key', x ->> 'amount') from jsonb_array_elements(pg_temp.r('expenses_by_location', '{"location_id": ""}')) x
    where x ->> 'key' in ('f8900000-0000-0000-0000-000000000001', 'f8900000-0000-0000-0000-000000000002', 'business')),
  '{"f8900000-0000-0000-0000-000000000001": "700", "f8900000-0000-0000-0000-000000000002": "300", "business": "100"}'::jsonb,
  'someone at every store: each store and the whole business');
select is(
  pg_temp.row(pg_temp.r('expenses_by_location', '{"location_id": ""}'), 'key', 'business') ->> 'label', null,
  'the whole business has no location name (the app names it)');

select is(
  (select array[x ->> 'label', x ->> 'expenses', x ->> 'amount', x ->> 'unpaid', x ->> 'last_on']
     from jsonb_array_elements(pg_temp.r('expenses_by_payee', '{"location_id": ""}')) x where x ->> 'key' = 'zz89 landlord'),
  array['zz89 Landlord', '2', '800', '300', (pg_temp.today() - 4)::text], 'by payee, across stores');

-- ---------------------------------------------------------------------------
-- Unpaid & overdue
-- ---------------------------------------------------------------------------
select pg_temp.act_as((select permissions from public.roles where key = 'manager'), '{f8900000-0000-0000-0000-000000000001}');
select is(
  (select array[x ->> 'number', x ->> 'status', x ->> 'days_overdue', x ->> 'currency', x ->> 'amount', x ->> 'base_amount',
                x ->> 'category', x ->> 'location']
     from jsonb_array_elements(pg_temp.r('unpaid_expenses')) x where x ->> 'number' = 'ZZ89-2'),
  array['ZZ89-2', 'overdue', '2', 'ZZX', '200000', '200', 'zz89 Utilities › zz89 Generator', 'zz ExpRep Store A'],
  'unpaid: overdue for 2 days, in its currency and in base'
);
select is(jsonb_array_length(pg_temp.r('unpaid_expenses')), 1, 'paid and void ones aren''t listed');

select pg_temp.act_as((select permissions from public.roles where key = 'manager'), '{*}');
select is(
  (select array_agg((x ->> 'status') || ':' || (x ->> 'number') order by x ->> 'number')
     from jsonb_array_elements(pg_temp.r('unpaid_expenses', '{"location_id": ""}')) x where x ->> 'number' like 'ZZ89-%'),
  array['overdue:ZZ89-2', 'unpaid:ZZ89-4', 'unpaid:ZZ89-5'], 'every store and the whole business');

-- ---------------------------------------------------------------------------
-- Profit & loss
-- ---------------------------------------------------------------------------
select pg_temp.act_as(array['reports.financial'], '{f8900000-0000-0000-0000-000000000001}');
select is(
  (select array[x ->> 'label', x ->> 'net_sales', x ->> 'cogs', x ->> 'gross_profit', x ->> 'expenses', x ->> 'payroll',
                x ->> 'net_profit', x ->> 'net_margin_pct']
     from jsonb_array_elements(pg_temp.r('profit_and_loss')) x),
  array['zz ExpRep Store A', '200', '80', '120', '700', '0', '-580', '-290'],
  'P&L at a store: net sales - COGS = gross profit - expenses = net profit'
);
select is(jsonb_array_length(pg_temp.r('profit_and_loss', '{"location_id": ""}')), 1,
  'without every store there is no whole-business line');

select pg_temp.act_as(array['reports.financial'], '{*}');
select is(
  pg_temp.row(pg_temp.r('profit_and_loss', '{"location_id": ""}'), 'key', 'f8900000-0000-0000-0000-000000000002') ->> 'net_profit',
  '-300', 'store B: only its rent');
select is(
  (select array[x ->> 'expenses', x ->> 'net_sales'] from jsonb_array_elements(pg_temp.r('profit_and_loss', '{"location_id": ""}')) x
    where x ->> 'key' = 'business'),
  array[pg_temp.business_expenses()::text, '0'],
  'the whole business line: business-wide expenses (and paid payroll), no sales');
select is(
  (pg_temp.r('profit_and_loss', '{"location_id": ""}') -> -1 ->> 'key'), 'business', 'the whole business comes last');

-- ---------------------------------------------------------------------------
-- The dashboard card
-- ---------------------------------------------------------------------------
select pg_temp.act_as((select permissions from public.roles where key = 'staff'), '{f8900000-0000-0000-0000-000000000001}');
select throws_ok($$ select public.expense_summary() $$, '42501', 'Missing permission: expenses.view',
  'the card needs expenses.view');

select pg_temp.act_as((select permissions from public.roles where key = 'manager'), '{f8900000-0000-0000-0000-000000000001}');
select is(
  (select array[s -> 'unpaid' ->> 'count', s -> 'unpaid' ->> 'amount', s -> 'overdue' ->> 'count']
     from (select public.expense_summary('f8900000-0000-0000-0000-000000000001') s) x),
  array['1', '200.0000', '1'], 'the card: unpaid and overdue at the store');
select ok(
  (select (s ->> 'this_month')::numeric + (s ->> 'last_month')::numeric = 700
     from (select public.expense_summary('f8900000-0000-0000-0000-000000000001') s) x),
  'this month and last month add up to what was spent (the fixtures are within 10 days)');
select throws_ok($$ select public.expense_summary('f8900000-0000-0000-0000-000000000002') $$, '42501',
  'You don''t work at that location.', 'not for a store I don''t work at');

select * from finish();
rollback;
