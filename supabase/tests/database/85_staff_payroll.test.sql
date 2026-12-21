-- Phase 8: time clock, timesheets, commissions, payroll runs.
-- The same numbers are used by the unit tests in src/payroll/payroll.test.js.
begin;

create extension if not exists pgtap with schema extensions;

select plan(103);

create or replace function pg_temp.act_as(p_permissions text[], p_staff uuid)
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', 'c0000000-0000-0000-0000-000000000085', 'role', 'authenticated',
    'app_permissions', p_permissions, 'location_ids', array['f8500000-0000-0000-0000-000000000001'],
    'staff_id', p_staff
  )::text, true);
$$;

-- A: cashier / stylist (staff role), B: stylist (staff role), M: manager, P: runs payroll
create or replace function pg_temp.as_a() returns void language sql as $$
  select pg_temp.act_as((select permissions from public.roles where key = 'staff'), 'c8500000-0000-0000-0000-0000000000aa');
$$;
create or replace function pg_temp.as_b() returns void language sql as $$
  select pg_temp.act_as((select permissions from public.roles where key = 'staff'), 'c8500000-0000-0000-0000-0000000000bb');
$$;
create or replace function pg_temp.as_manager() returns void language sql as $$
  select pg_temp.act_as((select permissions from public.roles where key = 'manager'), 'c8500000-0000-0000-0000-0000000000cc');
$$;
create or replace function pg_temp.as_payroll() returns void language sql as $$
  select pg_temp.act_as(array['payroll.run', 'payroll.view', 'time.manage', 'staff.view'],
                        'c8500000-0000-0000-0000-0000000000cc');
$$;

create or replace function pg_temp.commission(p_staff uuid, p_sale uuid default null)
returns numeric language sql security definer as $$
  select coalesce(sum(amount), 0) from public.commission_entries
   where staff_id = p_staff and (p_sale is null or sale_id = p_sale);
$$;

create or replace function pg_temp.line(p_sale uuid, p_line integer)
returns uuid language sql security definer as $$
  select id from public.sale_items where sale_id = p_sale and line_no = p_line;
$$;

create or replace function pg_temp.pay_line(p_run uuid, p_staff uuid)
returns public.payroll_lines language sql security definer as $$
  select * from public.payroll_lines where run_id = p_run and staff_id = p_staff and deleted_at is null;
$$;

create or replace function pg_temp.run(p_run uuid)
returns public.payroll_runs language sql security definer as $$
  select * from public.payroll_runs where id = p_run;
$$;

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;

-- ---------------------------------------------------------------------------
-- Fixtures (as the system). The dev project has real data: other people are set
-- inactive and other runs, rules, shifts and adjustments are put aside here.
-- ---------------------------------------------------------------------------
update public.business
   set allow_negative_stock = true, tax_enabled = true, prices_include_tax = true, require_discount_reason = false,
       timezone = 'Asia/Beirut', overtime_period = 'day', overtime_after_hours = 8, overtime_multiplier = 1.5
 where singleton;

update public.staff set status = 'inactive' where status = 'active';
update public.payroll_runs set deleted_at = now() where deleted_at is null;
update public.commission_rules set deleted_at = now() where deleted_at is null;
update public.time_entries set deleted_at = now() where deleted_at is null;
update public.pay_adjustments set deleted_at = now() where deleted_at is null;
update public.staff_pay set deleted_at = now() where deleted_at is null;

insert into public.currencies (code, name, symbol, decimals, cash_rounding, is_base)
values ('ZZP', 'Test Pound', 'TP', 0, 5000, false);
insert into public.exchange_rates (currency_code, rate, note) values ('ZZP', 89500, 'test');

insert into public.locations (id, name, code, type) values
  ('f8500000-0000-0000-0000-000000000001', 'zz Payroll Test Store', 'ZPY', 'store'),
  ('f8500000-0000-0000-0000-000000000002', 'zz Payroll Other Store', 'ZPO', 'store');
insert into public.registers (id, location_id, name) values
  ('f8510000-0000-0000-0000-000000000001', 'f8500000-0000-0000-0000-000000000001', 'zz Payroll Counter');
insert into private.register_tokens (register_id, token_hash) values
  ('f8510000-0000-0000-0000-000000000001', encode(extensions.digest('zz-payroll-token', 'sha256'), 'hex'));

insert into public.staff (id, first_name, role_id, location_ids) values
  ('c8500000-0000-0000-0000-0000000000aa', 'zz85 Alice', (select id from public.roles where key = 'staff'),
   array['f8500000-0000-0000-0000-000000000001']::uuid[]),
  ('c8500000-0000-0000-0000-0000000000bb', 'zz85 Bea', (select id from public.roles where key = 'staff'),
   array['f8500000-0000-0000-0000-000000000001']::uuid[]),
  ('c8500000-0000-0000-0000-0000000000cc', 'zz85 Manager', (select id from public.roles where key = 'manager'),
   array['f8500000-0000-0000-0000-000000000001']::uuid[]),
  ('c8500000-0000-0000-0000-0000000000dd', 'zz85 Elsewhere', (select id from public.roles where key = 'staff'),
   array['f8500000-0000-0000-0000-000000000002']::uuid[]);

