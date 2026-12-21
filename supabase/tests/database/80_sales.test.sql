-- Phase 7: sales management (refunds, voids, edits with revisions, the sales list and detail).
begin;

create extension if not exists pgtap with schema extensions;

select plan(94);

create or replace function pg_temp.act_as(p_permissions text[], p_staff uuid default 'c8000000-0000-0000-0000-0000000000aa')
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', 'c0000000-0000-0000-0000-000000000080', 'role', 'authenticated',
    'app_permissions', p_permissions, 'location_ids', array['*'], 'staff_id', p_staff
  )::text, true);
$$;

create or replace function pg_temp.as_cashier() returns void language sql as $$
  select pg_temp.act_as((select permissions from public.roles where key = 'staff'));
$$;
create or replace function pg_temp.as_manager() returns void language sql as $$
  select pg_temp.act_as((select permissions from public.roles where key = 'manager'),
                        'c8000000-0000-0000-0000-0000000000bb');
$$;

create or replace function pg_temp.on_hand(p_variant uuid)
returns numeric language sql security definer as $$
  select coalesce((select on_hand from public.stock_levels
                    where variant_id = p_variant and location_id = 'f8000000-0000-0000-0000-000000000001'), 0);
$$;

create or replace function pg_temp.sale(p_id uuid)
returns public.sales language sql security definer as $$
  select * from public.sales where id = p_id;
$$;

create or replace function pg_temp.client() returns public.clients language sql security definer as $$
  select * from public.clients where id = 'c8000000-0000-0000-0000-000000000c01';
$$;

create or replace function pg_temp.cash(p_currency text)
returns numeric language sql security definer as $$
  select k.expected from private.session_cash(
    (select id from public.register_sessions
      where register_id = 'f8100000-0000-0000-0000-000000000001' order by opened_at desc limit 1)) k
   where k.currency = p_currency;
$$;

create or replace function pg_temp.moves(p_reference uuid, p_type text)
returns setof public.stock_movements language sql security definer as $$
  select * from public.stock_movements where reference_id = p_reference and type = p_type;
$$;

create or replace function pg_temp.line(p_sale uuid, p_line integer)
returns uuid language sql security definer as $$
  select id from public.sale_items where sale_id = p_sale and line_no = p_line;
$$;

-- a refund of sale A (lines: 1 shampoo x3, 2 coloring x1, 3 oil x3)
create or replace function pg_temp.refund(p_id text, p_items jsonb, p_payments jsonb, p_extra jsonb default '{}',
                                          p_sale text default 'd8000000-0000-0000-0000-00000000000a')
returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'sale_id', p_sale, 'reason', 'zz test', 'items', p_items,
                            'payments', p_payments) || p_extra;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures (as the system)
-- ---------------------------------------------------------------------------
update public.business
   set allow_negative_stock = false, tax_enabled = false, require_discount_reason = false,
       allow_sale_edit_after_close = false
 where singleton;

insert into public.currencies (code, name, symbol, decimals, cash_rounding, is_base)
values ('ZZM', 'Test Pound', 'TP', 0, 5000, false);
insert into public.exchange_rates (currency_code, rate, note) values ('ZZM', 89500, 'test');

insert into public.locations (id, name, code, type) values
  ('f8000000-0000-0000-0000-000000000001', 'zz Sales Test Store', 'ZSM', 'store');
insert into public.registers (id, location_id, name) values
  ('f8100000-0000-0000-0000-000000000001', 'f8000000-0000-0000-0000-000000000001', 'zz Sales Counter');
insert into private.register_tokens (register_id, token_hash) values
  ('f8100000-0000-0000-0000-000000000001', encode(extensions.digest('zz-sales-token', 'sha256'), 'hex'));

