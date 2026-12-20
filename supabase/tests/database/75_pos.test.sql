-- Phase 5: the till (register sessions, pricing, payments in several currencies, holds, stock, clients).
begin;

create extension if not exists pgtap with schema extensions;

select plan(72);

create or replace function pg_temp.act_as(p_permissions text[], p_staff uuid default 'c7500000-0000-0000-0000-0000000000aa')
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', 'c0000000-0000-0000-0000-000000000075', 'role', 'authenticated',
    'app_permissions', p_permissions, 'location_ids', array['*'], 'staff_id', p_staff
  )::text, true);
$$;

create or replace function pg_temp.on_hand(p_variant uuid)
returns numeric language sql security definer as $$
  select coalesce((select on_hand from public.stock_levels
                    where variant_id = p_variant and location_id = 'f7500000-0000-0000-0000-000000000001'), 0);
$$;

create or replace function pg_temp.sale(p_id uuid)
returns public.sales language sql security definer as $$
  select * from public.sales where id = p_id;
$$;

-- a cart with the given lines (variant, qty) and payments, as the till sends it
create or replace function pg_temp.cart(p_id text, p_items jsonb, p_payments jsonb default '[]', p_change jsonb default '[]',
                                        p_extra jsonb default '{}')
returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'items', p_items, 'payments', p_payments, 'change', p_change) || p_extra;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures (as the system)
-- ---------------------------------------------------------------------------
update public.business set allow_negative_stock = false, tax_enabled = false, require_discount_reason = false
 where singleton;

insert into public.currencies (code, name, symbol, decimals, cash_rounding, is_base)
values ('ZZL', 'Test Lira', 'TL', 0, 5000, false);
insert into public.exchange_rates (currency_code, rate, note) values ('ZZL', 89500, 'test');

insert into public.locations (id, name, code, type) values
  ('f7500000-0000-0000-0000-000000000001', 'zz POS Test Store', 'ZPS', 'store');
insert into public.registers (id, location_id, name) values
  ('f7510000-0000-0000-0000-000000000001', 'f7500000-0000-0000-0000-000000000001', 'zz Counter');
insert into private.register_tokens (register_id, token_hash) values
  ('f7510000-0000-0000-0000-000000000001', encode(extensions.digest('zz-till-token', 'sha256'), 'hex'));

insert into public.staff (id, first_name, role_id) values
  ('c7500000-0000-0000-0000-0000000000aa', 'zz Cashier', (select id from public.roles where key = 'staff'));

insert into public.tax_classes (id, name, rate) values ('f7520000-0000-0000-0000-000000000001', 'zz VAT', 11);

insert into public.products (id, type, name, track_stock, tax_class_id) values
  ('a7500000-0000-0000-0000-000000000001', 'product', 'zz POS Shampoo', true, 'f7520000-0000-0000-0000-000000000001'),
  ('a7500000-0000-0000-0000-000000000002', 'product', 'zz POS Oil', true, 'f7520000-0000-0000-0000-000000000001'),
  ('a7500000-0000-0000-0000-000000000003', 'product', 'zz POS Comb', true, 'f7520000-0000-0000-0000-000000000001'),
  ('a7500000-0000-0000-0000-000000000004', 'service', 'zz POS Coloring', false, 'f7520000-0000-0000-0000-000000000001');

insert into public.product_variants (id, product_id, sku, price, cost) values
  ('e7500000-0000-0000-0000-000000000001', 'a7500000-0000-0000-0000-000000000001', 'ZZPOS-SH', 10, 4),
  ('e7500000-0000-0000-0000-000000000002', 'a7500000-0000-0000-0000-000000000002', 'ZZPOS-OIL', 25, 10),
  ('e7500000-0000-0000-0000-000000000003', 'a7500000-0000-0000-0000-000000000003', 'ZZPOS-COMB', 13.5, 3),
  ('e7500000-0000-0000-0000-000000000004', 'a7500000-0000-0000-0000-000000000004', 'ZZPOS-COL', 30, 0);

insert into public.variant_barcodes (variant_id, barcode) values ('e7500000-0000-0000-0000-000000000003', 'ZZ7500000003');
insert into public.variant_location_prices (variant_id, location_id, price) values
  ('e7500000-0000-0000-0000-000000000002', 'f7500000-0000-0000-0000-000000000001', 22);
-- coloring uses half a bottle of shampoo
insert into public.variant_components (variant_id, component_variant_id, quantity) values
  ('e7500000-0000-0000-0000-000000000004', 'e7500000-0000-0000-0000-000000000001', 0.5);