insert into private.staff_pins (staff_id, pin_hash) values
  ('c8500000-0000-0000-0000-0000000000aa', extensions.crypt('850417', extensions.gen_salt('bf', 4))),
  ('c8500000-0000-0000-0000-0000000000dd', extensions.crypt('850418', extensions.gen_salt('bf', 4)));

-- hourly, nothing in February 2020: no line in that run
insert into public.staff_pay (staff_id, pay_type, hourly_rate)
values ('c8500000-0000-0000-0000-0000000000dd', 'hourly', 7);

insert into public.tax_classes (id, name, rate) values ('a8500000-0000-0000-0000-0000000000f1', 'zz85 VAT', 10);

insert into public.categories (id, name) values ('a8500000-0000-0000-0000-0000000000c1', 'zz85 Hair');
insert into public.categories (id, parent_id, name) values
  ('a8500000-0000-0000-0000-0000000000c2', 'a8500000-0000-0000-0000-0000000000c1', 'zz85 Color');

insert into public.products (id, type, name, track_stock, category_id, tax_class_id) values
  ('a8500000-0000-0000-0000-000000000001', 'product', 'zz85 Shampoo', true, 'a8500000-0000-0000-0000-0000000000c2',
   'a8500000-0000-0000-0000-0000000000f1'),
  ('a8500000-0000-0000-0000-000000000002', 'product', 'zz85 Oil', true, null, 'a8500000-0000-0000-0000-0000000000f1'),
  ('a8500000-0000-0000-0000-000000000003', 'product', 'zz85 Mask', true, null, 'a8500000-0000-0000-0000-0000000000f1');

insert into public.product_variants (id, product_id, sku, price, cost) values
  ('e8500000-0000-0000-0000-000000000001', 'a8500000-0000-0000-0000-000000000001', 'ZZ85-SH', 11.10, 4),
  ('e8500000-0000-0000-0000-000000000002', 'a8500000-0000-0000-0000-000000000002', 'ZZ85-OIL', 25, 10),
  ('e8500000-0000-0000-0000-000000000003', 'a8500000-0000-0000-0000-000000000003', 'ZZ85-MASK', 20, 8);

set local role authenticated;

-- ---------------------------------------------------------------------------
-- Pure math (same numbers as src/payroll/payroll.test.js)
-- ---------------------------------------------------------------------------
select is(private.split_overtime('[{"date":"2020-02-03","minutes":480},{"date":"2020-02-04","minutes":600}]', 'day', 8),
  '{"regular": 960, "overtime": 120}'::jsonb, 'overtime per day');
select is(private.split_overtime('[{"date":"2020-02-03","minutes":480},{"date":"2020-02-04","minutes":600}]', 'week', 40),
  '{"regular": 1080, "overtime": 0}'::jsonb, 'overtime per week: under the threshold');
select is(private.split_overtime('[{"date":"2020-02-07","minutes":600},{"date":"2020-02-10","minutes":600}]', 'week', 8),
  '{"regular": 960, "overtime": 240}'::jsonb, 'weeks run Monday to Sunday');
