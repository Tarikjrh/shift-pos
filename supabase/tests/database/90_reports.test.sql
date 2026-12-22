-- Phase 9: reports & dashboard.
-- Fixtures live at their own locations (the dev project has real data); every report call
-- below is limited to them, either by the location filter or by the caller's locations.
begin;

create extension if not exists pgtap with schema extensions;

select plan(83);

create or replace function pg_temp.act_as(p_permissions text[], p_staff uuid,
                                          p_locations text[] default array['f9000000-0000-0000-0000-000000000001'])
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', 'c0000000-0000-0000-0000-000000000090', 'role', 'authenticated',
    'app_permissions', p_permissions, 'location_ids', p_locations, 'staff_id', p_staff
  )::text, true);
$$;

-- A: cashier (staff role), B: seller (staff role), M: manager, X: cashier at the other store
create or replace function pg_temp.as_a() returns void language sql as $$
  select pg_temp.act_as((select permissions from public.roles where key = 'staff'), 'c9000000-0000-0000-0000-0000000000aa');
$$;
create or replace function pg_temp.as_manager() returns void language sql as $$
  select pg_temp.act_as((select permissions from public.roles where key = 'manager'), 'c9000000-0000-0000-0000-0000000000cc');
$$;
create or replace function pg_temp.as_finance() returns void language sql as $$
  select pg_temp.act_as(array['dashboard.view', 'reports.view', 'reports.financial'], 'c9000000-0000-0000-0000-0000000000cc');
$$;
create or replace function pg_temp.as_viewer() returns void language sql as $$
  select pg_temp.act_as(array['dashboard.view', 'reports.view'], 'c9000000-0000-0000-0000-0000000000cc');
$$;
create or replace function pg_temp.as_x() returns void language sql as $$
  select pg_temp.act_as((select permissions from public.roles where key = 'staff'), 'c9000000-0000-0000-0000-0000000000dd',
                        array['f9000000-0000-0000-0000-000000000002']);
$$;

-- rows of a report for today at the test store (+ extra filters)
create or replace function pg_temp.r(p_report text, p_extra jsonb default '{}')
returns jsonb language sql as $$
  select public.run_report(p_report, jsonb_build_object('limit', 5000, 'filters',
    jsonb_build_object('from', private.local_date(now()), 'to', private.local_date(now()),
                       'location_id', 'f9000000-0000-0000-0000-000000000001') || p_extra)) -> 'rows';
$$;

-- the row of a report whose `p_field` is `p_value`
create or replace function pg_temp.row(p_rows jsonb, p_field text, p_value text)
returns jsonb language sql as $$
  select x from jsonb_array_elements(p_rows) x where x ->> p_field = p_value limit 1;
$$;

create or replace function pg_temp.line(p_sale uuid, p_line integer)
returns uuid language sql security definer as $$
  select id from public.sale_items where sale_id = p_sale and line_no = p_line;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures (as the system)
-- ---------------------------------------------------------------------------
update public.business
   set allow_negative_stock = true, tax_enabled = true, prices_include_tax = true, require_discount_reason = false,
       timezone = 'Asia/Beirut', overtime_period = 'day', overtime_after_hours = 8, overtime_multiplier = 1.5
 where singleton;

update public.commission_rules set deleted_at = now() where deleted_at is null;
update public.payroll_runs set deleted_at = now() where deleted_at is null and status = 'draft';

insert into public.currencies (code, name, symbol, decimals, cash_rounding, is_base)
values ('ZZR', 'Report Pound', 'RP', 0, 5000, false);
insert into public.exchange_rates (currency_code, rate, effective_from, note)
values ('ZZR', 100000, now() - interval '1 day', 'zz90');

insert into public.locations (id, name, code, type) values
  ('f9000000-0000-0000-0000-000000000001', 'zz Reports Store', 'ZRP', 'store'),
  ('f9000000-0000-0000-0000-000000000002', 'zz Reports Other', 'ZRO', 'store');
insert into public.registers (id, location_id, name) values
  ('f9100000-0000-0000-0000-000000000001', 'f9000000-0000-0000-0000-000000000001', 'zz Reports Counter'),
  ('f9100000-0000-0000-0000-000000000002', 'f9000000-0000-0000-0000-000000000002', 'zz Reports Other Counter');