insert into public.staff (id, first_name, role_id, location_ids) values
  ('c8000000-0000-0000-0000-0000000000aa', 'zz Sales Cashier', (select id from public.roles where key = 'staff'),
   array['f8000000-0000-0000-0000-000000000001']::uuid[]),
  ('c8000000-0000-0000-0000-0000000000bb', 'zz Sales Manager', (select id from public.roles where key = 'manager'),
   array['f8000000-0000-0000-0000-000000000001']::uuid[]);

insert into public.products (id, type, name, track_stock) values
  ('a8000000-0000-0000-0000-000000000001', 'product', 'zz Sales Shampoo', true),
  ('a8000000-0000-0000-0000-000000000002', 'product', 'zz Sales Oil', true),
  ('a8000000-0000-0000-0000-000000000004', 'service', 'zz Sales Coloring', false);

insert into public.product_variants (id, product_id, sku, price, cost) values
  ('e8000000-0000-0000-0000-000000000001', 'a8000000-0000-0000-0000-000000000001', 'ZZSAL-SH', 10, 4),
  ('e8000000-0000-0000-0000-000000000002', 'a8000000-0000-0000-0000-000000000002', 'ZZSAL-OIL', 25, 10),
  ('e8000000-0000-0000-0000-000000000004', 'a8000000-0000-0000-0000-000000000004', 'ZZSAL-COL', 30, 0);

-- coloring uses half a bottle of shampoo
insert into public.variant_components (variant_id, component_variant_id, quantity) values
  ('e8000000-0000-0000-0000-000000000004', 'e8000000-0000-0000-0000-000000000001', 0.5);

select private.post_stock_movement('e8000000-0000-0000-0000-000000000001', 'f8000000-0000-0000-0000-000000000001', 10, 'adjustment', null, null);
select private.post_stock_movement('e8000000-0000-0000-0000-000000000002', 'f8000000-0000-0000-0000-000000000001', 10, 'adjustment', null, null);

insert into public.clients (id, first_name) values ('c8000000-0000-0000-0000-000000000c01', 'zz Sales Client');

set local role authenticated;

-- ---------------------------------------------------------------------------
-- Sale A: 3 shampoo ($30) + coloring ($30) + 3 oil with $0.01 off ($74.99) = $134.99,
-- paid $100 + 3,130,000 TP cash (34.99 at 89,500, to the 5,000 step), to the client
-- ---------------------------------------------------------------------------
select pg_temp.as_cashier();
select public.open_register_session('zz-sales-token', '[{"currency":"USD","amount":50},{"currency":"ZZM","amount":500000}]');

select is(
  public.complete_sale('zz-sales-token', jsonb_build_object(
    'id', 'd8000000-0000-0000-0000-00000000000a',
    'client_id', 'c8000000-0000-0000-0000-000000000c01',
    'items', '[{"variant_id":"e8000000-0000-0000-0000-000000000001","quantity":3},
               {"variant_id":"e8000000-0000-0000-0000-000000000004","quantity":1},
               {"variant_id":"e8000000-0000-0000-0000-000000000002","quantity":3,"discount_type":"amount","discount_value":0.01}]'::jsonb,
    'payments', '[{"method":"cash","currency":"USD","amount":100},{"method":"cash","currency":"ZZM","amount":3130000}]'::jsonb,
    'expected_total', 134.99)) ->> 'number',
  'ZSM-000001', 'sale A completed');
select is(pg_temp.on_hand('e8000000-0000-0000-0000-000000000001'), 6.5000, 'shampoo: 10 - 3 - 0.5 (coloring)');
select is(pg_temp.cash('ZZM'), 3630000.0000, 'drawer TP after sale A');

-- the list and the detail
select is((select count(*) from public.sale_list where location_id = 'f8000000-0000-0000-0000-000000000001'),
  1::bigint, 'the cashier sees their sale in the list');
select is((select client_name from public.sale_list where number = 'ZSM-000001'), 'zz Sales Client',
  'the list shows the client');
select is((select count(*) from public.sale_list where search ilike '%zz sales client%'
            and location_id = 'f8000000-0000-0000-0000-000000000001'), 1::bigint, 'search covers the client');