select is(private.commission_amount('percent', 10, 3, 30.27, 2), 3.03, 'commission: 10% of the line before tax');
select is(private.commission_amount('fixed', 2, 2, 45.45, 2), 4.00, 'commission: fixed per item');
select is(private.commission_share(3.03, 1, 3, 2), 1.01, 'reversal: share by quantity');
select is(private.commission_share(2.02, 2, 2, 2), 2.02, 'reversal: the last units take the rest');
select is(private.month_fraction('2020-02-01', '2020-02-29'), 1.000000, 'a full month');
select is(private.month_fraction('2026-12-01', '2026-12-15'), 0.483871, 'half of December');
select is(private.month_fraction('2026-11-16', '2026-12-15'), 0.983871, 'across two months');
select is((private.pay_line('{"pay_type":"hourly","hourly_rate":5,"multiplier":1.5,"regular_minutes":960,
    "overtime_minutes":120,"bonuses":10,"advances":10,"decimals":2}') ->> 'net')::numeric, 95.00,
  'hourly: 80 + 15 overtime + 10 bonus - 10 advance');
select is((private.pay_line('{"pay_type":"salary","salary":900,"month_fraction":1,"overtime_rate":6,
    "regular_minutes":480,"overtime_minutes":90,"deductions":25,"decimals":2}') ->> 'gross')::numeric, 909.00,
  'salary: 900 + 9 overtime at its own rate');
select is((private.pay_line('{"pay_type":"salary","salary":900,"month_fraction":0.483871,"decimals":2}') ->> 'base_pay')::numeric,
  435.48, 'salary pro rata');

-- ---------------------------------------------------------------------------
-- Commission rules: who can set them, one per target
-- ---------------------------------------------------------------------------
select pg_temp.as_manager();
select throws_ok(
  $$ insert into public.commission_rules (scope, category_id, rate_type, rate)
     values ('category', 'a8500000-0000-0000-0000-0000000000c1', 'percent', 10) $$,
  '42501', null, 'a manager without payroll.run can''t set rules');

select pg_temp.as_payroll();
insert into public.commission_rules (scope, category_id, rate_type, rate)
values ('category', 'a8500000-0000-0000-0000-0000000000c1', 'percent', 10);
insert into public.commission_rules (scope, product_id, rate_type, rate)
values ('product', 'a8500000-0000-0000-0000-000000000002', 'fixed', 2);
insert into public.commission_rules (scope, staff_id, rate_type, rate)
values ('staff', 'c8500000-0000-0000-0000-0000000000bb', 'percent', 5);
select throws_ok(
  $$ insert into public.commission_rules (scope, product_id, rate_type, rate)
     values ('product', 'a8500000-0000-0000-0000-000000000002', 'percent', 3) $$,
  '23505', 'This product already has a commission rule. Edit that one.', 'one rule per product');
select throws_ok(
  $$ insert into public.commission_rules (scope, rate_type, rate) values ('default', 'percent', 120) $$,
  '23514', null, 'a percentage is at most 100');
select is((select count(*) from public.commission_rule_list where search like '%zz85%'), 3::bigint,
  'the rules list names what they apply to');

-- ---------------------------------------------------------------------------
-- Sale S1 (by A): 3 shampoo (A) 33.30, 2 oil (A) 50.00, 1 mask (B) 20.00 = 103.30, 10% VAT included
-- ---------------------------------------------------------------------------
select pg_temp.as_a();
select public.open_register_session('zz-payroll-token', '[{"currency":"USD","amount":20}]');
select is(
  public.complete_sale('zz-payroll-token', jsonb_build_object(
    'id', 'd8500000-0000-0000-0000-000000000001',
    'items', '[{"variant_id":"e8500000-0000-0000-0000-000000000001","quantity":3},
               {"variant_id":"e8500000-0000-0000-0000-000000000002","quantity":2},
               {"variant_id":"e8500000-0000-0000-0000-000000000003","quantity":1,"staff_id":"c8500000-0000-0000-0000-0000000000bb"}]'::jsonb,
    'payments', '[{"method":"card","currency":"USD","amount":103.30}]'::jsonb,
    'expected_total', 103.30)) ->> 'number',
  'ZPY-000001', 'sale S1 completed');

select is((select amount from public.commission_entries
            where sale_item_id = pg_temp.line('d8500000-0000-0000-0000-000000000001', 1)), 3.0300,
  'shampoo: 10% of 30.27 (33.30 less 3.03 VAT) from the parent category''s rule');
select is((select rule_scope from public.commission_entries
            where sale_item_id = pg_temp.line('d8500000-0000-0000-0000-000000000001', 1)), 'category',
  'the rule is recorded on the entry');
select is((select amount from public.commission_entries
            where sale_item_id = pg_temp.line('d8500000-0000-0000-0000-000000000001', 2)), 4.0000,
  'oil: the product rule, 2 per item');
select is(pg_temp.commission('c8500000-0000-0000-0000-0000000000bb', 'd8500000-0000-0000-0000-000000000001'), 0.9100,
  'mask sold by B: B''s default 5% of 18.18');
select is(pg_temp.commission('c8500000-0000-0000-0000-0000000000aa'), 7.0300, 'A earned 7.03');
select is((select count(*) from public.commission_entry_list), 2::bigint, 'A sees only their own entries');

select pg_temp.as_b();
select is((select sum(amount) from public.commission_entry_list), 0.9100, 'B sees only theirs');

-- ---------------------------------------------------------------------------
-- Refunds: per line, by quantity (two lines in one refund), the last units take the rest
-- ---------------------------------------------------------------------------
select pg_temp.as_manager();
select public.refund_sale(jsonb_build_object(
  'id', 'd8510000-0000-0000-0000-000000000001', 'sale_id', 'd8500000-0000-0000-0000-000000000001', 'reason', 'zz85',
  'items', jsonb_build_array(
    jsonb_build_object('sale_item_id', pg_temp.line('d8500000-0000-0000-0000-000000000001', 1), 'quantity', 1),
    jsonb_build_object('sale_item_id', pg_temp.line('d8500000-0000-0000-0000-000000000001', 2), 'quantity', 1)),
  'payments', '[{"method":"card","currency":"USD","amount":36.10}]'::jsonb, 'expected_total', 36.10), 'zz-payroll-token');
select is((select amount from public.commission_entries
            where refund_id = 'd8510000-0000-0000-0000-000000000001'
              and sale_item_id = pg_temp.line('d8500000-0000-0000-0000-000000000001', 1)), -1.0100,
  'one of three shampoos: -1.01');
select is((select amount from public.commission_entries
            where refund_id = 'd8510000-0000-0000-0000-000000000001'
              and sale_item_id = pg_temp.line('d8500000-0000-0000-0000-000000000001', 2)), -2.0000,
  'one of two oils: -2.00');

select public.refund_sale(jsonb_build_object(
  'id', 'd8510000-0000-0000-0000-000000000002', 'sale_id', 'd8500000-0000-0000-0000-000000000001', 'reason', 'zz85',
  'items', jsonb_build_array(
    jsonb_build_object('sale_item_id', pg_temp.line('d8500000-0000-0000-0000-000000000001', 1), 'quantity', 2)),
  'payments', '[{"method":"card","currency":"USD","amount":22.20}]'::jsonb, 'expected_total', 22.20), 'zz-payroll-token');
select is((select amount from public.commission_entries where refund_id = 'd8510000-0000-0000-0000-000000000002'),
  -2.0200, 'the last two shampoos take what''s left');
select is((select sum(amount) from public.commission_entries
            where sale_item_id = pg_temp.line('d8500000-0000-0000-0000-000000000001', 1)), 0.0000,
  'a fully refunded line carries nothing');

-- ---------------------------------------------------------------------------
-- Seller edits: oil A -> B (fixed rule, 1 left), mask B -> A (A has no rule)
-- ---------------------------------------------------------------------------
select public.edit_sale('d8500000-0000-0000-0000-000000000001', jsonb_build_object('lines', jsonb_build_array(
  jsonb_build_object('id', pg_temp.line('d8500000-0000-0000-0000-000000000001', 2), 'staff_id', 'c8500000-0000-0000-0000-0000000000bb'),
  jsonb_build_object('id', pg_temp.line('d8500000-0000-0000-0000-000000000001', 3), 'staff_id', 'c8500000-0000-0000-0000-0000000000aa'))),
  'zz85 wrong seller');
select is((select amount from public.commission_entries
            where kind = 'reassign_out' and staff_id = 'c8500000-0000-0000-0000-0000000000aa'), -2.0000,
  'A loses what the oil line still carried');
select is((select amount from public.commission_entries
            where kind = 'reassign_in' and staff_id = 'c8500000-0000-0000-0000-0000000000bb'), 2.0000,
  'B gets the oil left unrefunded under B''s rule');
select is((select count(*) from public.commission_entries
            where kind = 'reassign_in' and staff_id = 'c8500000-0000-0000-0000-0000000000aa'), 0::bigint,
  'A has no rule for the mask: nothing comes in');
select is(pg_temp.commission('c8500000-0000-0000-0000-0000000000aa'), 0.0000, 'A: shampoo and oil all reversed');
select is(pg_temp.commission('c8500000-0000-0000-0000-0000000000bb'), 2.0000, 'B: the oil, not the mask');

-- ---------------------------------------------------------------------------
-- Voids reverse everything; sales before commissions started never earn
-- ---------------------------------------------------------------------------
select pg_temp.as_a();
select public.complete_sale('zz-payroll-token', jsonb_build_object(
  'id', 'd8500000-0000-0000-0000-000000000002',
  'items', '[{"variant_id":"e8500000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
  'payments', '[{"method":"card","currency":"USD","amount":11.10}]'::jsonb));
select is(pg_temp.commission('c8500000-0000-0000-0000-0000000000aa', 'd8500000-0000-0000-0000-000000000002'), 1.0100,
  'sale S2: 10% of 10.09');
select pg_temp.as_manager();
select public.void_sale('d8500000-0000-0000-0000-000000000002', 'zz85 void');
select is((select amount from public.commission_entries where sale_id = 'd8500000-0000-0000-0000-000000000002'
            and kind = 'void'), -1.0100, 'the void takes it back');

reset role;
update private.payroll_settings set commissions_from = commissions_from + interval '100 years' where singleton;
set local role authenticated;
select pg_temp.as_a();
select public.complete_sale('zz-payroll-token', jsonb_build_object(
  'id', 'd8500000-0000-0000-0000-000000000003',
  'items', '[{"variant_id":"e8500000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
  'payments', '[{"method":"card","currency":"USD","amount":11.10}]'::jsonb));
select is((select count(*) from public.commission_entries where sale_id = 'd8500000-0000-0000-0000-000000000003'),
  0::bigint, 'sales before commissions started earn nothing');
reset role;
update private.payroll_settings set commissions_from = commissions_from - interval '100 years' where singleton;
set local role authenticated;

-- B earns 10% on a shampoo of S4 (kept for the payroll run)
select pg_temp.as_a();
select public.complete_sale('zz-payroll-token', jsonb_build_object(
  'id', 'd8500000-0000-0000-0000-000000000004',
  'items', '[{"variant_id":"e8500000-0000-0000-0000-000000000001","quantity":1,"staff_id":"c8500000-0000-0000-0000-0000000000bb"}]'::jsonb,
  'payments', '[{"method":"card","currency":"USD","amount":11.10}]'::jsonb));

select pg_temp.as_manager();
select is((select net from public.commission_summary(null, null, 'f8500000-0000-0000-0000-000000000001')
            where staff_name = 'zz85 Bea'), 3.0100, 'summary: B net 2.00 + 1.01');
select is((select earned from public.commission_summary(null, null, 'f8500000-0000-0000-0000-000000000001')
            where staff_name = 'zz85 Alice'), 8.0400, 'summary: A earned 3.03 + 4.00 + 1.01');
select is((select reversed from public.commission_summary(null, null, 'f8500000-0000-0000-0000-000000000001')
            where staff_name = 'zz85 Alice'), -8.0400, 'summary: and lost all of it');
select pg_temp.as_b();
select is((select count(*) from public.commission_summary()), 1::bigint, 'a stylist''s summary is their own');
select throws_ok(
  $$ update public.commission_entries set amount = 100 where staff_id = 'c8500000-0000-0000-0000-0000000000bb' $$,
  '42501', null, 'the ledger can''t be edited');

-- ---------------------------------------------------------------------------
-- Time clock at the till
-- ---------------------------------------------------------------------------
select is(public.till_time_clock('zz-payroll-token', 'c8500000-0000-0000-0000-0000000000aa', '000000', 'in') ->> 'message',
  'Wrong PIN.', 'a wrong PIN is refused');
reset role;
select is((select detail from public.sign_ins where staff_id = 'c8500000-0000-0000-0000-0000000000aa'
            order by id desc limit 1), 'Time clock', 'and logged');
set local role anon;
select is(public.till_time_clock('zz-payroll-token', 'c8500000-0000-0000-0000-0000000000dd', '850418') ->> 'message',
  'You don''t work at this location.', 'only people working at the till''s store');
select is(public.till_time_clock('zz-payroll-token', 'c8500000-0000-0000-0000-0000000000aa', '850417') ->> 'status',
  'out', 'no session needed: the PIN shows the status');
select is(public.till_time_clock('zz-payroll-token', 'c8500000-0000-0000-0000-0000000000aa', '850417', 'in') ->> 'status',
  'in', 'clock in');
select is(public.till_time_clock('zz-payroll-token', 'c8500000-0000-0000-0000-0000000000aa', '850417', 'in') ->> 'ok',
  'false', 'not twice');
select is(public.till_time_clock('zz-payroll-token', 'c8500000-0000-0000-0000-0000000000aa', '850417', 'break_start') ->> 'status',
  'break', 'start a break');
select is(public.till_time_clock('zz-payroll-token', 'c8500000-0000-0000-0000-0000000000aa', '850417', 'break_start') ->> 'message',
  'You''re already on a break.', 'one break at a time');
select is(public.till_time_clock('zz-payroll-token', 'c8500000-0000-0000-0000-0000000000aa', '850417', 'break_end') ->> 'status',
  'in', 'end the break');
select is(public.till_time_clock('zz-payroll-token', 'c8500000-0000-0000-0000-0000000000aa', '850417', 'out') ->> 'status',
  'out', 'clock out');
select is(public.till_time_clock('zz-payroll-token', 'c8500000-0000-0000-0000-0000000000aa', '850417', 'out') ->> 'message',
  'You''re not clocked in.', 'clocking out twice is refused');
reset role;
select is((select jsonb_array_length(breaks) from public.time_entries
            where staff_id = 'c8500000-0000-0000-0000-0000000000aa' and deleted_at is null and clock_out is not null),
  1, 'the shift kept its break');
select is((select source from public.time_entries
            where staff_id = 'c8500000-0000-0000-0000-0000000000aa' and deleted_at is null), 'till', 'from the till');
set local role authenticated;

-- ---------------------------------------------------------------------------
-- Manager corrections (Feb 2020, Beirut time)
-- ---------------------------------------------------------------------------
select pg_temp.as_a();
select throws_ok(
  $$ select public.save_time_entry('{"staff_id":"c8500000-0000-0000-0000-0000000000aa","location_id":"f8500000-0000-0000-0000-000000000001",
       "clock_in":"2020-02-03T09:00:00+02:00","clock_out":"2020-02-03T18:00:00+02:00"}', 'zz') $$,
  '42501', 'Missing permission: time.manage', 'staff can''t write their own time');

select pg_temp.as_manager();
select throws_ok(
  $$ select public.save_time_entry('{"staff_id":"c8500000-0000-0000-0000-0000000000aa","location_id":"f8500000-0000-0000-0000-000000000001",
       "clock_in":"2020-02-03T09:00:00+02:00","clock_out":"2020-02-03T18:00:00+02:00"}', ' ') $$,
  '22023', 'Say why the time is added or changed.', 'a reason is required');
select throws_ok(
  $$ select public.save_time_entry('{"staff_id":"c8500000-0000-0000-0000-0000000000aa","location_id":"f8500000-0000-0000-0000-000000000001",
       "clock_in":"2020-02-03T09:00:00+02:00","clock_out":"2020-02-03T18:00:00+02:00",
       "breaks":[{"start":"2020-02-03T08:00:00+02:00","end":"2020-02-03T08:30:00+02:00"}]}', 'zz85') $$,
  '22023', 'Breaks must be within the shift and end after they start.', 'breaks inside the shift');

insert into ids select 'a_mon', public.save_time_entry('{"staff_id":"c8500000-0000-0000-0000-0000000000aa",
  "location_id":"f8500000-0000-0000-0000-000000000001","clock_in":"2020-02-03T09:00:00+02:00",
  "clock_out":"2020-02-03T18:00:00+02:00","breaks":[{"start":"2020-02-03T13:00:00+02:00","end":"2020-02-03T14:00:00+02:00"}]}',
  'zz85 forgot to clock in');