insert into private.register_tokens (register_id, token_hash) values
  ('f9100000-0000-0000-0000-000000000001', encode(extensions.digest('zz-reports-token', 'sha256'), 'hex')),
  ('f9100000-0000-0000-0000-000000000002', encode(extensions.digest('zz-reports-token-2', 'sha256'), 'hex'));

insert into public.staff (id, first_name, role_id, location_ids) values
  ('c9000000-0000-0000-0000-0000000000aa', 'zz90 Alice', (select id from public.roles where key = 'staff'),
   array['f9000000-0000-0000-0000-000000000001']::uuid[]),
  ('c9000000-0000-0000-0000-0000000000bb', 'zz90 Bea', (select id from public.roles where key = 'staff'),
   array['f9000000-0000-0000-0000-000000000001']::uuid[]),
  ('c9000000-0000-0000-0000-0000000000cc', 'zz90 Manager', (select id from public.roles where key = 'manager'),
   array['f9000000-0000-0000-0000-000000000001']::uuid[]),
  ('c9000000-0000-0000-0000-0000000000dd', 'zz90 Xavier', (select id from public.roles where key = 'staff'),
   array['f9000000-0000-0000-0000-000000000002']::uuid[]);

insert into public.tax_classes (id, name, rate) values ('a9000000-0000-0000-0000-0000000000f1', 'zz90 VAT', 10);
insert into public.categories (id, name) values ('a9000000-0000-0000-0000-0000000000c1', 'zz90 Hair');
insert into public.categories (id, parent_id, name) values
  ('a9000000-0000-0000-0000-0000000000c2', 'a9000000-0000-0000-0000-0000000000c1', 'zz90 Color');

insert into public.products (id, type, name, track_stock, category_id, tax_class_id) values
  ('a9000000-0000-0000-0000-000000000001', 'product', 'zz90 Shampoo', true, 'a9000000-0000-0000-0000-0000000000c2',
   'a9000000-0000-0000-0000-0000000000f1'),
  ('a9000000-0000-0000-0000-000000000002', 'product', 'zz90 Oil', true, null, 'a9000000-0000-0000-0000-0000000000f1'),
  ('a9000000-0000-0000-0000-000000000003', 'service', 'zz90 Cut', false, null, 'a9000000-0000-0000-0000-0000000000f1'),
  ('a9000000-0000-0000-0000-000000000004', 'product', 'zz90 Mask', true, 'a9000000-0000-0000-0000-0000000000c1',
   'a9000000-0000-0000-0000-0000000000f1');
insert into public.product_variants (id, product_id, sku, price, cost) values
  ('e9000000-0000-0000-0000-000000000001', 'a9000000-0000-0000-0000-000000000001', 'ZZ90-SH', 11, 4),
  ('e9000000-0000-0000-0000-000000000002', 'a9000000-0000-0000-0000-000000000002', 'ZZ90-OIL', 22, 10),
  ('e9000000-0000-0000-0000-000000000003', 'a9000000-0000-0000-0000-000000000003', 'ZZ90-CUT', 20, 0),
  ('e9000000-0000-0000-0000-000000000004', 'a9000000-0000-0000-0000-000000000004', 'ZZ90-MASK', 15, 8);

select private.post_stock_movement('e9000000-0000-0000-0000-000000000001', 'f9000000-0000-0000-0000-000000000001', 20, 'adjustment', null, null);
select private.post_stock_movement('e9000000-0000-0000-0000-000000000002', 'f9000000-0000-0000-0000-000000000001', 3, 'adjustment', null, null);
select private.post_stock_movement('e9000000-0000-0000-0000-000000000004', 'f9000000-0000-0000-0000-000000000001', 5, 'adjustment', null, null);
update public.stock_levels set reorder_point = 5, reorder_qty = 10
 where variant_id = 'e9000000-0000-0000-0000-000000000002' and location_id = 'f9000000-0000-0000-0000-000000000001';

-- the mask came in 120 days ago and never sold (the ledger is append-only: backdate it here only)
alter table public.stock_movements disable trigger stock_movements_immutable;
update public.stock_movements set created_at = now() - interval '120 days'
 where variant_id = 'e9000000-0000-0000-0000-000000000004';
alter table public.stock_movements enable trigger stock_movements_immutable;
-- stock levels cache the first movement and last sale: resync them from the backdated ledger
select public.rebuild_stock_levels('f9000000-0000-0000-0000-000000000001');