select private.post_stock_movement('e7500000-0000-0000-0000-000000000001', 'f7500000-0000-0000-0000-000000000001', 10, 'adjustment', null, null);
select private.post_stock_movement('e7500000-0000-0000-0000-000000000002', 'f7500000-0000-0000-0000-000000000001', 10, 'adjustment', null, null);
select private.post_stock_movement('e7500000-0000-0000-0000-000000000003', 'f7500000-0000-0000-0000-000000000001', 10, 'adjustment', null, null);

insert into public.clients (id, first_name) values ('c7500000-0000-0000-0000-000000000c01', 'zz POS Client');

set local role authenticated;

-- ---------------------------------------------------------------------------
-- The till and its session
-- ---------------------------------------------------------------------------
select pg_temp.act_as((select permissions from public.roles where key = 'staff'));

select throws_ok($$ select public.pos_context('not-a-token') $$, '42501', 'This device isn''t a registered till.',
  'an unknown device is not a till');
select is(public.pos_context('zz-till-token') -> 'session', 'null'::jsonb, 'no session before opening');
select is((public.pos_context('zz-till-token') -> 'me' ->> 'max_discount_percent')::numeric,
  (select max_discount_percent from public.roles where key = 'staff'), 'the till knows my discount limit');

select throws_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000001',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000001","quantity":1}]')) $$,
  '22023', 'Open the till before selling.', 'no sale before the till is open'
);

select is(
  public.open_register_session('zz-till-token', '[{"currency":"USD","amount":50},{"currency":"ZZL","amount":500000}]')
    -> 'session' ->> 'status',
  'open', 'staff open the till with a float per currency'
);
select throws_ok($$ select public.open_register_session('zz-till-token') $$, '22023', 'This till is already open.',
  'one open session per till');
select is(
  (select opening_float from public.register_session_currencies rc join public.register_sessions s on s.id = rc.session_id
    where s.register_id = 'f7510000-0000-0000-0000-000000000001' and s.status = 'open' and rc.currency = 'ZZL'),
  500000.0000, 'float recorded per currency');

select pg_temp.act_as((select permissions from public.roles where key = 'warehouse'));
select throws_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000001',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000001","quantity":1}]')) $$,
  '42501', 'Missing permission: pos.sell', 'warehouse staff cannot sell'
);

-- ---------------------------------------------------------------------------
-- Catalog lookups
-- ---------------------------------------------------------------------------
select pg_temp.act_as((select permissions from public.roles where key = 'staff'));

select is((select price from public.pos_variants('zz-till-token', null, 'ZZ7500000003')), 13.5000,
  'scanning a barcode finds the variant');
select is((select variant_id from public.pos_variants('zz-till-token', null, 'zzpos-oil')),
  'e7500000-0000-0000-0000-000000000002'::uuid, 'a SKU works too (any case)');
select is((select price from public.pos_variants('zz-till-token', 'a7500000-0000-0000-0000-000000000002')), 22.0000,
  'the price here is the location price');
select is((select on_hand from public.pos_products('zz-till-token', 'zz POS Shampoo')), 10.0000,
  'product tiles show stock here');
select is(
  (select array_agg(price order by price) from public.pos_cart_variants('zz-till-token',
     array['e7500000-0000-0000-0000-000000000001', 'e7500000-0000-0000-0000-000000000002']::uuid[])),
  array[10.0000, 22.0000]::numeric[], 'a held cart''s items come back at today''s prices here');

-- ---------------------------------------------------------------------------
-- A simple cash sale
-- ---------------------------------------------------------------------------
select is(
  public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000001',
    '[{"variant_id":"e7500000-0000-0000-0000-000000000001","quantity":2},
      {"variant_id":"e7500000-0000-0000-0000-000000000002","quantity":1}]',
    '[{"method":"cash","currency":"USD","amount":50}]', '[{"currency":"USD","amount":8}]',
    '{"expected_total":42}')) ->> 'number',
  'ZPS-000001', 'sale numbered per location');
select is((pg_temp.sale('d7500000-0000-0000-0000-000000000001')).total, 42.0000, 'total 2 x 10 + 22');
select is((pg_temp.sale('d7500000-0000-0000-0000-000000000001')).rounding, 0.0000, 'no rounding');
select is((pg_temp.sale('d7500000-0000-0000-0000-000000000001')).rates ->> 'ZZL', '89500.000000', 'rates snapshotted');
select is(pg_temp.on_hand('e7500000-0000-0000-0000-000000000001'), 8.0000, 'stock went down');

-- the same sale again (lost connection, retried)
select is(
  public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000001',
    '[{"variant_id":"e7500000-0000-0000-0000-000000000001","quantity":2}]',
    '[{"method":"cash","currency":"USD","amount":50}]')) ->> 'repeated',
  'true', 'completing the same sale twice returns the first');