insert into ids select 'a_tue', public.save_time_entry('{"staff_id":"c8500000-0000-0000-0000-0000000000aa",
  "location_id":"f8500000-0000-0000-0000-000000000001","clock_in":"2020-02-04T09:00:00+02:00",
  "clock_out":"2020-02-04T19:00:00+02:00","breaks":[{"start":"2020-02-04T13:00:00+02:00","end":"2020-02-04T13:30:00+02:00"}]}',
  'zz85 paper timesheet');
select public.save_time_entry('{"staff_id":"c8500000-0000-0000-0000-0000000000bb",
  "location_id":"f8500000-0000-0000-0000-000000000001","clock_in":"2020-02-05T08:00:00+02:00",
  "clock_out":"2020-02-05T17:30:00+02:00"}', 'zz85 paper timesheet');
insert into ids select 'b_extra', public.save_time_entry('{"staff_id":"c8500000-0000-0000-0000-0000000000bb",
  "location_id":"f8500000-0000-0000-0000-000000000001","clock_in":"2020-02-06T08:00:00+02:00",
  "clock_out":"2020-02-06T09:00:00+02:00"}', 'zz85 typo');

select throws_ok(
  $$ select public.save_time_entry('{"staff_id":"c8500000-0000-0000-0000-0000000000aa","location_id":"f8500000-0000-0000-0000-000000000001",
       "clock_in":"2020-02-03T17:00:00+02:00","clock_out":"2020-02-03T20:00:00+02:00"}', 'zz85') $$,
  '22023', 'This overlaps another shift of theirs (from 03 Feb 09:00).', 'shifts can''t overlap');