insert into public.clients (id, first_name) values
  ('c9000000-0000-0000-0000-000000000c01', 'zz90 Nour'),
  ('c9000000-0000-0000-0000-000000000c02', 'zz90 Rami'),
  ('c9000000-0000-0000-0000-000000000c03', 'zz90 Lapsed');
-- a client last seen 100 days ago
select private.apply_client_sale('c9000000-0000-0000-0000-000000000c03', gen_random_uuid(), 50, now() - interval '100 days');

-- shifts for Alice: 2 days ago 10 h (2 h over the 8 h a day), yesterday 8 h with a 30 min break
insert into public.time_entries (staff_id, location_id, clock_in, clock_out, breaks, source) values
  ('c9000000-0000-0000-0000-0000000000aa', 'f9000000-0000-0000-0000-000000000001',
   private.local_start(private.local_date(now()) - 2) + interval '8 hours',
   private.local_start(private.local_date(now()) - 2) + interval '18 hours', '[]', 'manager'),
  ('c9000000-0000-0000-0000-0000000000aa', 'f9000000-0000-0000-0000-000000000001',
   private.local_start(private.local_date(now()) - 1) + interval '9 hours',
   private.local_start(private.local_date(now()) - 1) + interval '17 hours',
   jsonb_build_array(jsonb_build_object(
     'start', private.local_start(private.local_date(now()) - 1) + interval '12 hours',
     'end', private.local_start(private.local_date(now()) - 1) + interval '12 hours 30 minutes')), 'manager');