select is((select payment_currencies from public.sale_list where number = 'ZSM-000001'), array['USD', 'ZZM'],
  'payment currencies listed for filtering');
select is(jsonb_array_length(public.sale_detail('d8000000-0000-0000-0000-00000000000a') -> 'items'), 3,
  'the detail has the lines');
select is(public.sale_detail('d8000000-0000-0000-0000-00000000000a') -> 'rules' ->> 'voidable', 'true',
  'a sale in an open session can be voided');
select ok((select bool_and(display_name in ('zz Sales Cashier', 'zz Sales Manager'))
             from public.sale_staff_options('f8000000-0000-0000-0000-000000000001')
            where display_name like 'zz Sales%')
          and (select count(*) from public.sale_staff_options('f8000000-0000-0000-0000-000000000001')
                where display_name like 'zz Sales%') = 2,
  'staff options: the people working at the store');

-- ---------------------------------------------------------------------------
-- Refunds: permission, reason, amounts per line, money back, stock, client stats
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ select public.refund_sale(pg_temp.refund('d8100000-0000-0000-0000-000000000001',
       jsonb_build_array(jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000a', 3), 'quantity', 1)),
       '[{"method":"card","currency":"USD","amount":25}]'), 'zz-sales-token') $$,
  '42501', 'Missing permission: sales.refund', 'a cashier can''t refund without a manager'
);