-- Tuesday corrected: 19:00 -> 19:30 (10h less a 30 min break = 600 min)
select public.save_time_entry(jsonb_build_object('id', (select id from ids where name = 'a_tue'),
  'clock_in', '2020-02-04T09:00:00+02:00', 'clock_out', '2020-02-04T19:30:00+02:00',
  'breaks', '[{"start":"2020-02-04T13:00:00+02:00","end":"2020-02-04T13:30:00+02:00"}]'::jsonb), 'zz85 left later');
select is((select correction_reason from public.time_entry_list where id = (select id from ids where name = 'a_tue')),
  'zz85 left later', 'the correction and its reason are stamped');
select is((select worked_minutes from public.time_entry_list where id = (select id from ids where name = 'a_tue')),
  600, 'worked minutes less breaks');
select pg_temp.act_as(array['audit.view'], 'c8500000-0000-0000-0000-0000000000cc');
select is((select count(*) from public.audit_log where table_name = 'time_entries'
            and record_id = (select id from ids where name = 'a_tue')), 0::bigint,
  'the history of a shift needs the right to see the shift, not only audit.view');
select pg_temp.act_as(array['audit.view', 'time.manage'], 'c8500000-0000-0000-0000-0000000000cc');
select is((select count(*) from public.audit_log where table_name = 'time_entries'
            and record_id = (select id from ids where name = 'a_tue')), 2::bigint, 'every version is in the history');
