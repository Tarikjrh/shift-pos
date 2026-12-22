-- Phase 10: who sees and changes what, role by role (RLS & permission suite).
--
-- Personas carry the permissions of the system roles as they are in public.roles, so this
-- file follows role edits; it checks that the database enforces each role's rights:
--   admin      everything, every store
--   manager    Manager role at store A
--   cashier_a  Staff role at store A          cashier_b  Staff role at store B
--   warehouse  Warehouse role at store A
--   client     Client role (no permissions, no stores: a customer login, see PLAN.md §5)
--   stranger   signed in but not a staff member (sign-ups left open, or a removed person)
-- "No rows that break the rule" is checked over the whole table, so the dev project's real
-- data is covered too; fixtures (prefixed zz Sec) make sure the allowed rows do show.
begin;

create extension if not exists pgtap with schema extensions;

select plan(189);

create or replace function pg_temp.be(p_who text)
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', 'c0000000-0000-0000-0000-0000000095ff', 'role', 'authenticated',
    'app_permissions', v.perms, 'location_ids', v.locs, 'staff_id', v.staff
  )::text, true)
  from (values
    ('admin',     (select permissions from public.roles where key = 'admin'),     array['*'],
                  'c9500000-0000-0000-0000-0000000000a0'::uuid),
    ('manager',   (select permissions from public.roles where key = 'manager'),   array['f9500000-0000-0000-0000-000000000001'],
                  'c9500000-0000-0000-0000-0000000000a2'::uuid),
    ('cashier_a', (select permissions from public.roles where key = 'staff'),     array['f9500000-0000-0000-0000-000000000001'],
                  'c9500000-0000-0000-0000-0000000000a1'::uuid),
    ('cashier_b', (select permissions from public.roles where key = 'staff'),     array['f9500000-0000-0000-0000-000000000002'],
                  'c9500000-0000-0000-0000-0000000000b1'::uuid),
    ('warehouse', (select permissions from public.roles where key = 'warehouse'), array['f9500000-0000-0000-0000-000000000001'],
                  'c9500000-0000-0000-0000-0000000000a3'::uuid),
    ('client',    (select permissions from public.roles where key = 'client'),    '{}'::text[],
                  'c9500000-0000-0000-0000-0000000000a4'::uuid),
    ('stranger',  '{}'::text[], '{}'::text[], null::uuid)
  ) v(who, perms, locs, staff)
  where v.who = p_who;
$$;

-- a custom role (every store)
create or replace function pg_temp.be_custom(p_permissions text[])
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', 'c0000000-0000-0000-0000-0000000095fe', 'role', 'authenticated',
    'app_permissions', p_permissions, 'location_ids', array['*'], 'staff_id', 'c9500000-0000-0000-0000-0000000000a5'
  )::text, true);
$$;

-- rows of a public table / view the current persona sees (where p_where)
create or replace function pg_temp.n(p_rel text, p_where text default 'true')
returns bigint language plpgsql as $$
declare
  v bigint;
begin
  execute format('select count(*) from public.%I where %s', p_rel, p_where) into v;
  return v;
end;
$$;

-- true when a write is refused: permission error, or no row changed (RLS)
create or replace function pg_temp.refused(p_sql text)
returns boolean language plpgsql as $$
declare
  v bigint;
begin
  execute p_sql;
  get diagnostics v = row_count;
  return v = 0;
exception when insufficient_privilege then
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures (as the system)
-- ---------------------------------------------------------------------------
update public.business set allow_negative_stock = true, require_discount_reason = false where singleton;

insert into public.locations (id, name, code, type) values
  ('f9500000-0000-0000-0000-000000000001', 'zz Sec Store A', 'ZSA', 'store'),
  ('f9500000-0000-0000-0000-000000000002', 'zz Sec Store B', 'ZSB', 'store');
insert into public.registers (id, location_id, name) values
  ('f9510000-0000-0000-0000-000000000001', 'f9500000-0000-0000-0000-000000000001', 'zz Sec Counter A'),
  ('f9510000-0000-0000-0000-000000000002', 'f9500000-0000-0000-0000-000000000002', 'zz Sec Counter B');
insert into private.register_tokens (register_id, token_hash) values
  ('f9510000-0000-0000-0000-000000000001', encode(extensions.digest('zz-sec-token-a', 'sha256'), 'hex')),
  ('f9510000-0000-0000-0000-000000000002', encode(extensions.digest('zz-sec-token-b', 'sha256'), 'hex'));

insert into public.staff (id, first_name, role_id, all_locations, location_ids) values
  ('c9500000-0000-0000-0000-0000000000a0', 'zz Sec Admin', (select id from public.roles where key = 'admin'), true, '{}'),
  ('c9500000-0000-0000-0000-0000000000a1', 'zz Sec Cashier A', (select id from public.roles where key = 'staff'), false,
   array['f9500000-0000-0000-0000-000000000001']::uuid[]),
  ('c9500000-0000-0000-0000-0000000000a2', 'zz Sec Manager', (select id from public.roles where key = 'manager'), false,
   array['f9500000-0000-0000-0000-000000000001']::uuid[]),
  ('c9500000-0000-0000-0000-0000000000a3', 'zz Sec Warehouse', (select id from public.roles where key = 'warehouse'), false,
   array['f9500000-0000-0000-0000-000000000001']::uuid[]),
  ('c9500000-0000-0000-0000-0000000000a4', 'zz Sec Client', (select id from public.roles where key = 'client'), false,
   array['f9500000-0000-0000-0000-000000000001']::uuid[]),
  ('c9500000-0000-0000-0000-0000000000b1', 'zz Sec Cashier B', (select id from public.roles where key = 'staff'), false,
   array['f9500000-0000-0000-0000-000000000002']::uuid[]);