select pg_temp.as_manager();
select throws_ok(
  $$ select public.refund_sale(pg_temp.refund('d8100000-0000-0000-0000-000000000001',
       jsonb_build_array(jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000a', 3), 'quantity', 1)),
       '[{"method":"card","currency":"USD","amount":25}]', '{"reason":" "}'), 'zz-sales-token') $$,
  '22023', 'Say why the sale is refunded.', 'a refund needs a reason'
);
select throws_ok(
  $$ select public.refund_sale(pg_temp.refund('d8100000-0000-0000-0000-000000000001', '[]',
       '[{"method":"card","currency":"USD","amount":25}]'), 'zz-sales-token') $$,
  '22023', 'Pick what is refunded.', 'a refund needs lines'
);

-- R1: one oil, back in TP cash: 25 x 89,500 = 2,237,500 -> 2,240,000 (cash step)
select is(
  public.refund_sale(pg_temp.refund('d8100000-0000-0000-0000-000000000001',
    jsonb_build_array(jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000a', 3), 'quantity', 1)),
    '[{"method":"cash","currency":"ZZM","amount":2240000}]', '{"expected_total":25}'), 'zz-sales-token') ->> 'number',
  'RF-ZSM-000001', 'refunds are numbered per location');
select is((select total from public.refunds where id = 'd8100000-0000-0000-0000-000000000001'), 25.0000,
  'one of three oils (74.99) refunds 25.00');
select is((select rounding from public.refunds where id = 'd8100000-0000-0000-0000-000000000001'), 0.0279,
  'the cash step''s difference is recorded as the refund''s rounding');
select is((select rate from public.refund_payments where refund_id = 'd8100000-0000-0000-0000-000000000001'),
  89500.000000, 'money goes back at the sale''s rate');
select is(pg_temp.cash('ZZM'), 1390000.0000, 'the cash refund leaves the drawer');
select is(pg_temp.on_hand('e8000000-0000-0000-0000-000000000002'), 8.0000, 'restocked by default');
select is((select unit_cost from pg_temp.moves('d8100000-0000-0000-0000-000000000001', 'refund')), 10.0000, 'back in at the sale''s cost');
select is((pg_temp.sale('d8000000-0000-0000-0000-00000000000a')).status, 'partially_refunded', 'sale partly refunded');
select is((pg_temp.sale('d8000000-0000-0000-0000-00000000000a')).refunded_total, 25.0000, 'refunded total kept');
select is((pg_temp.client()).total_refunded, 25.0000, 'client stats: refunded');
select is((pg_temp.client()).total_spent, 109.9900, 'client stats: net spend');

select is(
  public.refund_sale(pg_temp.refund('d8100000-0000-0000-0000-000000000001',
    jsonb_build_array(jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000a', 3), 'quantity', 1)),
    '[{"method":"cash","currency":"ZZM","amount":2240000}]'), 'zz-sales-token') ->> 'repeated',
  'true', 'the same refund again returns the first');
select is((select count(*) from public.refunds where sale_id = 'd8000000-0000-0000-0000-00000000000a'), 1::bigint,
  'and isn''t made twice');

select is((select reference_number from public.stock_movement_list
            where reference_id = 'd8100000-0000-0000-0000-000000000001'), 'RF-ZSM-000001',
  'stock movements show the refund number');

-- R2: another oil by card, not restocked (damaged)
select lives_ok(
  $$ select public.refund_sale(pg_temp.refund('d8100000-0000-0000-0000-000000000002',
       jsonb_build_array(jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000a', 3),
                                            'quantity', 1, 'restock', false)),
       '[{"method":"card","currency":"USD","amount":25,"reference":"zz-terminal-1"}]'), 'zz-sales-token') $$,
  'a card refund without restocking'
);
select is(pg_temp.on_hand('e8000000-0000-0000-0000-000000000002'), 8.0000, 'not restocked');

-- R3: the last oil gets what's left of the line: 74.99 - 50.00
select throws_ok(
  $$ select public.refund_sale(pg_temp.refund('d8100000-0000-0000-0000-000000000003',
       jsonb_build_array(jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000a', 3), 'quantity', 2)),
       '[{"method":"card","currency":"USD","amount":49.99}]'), 'zz-sales-token') $$,
  '22023', 'zz Sales Oil: only 1 left to refund.', 'can''t refund more than what''s left of a line'
);
select is(
  public.refund_sale(pg_temp.refund('d8100000-0000-0000-0000-000000000003',
    jsonb_build_array(jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000a', 3), 'quantity', 1)),
    '[{"method":"card","currency":"USD","amount":24.99}]', '{"expected_total":24.99}'), 'zz-sales-token') ->> 'total',
  '24.9900', 'the last unit takes the rounding (25.00 + 25.00 + 24.99 = 74.99)');

-- wrong money back
select throws_ok(
  $$ select public.refund_sale(pg_temp.refund('d8100000-0000-0000-0000-000000000004',
       jsonb_build_array(jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000a', 1), 'quantity', 1)),
       '[{"method":"card","currency":"USD","amount":9}]'), 'zz-sales-token') $$,
  '22023', '1.00 USD more must be given back.', 'giving back too little is refused'
);
select throws_ok(
  $$ select public.refund_sale(pg_temp.refund('d8100000-0000-0000-0000-000000000004',
       jsonb_build_array(jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000a', 1), 'quantity', 1)),
       '[{"method":"card","currency":"USD","amount":12}]'), 'zz-sales-token') $$,
  '22023', 'That gives back 2.00 USD more than the refund.', 'giving back too much is refused'
);
select throws_ok(
  $$ select public.refund_sale(pg_temp.refund('d8100000-0000-0000-0000-000000000004',
       jsonb_build_array(jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000a', 1), 'quantity', 1)),
       '[{"method":"cash","currency":"USD","amount":10}]')) $$,
  '22023', 'Cash comes out of a till: refund from an open till, or pick another method.',
  'cash refunds need a till'
);
select throws_ok(
  $$ select public.refund_sale(pg_temp.refund('d8100000-0000-0000-0000-000000000004',
       jsonb_build_array(
         jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000a', 1), 'quantity', 3),
         jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000a', 2), 'quantity', 1)),
       '[{"method":"cash","currency":"ZZM","amount":5370000}]'), 'zz-sales-token') $$,
  '22023', 'There should only be 1390000 ZZM in the drawer.', 'can''t give back more cash than the drawer holds'
);

-- R4: everything left (3 shampoo restocked, the coloring: a service, nothing to restock), $60 cash
select lives_ok(
  $$ select public.refund_sale(pg_temp.refund('d8100000-0000-0000-0000-000000000004',
       jsonb_build_array(
         jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000a', 1), 'quantity', 3),
         jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000a', 2), 'quantity', 1)),
       '[{"method":"cash","currency":"USD","amount":60}]'), 'zz-sales-token') $$,
  'refunding the rest'
);
select is(pg_temp.on_hand('e8000000-0000-0000-0000-000000000001'), 9.5000, 'shampoo back in stock (not the coloring''s)');
select is((select restock from public.refund_items where refund_id = 'd8100000-0000-0000-0000-000000000004'
            and sale_item_id = pg_temp.line('d8000000-0000-0000-0000-00000000000a', 2)), false,
  'a service is never restocked');
select is((pg_temp.sale('d8000000-0000-0000-0000-00000000000a')).status, 'refunded', 'sale fully refunded');
select is((pg_temp.sale('d8000000-0000-0000-0000-00000000000a')).refunded_total, 134.9900, 'all of it');
select is((pg_temp.client()).total_spent, 0.0000, 'client net spend back to 0');
select is((pg_temp.client()).total_refunded, 134.9900, 'client refunded total');
select is(pg_temp.cash('USD'), 90.0000, 'drawer USD: 50 + 100 - 60');
select is(
  (select (x ->> 'refunded_quantity')::numeric from jsonb_array_elements(
     public.sale_detail('d8000000-0000-0000-0000-00000000000a') -> 'items') x where (x ->> 'line_no')::int = 3),
  3::numeric, 'the detail shows what was refunded per line');
select is(jsonb_array_length(public.sale_detail('d8000000-0000-0000-0000-00000000000a') -> 'refunds'), 4,
  'and every refund');
select is(jsonb_array_length(public.sale_receipt('d8000000-0000-0000-0000-00000000000a') -> 'refunds'), 4,
  'the receipt (reprint) lists them too');

select throws_ok(
  $$ select public.refund_sale(pg_temp.refund('d8100000-0000-0000-0000-000000000005',
       jsonb_build_array(jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000a', 1), 'quantity', 1)),
       '[{"method":"card","currency":"USD","amount":10}]'), 'zz-sales-token') $$,
  '22023', 'This sale is already fully refunded.', 'nothing left to refund'
);
select throws_ok(
  $$ select public.void_sale('d8000000-0000-0000-0000-00000000000a', 'zz mistake') $$,
  '22023', 'This sale has refunds, so it can''t be voided. Refund what''s left instead.',
  'a refunded sale can''t be voided'
);

-- ---------------------------------------------------------------------------
-- Sale B: voided (2 shampoo + coloring = $50 cash, to the client)
-- ---------------------------------------------------------------------------
select pg_temp.as_cashier();
select public.complete_sale('zz-sales-token', jsonb_build_object(
  'id', 'd8000000-0000-0000-0000-00000000000b',
  'client_id', 'c8000000-0000-0000-0000-000000000c01',
  'items', '[{"variant_id":"e8000000-0000-0000-0000-000000000001","quantity":2},
             {"variant_id":"e8000000-0000-0000-0000-000000000004","quantity":1}]'::jsonb,
  'payments', '[{"method":"cash","currency":"USD","amount":50}]'::jsonb));
select is(pg_temp.on_hand('e8000000-0000-0000-0000-000000000001'), 7.0000, 'sale B took 2.5 shampoo');
select is((pg_temp.client()).visit_count, 2, 'client: two visits');

select throws_ok(
  $$ select public.void_sale('d8000000-0000-0000-0000-00000000000b', 'zz wrong items') $$,
  '42501', 'Missing permission: sales.void', 'a cashier can''t void alone'
);

reset role;
insert into private.pin_approvals (id, register_id, approver_staff_id, requested_by, permission) values
  ('f8300000-0000-0000-0000-000000000001', 'f8100000-0000-0000-0000-000000000001',
   'c8000000-0000-0000-0000-0000000000bb', 'c0000000-0000-0000-0000-000000000080', 'sales.void');
set local role authenticated;
select pg_temp.as_cashier();

select throws_ok(
  $$ select public.void_sale('d8000000-0000-0000-0000-00000000000b', ' ',
       '{"sales.void":"f8300000-0000-0000-0000-000000000001"}') $$,
  '22023', 'Say why the sale is voided.', 'a void needs a reason'
);
select is(
  public.void_sale('d8000000-0000-0000-0000-00000000000b', 'zz wrong items',
    '{"sales.void":"f8300000-0000-0000-0000-000000000001"}') -> 'cash_back',
  '[{"amount": 50.0000, "currency": "USD"}]'::jsonb, 'voided with a manager''s approval: hand back $50');
select is((pg_temp.sale('d8000000-0000-0000-0000-00000000000b')).status, 'voided', 'sale voided');
select is((pg_temp.sale('d8000000-0000-0000-0000-00000000000b')).void_approved_by,
  'c8000000-0000-0000-0000-0000000000bb'::uuid, 'the approver is recorded');
select is(pg_temp.on_hand('e8000000-0000-0000-0000-000000000001'), 9.5000, 'stock back, the service''s use too');
select is((select count(*) from pg_temp.moves('d8000000-0000-0000-0000-00000000000b', 'sale_void')), 2::bigint,
  'one sale_void movement per movement of the sale');
select is((pg_temp.client()).visit_count, 1, 'the client loses the visit');
select is((pg_temp.client()).total_spent, 0.0000, 'and the spend');
select is(pg_temp.cash('USD'), 90.0000, 'the voided sale''s cash leaves the drawer');

select pg_temp.as_manager();
select throws_ok($$ select public.void_sale('d8000000-0000-0000-0000-00000000000b', 'zz again') $$,
  '22023', 'This sale is already voided.', 'voided once');
select throws_ok(
  $$ select public.refund_sale(pg_temp.refund('d8100000-0000-0000-0000-000000000006',
       jsonb_build_array(jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000b', 1), 'quantity', 1)),
       '[{"method":"card","currency":"USD","amount":10}]', '{}', 'd8000000-0000-0000-0000-00000000000b'), 'zz-sales-token') $$,
  '22023', 'This sale was voided: there is nothing to refund.', 'a voided sale can''t be refunded'
);
select throws_ok(
  $$ select public.edit_sale('d8000000-0000-0000-0000-00000000000b', '{"note":"x"}', 'zz') $$,
  '22023', 'A voided sale can''t be edited.', 'nor edited'
);

-- ---------------------------------------------------------------------------
-- Sale C: edits (one shampoo, $10 cash, walk-in)
-- ---------------------------------------------------------------------------
select pg_temp.as_cashier();
select public.complete_sale('zz-sales-token', jsonb_build_object(
  'id', 'd8000000-0000-0000-0000-00000000000c',
  'items', '[{"variant_id":"e8000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
  'payments', '[{"method":"cash","currency":"USD","amount":10}]'::jsonb));

select throws_ok(
  $$ select public.edit_sale('d8000000-0000-0000-0000-00000000000c', '{"note":"zz"}', 'zz typo') $$,
  '42501', 'Missing permission: sales.edit', 'a cashier can''t edit a completed sale alone'
);

select pg_temp.as_manager();
select throws_ok(
  $$ select public.edit_sale('d8000000-0000-0000-0000-00000000000c',
       '{"client_id":"c8000000-0000-0000-0000-000000000c01"}', '') $$,
  '22023', 'Say why the sale is changed.', 'an edit needs a reason'
);
select is(
  public.edit_sale('d8000000-0000-0000-0000-00000000000c',
    '{"client_id":"c8000000-0000-0000-0000-000000000c01"}', 'zz forgot the client') -> 'changes' -> 0 ->> 'field',
  'client', 'the client is attached afterwards');
select is((pg_temp.client()).visit_count, 2, 'and gets the visit');
select is((pg_temp.client()).total_spent, 10.0000, 'and the spend');
select throws_ok(
  $$ select public.edit_sale('d8000000-0000-0000-0000-00000000000c',
       '{"client_id":"c8000000-0000-0000-0000-000000000c01"}', 'zz again') $$,
  '22023', 'Nothing changed.', 'an edit must change something'
);
select is(
  jsonb_array_length(public.edit_sale('d8000000-0000-0000-0000-00000000000c',
    jsonb_build_object('note', 'zz gift',
                       'lines', jsonb_build_array(jsonb_build_object(
                         'id', pg_temp.line('d8000000-0000-0000-0000-00000000000c', 1),
                         'staff_id', 'c8000000-0000-0000-0000-0000000000bb'))),
    'zz the manager sold it') -> 'changes'),
  2, 'note and seller in one revision');
select is((select staff_id from public.sale_items where sale_id = 'd8000000-0000-0000-0000-00000000000c'),
  'c8000000-0000-0000-0000-0000000000bb'::uuid, 'the seller changed (commission goes to them)');
select is(
  (public.edit_sale('d8000000-0000-0000-0000-00000000000c',
    jsonb_build_object('payments', jsonb_build_array(jsonb_build_object(
      'id', (select id from public.sale_payments where sale_id = 'd8000000-0000-0000-0000-00000000000c'),
      'method', 'card', 'reference', 'zz-terminal-2'))),
    'zz it was paid by card') ->> 'revision_no')::integer,
  3, 'a payment method corrected while the till is open');
select is(pg_temp.cash('USD'), 90.0000, 'the drawer no longer expects that cash');
select is((select payment_methods from public.sale_list where id = 'd8000000-0000-0000-0000-00000000000c'),
  array['card'], 'the list shows the corrected method');
select is((select count(*) from public.sale_revisions where sale_id = 'd8000000-0000-0000-0000-00000000000c'),
  3::bigint, 'every edit is a revision');
select is((pg_temp.sale('d8000000-0000-0000-0000-00000000000c')).revision_count, 3, 'counted on the sale');

-- lines and payments stay immutable outside edit_sale
reset role;
select throws_ok(
  $$ update public.sale_items set staff_id = null where sale_id = 'd8000000-0000-0000-0000-00000000000c' $$,
  '42501', 'public.sale_items is append-only', 'sale lines can''t be changed directly'
);
select set_config('shiftpos.sale_edit', 'on', true);
select throws_ok(
  $$ update public.sale_items set quantity = 9 where sale_id = 'd8000000-0000-0000-0000-00000000000c' $$,
  '42501', 'public.sale_items is append-only', 'edits only touch the seller'
);
select throws_ok(
  $$ update public.sale_payments set amount = 1 where sale_id = 'd8000000-0000-0000-0000-00000000000c' $$,
  '42501', 'public.sale_payments is append-only', 'and a payment''s method / reference'
);
select set_config('shiftpos.sale_edit', 'off', true);
set local role authenticated;

-- ---------------------------------------------------------------------------
-- After the till closes
-- ---------------------------------------------------------------------------
select pg_temp.as_cashier();
select lives_ok(
  $$ select public.close_register_session('zz-sales-token',
       '[{"currency":"USD","counted":90},{"currency":"ZZM","counted":1390000}]') $$,
  'the till closes with the refunds and the void accounted for'
);
select is(
  (select (c ->> 'difference')::numeric from jsonb_array_elements(
     public.register_session_report((select id from public.register_sessions
                                      where register_id = 'f8100000-0000-0000-0000-000000000001')) -> 'cash') c
    where c ->> 'currency' = 'ZZM'),
  0::numeric, 'no difference in TP');
select is(
  public.register_session_report((select id from public.register_sessions
                                   where register_id = 'f8100000-0000-0000-0000-000000000001')) -> 'refunds' ->> 'count',
  '4', 'the Z report counts the refunds');
select is(
  public.register_session_report((select id from public.register_sessions
                                   where register_id = 'f8100000-0000-0000-0000-000000000001')) -> 'voids' ->> 'total',
  '50.0000', 'and the voids');
select is(
  (select (c ->> 'cash_refunds')::numeric from jsonb_array_elements(
     public.register_session_report((select id from public.register_sessions
                                      where register_id = 'f8100000-0000-0000-0000-000000000001')) -> 'cash') c
    where c ->> 'currency' = 'USD'),
  60::numeric, 'cash refunds per currency');

select pg_temp.as_manager();
select throws_ok(
  $$ select public.void_sale('d8000000-0000-0000-0000-00000000000c', 'zz late') $$,
  '22023', 'The till session of this sale is closed, so it can''t be voided. Refund it instead.',
  'no voids after the till closed'
);
select throws_ok(
  $$ select public.edit_sale('d8000000-0000-0000-0000-00000000000c', '{"note":"zz later"}', 'zz late') $$,
  '22023', 'Sales can''t be edited once their till session is closed (see Settings > Business).',
  'no edits after close unless the business allows it'
);

reset role;
update public.business set allow_sale_edit_after_close = true where singleton;
set local role authenticated;
select pg_temp.as_manager();

select throws_ok(
  $$ select public.edit_sale('d8000000-0000-0000-0000-00000000000c', '{"note":"zz later"}', 'zz late') $$,
  '42501', 'Missing permission: sales.edit_after_close', 'then it needs sales.edit_after_close'
);
select is(public.sale_detail('d8000000-0000-0000-0000-00000000000c') -> 'rules' ->> 'edit_permission',
  'sales.edit_after_close', 'the detail says which permission an edit needs');

select pg_temp.act_as(array['*'], 'c8000000-0000-0000-0000-0000000000bb');
select lives_ok(
  $$ select public.edit_sale('d8000000-0000-0000-0000-00000000000c', '{"note":"zz later"}', 'zz late') $$,
  'with it, a closed sale''s note can change'
);
select throws_ok(
  $$ select public.edit_sale('d8000000-0000-0000-0000-00000000000c',
       jsonb_build_object('payments', jsonb_build_array(jsonb_build_object(
         'id', (select id from public.sale_payments where sale_id = 'd8000000-0000-0000-0000-00000000000c'),
         'method', 'cash'))), 'zz late') $$,
  '22023', 'A payment can only be corrected while its till session is open.',
  'but not its payments (the Z report is final)'
);
select throws_ok(
  $$ select public.refund_sale(pg_temp.refund('d8100000-0000-0000-0000-000000000007',
       jsonb_build_array(jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000c', 1), 'quantity', 1)),
       '[{"method":"cash","currency":"USD","amount":10}]', '{}', 'd8000000-0000-0000-0000-00000000000c'), 'zz-sales-token') $$,
  '22023', 'Cash comes out of a till: refund from an open till, or pick another method.',
  'no cash refund from a closed till'
);
select is(
  public.refund_sale(pg_temp.refund('d8100000-0000-0000-0000-000000000007',
    jsonb_build_array(jsonb_build_object('sale_item_id', pg_temp.line('d8000000-0000-0000-0000-00000000000c', 1), 'quantity', 1)),
    '[{"method":"transfer","currency":"USD","amount":10}]', '{}', 'd8000000-0000-0000-0000-00000000000c')) ->> 'sale_status',
  'refunded', 'a refund by transfer from the back office (no till)');
select is((select session_id from public.refunds where id = 'd8100000-0000-0000-0000-000000000007'), null::uuid,
  'it belongs to no till session');
select is((select location_id from public.refunds where id = 'd8100000-0000-0000-0000-000000000007'),
  'f8000000-0000-0000-0000-000000000001'::uuid, 'and goes back to the sale''s store');

select * from finish();
rollback;