select is(pg_temp.on_hand('e7500000-0000-0000-0000-000000000001'), 8.0000, 'and doesn''t take stock twice');

select throws_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000002',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000001","quantity":1}]',
       '[{"method":"cash","currency":"USD","amount":9}]', '[]', '{"expected_total":9}')) $$,
  '22023', null, 'a total that differs from the till''s is refused'
);

-- ---------------------------------------------------------------------------
-- Paying in two currencies (PLAN.md §8: $23.50, $20 + 400,000, change 85,000)
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000002',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000001","quantity":1},
         {"variant_id":"e7500000-0000-0000-0000-000000000003","quantity":1}]',
       '[{"method":"cash","currency":"USD","amount":20}]')) $$,
  '22023', '3.50 USD is still due.', 'underpaying is refused'
);
select throws_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000002',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000001","quantity":1},
         {"variant_id":"e7500000-0000-0000-0000-000000000003","quantity":1}]',
       '[{"method":"cash","currency":"USD","amount":30}]')) $$,
  '22023', null, 'overpaying without giving change is refused'
);
select throws_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000002',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000001","quantity":1},
         {"variant_id":"e7500000-0000-0000-0000-000000000003","quantity":1}]',
       '[{"method":"card","currency":"USD","amount":30}]', '[{"currency":"USD","amount":6.5}]')) $$,
  '22023', 'Change can only be given back from cash.', 'no change from a card payment'
);
select lives_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000002',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000001","quantity":1},
         {"variant_id":"e7500000-0000-0000-0000-000000000003","quantity":1}]',
       '[{"method":"cash","currency":"USD","amount":20},{"method":"cash","currency":"ZZL","amount":400000}]',
       '[{"currency":"ZZL","amount":85000}]', '{"expected_total":23.5}')) $$,
  'pays $20 + 400,000 and gets 85,000 back'
);
select is((pg_temp.sale('d7500000-0000-0000-0000-000000000002')).rounding, 0.0196,
  'cash rounding is recorded on the sale');
select is((select count(*) from public.sale_payments where sale_id = 'd7500000-0000-0000-0000-000000000002'),
  2::bigint, 'one payment row per tender');
select is((select amount_base from public.sale_payments
            where sale_id = 'd7500000-0000-0000-0000-000000000002' and currency = 'ZZL'), 4.4693,
  'payment kept with its base equivalent');

-- ---------------------------------------------------------------------------
-- Discounts, price overrides, approvals
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000003',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000001","quantity":1,"discount_type":"percent","discount_value":50}]',
       '[{"method":"cash","currency":"USD","amount":5}]')) $$,
  '42501', 'Missing permission: pos.discount.override_limit', 'a discount above my limit needs a manager'
);
select throws_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000003',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000001","quantity":1,"unit_price":8}]',
       '[{"method":"cash","currency":"USD","amount":8}]')) $$,
  '42501', 'Missing permission: pos.price.override', 'changing a price needs pos.price.override'
);

-- a manager's PIN approval (as approve_with_pin would create it)
reset role;
insert into private.pin_approvals (id, register_id, approver_staff_id, requested_by, permission) values
  ('f7530000-0000-0000-0000-000000000001', 'f7510000-0000-0000-0000-000000000001',
   'c7500000-0000-0000-0000-0000000000aa', 'c0000000-0000-0000-0000-000000000075', 'pos.price.override');
set local role authenticated;
select pg_temp.act_as((select permissions from public.roles where key = 'staff'));

select lives_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000003',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000001","quantity":1,"unit_price":8}]',
       '[{"method":"cash","currency":"USD","amount":8}]', '[]',
       '{"approvals":{"pos.price.override":"f7530000-0000-0000-0000-000000000001"}}')) $$,
  'with a manager''s approval the price change goes through'
);
select is((select price_approved_by from public.sale_items where sale_id = 'd7500000-0000-0000-0000-000000000003'),
  'c7500000-0000-0000-0000-0000000000aa'::uuid, 'the approver is recorded on the line');
select throws_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000004',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000001","quantity":1,"unit_price":8}]',
       '[{"method":"cash","currency":"USD","amount":8}]', '[]',
       '{"approvals":{"pos.price.override":"f7530000-0000-0000-0000-000000000001"}}')) $$,
  '42501', null, 'an approval is used once'
);