insert into public.products (id, type, name, track_stock) values
  ('a9500000-0000-0000-0000-000000000001', 'product', 'zz Sec Item', true);
insert into public.product_variants (id, product_id, sku, price, cost) values
  ('e9500000-0000-0000-0000-000000000001', 'a9500000-0000-0000-0000-000000000001', 'ZZSEC-1', 10, 4);
select private.post_stock_movement('e9500000-0000-0000-0000-000000000001', 'f9500000-0000-0000-0000-000000000001', 10, 'adjustment', null, null);
select private.post_stock_movement('e9500000-0000-0000-0000-000000000001', 'f9500000-0000-0000-0000-000000000002', 10, 'adjustment', null, null);

insert into public.clients (id, first_name) values ('c9500000-0000-0000-0000-000000000c01', 'zz Sec Client Person');
insert into public.suppliers (id, name, currency) values ('59500000-0000-0000-0000-000000000001', 'zz Sec Supplier', 'USD');
create temporary table ids (name text primary key, id uuid);
grant all on ids to authenticated;

with p as (insert into public.staff_pay (staff_id, pay_type, salary)
           values ('c9500000-0000-0000-0000-0000000000a1', 'salary', 600) returning id)
insert into ids select 'pay_a', id from p;

set local role authenticated;

-- a sale at each store, by that store's cashier
select pg_temp.be('cashier_a');
select public.open_register_session('zz-sec-token-a', '[{"currency":"USD","amount":20}]');
select public.complete_sale('zz-sec-token-a', '{"id":"d9500000-0000-0000-0000-00000000000a",
  "items":[{"variant_id":"e9500000-0000-0000-0000-000000000001","quantity":1}],
  "payments":[{"method":"cash","currency":"USD","amount":10}],"expected_total":10}');
select pg_temp.be('cashier_b');
select public.open_register_session('zz-sec-token-b', '[{"currency":"USD","amount":20}]');
select public.complete_sale('zz-sec-token-b', '{"id":"d9500000-0000-0000-0000-00000000000b",
  "items":[{"variant_id":"e9500000-0000-0000-0000-000000000001","quantity":2}],
  "payments":[{"method":"cash","currency":"USD","amount":20}],"expected_total":20}');

-- a shift at each store, a purchase order at each store
select pg_temp.be('admin');
insert into ids select 'shift_a', public.save_time_entry('{"staff_id":"c9500000-0000-0000-0000-0000000000a1",
  "location_id":"f9500000-0000-0000-0000-000000000001","clock_in":"2020-03-02T09:00:00+02:00",
  "clock_out":"2020-03-02T17:00:00+02:00"}', 'zz sec');
insert into ids select 'shift_b', public.save_time_entry('{"staff_id":"c9500000-0000-0000-0000-0000000000b1",
  "location_id":"f9500000-0000-0000-0000-000000000002","clock_in":"2020-03-02T09:00:00+02:00",
  "clock_out":"2020-03-02T17:00:00+02:00"}', 'zz sec');