-- a transfer to the other store that arrived one short
select set_config('test.tr', (public.save_stock_transfer('{
  "from_location_id": "f9000000-0000-0000-0000-000000000001", "to_location_id": "f9000000-0000-0000-0000-000000000002",
  "items": [{"variant_id": "e9000000-0000-0000-0000-000000000001", "quantity": 2}]}') ->> 'id'), true);
select public.send_stock_transfer(current_setting('test.tr')::uuid);
select public.receive_stock_transfer(current_setting('test.tr')::uuid,
  jsonb_build_array(jsonb_build_object('item_id',
    (select id from public.stock_transfer_items where transfer_id = current_setting('test.tr')::uuid), 'quantity_received', 1)),
  'zz90 one broke');

-- a count of the mask that found 4 of 5
select set_config('test.cnt', (public.start_stock_count('f9000000-0000-0000-0000-000000000001', 'partial', false, 'zz90',
  null, array['e9000000-0000-0000-0000-000000000004']::uuid[]) ->> 'id'), true);
select public.save_stock_count(current_setting('test.cnt')::uuid,
  '[{"variant_id": "e9000000-0000-0000-0000-000000000004", "counted_qty": 4}]');
select public.post_stock_count(current_setting('test.cnt')::uuid);

set local role authenticated;

-- ---------------------------------------------------------------------------
-- Sales today at the test store (VAT 10% included):
--   S0 Rami, 1 oil $22 card: moved to 40 days ago below (a returning client)
--   S1 Nour, 2 shampoo (Alice) $22 + 1 oil $0.03 off (Bea) $21.97 = $43.97,
--      $50 cash, change 600,000 RP ($6.00): rounding +0.03
--   S2 Rami, cut (Alice) $20 with 10% off the cart = $18.00, card
--   S3 walk-in, 1 shampoo $11 card: voided
--   S4 at the other store, 1 oil $22 card
--   then 1 shampoo of S1 refunded by card ($11.00, VAT 1.00), back in stock
-- A 10% default commission starts after S0.
-- ---------------------------------------------------------------------------
select pg_temp.as_a();
select public.open_register_session('zz-reports-token', '[{"currency":"USD","amount":50},{"currency":"ZZR","amount":1000000}]');

select public.complete_sale('zz-reports-token', jsonb_build_object(
  'id', 'd9000000-0000-0000-0000-000000000000', 'client_id', 'c9000000-0000-0000-0000-000000000c02',
  'items', '[{"variant_id":"e9000000-0000-0000-0000-000000000002","quantity":1}]'::jsonb,
  'payments', '[{"method":"card","currency":"USD","amount":22}]'::jsonb, 'expected_total', 22));

reset role;
insert into public.commission_rules (scope, rate_type, rate) values ('default', 'percent', 10);
set local role authenticated;
select pg_temp.as_a();

select is(
  public.complete_sale('zz-reports-token', jsonb_build_object(
    'id', 'd9000000-0000-0000-0000-000000000001', 'client_id', 'c9000000-0000-0000-0000-000000000c01',
    'items', '[{"variant_id":"e9000000-0000-0000-0000-000000000001","quantity":2},
               {"variant_id":"e9000000-0000-0000-0000-000000000002","quantity":1,"discount_type":"amount","discount_value":0.03,
                "staff_id":"c9000000-0000-0000-0000-0000000000bb"}]'::jsonb,
    'payments', '[{"method":"cash","currency":"USD","amount":50}]'::jsonb,
    'change', '[{"currency":"ZZR","amount":600000}]'::jsonb,
    'expected_total', 43.97)) ->> 'number',
  'ZRP-000002', 'sale S1 completed');

select public.complete_sale('zz-reports-token', jsonb_build_object(
  'id', 'd9000000-0000-0000-0000-000000000002', 'client_id', 'c9000000-0000-0000-0000-000000000c02',
  'items', '[{"variant_id":"e9000000-0000-0000-0000-000000000003","quantity":1}]'::jsonb,
  'cart_discount', '{"type":"percent","value":10}'::jsonb,
  'payments', '[{"method":"card","currency":"USD","amount":18}]'::jsonb, 'expected_total', 18));

select public.complete_sale('zz-reports-token', jsonb_build_object(
  'id', 'd9000000-0000-0000-0000-000000000003',
  'items', '[{"variant_id":"e9000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
  'payments', '[{"method":"card","currency":"USD","amount":11}]'::jsonb, 'expected_total', 11));

select pg_temp.as_x();
select public.open_register_session('zz-reports-token-2', '[]');
select public.complete_sale('zz-reports-token-2', jsonb_build_object(
  'id', 'd9000000-0000-0000-0000-000000000004',
  'items', '[{"variant_id":"e9000000-0000-0000-0000-000000000002","quantity":1}]'::jsonb,
  'payments', '[{"method":"card","currency":"USD","amount":22}]'::jsonb, 'expected_total', 22));

select pg_temp.as_manager();
select public.void_sale('d9000000-0000-0000-0000-000000000003', 'zz90 wrong item');
select public.refund_sale(jsonb_build_object(
  'id', 'd9100000-0000-0000-0000-000000000001', 'sale_id', 'd9000000-0000-0000-0000-000000000001', 'reason', 'zz90 changed mind',
  'items', jsonb_build_array(jsonb_build_object(
    'sale_item_id', pg_temp.line('d9000000-0000-0000-0000-000000000001', 1), 'quantity', 1, 'restock', true)),
  'payments', '[{"method":"card","currency":"USD","amount":11}]'::jsonb, 'expected_total', 11));

select pg_temp.as_a();
select public.close_register_session('zz-reports-token',
  '[{"currency":"USD","counted":99},{"currency":"ZZR","counted":400000}]');

-- S0 happened 40 days ago (Rami is a returning client today)
reset role;
update public.sales set completed_at = now() - interval '40 days' where id = 'd9000000-0000-0000-0000-000000000000';
set local role authenticated;

-- ---------------------------------------------------------------------------
-- Who may run what
-- ---------------------------------------------------------------------------
select pg_temp.as_a();
select is(public.available_reports(), '{}'::text[], 'a cashier has no reports');
select throws_ok($$ select public.run_report('sales_by_period') $$, '42501',
  'You don''t have access to this report.', 'a cashier can''t run a sales report');

select pg_temp.as_manager();
select ok('sales_by_period' = any (public.available_reports()), 'a manager has the sales reports');
select ok('stock_value' = any (public.available_reports()), '... stock value (sees costs)');
select ok('commissions' = any (public.available_reports()), '... commissions (sees everyone''s)');
select ok(not ('profit_by_product' = any (public.available_reports())), '... but not profit');
select ok(not ('tax_collected' = any (public.available_reports())), '... nor tax');
select ok(not ('payroll_summary' = any (public.available_reports())), '... nor payroll');
select throws_ok($$ select public.run_report('profit_by_product') $$, '42501', null, 'profit needs reports.financial');
select throws_ok($$ select public.run_report('nope') $$, '22023', 'Unknown report: nope', 'unknown reports are refused');
select throws_ok(
  $$ select public.run_report('sales_by_period', '{"filters":{"location_id":"f9000000-0000-0000-0000-000000000002"}}') $$,
  '42501', 'You don''t work at that location.', 'a location you don''t work at is refused');
select throws_ok(
  $$ select public.run_report('sales_by_period', '{"filters":{"from":"2026-02-01","to":"2026-01-01"}}') $$,
  '22023', 'The start date must be on or before the end date.', 'dates in order');
select throws_ok(
  $$ select public.run_report('sales_by_period', '{"filters":{"group":"year"}}') $$,
  '22023', 'Group by day, week or month.', 'groups are day, week or month');

select pg_temp.as_finance();
select is(cardinality(public.available_reports()), 41, 'reports.financial runs every report');

-- ---------------------------------------------------------------------------
-- Sales
-- ---------------------------------------------------------------------------
select pg_temp.as_manager();
select is(jsonb_array_length(pg_temp.r('sales_by_period')), 1, 'one day, one row');
select is(pg_temp.r('sales_by_period') -> 0 -> 'sales', '2'::jsonb, 'voided and backdated sales are left out');
select is((pg_temp.r('sales_by_period') -> 0) - 'key' - 'label' - 'sub' - 'product_type' - 'sales' - 'lines',
  '{"gross": 64, "discounts": 2.03, "tax": 5.64, "total": 61.97, "refunded": 11, "net": 50.97,
    "items": 4, "refunded_items": 1, "avg_ticket": 25.49}'::jsonb,
  'sales by day: gross, discounts, tax, total, refunded, net');