select pg_temp.as_manager();

select public.delete_time_entry((select id from ids where name = 'b_extra'), 'zz85 duplicate');
select is((select count(*) from public.time_entry_list where id = (select id from ids where name = 'b_extra')),
  0::bigint, 'a deleted shift leaves the list');

select is((select (s ->> 'total_minutes')::numeric from jsonb_array_elements(
             public.timesheet('2020-02-01', '2020-02-29', 'f8500000-0000-0000-0000-000000000001') -> 'staff') s
            where s ->> 'name' = 'zz85 Alice'), 1080::numeric, 'timesheet: A worked 18h');
select is((select (s ->> 'overtime')::numeric from jsonb_array_elements(
             public.timesheet('2020-02-01', '2020-02-29', 'f8500000-0000-0000-0000-000000000001') -> 'staff') s
            where s ->> 'name' = 'zz85 Alice'), 120::numeric, 'timesheet: 2h over 8h on Tuesday');

select pg_temp.as_a();
select is((select count(distinct staff_id) from public.time_entry_list), 1::bigint, 'staff see their own shifts only');
select is(jsonb_array_length(public.timesheet('2020-02-01', '2020-02-29') -> 'staff'), 1, 'and their own timesheet');

-- ---------------------------------------------------------------------------
-- Pay setup
-- ---------------------------------------------------------------------------
select pg_temp.as_manager();
select throws_ok(
  $$ insert into public.staff_pay (staff_id, pay_type, hourly_rate) values ('c8500000-0000-0000-0000-0000000000aa', 'hourly', 5) $$,
  '42501', null, 'pay setup needs payroll.run');