-- a manager sells with a line discount and a cart discount
select pg_temp.act_as((select permissions from public.roles where key = 'manager'));
select lives_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000004',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000001","quantity":1,"discount_type":"percent","discount_value":10},
         {"variant_id":"e7500000-0000-0000-0000-000000000003","quantity":1}]',
       '[{"method":"card","currency":"USD","amount":17.5}]', '[]',
       '{"cart_discount":{"type":"amount","value":5},"expected_total":17.5}')) $$,
  'line 10% + $5 off the cart'
);
select results_eq(
  $$ select line_discount, cart_discount, total from public.sale_items
      where sale_id = 'd7500000-0000-0000-0000-000000000004' order by line_no $$,
  $$ values (1.0000::numeric, 2.0000::numeric, 7.0000::numeric), (0.0000, 3.0000, 10.5000) $$,
  'the cart discount is shared in proportion (9 : 13.50)'
);
select is((pg_temp.sale('d7500000-0000-0000-0000-000000000004')).discount_total, 6.0000, 'discount total');

reset role;
update public.business set require_discount_reason = true where singleton;
set local role authenticated;
select throws_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000005',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000001","quantity":1,"discount_type":"amount","discount_value":1}]',
       '[{"method":"card","currency":"USD","amount":9}]')) $$,
  '22023', 'Give a reason for the discount.', 'the business can require a reason'
);
reset role;
update public.business set require_discount_reason = false where singleton;

-- ---------------------------------------------------------------------------
-- Tax
-- ---------------------------------------------------------------------------
update public.business set tax_enabled = true, prices_include_tax = true where singleton;
set local role authenticated;
select lives_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000005',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000001","quantity":1}]',
       '[{"method":"card","currency":"USD","amount":10}]', '[]', '{"expected_total":10}')) $$,
  'prices include tax: the total stays 10');
select is((pg_temp.sale('d7500000-0000-0000-0000-000000000005')).tax_total, 0.9900, 'tax inside the price: 10 x 11/111');

reset role;
update public.business set prices_include_tax = false where singleton;
set local role authenticated;
select lives_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000006',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000001","quantity":1}]',
       '[{"method":"card","currency":"USD","amount":11.1}]', '[]', '{"expected_total":11.1}')) $$,
  'prices without tax: 11% is added');
select is((pg_temp.sale('d7500000-0000-0000-0000-000000000006')).total, 11.1000, 'total with tax added');
reset role;
update public.business set tax_enabled = false, prices_include_tax = true where singleton;
set local role authenticated;

-- ---------------------------------------------------------------------------
-- Services, stock rule, clients
-- ---------------------------------------------------------------------------
-- shampoo: 10 - 2 - 1 - 1 - 1 - 1 - 1 sold so far
select is(pg_temp.on_hand('e7500000-0000-0000-0000-000000000001'), 3.0000, 'shampoo before the coloring');
select lives_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000007',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000004","quantity":2}]',
       '[{"method":"cash","currency":"USD","amount":60}]', '[]',
       '{"client_id":"c7500000-0000-0000-0000-000000000c01"}')) $$,
  'two colorings for a client');
select is(pg_temp.on_hand('e7500000-0000-0000-0000-000000000001'), 2.0000, 'a service uses its components');
reset role;
select is((select type from public.stock_movements where reference_id = 'd7500000-0000-0000-0000-000000000007'),
  'service_consumption', 'posted as service consumption');
select is((select unit_cost from public.sale_items where sale_id = 'd7500000-0000-0000-0000-000000000007'), 2.0000,
  'a service''s cost is its components'' cost');
select is((select visit_count from public.clients where id = 'c7500000-0000-0000-0000-000000000c01'), 1,
  'the client got a visit');
select is((select total_spent from public.clients where id = 'c7500000-0000-0000-0000-000000000c01'), 60.0000,
  'and the amount spent');
set local role authenticated;
select pg_temp.act_as((select permissions from public.roles where key = 'staff'));

select throws_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000008',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000002","quantity":50}]',
       '[{"method":"cash","currency":"USD","amount":1100}]')) $$,
  '22023', null, 'not enough stock: refused when negative stock isn''t allowed'
);

-- ---------------------------------------------------------------------------
-- Held sales
-- ---------------------------------------------------------------------------
select is(
  (public.hold_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000009',
     '[{"variant_id":"e7500000-0000-0000-0000-000000000003","quantity":2}]')) ->> 'total')::numeric,
  27.0000, 'hold a cart');
-- comb: 10 - 1 - 1 sold so far
select is(pg_temp.on_hand('e7500000-0000-0000-0000-000000000003'), 8.0000, 'holding takes no stock');
select is((select count(*) from public.held_sales('zz-till-token') where id = 'd7500000-0000-0000-0000-000000000009'),
  1::bigint, 'held carts are listed at the store');