select is(
  public.run_report('sales_by_period', jsonb_build_object('filters', jsonb_build_object(
    'from', private.local_date(now()) - 6, 'to', private.local_date(now()))))
    -> 'rows' -> 6 ->> 'net',
  '50.97', 'without a location filter only the stores you work at count');
select is(jsonb_array_length(pg_temp.r('sales_by_period', jsonb_build_object('from', private.local_date(now()) - 13))),
  14, 'empty days are listed too');
select is(jsonb_array_length(public.run_report('sales_by_period',
    '{"filters":{"from":"2026-11-30","to":"2026-12-13","group":"week"},"limit":10}') -> 'rows'),
  2, 'two weeks, Monday to Sunday');
select is(jsonb_array_length(public.run_report('sales_by_period',
    '{"filters":{"from":"2026-01-15","to":"2026-03-02","group":"month"},"limit":10}') -> 'rows'),
  3, 'three months');
select is(private.report_bucket('2026-12-27', 'week'), '2026-12-21'::date, 'weeks start on Monday');

select is((select count(*)::integer from jsonb_array_elements(pg_temp.r('sales_by_hour'))), 24, 'every hour of the day');
select is((select sum((x ->> 'net')::numeric) from jsonb_array_elements(pg_temp.r('sales_by_hour')) x), 50.97,
  'hours add up to the day');

select is(pg_temp.r('sales_by_location') -> 0 ->> 'label', 'zz Reports Store', 'by location');
select is(pg_temp.r('sales_by_register') -> 0 ->> 'sub', 'zz Reports Store', 'by till, with its store');

select is((pg_temp.row(pg_temp.r('sales_by_staff'), 'label', 'zz90 Alice') ->> 'net')::numeric, 29.00,
  'by seller: Alice 22 - 11 refunded + 18');
select is((pg_temp.row(pg_temp.r('sales_by_staff'), 'label', 'zz90 Bea') ->> 'net')::numeric, 21.97, 'Bea sold the oil');
select is(jsonb_array_length(pg_temp.r('sales_by_staff', '{"staff_id":"c9000000-0000-0000-0000-0000000000bb"}')), 1,
  'the staff filter picks the seller');

select is(pg_temp.r('sales_by_product') -> 0 ->> 'label', 'zz90 Oil', 'by product, best first');
select is(pg_temp.row(pg_temp.r('sales_by_product'), 'label', 'zz90 Shampoo') - 'key' - 'label' - 'lines' - 'sales'
            - 'avg_ticket' - 'product_type' - 'gross' - 'discounts' - 'total' - 'tax',
  '{"sub": "zz90 Color", "items": 2, "refunded_items": 1, "refunded": 11, "net": 11}'::jsonb,
  'shampoo: 2 sold, 1 back');
select is(pg_temp.row(pg_temp.r('sales_by_variant'), 'sub', 'ZZ90-CUT') ->> 'net', '18', 'by variant, with the SKU');

select is(pg_temp.r('sales_by_category', '{"category_id":"a9000000-0000-0000-0000-0000000000c1"}'),
  jsonb_build_array(pg_temp.row(pg_temp.r('sales_by_category'), 'label', 'zz90 Hair > zz90 Color')),
  'a category filter takes its subcategories');