select pg_temp.as_payroll();
select throws_ok(
  $$ insert into public.staff_pay (staff_id, pay_type, hourly_rate, pay_split)
     values ('c8500000-0000-0000-0000-0000000000aa', 'hourly', 5,
             '[{"currency":"USD","percent":50},{"currency":"ZZP","percent":40}]') $$,
  '22023', 'The pay split adds up to 90%, not 100%.', 'a split adds up to 100%');
select throws_ok(
  $$ insert into public.staff_pay (staff_id, pay_type) values ('c8500000-0000-0000-0000-0000000000bb', 'salary') $$,
  '22023', 'Enter the monthly salary.', 'a salary needs an amount');
insert into public.staff_pay (staff_id, pay_type, hourly_rate, pay_split)
values ('c8500000-0000-0000-0000-0000000000aa', 'hourly', 5,
        '[{"currency":"USD","percent":50},{"currency":"ZZP","percent":50}]');
insert into public.staff_pay (staff_id, pay_type, salary, overtime_rate)
values ('c8500000-0000-0000-0000-0000000000bb', 'salary', 900, 6);

select pg_temp.as_b();
select is((select salary from public.staff_pay), 900.0000, 'staff see their own pay setup');
select is((select count(*) from public.staff_pay), 1::bigint, 'and nobody else''s');

-- adjustments: a bonus, an advance in TP (895,000 = 10.00), a deduction
select pg_temp.as_payroll();
insert into ids select 'a_bonus', public.save_pay_adjustment('{"staff_id":"c8500000-0000-0000-0000-0000000000aa",
  "kind":"bonus","effective_on":"2020-02-15","amount":10,"note":"zz85 bonus"}');
select public.save_pay_adjustment('{"staff_id":"c8500000-0000-0000-0000-0000000000aa",
  "kind":"advance","effective_on":"2020-02-10","currency":"ZZP","amount":895000,"note":"zz85 advance"}');
select public.save_pay_adjustment('{"staff_id":"c8500000-0000-0000-0000-0000000000bb",
  "kind":"deduction","effective_on":"2020-02-20","amount":25,"note":"zz85 broken dryer"}');
select is((select amount_base from public.pay_adjustment_list where note = 'zz85 advance'), 10.0000,
  'an advance in TP is converted at today''s rate');

-- ---------------------------------------------------------------------------
-- Payroll run P1: February 2020
-- ---------------------------------------------------------------------------
select pg_temp.as_manager();
select throws_ok($$ select public.create_payroll_run('2020-02-01', '2020-02-29') $$,
  '42501', 'Missing permission: payroll.run', 'payroll needs payroll.run');

select pg_temp.as_payroll();
insert into ids select 'p1', public.create_payroll_run('2020-02-01', '2020-02-29', 'zz85 February');
select is((pg_temp.run((select id from ids where name = 'p1'))).status, 'draft', 'a new run is a draft');
select is((select count(*) from public.payroll_lines where run_id = (select id from ids where name = 'p1')
            and deleted_at is null), 2::bigint, 'A and B only (no pay setup for the manager; nothing to pay the other hourly person)');
select throws_ok($$ select public.create_payroll_run('2020-02-15', '2020-03-15') $$,
  '22023', null, 'periods can''t overlap');

select is((pg_temp.pay_line((select id from ids where name = 'p1'), 'c8500000-0000-0000-0000-0000000000aa')).hours_pay,
  80.0000, 'A: 16h at 5.00');
select is((pg_temp.pay_line((select id from ids where name = 'p1'), 'c8500000-0000-0000-0000-0000000000aa')).overtime_pay,
  15.0000, 'A: 2h overtime at 7.50 (5.00 x 1.5)');
select is((pg_temp.pay_line((select id from ids where name = 'p1'), 'c8500000-0000-0000-0000-0000000000aa')).commissions,
  0.0000, 'A: no commission earned in February 2020');
select is((pg_temp.pay_line((select id from ids where name = 'p1'), 'c8500000-0000-0000-0000-0000000000aa')).net,
  95.0000, 'A: 80 + 15 + 10 bonus - 10 advance');
select is((pg_temp.pay_line((select id from ids where name = 'p1'), 'c8500000-0000-0000-0000-0000000000aa')).amounts,
  '[{"rate": 1, "amount": 47.50, "percent": 50, "currency": "USD", "amount_base": 47.50},
    {"rate": 89500, "amount": 4251250, "percent": 50, "currency": "ZZP", "amount_base": 47.50}]'::jsonb,
  'A is paid half in USD, half in TP');