insert into ids select 'po_a', (public.save_purchase_order('{"supplier_id":"59500000-0000-0000-0000-000000000001",
  "location_id":"f9500000-0000-0000-0000-000000000001",
  "items":[{"variant_id":"e9500000-0000-0000-0000-000000000001","quantity":5,"unit_cost":3}]}') ->> 'id')::uuid;
insert into ids select 'po_b', (public.save_purchase_order('{"supplier_id":"59500000-0000-0000-0000-000000000001",
  "location_id":"f9500000-0000-0000-0000-000000000002",
  "items":[{"variant_id":"e9500000-0000-0000-0000-000000000001","quantity":5,"unit_cost":3}]}') ->> 'id')::uuid;

insert into ids select 'exp_a', (public.save_expense('{"location_id":"f9500000-0000-0000-0000-000000000001",
  "category_id":"e9000000-0000-4000-8000-000000000001","payee":"zz Sec Landlord A","amount":100}') ->> 'id')::uuid;
insert into ids select 'exp_b', (public.save_expense('{"location_id":"f9500000-0000-0000-0000-000000000002",
  "category_id":"e9000000-0000-4000-8000-000000000001","payee":"zz Sec Landlord B","amount":100}') ->> 'id')::uuid;
insert into ids select 'exp_hq', (public.save_expense('{"category_id":"e9000000-0000-4000-8000-000000000009",
  "payee":"zz Sec Agency","amount":300}') ->> 'id')::uuid;
insert into public.recurring_expenses (name, location_id, category_id, payee, currency, amount, next_on)
values ('zz Sec Rent B', 'f9500000-0000-0000-0000-000000000002', 'e9000000-0000-4000-8000-000000000001',
        'zz Sec Landlord B', 'USD', 100, current_date + 5);

select is(pg_temp.n('expense_list', format('id in (%L, %L, %L)', (select id from ids where name = 'exp_a'),
  (select id from ids where name = 'exp_b'), (select id from ids where name = 'exp_hq'))), 3::bigint,
  'admin: sees the expenses of both stores and of the whole business');
select is((select count(*) from public.sales where id in ('d9500000-0000-0000-0000-00000000000a',
                                                          'd9500000-0000-0000-0000-00000000000b')),
  2::bigint, 'admin: sees the sales of both stores');
select is(pg_temp.n('staff_pay', $$staff_id = 'c9500000-0000-0000-0000-0000000000a1'$$), 1::bigint, 'admin: sees pay');
select ok(pg_temp.n('audit_log', $$table_name = 'staff_pay'
  and new_data ->> 'staff_id' = 'c9500000-0000-0000-0000-0000000000a1'$$) > 0, 'admin: sees the history of pay');
select is(pg_temp.n('purchase_order_list', format('id in (%L, %L)', (select id from ids where name = 'po_a'),
  (select id from ids where name = 'po_b'))), 2::bigint, 'admin: sees purchase orders of both stores');

-- ---------------------------------------------------------------------------
-- Signed in without permissions: the client role and a stranger
-- ---------------------------------------------------------------------------
create temporary table protected (rel text);
insert into protected values
  ('products'), ('product_variants'), ('brands'), ('categories'), ('category_tree'), ('product_list'),
  ('product_options'), ('product_option_values'), ('variant_barcodes'), ('variant_components'),
  ('variant_location_prices'), ('product_images'),
  ('clients'), ('client_tags'), ('client_notes'), ('client_note_list'),
  ('suppliers'), ('supplier_variants'), ('supplier_list'), ('supplier_variant_list'),
  ('purchase_order_list'), ('purchase_order_item_list'), ('purchase_receipt_list'), ('purchase_receipt_item_list'),
  ('purchase_return_list'), ('purchase_return_item_list'),
  ('staff'), ('staff_pay'), ('pay_adjustments'), ('pay_adjustment_list'), ('payroll_runs'), ('payroll_lines'),
  ('commission_rules'), ('commission_rule_list'), ('commission_entries'), ('commission_entry_list'),
  ('time_entries'), ('time_entry_list'),
  ('sales'), ('sale_items'), ('sale_payments'), ('sale_change'), ('sale_revisions'), ('sale_list'),
  ('refunds'), ('refund_items'), ('refund_payments'),
  ('register_sessions'), ('register_session_currencies'), ('registers'), ('locations'),
  ('stock_levels'), ('stock_level_list'), ('stock_movement_list'), ('stock_adjustments'), ('stock_adjustment_list'),
  ('stock_transfers'), ('stock_transfer_items'), ('stock_transfer_list'), ('stock_transfer_item_list'),
  ('stock_counts'), ('stock_count_items'), ('stock_count_list'), ('stock_count_item_list'),
  ('expenses'), ('expense_list'), ('expense_categories'), ('recurring_expenses'), ('recurring_expense_list'),
  ('audit_log'), ('sign_ins');
grant select on protected to authenticated;

select pg_temp.be('stranger');
select is(
  (select array_agg(rel order by rel) from protected where pg_temp.n(rel) > 0),
  null,
  'a signed-in stranger sees no business data (' || (select count(*) from protected) || ' tables and views)'
);
select ok(pg_temp.n('business') = 1 and pg_temp.n('currencies') > 0 and pg_temp.n('current_exchange_rates') > 0
          and pg_temp.n('roles') > 0 and pg_temp.n('tax_classes') >= 0,
  'a signed-in stranger reads the business name and settings, currencies, rates and role names (by design)');
select throws_ok($$ select public.sale_detail('d9500000-0000-0000-0000-00000000000a') $$, null, 'stranger: no sale detail');
select throws_ok($$ select public.sale_receipt('d9500000-0000-0000-0000-00000000000a') $$, null, 'stranger: no receipt');
select throws_ok($$ select public.set_staff_pin('c9500000-0000-0000-0000-0000000000a1', '4826') $$, null,
  'stranger: can''t set a PIN');
select throws_ok($$ select public.run_report('sales_by_period', '{}') $$, '42501', null, 'stranger: no reports');
select ok(pg_temp.refused($$ update public.business set name = 'zz hacked' where singleton $$),
  'stranger: can''t change the business');
select ok(pg_temp.refused($$ update public.staff set role_id = (select id from public.roles where key = 'admin')
                              where id = 'c9500000-0000-0000-0000-0000000000a4' $$),
  'stranger: can''t make anyone an admin');

select pg_temp.be('client');
select is(
  (select array_agg(rel order by rel) from protected where pg_temp.n(rel) > 0),
  null,
  'the Client role sees no business data'
);
select throws_ok($$ select public.complete_sale('zz-sec-token-a', '{}') $$, '42501', null, 'client role: can''t sell');
select throws_ok($$ select public.dashboard(null) $$, '42501', null, 'client role: no dashboard');

-- ---------------------------------------------------------------------------
-- Cashier at store A (Staff role)
-- ---------------------------------------------------------------------------
select pg_temp.be('cashier_a');

select is(pg_temp.n('sales', $$id = 'd9500000-0000-0000-0000-00000000000a'$$), 1::bigint, 'cashier A: sees their sale');
select is(pg_temp.n('sale_list', $$id = 'd9500000-0000-0000-0000-00000000000a'$$), 1::bigint, 'cashier A: their sale is listed');
select lives_ok($$ select public.sale_detail('d9500000-0000-0000-0000-00000000000a') $$, 'cashier A: opens their sale');
select is(pg_temp.n('products', $$id = 'a9500000-0000-0000-0000-000000000001'$$), 1::bigint, 'cashier A: sees products');
select is(pg_temp.n('clients', $$id = 'c9500000-0000-0000-0000-000000000c01'$$), 1::bigint, 'cashier A: sees clients');
select is(pg_temp.n('stock_level_list', $$variant_id = 'e9500000-0000-0000-0000-000000000001'$$), 1::bigint,
  'cashier A: sees stock at store A only');
select is(pg_temp.n('stock_level_list', $$unit_cost is not null or stock_value is not null$$), 0::bigint,
  'cashier A: no costs in the stock list');
select is(pg_temp.n('time_entries', format('id = %L', (select id from ids where name = 'shift_a'))), 1::bigint,
  'cashier A: sees their own shift');

-- nothing outside the rules, over all data
select is(pg_temp.n(rel, cond), 0::bigint, 'cashier A: no ' || rel || ' ' || label)
  from (values
    ('sales', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('sales', $$staff_id is distinct from 'c9500000-0000-0000-0000-0000000000a1' and status <> 'held'$$, 'of other people'),
    ('sale_list', $$staff_id is distinct from 'c9500000-0000-0000-0000-0000000000a1'$$, 'of other people'),
    ('sale_items', $$sale_id not in (select id from public.sales)$$, 'of sales they can''t see'),
    ('register_sessions', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('registers', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('locations', $$id <> 'f9500000-0000-0000-0000-000000000001'$$, 'they don''t work at'),
    ('stock_levels', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('stock_level_list', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('stock_movement_list', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('stock_adjustment_list', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('stock_count_list', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('stock_transfer_list', $$'f9500000-0000-0000-0000-000000000001' not in (from_location_id, to_location_id)$$, 'between other stores'),
    ('time_entries', $$staff_id is distinct from 'c9500000-0000-0000-0000-0000000000a1'$$, 'of other people'),
    ('time_entry_list', $$staff_id is distinct from 'c9500000-0000-0000-0000-0000000000a1'$$, 'of other people'),
    ('commission_entries', $$staff_id is distinct from 'c9500000-0000-0000-0000-0000000000a1'$$, 'of other people'),
    ('commission_entry_list', $$staff_id is distinct from 'c9500000-0000-0000-0000-0000000000a1'$$, 'of other people'),
    ('staff_pay', $$staff_id is distinct from 'c9500000-0000-0000-0000-0000000000a1'$$, 'of other people'),
    ('pay_adjustments', $$staff_id is distinct from 'c9500000-0000-0000-0000-0000000000a1'$$, 'of other people'),
    ('payroll_lines', $$staff_id is distinct from 'c9500000-0000-0000-0000-0000000000a1'$$, 'of other people'),
    ('payroll_runs', 'true', 'at all'),
    ('staff', 'user_id is distinct from auth.uid()', 'other than themselves'),
    ('sign_ins', $$staff_id is distinct from 'c9500000-0000-0000-0000-0000000000a1'$$, 'of other people'),
    ('audit_log', 'true', 'at all'),
    ('suppliers', 'true', 'at all'),
    ('purchase_order_list', 'true', 'at all')
  ) v(rel, cond, label);

select throws_ok($$ select cost from public.product_variants limit 1 $$, '42501', null, 'cashier A: can''t read costs');
select throws_ok($$ select public.sale_detail('d9500000-0000-0000-0000-00000000000b') $$, null,
  'cashier A: can''t open a sale of store B');
select throws_ok($$ select public.sale_receipt('d9500000-0000-0000-0000-00000000000b') $$, null,
  'cashier A: can''t print a receipt of store B');
select throws_ok($$ select public.run_report('profit_by_product', '{}') $$, '42501', null, 'cashier A: no profit report');
select throws_ok($$ select public.run_report('sales_by_period', '{"filters":{"location_id":"f9500000-0000-0000-0000-000000000002"}}') $$,
  '42501', null, 'cashier A: no reports for store B');
select throws_ok($$ select public.adjust_stock('f9500000-0000-0000-0000-000000000001', 'found',
  '[{"variant_id":"e9500000-0000-0000-0000-000000000001","quantity":1}]') $$, '42501', null, 'cashier A: can''t adjust stock');
select throws_ok($$ select public.void_sale('d9500000-0000-0000-0000-00000000000a', 'zz', '{}') $$, '42501', null,
  'cashier A: can''t void without a manager');
select throws_ok($$ select public.edit_sale('d9500000-0000-0000-0000-00000000000a', '{"note":"zz"}', 'zz', '{}') $$, '42501', null,
  'cashier A: can''t edit a sale without a manager');
select throws_ok($$ select public.refund_sale('{"id":"d9500000-0000-0000-0000-0000000000f1",
  "sale_id":"d9500000-0000-0000-0000-00000000000a","reason":"zz","items":[],"payments":[]}', 'zz-sec-token-a') $$,
  '42501', null, 'cashier A: can''t refund without a manager');
select throws_ok($$ select public.set_staff_pin('c9500000-0000-0000-0000-0000000000b1', '4826') $$, null,
  'cashier A: can''t set someone else''s PIN');
select throws_ok($$ select public.register_device('f9500000-0000-0000-0000-000000000001', 'zz') $$, '42501', null,
  'cashier A: can''t register a till');
select throws_ok($$ select public.create_payroll_run('2020-03-01', '2020-03-31', null) $$, '42501', null,
  'cashier A: can''t run payroll');
select throws_ok($$ select public.save_time_entry('{"staff_id":"c9500000-0000-0000-0000-0000000000a1",
  "location_id":"f9500000-0000-0000-0000-000000000001","clock_in":"2020-03-03T09:00:00+02:00",
  "clock_out":"2020-03-03T23:00:00+02:00"}', 'zz') $$, '42501', null, 'cashier A: can''t write their own hours');
select throws_ok($$ select public.rebuild_stock_levels(null) $$, '42501', null, 'cashier A: can''t rebuild stock');
select throws_ok($$ select public.open_register_session('zz-sec-token-b', '[]') $$, null,
  'cashier A: can''t open a till of store B');

select ok(pg_temp.refused(sql), 'cashier A: ' || label)
  from (values
    ($$ update public.products set name = 'zz hacked' where id = 'a9500000-0000-0000-0000-000000000001' $$, 'can''t edit products'),
    ($$ update public.product_variants set price = 0 where id = 'e9500000-0000-0000-0000-000000000001' $$, 'can''t change prices'),
    ($$ update public.business set name = 'zz hacked' where singleton $$, 'can''t change the business'),
    ($$ update public.roles set permissions = '{*}' where key = 'staff' $$, 'can''t change roles'),
    ($$ update public.staff set role_id = (select id from public.roles where key = 'admin')
         where id = 'c9500000-0000-0000-0000-0000000000a1' $$, 'can''t promote themselves'),
    ($$ update public.staff set first_name = 'zz' where id = 'c9500000-0000-0000-0000-0000000000b1' $$, 'can''t edit staff'),
    ($$ update public.locations set name = 'zz' where id = 'f9500000-0000-0000-0000-000000000001' $$, 'can''t edit stores'),
    ($$ insert into public.exchange_rates (currency_code, rate, note) values ('LBP', 1, 'zz') $$, 'can''t set the rate'),
    ($$ update public.currencies set cash_rounding = 1 where code = 'LBP' $$, 'can''t edit currencies'),
    ($$ insert into public.suppliers (name, currency) values ('zz', 'USD') $$, 'can''t add suppliers'),
    ($$ update public.staff_pay set salary = 9999 where staff_id = 'c9500000-0000-0000-0000-0000000000a1' $$,
     'can''t change their own pay'),
    ($$ insert into public.commission_rules (scope, rate_type, rate) values ('default', 'percent', 50) $$,
     'can''t set commission rules'),
    ($$ update public.tax_classes set rate = 0 where deleted_at is null $$, 'can''t change tax rates')
  ) v(sql, label);

select is(pg_temp.n(rel), 0::bigint, 'cashier A: no ' || rel || ' (expenses.view)')
  from (values ('expenses'), ('expense_list'), ('recurring_expenses'), ('recurring_expense_list')) v(rel);
select throws_ok($$ select public.save_expense('{}') $$, '42501', null, 'cashier A: can''t record expenses');
select throws_ok($$ select public.till_pay_expense('zz-sec-token-a', '{"category_id":"e9000000-0000-4000-8000-000000000007",
  "payee":"zz","amount":1}') $$, '42501', 'Missing permission: expenses.till', 'cashier A: can''t pay out of the drawer');
select is(public.till_unpaid_expenses('zz-sec-token-a'), '[]'::jsonb, 'cashier A: no unpaid expenses at the till');

-- ---------------------------------------------------------------------------
-- Cashier at store B: the mirror image
-- ---------------------------------------------------------------------------
select pg_temp.be('cashier_b');
select is(pg_temp.n('sales', $$location_id = 'f9500000-0000-0000-0000-000000000001'$$), 0::bigint,
  'cashier B: no sales of store A');
select is(pg_temp.n('sales', $$id = 'd9500000-0000-0000-0000-00000000000b'$$), 1::bigint, 'cashier B: sees their sale');
select throws_ok($$ select public.sale_detail('d9500000-0000-0000-0000-00000000000a') $$, null,
  'cashier B: can''t open a sale of store A');
select throws_ok($$ select public.complete_sale('zz-sec-token-a', '{"id":"d9500000-0000-0000-0000-0000000000c1",
  "items":[{"variant_id":"e9500000-0000-0000-0000-000000000001","quantity":1}],
  "payments":[{"method":"cash","currency":"USD","amount":10}],"expected_total":10}') $$, null,
  'cashier B: can''t sell on a till of store A');

-- ---------------------------------------------------------------------------
-- Manager at store A
-- ---------------------------------------------------------------------------
select pg_temp.be('manager');

select is(pg_temp.n('sales', $$id = 'd9500000-0000-0000-0000-00000000000a'$$), 1::bigint, 'manager: sees store A''s sales');
select is(pg_temp.n('time_entries', format('id = %L', (select id from ids where name = 'shift_a'))), 1::bigint,
  'manager: sees store A''s shifts');
select is(pg_temp.n('purchase_order_list', format('id = %L', (select id from ids where name = 'po_a'))), 1::bigint,
  'manager: sees store A''s purchase orders');
select ok(pg_temp.n('audit_log', $$table_name = 'sales' and record_id = 'd9500000-0000-0000-0000-00000000000a'$$) > 0,
  'manager: reads the history of store A''s sales');
select ok(pg_temp.n('audit_log', $$table_name = 'product_variants' and record_id = 'e9500000-0000-0000-0000-000000000001'$$) > 0,
  'manager: reads the history of variants (they see costs)');
select lives_ok($$ select public.run_report('sales_by_period', '{"filters":{"location_id":"f9500000-0000-0000-0000-000000000001"}}') $$,
  'manager: runs sales reports for store A');
select is(pg_temp.n('staff', $$id = 'c9500000-0000-0000-0000-0000000000b1'$$), 1::bigint,
  'manager: the staff list covers every store (staff.view isn''t limited by store, by design)');
select is(pg_temp.n('registers', $$id = 'f9510000-0000-0000-0000-000000000002'$$), 1::bigint,
  'manager: sees the tills of every store (registers.manage isn''t limited by store, as built)');

select is(pg_temp.n(rel, cond), 0::bigint, 'manager: no ' || rel || ' ' || label)
  from (values
    ('sales', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('sale_list', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('refunds', $$location_id <> 'f9500000-0000-0000-0000-000000000001' and sale_id not in (select id from public.sales)$$,
     'of sales they can''t see'),
    ('register_sessions', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('stock_levels', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('stock_level_list', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('purchase_order_list', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('purchase_receipt_list', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('purchase_return_list', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('time_entries', $$location_id <> 'f9500000-0000-0000-0000-000000000001'
                      and staff_id is distinct from 'c9500000-0000-0000-0000-0000000000a2'$$, 'from another store'),
    ('time_entry_list', $$location_id <> 'f9500000-0000-0000-0000-000000000001'
                      and staff_id is distinct from 'c9500000-0000-0000-0000-0000000000a2'$$, 'from another store'),
    ('commission_entries', $$location_id is distinct from 'f9500000-0000-0000-0000-000000000001'
                      and staff_id is distinct from 'c9500000-0000-0000-0000-0000000000a2'$$, 'from another store'),
    ('staff_pay', $$staff_id is distinct from 'c9500000-0000-0000-0000-0000000000a2'$$, 'of other people'),
    ('pay_adjustments', $$staff_id is distinct from 'c9500000-0000-0000-0000-0000000000a2'$$, 'of other people'),
    ('payroll_lines', $$staff_id is distinct from 'c9500000-0000-0000-0000-0000000000a2'$$, 'of other people'),
    ('payroll_runs', 'true', 'at all'),
    ('audit_log', $$table_name in ('staff_pay', 'pay_adjustments', 'payroll_lines', 'payroll_runs')$$,
     'pay history (they don''t run payroll)'),
    ('audit_log', $$coalesce(new_data, old_data) ->> 'location_id' <> 'f9500000-0000-0000-0000-000000000001'
                    and table_name in ('sales', 'refunds', 'register_sessions', 'stock_levels', 'stock_adjustments',
                                       'stock_counts', 'time_entries', 'purchase_orders')$$,
     'history from another store')
  ) v(rel, cond, label);

select throws_ok($$ select public.sale_detail('d9500000-0000-0000-0000-00000000000b') $$, null,
  'manager: can''t open a sale of store B');
select throws_ok($$ select public.run_report('profit_by_product', '{}') $$, '42501', null,
  'manager: no profit report (reports.financial)');
select throws_ok($$ select public.run_report('payroll_summary', '{}') $$, '42501', null, 'manager: no payroll report');
select throws_ok($$ select public.run_report('sales_by_period', '{"filters":{"location_id":"f9500000-0000-0000-0000-000000000002"}}') $$,
  '42501', null, 'manager: no reports for store B');
select throws_ok($$ select public.create_payroll_run('2020-03-01', '2020-03-31', null) $$, '42501', null,
  'manager: can''t run payroll');
select throws_ok($$ select public.adjust_stock('f9500000-0000-0000-0000-000000000002', 'found',
  '[{"variant_id":"e9500000-0000-0000-0000-000000000001","quantity":1}]') $$, '42501', null,
  'manager: can''t adjust stock at store B');
select throws_ok($$ select public.set_staff_pin('c9500000-0000-0000-0000-0000000000a1', '4826') $$, null,
  'manager: can''t set PINs (staff.manage)');
select is(pg_temp.n('expense_list', format('id = %L', (select id from ids where name = 'exp_a'))), 1::bigint,
  'manager: sees store A''s expenses');
select is(pg_temp.n(rel, $$location_id is distinct from 'f9500000-0000-0000-0000-000000000001'$$), 0::bigint,
  'manager: no ' || rel || ' of store B or the whole business')
  from (values ('expenses'), ('expense_list'), ('recurring_expenses'), ('recurring_expense_list')) v(rel);
select throws_ok($$ select public.save_expense('{"location_id":"f9500000-0000-0000-0000-000000000002",
  "category_id":"e9000000-0000-4000-8000-000000000001","payee":"zz","amount":1}') $$, '42501', null,
  'manager: can''t record expenses at store B');
select throws_ok(format($$ select public.void_expense(%L, 'zz') $$, (select id from ids where name = 'exp_hq')),
  'P0002', null, 'manager: can''t void a business-wide expense');
select ok(pg_temp.refused($$ update public.recurring_expenses set amount = 1 where location_id = 'f9500000-0000-0000-0000-000000000002' $$),
  'manager: can''t change store B''s recurring expenses');
select ok(pg_temp.refused(sql), 'manager: ' || label)
  from (values
    ($$ update public.roles set permissions = '{*}' where key = 'manager' $$, 'can''t change roles'),
    ($$ update public.staff set role_id = (select id from public.roles where key = 'admin')
         where id = 'c9500000-0000-0000-0000-0000000000a2' $$, 'can''t promote themselves'),
    ($$ update public.business set name = 'zz hacked' where singleton $$, 'can''t change the business'),
    ($$ update public.staff_pay set salary = 9999 where staff_id = 'c9500000-0000-0000-0000-0000000000a1' $$,
     'can''t change pay'),
    ($$ update public.variant_location_prices set price = 0 where location_id = 'f9500000-0000-0000-0000-000000000002' $$,
     'can''t change store B''s prices')
  ) v(sql, label);

-- ---------------------------------------------------------------------------
-- Warehouse at store A
-- ---------------------------------------------------------------------------
select pg_temp.be('warehouse');

select is(pg_temp.n('stock_level_list', $$variant_id = 'e9500000-0000-0000-0000-000000000001'$$), 1::bigint,
  'warehouse: sees stock at store A');
select is(pg_temp.n('suppliers', $$id = '59500000-0000-0000-0000-000000000001'$$), 1::bigint, 'warehouse: sees suppliers');
select is(pg_temp.n('purchase_order_list', format('id = %L', (select id from ids where name = 'po_a'))), 1::bigint,
  'warehouse: sees store A''s purchase orders');
select is(pg_temp.n('purchase_order_item_list', 'unit_cost is not null'), 0::bigint,
  'warehouse: no prices on purchase orders');
select lives_ok($$ select public.adjust_stock('f9500000-0000-0000-0000-000000000001', 'found',
  '[{"variant_id":"e9500000-0000-0000-0000-000000000001","quantity":1}]') $$, 'warehouse: adjusts stock at store A');

select is(pg_temp.n(rel, cond), 0::bigint, 'warehouse: no ' || rel || ' ' || label)
  from (values
    ('sales', 'true', 'at all'),
    ('sale_list', 'true', 'at all'),
    ('clients', 'true', 'at all'),
    ('register_sessions', 'true', 'at all'),
    ('audit_log', 'true', 'at all'),
    ('stock_levels', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('stock_level_list', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('purchase_order_list', $$location_id <> 'f9500000-0000-0000-0000-000000000001'$$, 'from another store'),
    ('time_entries', $$staff_id is distinct from 'c9500000-0000-0000-0000-0000000000a3'$$, 'of other people'),
    ('payroll_runs', 'true', 'at all'),
    ('expense_list', 'true', 'at all'),
    ('expense_categories', 'true', 'at all')
  ) v(rel, cond, label);

select throws_ok($$ select public.complete_sale('zz-sec-token-a', '{}') $$, '42501', null, 'warehouse: can''t sell');
select throws_ok($$ select public.adjust_stock('f9500000-0000-0000-0000-000000000002', 'found',
  '[{"variant_id":"e9500000-0000-0000-0000-000000000001","quantity":1}]') $$, '42501', null,
  'warehouse: can''t adjust stock at store B');
select throws_ok($$ select public.save_purchase_order('{}') $$, '42501', null, 'warehouse: can''t order (purchasing.manage)');
select throws_ok($$ select public.run_report('stock_value', '{}') $$, '42501', null, 'warehouse: no stock value (costs)');
select ok(pg_temp.refused($$ update public.products set name = 'zz' where id = 'a9500000-0000-0000-0000-000000000001' $$),
  'warehouse: can''t edit products');

-- ---------------------------------------------------------------------------
-- Custom roles: delete rights don't give edit rights; history follows the record's rules
-- ---------------------------------------------------------------------------
select pg_temp.be_custom(array['products.view', 'products.delete']);
select throws_ok($$ update public.products set name = 'zz hacked' where id = 'a9500000-0000-0000-0000-000000000001' $$,
  '42501', 'Missing permission: products.manage', 'delete-only: can''t edit a product');
select throws_ok($$ update public.product_variants set price = 0 where id = 'e9500000-0000-0000-0000-000000000001' $$,
  '42501', 'Missing permission: products.manage', 'delete-only: can''t change a price');
select throws_ok($$ update public.products set deleted_at = now(), name = 'zz hacked'
                     where id = 'a9500000-0000-0000-0000-000000000001' $$,
  '42501', 'Missing permission: products.manage', 'delete-only: can''t change fields while deleting');
select is(pg_temp.n('products', $$id = 'a9500000-0000-0000-0000-000000000001' and name = 'zz Sec Item'$$), 1::bigint,
  'delete-only: the product is unchanged');
select lives_ok($$ update public.products set deleted_at = now() where id = 'a9500000-0000-0000-0000-000000000001' $$,
  'delete-only: deletes a product');
select lives_ok($$ update public.products set deleted_at = null where id = 'a9500000-0000-0000-0000-000000000001' $$,
  'delete-only: restores it');

select pg_temp.be_custom(array['staff.view', 'staff.delete']);
select throws_ok($$ update public.staff set role_id = (select id from public.roles where key = 'admin')
                     where id = 'c9500000-0000-0000-0000-0000000000a1' $$,
  '42501', null, 'staff.delete only: can''t change someone''s role');
select pg_temp.be_custom(array['roles.delete']);
select throws_ok($$ update public.roles set permissions = '{*}' where key = 'staff' $$,
  '42501', null, 'roles.delete only: can''t change a role''s permissions');
select pg_temp.be_custom(array['clients.view', 'clients.delete']);
select throws_ok($$ update public.clients set first_name = 'zz hacked' where id = 'c9500000-0000-0000-0000-000000000c01' $$,
  '42501', null, 'clients.delete only: can''t edit a client');

select pg_temp.be_custom(array['products.view', 'products.manage']);
select lives_ok($$ update public.products set name = 'zz Sec Item 2' where id = 'a9500000-0000-0000-0000-000000000001' $$,
  'products.manage: edits a product');

select pg_temp.be_custom(array['audit.view', 'products.view']);
select is(pg_temp.n('audit_log', $$table_name = 'product_variants'$$), 0::bigint,
  'audit.view without cost rights: no variant history (it carries costs)');
select is(pg_temp.n('audit_log', $$table_name in ('purchase_order_items', 'purchase_receipt_items',
                                                    'purchase_return_items', 'supplier_variants')$$), 0::bigint,
  'audit.view without cost rights: no purchase line history');
select ok(pg_temp.n('audit_log', $$table_name = 'products' and record_id = 'a9500000-0000-0000-0000-000000000001'$$) > 0,
  'audit.view + products.view: reads product history');
select is(pg_temp.n('audit_log', $$table_name in ('clients', 'staff_pay', 'sales', 'time_entries')$$), 0::bigint,
  'audit.view: nothing from tables the person can''t read');
select pg_temp.be_custom(array['audit.view', 'products.view', 'products.view_cost']);
select ok(pg_temp.n('audit_log', $$table_name = 'product_variants' and record_id = 'e9500000-0000-0000-0000-000000000001'$$) > 0,
  'audit.view + products.view_cost: reads variant history');
select pg_temp.be_custom(array['audit.view', 'purchasing.view']);
select is(pg_temp.n('audit_log', $$table_name = 'purchase_order_items'$$), 0::bigint,
  'audit.view + purchasing.view (no cost rights): no purchase line history');
select ok(pg_temp.n('audit_log', format('table_name = %L and record_id = %L', 'purchase_orders',
                                        (select id from ids where name = 'po_a'))) > 0,
  'audit.view + purchasing.view: reads purchase order history');

select pg_temp.be_custom(array['expenses.view']);
select is(pg_temp.n('expense_list', format('id in (%L, %L, %L)', (select id from ids where name = 'exp_a'),
  (select id from ids where name = 'exp_b'), (select id from ids where name = 'exp_hq'))), 3::bigint,
  'expenses.view at every store: sees every expense');
select throws_ok(format($$ select public.pay_expense(%L, '{"method":"cash"}') $$, (select id from ids where name = 'exp_a')),
  '42501', 'Missing permission: expenses.manage', 'expenses.view: can''t pay');
select ok(pg_temp.refused($$ update public.expense_categories set name = 'zz' where id = 'e9000000-0000-4000-8000-000000000001' $$),
  'expenses.view: can''t rename categories');

-- ---------------------------------------------------------------------------
-- The History tab (record_history) follows the same rules
-- ---------------------------------------------------------------------------
create or replace function pg_temp.product_history() returns jsonb language sql as $$
  select public.record_history('products', 'a9500000-0000-0000-0000-000000000001',
    '[{"table":"product_variants","column":"product_id","values":["a9500000-0000-0000-0000-000000000001"]}]');
$$;

select pg_temp.be('manager');
select ok((select count(*) from jsonb_array_elements(pg_temp.product_history() -> 'rows') r
            where r ->> 'table_name' = 'product_variants') > 0
          and (pg_temp.product_history() ->> 'total')::int = jsonb_array_length(pg_temp.product_history() -> 'rows'),
  'record_history: a product with its variants, and the total');
select is((public.record_history('staff_pay', (select id from ids where name = 'pay_a')) ->> 'total')::int, 0,
  'record_history: a manager gets no pay history');
select throws_ok($$ select public.record_history('products', 'a9500000-0000-0000-0000-000000000001',
  '[{"table":"pg_authid","column":"oid","values":["a9500000-0000-0000-0000-000000000001"]}]') $$,
  '22023', null, 'record_history: only audited tables');
select throws_ok($$ select public.record_history('products', 'a9500000-0000-0000-0000-000000000001',
  '[{"table":"product_variants","column":"sku","values":["a9500000-0000-0000-0000-000000000001"]}]') $$,
  '22023', null, 'record_history: only by a uuid column');

select pg_temp.be_custom(array['audit.view', 'products.view']);
select is((select count(*) from jsonb_array_elements(pg_temp.product_history() -> 'rows') r
            where r ->> 'table_name' = 'product_variants'), 0::bigint,
  'record_history: no variant rows without cost rights');

select pg_temp.be('stranger');
select throws_ok($$ select pg_temp.product_history() $$, '42501', null, 'record_history: needs audit.view');

-- ---------------------------------------------------------------------------
-- Signed out (anon)
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$ select count(*) from public.business $$, '42501', null, 'anon: can''t read tables');
select throws_ok($$ select count(*) from public.product_list $$, '42501', null, 'anon: can''t read views');
select throws_ok($$ select public.run_report('sales_by_period', '{}') $$, '42501', null, 'anon: can''t call app functions');
select throws_ok($$ select private.has_permission('x') $$, '42501', null, 'anon: can''t reach private functions');
select lives_ok($$ select public.get_public_branding() $$, 'anon: reads the branding for the sign-in page');
select lives_ok($$ select public.setup_status() $$, 'anon: reads the setup status');

select * from finish();
rollback;