select is(pg_temp.row(pg_temp.r('sales_by_category'), 'label', 'No category') ->> 'net', '39.97',
  'items without a category');

select is(pg_temp.row(pg_temp.r('sales_by_payment_method'), 'key', 'cash') - 'key' - 'label',
  '{"payments": 1, "sales": 1, "received": 50, "change": 6, "refunded": 0, "net": 44}'::jsonb,
  'cash: $50 in, $6 back as change');
select is(pg_temp.row(pg_temp.r('sales_by_payment_method'), 'key', 'card') ->> 'net', '7', 'card: $18 in, $11 refunded');

select is(pg_temp.row(pg_temp.r('tenders'), 'key', 'ZZR:cash') - 'key',
  '{"currency": "ZZR", "method": "cash", "payments": 0, "received": 0, "change": 600000, "refunded": 0,
    "net": -600000, "net_base": -6}'::jsonb,
  'tenders per currency: the change in pounds');
select is(pg_temp.r('tenders', '{"currency":"USD"}') -> 0 ->> 'currency', 'USD', 'the currency filter');

select is(jsonb_array_length(pg_temp.r('discounts')), 2, 'two discounted sales');
select is(pg_temp.row(pg_temp.r('discounts'), 'sale_id', 'd9000000-0000-0000-0000-000000000002') ->> 'cart_discount',
  '2', 'the cart discount');
select is(pg_temp.r('voids') -> 0 ->> 'reason', 'zz90 wrong item', 'the void is listed with its reason');
select is(pg_temp.r('voids') -> 0 ->> 'voided_by', 'zz90 Manager', '... and who voided');
select is((pg_temp.r('refunds') -> 0) - 'key' - 'refund_id' - 'created_at' - 'sale_id' - 'approved_by' - 'location' - 'number',
  '{"sale_number": "ZRP-000002", "staff": "zz90 Manager", "reason": "zz90 changed mind", "items": 1, "restocked": 1,
    "total": 11, "tax": 1, "paid_out": 11, "rounding": 0, "methods": "card"}'::jsonb,
  'the refund');

-- ---------------------------------------------------------------------------
-- Currency
-- ---------------------------------------------------------------------------
select is((pg_temp.r('rounding') -> 0) - 'key' - 'period',
  '{"rounded_sales": 1, "sales_rounding": 0.03, "refunds_rounding": 0, "net": 0.03}'::jsonb,
  'cash rounding kept 3 cents');
reset role;
insert into public.exchange_rates (currency_code, rate, note) values ('ZZR', 105000, 'zz90 up');
set local role authenticated;
select pg_temp.as_manager();
select is(pg_temp.r('rate_history', jsonb_build_object('currency', 'ZZR', 'from', private.local_date(now()) - 2))
            -> 0 ->> 'change_pct', '5', 'rate history with the change');

-- ---------------------------------------------------------------------------
-- Profit and tax (reports.financial)
-- ---------------------------------------------------------------------------
select pg_temp.as_finance();
select is(pg_temp.row(pg_temp.r('profit_by_product'), 'label', 'zz90 Shampoo') - 'key' - 'label' - 'sub',
  '{"quantity": 1, "revenue": 10, "cost": 4, "margin": 6, "margin_pct": 60}'::jsonb,
  'profit: revenue before tax after refunds, cost of what stayed sold');
select is(pg_temp.row(pg_temp.r('profit_by_product'), 'label', 'zz90 Oil') ->> 'margin', '9.97', 'oil margin');
select is(pg_temp.r('profit_by_period') -> 0 ->> 'margin', '32.33', 'profit per day: 10 + 19.97 + 16.36 - 14');
select is((pg_temp.r('tax_collected') -> 0) - 'key' - 'period' - 'tax_rate',
  '{"rate_label": "10%", "sales_ex_tax": 56.33, "tax": 5.64, "refunded_ex_tax": 10, "refunded_tax": 1, "net_tax": 4.64}'::jsonb,
  'tax collected less tax refunded');

-- ---------------------------------------------------------------------------
-- Inventory
-- ---------------------------------------------------------------------------
select pg_temp.as_manager();
select is((select array_agg(x ->> 'category' || '=' || (x ->> 'value') order by x ->> 'category')
             from jsonb_array_elements(pg_temp.r('stock_value')) x),
  array['No category=10', 'zz90 Hair=32', 'zz90 Hair > zz90 Color=68'],
  'stock value per category: 1 oil, 17 shampoo, 4 masks at cost');