select lives_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000009',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000003","quantity":2}]',
       '[{"method":"cash","currency":"USD","amount":27}]')) $$,
  'resume and complete a held sale');
select is((pg_temp.sale('d7500000-0000-0000-0000-000000000009')).status, 'completed', 'the held sale is completed');
select is((select count(*) from public.held_sales('zz-till-token') where id = 'd7500000-0000-0000-0000-000000000009'),
  0::bigint, 'and no longer held');

select lives_ok(
  $$ select public.hold_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000010',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000003","quantity":1}]')) $$, 'hold another');
select lives_ok($$ select public.discard_held_sale('zz-till-token', 'd7500000-0000-0000-0000-000000000010') $$,
  'discard it');
select throws_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000010',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000003","quantity":1}]',
       '[{"method":"cash","currency":"USD","amount":13.5}]')) $$,
  '22023', 'This held sale was discarded.', 'a discarded cart can''t be completed');

-- ---------------------------------------------------------------------------
-- Visibility and the receipt
-- ---------------------------------------------------------------------------
select is((select count(*) from public.sales where id = 'd7500000-0000-0000-0000-000000000001'), 1::bigint,
  'the cashier sees their own sale');
select is(jsonb_array_length(public.sale_receipt('d7500000-0000-0000-0000-000000000002') -> 'payments'), 2,
  'the receipt lists both tenders');
select throws_ok($$ select unit_cost from public.sale_items limit 1 $$, '42501', null,
  'line costs are hidden');

select pg_temp.act_as((select permissions from public.roles where key = 'staff'), 'c7500000-0000-0000-0000-0000000000bb');
select is((select count(*) from public.sales where id = 'd7500000-0000-0000-0000-000000000001'), 0::bigint,
  'another cashier without sales.view_all doesn''t');
select pg_temp.act_as('{stock.view}');
select is(
  (select reference_number from public.stock_movement_list
    where reference_id = 'd7500000-0000-0000-0000-000000000001' limit 1),
  'ZPS-000001', 'stock movements show the sale number');

-- ---------------------------------------------------------------------------
-- Cash in/out and closing
-- ---------------------------------------------------------------------------
select pg_temp.act_as((select permissions from public.roles where key = 'staff'));
select throws_ok($$ select public.register_cash_move('zz-till-token', 'USD', -5, 'lunch') $$,
  '42501', 'Missing permission: pos.cash_in_out', 'staff can''t take cash out');

select pg_temp.act_as((select permissions from public.roles where key = 'manager'));
select throws_ok($$ select public.register_cash_move('zz-till-token', 'USD', -1000, 'bank') $$,
  '22023', null, 'can''t take out more than the drawer holds');
select lives_ok($$ select public.register_cash_move('zz-till-token', 'USD', 10, 'change float') $$, 'cash in');
select lives_ok($$ select public.register_cash_move('zz-till-token', 'USD', -5, 'petty cash', 'milk') $$, 'cash out');

-- USD cash: 50 float + 50 + 20 + 8 + 60 + 27 sales - 8 change + 10 - 5 = 212
select is(
  (select c ->> 'expected' from jsonb_array_elements(public.pos_context('zz-till-token') -> 'session' -> 'cash') c
    where c ->> 'currency' = 'USD'),
  '212.0000', 'expected cash in USD');

select throws_ok($$ select public.close_register_session('zz-till-token', '[{"currency":"USD","counted":210}]') $$,
  '22023', 'Count the ZZL in the drawer.', 'every currency with cash must be counted');
select is(
  (select c ->> 'difference' from jsonb_array_elements(
     public.close_register_session('zz-till-token',
       '[{"currency":"USD","counted":210},{"currency":"ZZL","counted":815000}]', 'zz end of day') -> 'cash') c
    where c ->> 'currency' = 'USD'),
  '-2.0000', 'closing records over/short per currency');
select is(
  (select difference from public.register_session_currencies rc join public.register_sessions s on s.id = rc.session_id
    where s.register_id = 'f7510000-0000-0000-0000-000000000001' and rc.currency = 'ZZL'),
  0.0000, 'ZZL: 500,000 + 400,000 - 85,000 counted right');
select throws_ok(
  $$ select public.complete_sale('zz-till-token', pg_temp.cart('d7500000-0000-0000-0000-000000000011',
       '[{"variant_id":"e7500000-0000-0000-0000-000000000003","quantity":1}]',
       '[{"method":"cash","currency":"USD","amount":13.5}]')) $$,
  '22023', 'Open the till before selling.', 'no sales once closed');

select * from finish();
rollback;