select is((pg_temp.pay_line((select id from ids where name = 'p1'), 'c8500000-0000-0000-0000-0000000000bb')).net,
  884.0000, 'B: 900 salary + 9 overtime - 25');

select public.update_payroll_line((pg_temp.pay_line((select id from ids where name = 'p1'),
  'c8500000-0000-0000-0000-0000000000bb')).id, '{"base_pay":450,"note":"zz85 started mid-month"}');
select is((pg_temp.pay_line((select id from ids where name = 'p1'), 'c8500000-0000-0000-0000-0000000000bb')).net,
  434.0000, 'base pay set by hand');
select public.update_payroll_line((pg_temp.pay_line((select id from ids where name = 'p1'),
  'c8500000-0000-0000-0000-0000000000bb')).id, '{"base_pay":null}');
select is((pg_temp.pay_line((select id from ids where name = 'p1'), 'c8500000-0000-0000-0000-0000000000bb')).net,
  884.0000, 'and calculated again');
select is((pg_temp.run((select id from ids where name = 'p1'))).net_total, 979.0000, 'run total: 95 + 884');

-- editing an adjustment in a draft recalculates it
select public.save_pay_adjustment(jsonb_build_object('id', (select id from ids where name = 'a_bonus'),
  'kind', 'bonus', 'effective_on', '2020-02-15', 'amount', 20));
select is((pg_temp.pay_line((select id from ids where name = 'p1'), 'c8500000-0000-0000-0000-0000000000aa')).net,
  105.0000, 'a bigger bonus shows straight away');

select public.approve_payroll_run((select id from ids where name = 'p1'));
select is((pg_temp.run((select id from ids where name = 'p1'))).status, 'approved', 'approved');
select pg_temp.as_manager();
select throws_ok(
  $$ select public.save_time_entry(jsonb_build_object('id', (select id from ids where name = 'a_mon'),
       'clock_in', '2020-02-03T09:00:00+02:00', 'clock_out', '2020-02-03T19:00:00+02:00'), 'zz85') $$,
  '22023', null, 'time in an approved run is locked');
select pg_temp.as_payroll();
select throws_ok(
  $$ select public.save_pay_adjustment(jsonb_build_object('id', (select id from ids where name = 'a_bonus'),
       'kind', 'bonus', 'effective_on', '2020-02-15', 'amount', 30)) $$,
  '22023', null, 'so are its adjustments');
select public.reopen_payroll_run((select id from ids where name = 'p1'));
select is((pg_temp.run((select id from ids where name = 'p1'))).status, 'draft', 'reopened');
select public.approve_payroll_run((select id from ids where name = 'p1'));
select public.mark_payroll_run_paid((select id from ids where name = 'p1'));
select is((pg_temp.run((select id from ids where name = 'p1'))).status, 'paid', 'paid');
select throws_ok($$ select public.reopen_payroll_run((select id from ids where name = 'p1')) $$,
  '22023', 'Only an approved (not yet paid) run can be reopened.', 'a paid run stays paid');
select throws_ok($$ select public.delete_payroll_run((select id from ids where name = 'p1')) $$,
  '22023', null, 'and can''t be deleted');

select pg_temp.as_b();
select is((select net from public.payroll_lines), 884.0000, 'staff see their own payslip once paid');

-- ---------------------------------------------------------------------------
-- Payroll run P2: this month, with the commissions earned above
-- ---------------------------------------------------------------------------
select pg_temp.as_payroll();
insert into ids select 'p2', public.create_payroll_run(date_trunc('month', now())::date,
  (date_trunc('month', now()) + interval '1 month - 1 day')::date);
select is((pg_temp.pay_line((select id from ids where name = 'p2'), 'c8500000-0000-0000-0000-0000000000bb')).commissions,
  3.0100, 'B''s commissions are paid this month');
select is((pg_temp.pay_line((select id from ids where name = 'p2'), 'c8500000-0000-0000-0000-0000000000aa')).commissions,
  0.0000, 'A''s were all reversed');
select is((select count(*) from public.commission_entries where staff_id = 'c8500000-0000-0000-0000-0000000000bb'
            and payroll_run_id = (select id from ids where name = 'p2')), 4::bigint, 'the run claims the entries');
select is((select payroll_number from public.commission_entry_list
            where staff_id = 'c8500000-0000-0000-0000-0000000000bb' limit 1),
  (pg_temp.run((select id from ids where name = 'p2'))).number, 'statements show the run that pays them');
select is((select unpaid from public.commission_summary() where staff_name = 'zz85 Bea'), 3.0100,
  'still unpaid until the run is paid');

select public.delete_payroll_run((select id from ids where name = 'p2'));
select is((select count(*) from public.commission_entries where payroll_run_id = (select id from ids where name = 'p2')),
  0::bigint, 'deleting a draft lets its commissions go');
select is((pg_temp.run((select id from ids where name = 'p2'))).deleted_at is not null, true, 'the draft is deleted');

select * from finish();
rollback;