select is(pg_temp.r('low_stock') -> 0 ->> 'label', 'zz90 Oil', 'oil is under its reorder point');
select is(jsonb_array_length(pg_temp.r('low_stock')), 1, 'only the oil');
select is((pg_temp.r('dead_stock', '{"days":90}') -> 0) - 'key' - 'variant_id' - 'product_id' - 'in_stock_since' - 'last_sold_at',
  '{"label": "zz90 Mask", "sku": "ZZ90-MASK", "category": "zz90 Hair", "location": "zz Reports Store", "on_hand": 4,
    "value": 32, "days_since_sale": null}'::jsonb,
  'dead stock: in stock 120 days, never sold');
select is(jsonb_array_length(pg_temp.r('dead_stock', '{"days":200}')), 0, 'not dead within 200 days');
select is((pg_temp.r('transfer_variance') -> 0) - 'key' - 'transfer_id' - 'number' - 'received_at' - 'sku',
  '{"from_location": "zz Reports Store", "to_location": "zz Reports Other", "label": "zz90 Shampoo",
    "sent": 2, "received": 1, "difference": -1, "value": -4, "note": "zz90 one broke"}'::jsonb,
  'transfer variance at the sent cost');
select is(pg_temp.r('count_variance') -> 0 ->> 'value', '-8', 'count variance: one mask missing');

select pg_temp.as_viewer();
select is(pg_temp.r('dead_stock', '{"days":90}') -> 0 -> 'value', 'null'::jsonb, 'no cost without products.view_cost');
select throws_ok($$ select public.run_report('stock_value') $$, '42501', null, 'stock value needs costs');

-- ---------------------------------------------------------------------------
-- Clients
-- ---------------------------------------------------------------------------
select pg_temp.as_manager();
select is((select array_agg((x ->> 'client') || '=' || (x ->> 'net')) from jsonb_array_elements(pg_temp.r('top_clients')) x),
  array['zz90 Nour=32.97', 'zz90 Rami=18'], 'top clients by net');
select is((pg_temp.r('new_vs_returning') -> 0) - 'key' - 'period',
  '{"new_clients": 1, "returning_clients": 1, "client_sales": 2, "walk_in_sales": 0,
    "new_net": 32.97, "returning_net": 18, "walk_in_net": 0}'::jsonb,
  'Nour is new today, Rami came back');
select is((select count(*)::integer from jsonb_array_elements(pg_temp.r('lapsed_clients', '{"days":60}')) x
            where x ->> 'client' like 'zz90%'), 1, 'one test client lapsed for 60 days');
select is((select x ->> 'days_since' from jsonb_array_elements(pg_temp.r('lapsed_clients', '{"days":60}')) x
            where x ->> 'client' = 'zz90 Lapsed'),
          -- in local days: 99 for an hour each night when 100 days ago was summer time
          (private.local_date(now()) - private.local_date(now() - interval '100 days'))::text,
          '... 100 days ago');

-- ---------------------------------------------------------------------------
-- Staff
-- ---------------------------------------------------------------------------
select is(pg_temp.row(pg_temp.r('commissions'), 'staff', 'zz90 Alice') - 'key' - 'staff_id' - 'staff' - 'lines' - 'sales',
  '{"earned": 4.64, "reversed": -2, "net": 2.64, "paid": 0, "unpaid": 2.64}'::jsonb,
  'commissions: 2.00 + 1.64 + 1.00, less the refund and the void');
select is(pg_temp.row(pg_temp.r('commissions'), 'staff', 'zz90 Bea') ->> 'net', '2', 'Bea: 10% of 19.97');
select is((pg_temp.r('hours', jsonb_build_object('from', private.local_date(now()) - 2)) -> 0)
            - 'key' - 'staff_id' - 'staff',
  '{"shifts": 2, "open_shifts": 0, "days": 2, "minutes": 1050, "hours": 17.5, "regular_hours": 15.5,
    "overtime_hours": 2}'::jsonb,
  'hours: 10 h + 7.5 h, 2 h over 8 a day');
select throws_ok($$ select public.run_report('payroll_summary') $$, '42501', null, 'payroll needs payroll or finance rights');

-- ---------------------------------------------------------------------------
-- Cash
-- ---------------------------------------------------------------------------
select is((select array_agg((x ->> 'currency') || ' ' || (x ->> 'expected') || '/' || (x ->> 'counted') order by x ->> 'currency')
             from jsonb_array_elements(pg_temp.r('register_sessions')) x where x ->> 'currency' in ('USD', 'ZZR')),
  array['USD 100/99', 'ZZR 400000/400000'], 'the session per currency: expected and counted');
select is((pg_temp.r('cash_over_short', '{"currency":"USD"}') -> 0) - 'key' - 'location' - 'expected' - 'counted',
  '{"currency": "USD", "sessions": 1, "sessions_over": 0, "sessions_short": 1, "over": 0, "short": -1, "net": -1}'::jsonb,
  'one dollar short');

-- ---------------------------------------------------------------------------
-- Paging, sorting, totals, CSV
-- ---------------------------------------------------------------------------
select is(
  public.run_report('sales_by_product', jsonb_build_object(
    'filters', jsonb_build_object('from', private.local_date(now()), 'to', private.local_date(now()),
                                  'location_id', 'f9000000-0000-0000-0000-000000000001'),
    'sort', 'net', 'desc', false, 'offset', 1, 'limit', 1, 'totals', '["net","items"]'::jsonb)) - 'rows',
  '{"total": 3, "totals": {"net": 50.97, "items": 4}}'::jsonb, 'count and totals cover every row');
select is(
  public.run_report('sales_by_product', jsonb_build_object(
    'filters', jsonb_build_object('from', private.local_date(now()), 'to', private.local_date(now()),
                                  'location_id', 'f9000000-0000-0000-0000-000000000001'),
    'sort', 'net', 'offset', 1, 'limit', 1)) -> 'rows' -> 0 ->> 'label',
  'zz90 Cut', 'sorted on the server, numbers as numbers (11 < 18 < 21.97), one page');

select is(private.csv_cell('=1+1'), '''=1+1', 'CSV: formulas are defused');
select is(private.csv_cell('a,"b"'), '"a,""b"""', 'CSV: quotes and commas');
select is(
  public.report_csv('discounts', jsonb_build_object(
    'filters', jsonb_build_object('from', private.local_date(now()), 'to', private.local_date(now()),
                                  'location_id', 'f9000000-0000-0000-0000-000000000001'),
    'sort', 'number',
    'columns', '[{"key":"number","label":"Sale"},{"key":"cashier","label":"Cashier, till"},{"key":"discounts","label":"Discount"}]'::jsonb)),
  E'\uFEFFSale,"Cashier, till",Discount\r\nZRP-000002,zz90 Alice,0.03\r\nZRP-000003,zz90 Alice,2\r\n',
  'CSV of the whole filtered result, in order');
select throws_ok($$ select public.report_csv('discounts', '{}') $$, '22023', 'Pick the columns to export.',
  'CSV needs columns');

-- ---------------------------------------------------------------------------
-- Dashboard
-- ---------------------------------------------------------------------------
select is(public.dashboard('f9000000-0000-0000-0000-000000000001') -> 'sales' -> 'today',
  '{"sales": 2, "items": 4, "net": 50.97, "discounts": 2.03}'::jsonb, 'dashboard: today''s sales');
select is(public.dashboard('f9000000-0000-0000-0000-000000000001') -> 'top_sellers' -> 0 ->> 'label', 'zz90 Oil',
  'top sellers');
select is(public.dashboard('f9000000-0000-0000-0000-000000000001') -> 'low_stock' ->> 'count', '1', 'low-stock alerts');
select is(public.dashboard('f9000000-0000-0000-0000-000000000001') -> 'tills' -> 0 ->> 'register', 'zz Reports Counter',
  'tills at the store (closed now)');
select is(public.dashboard('f9000000-0000-0000-0000-000000000001') -> 'tills' -> 0 -> 'session_id', 'null'::jsonb,
  '... with no open session');

select pg_temp.as_a();
select ok(not (public.dashboard() ? 'sales'), 'a cashier''s dashboard has no sales figures');
select ok(public.dashboard() ? 'rates', '... but has the rates');
select pg_temp.act_as(array['reports.view'], 'c9000000-0000-0000-0000-0000000000cc');
select throws_ok($$ select public.dashboard() $$, '42501', 'Missing permission: dashboard.view', 'dashboard.view');

select * from finish();
rollback;
