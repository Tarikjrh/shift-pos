-- Phase 3: purchasing (suppliers, orders, receiving, average cost, returns, reorder suggestions).
begin;

create extension if not exists pgtap with schema extensions;

select plan(49);

create or replace function pg_temp.act_as(p_permissions text[], p_locations text[] default '{*}')
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', 'c0000000-0000-0000-0000-000000000001', 'role', 'authenticated',
    'app_permissions', p_permissions, 'location_ids', p_locations
  )::text, true);
$$;

create or replace function pg_temp.on_hand(p_variant uuid, p_location uuid)
returns numeric language sql security definer as $$
  select on_hand from public.stock_levels where variant_id = p_variant and location_id = p_location;
$$;

create or replace function pg_temp.cost(p_variant uuid)
returns numeric language sql security definer as $$
  select cost from public.product_variants where id = p_variant;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures (as the system): two stores, a test currency at 2 per USD, two items.
-- ---------------------------------------------------------------------------
update public.business set allow_negative_stock = false where singleton;

insert into public.currencies (code, name, symbol, decimals, cash_rounding, is_base)
values ('ZZT', 'Test Pound', 'TP', 2, 0.01, false);
insert into public.exchange_rates (currency_code, rate, note) values ('ZZT', 2, 'test');

insert into public.locations (id, name, code, type) values
  ('f7000000-0000-0000-0000-000000000001', 'zz Pur Test Store A', 'PTA', 'store'),
  ('f7000000-0000-0000-0000-000000000002', 'zz Pur Test Store B', 'PTB', 'store');

insert into public.products (id, type, name, track_stock) values
  ('a7000000-0000-0000-0000-000000000001', 'product', 'zz Pur Shampoo', true),
  ('a7000000-0000-0000-0000-000000000002', 'product', 'zz Pur Oil', true);

insert into public.product_variants (id, product_id, sku, price, cost) values
  ('e7000000-0000-0000-0000-000000000001', 'a7000000-0000-0000-0000-000000000001', 'ZZP-SH', 10, 4),
  ('e7000000-0000-0000-0000-000000000002', 'a7000000-0000-0000-0000-000000000002', 'ZZP-OIL', 30, 10);

set local role authenticated;

-- ---------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------
select pg_temp.act_as((select permissions from public.roles where key = 'staff'));
select throws_ok(
  $$ insert into public.suppliers (name, currency) values ('zz Pur Nope', 'USD') $$,
  '42501', null, 'staff cannot create suppliers'
);
select throws_ok(
  $$ select public.save_purchase_order('{}') $$,
  '42501', 'Missing permission: purchasing.manage', 'staff cannot order'
);

-- Manager at both stores
select pg_temp.act_as((select permissions from public.roles where key = 'manager'),
  '{f7000000-0000-0000-0000-000000000001,f7000000-0000-0000-0000-000000000002}');

-- ---------------------------------------------------------------------------
-- Suppliers
-- ---------------------------------------------------------------------------
insert into public.suppliers (id, name, currency, email) values
  ('57000000-0000-0000-0000-000000000001', '  zz Pur Supplier One ', 'zzt', ' Orders@One.TEST '),
  ('57000000-0000-0000-0000-000000000002', 'zz Pur Supplier Two', 'USD', null);

select is(
  (select array[name, currency, email] from public.supplier_list where id = '57000000-0000-0000-0000-000000000001'),
  array['zz Pur Supplier One', 'ZZT', 'orders@one.test'], 'supplier fields are cleaned up'
);
select throws_ok(
  $$ insert into public.suppliers (name, currency) values ('zz Pur Bad', 'QQQ') $$,
  '22023', 'Unknown currency QQQ.', 'suppliers use a known currency'
);
select throws_ok(
  $$ insert into public.suppliers (name, currency) values ('ZZ PUR SUPPLIER TWO', 'USD') $$,
  '23505', null, 'supplier names are unique'
);

-- Opening stock at B, so receiving at A averages the cost
select lives_ok(
  $$ select public.adjust_stock('f7000000-0000-0000-0000-000000000002', 'opening_stock',
       '[{"variant_id": "e7000000-0000-0000-0000-000000000001", "quantity": 10}]') $$,
  'opening stock at store B (cost 4)'
);

-- ---------------------------------------------------------------------------
-- A purchase order in the supplier's currency
-- ---------------------------------------------------------------------------
select set_config('test.po1', (public.save_purchase_order('{
  "supplier_id": "57000000-0000-0000-0000-000000000001",
  "location_id": "f7000000-0000-0000-0000-000000000001",
  "supplier_reference": "Q-17",
  "items": [{"variant_id": "e7000000-0000-0000-0000-000000000001", "quantity": 10, "unit_cost": 8, "supplier_sku": "ONE-SH"},
            {"variant_id": "e7000000-0000-0000-0000-000000000002", "quantity": 5, "unit_cost": 30}]
}') ->> 'id'), true);

select is(
  (select array[number, status, currency, exchange_rate::text] from public.purchase_order_list
    where id = current_setting('test.po1')::uuid),
  array['PO-PTA-000001', 'draft', 'ZZT', '2.000000'], 'a new order is a numbered draft in the supplier''s currency'
);
select is(
  (select array[total, total_base] from public.purchase_order_list where id = current_setting('test.po1')::uuid),
  array[230, 115]::numeric[], 'totals in the order currency and the base currency'
);
select is(pg_temp.on_hand('e7000000-0000-0000-0000-000000000001', 'f7000000-0000-0000-0000-000000000001'),
  null, 'ordering moves no stock');

select is((public.order_purchase_order(current_setting('test.po1')::uuid) ->> 'number'), 'PO-PTA-000001',
  'placing the order');
select is((select status from public.purchase_order_list where id = current_setting('test.po1')::uuid),
  'ordered', 'it is now ordered');
select is(
  (select array_agg(coalesce(supplier_sku, '-') order by label) from public.supplier_variant_list
    where supplier_id = '57000000-0000-0000-0000-000000000001'),
  array['-', 'ONE-SH'], 'placing an order links the supplier to its items'
);
select throws_ok(
  format($$ select public.save_purchase_order('{"id": "%s", "supplier_id": "57000000-0000-0000-0000-000000000001",
    "location_id": "f7000000-0000-0000-0000-000000000001",
    "items": [{"variant_id": "e7000000-0000-0000-0000-000000000001", "quantity": 1, "unit_cost": 1}]}') $$,
    current_setting('test.po1')),
  '22023', 'Only a draft purchase order can be changed.', 'a placed order can''t be edited'
);

-- ---------------------------------------------------------------------------
-- Receiving: the warehouse role receives without seeing costs
-- ---------------------------------------------------------------------------
select pg_temp.act_as((select permissions from public.roles where key = 'warehouse'),
  '{f7000000-0000-0000-0000-000000000001}');

select is(
  (select unit_cost from public.purchase_order_item_list
    where purchase_order_id = current_setting('test.po1')::uuid and variant_id = 'e7000000-0000-0000-0000-000000000001'),
  null, 'receivers without purchasing.manage don''t see costs'
);
select throws_ok(
  format($$ select public.receive_purchase_order('%s', jsonb_build_array(jsonb_build_object(
      'item_id', (select id from public.purchase_order_item_list where purchase_order_id = '%s'
                   and variant_id = 'e7000000-0000-0000-0000-000000000001'),
      'quantity', 10, 'unit_cost', 12))) $$, current_setting('test.po1'), current_setting('test.po1')),
  '42501', 'Missing permission: purchasing.manage (to change a cost)', 'nor change them'
);
select is(
  (public.receive_purchase_order(current_setting('test.po1')::uuid, jsonb_build_array(jsonb_build_object(
      'item_id', (select id from public.purchase_order_item_list where purchase_order_id = current_setting('test.po1')::uuid
                   and variant_id = 'e7000000-0000-0000-0000-000000000002'),
      'quantity', 5)), 'INV-1') ->> 'status'),
  'partially_received', 'receiving one line of two'
);
select is(pg_temp.on_hand('e7000000-0000-0000-0000-000000000002', 'f7000000-0000-0000-0000-000000000001'),
  5::numeric, 'puts the stock at the order''s location');
select is(pg_temp.cost('e7000000-0000-0000-0000-000000000002'), 15::numeric,
  'with nothing in stock before, the variant cost becomes the received cost in the base currency');
reset role;
select is(
  (select unit_cost from public.stock_movements m join public.purchase_receipts r on r.id = m.reference_id
    where r.purchase_order_id = current_setting('test.po1')::uuid and m.variant_id = 'e7000000-0000-0000-0000-000000000002'),
  15::numeric, 'the receipt movement carries the base-currency cost'
);
set local role authenticated;

-- The manager receives the rest at a new price
select pg_temp.act_as((select permissions from public.roles where key = 'manager'),
  '{f7000000-0000-0000-0000-000000000001,f7000000-0000-0000-0000-000000000002}');
select is(
  (public.receive_purchase_order(current_setting('test.po1')::uuid, jsonb_build_array(jsonb_build_object(
      'item_id', (select id from public.purchase_order_item_list where purchase_order_id = current_setting('test.po1')::uuid
                   and variant_id = 'e7000000-0000-0000-0000-000000000001'),
      'quantity', 10, 'unit_cost', 12))) ->> 'status'),
  'received', 'receiving everything left completes the order'
);
select is(pg_temp.cost('e7000000-0000-0000-0000-000000000001'), 5::numeric,
  'the variant cost is the weighted average: (10 × 4 + 10 × 6) / 20');
select is(
  (select array[last_cost::text, last_cost_currency] from public.supplier_variant_list
    where supplier_id = '57000000-0000-0000-0000-000000000001' and variant_id = 'e7000000-0000-0000-0000-000000000001'),
  array['12.0000', 'ZZT'], 'the supplier''s last cost is kept in its currency'
);
select is(
  (select array[quantity_received, quantity_remaining] from public.purchase_order_item_list
    where purchase_order_id = current_setting('test.po1')::uuid and variant_id = 'e7000000-0000-0000-0000-000000000001'),
  array[10, 0]::numeric[], 'lines track what was received'
);
select is(
  (select array[receipt_count, quantity_received]::numeric[] from public.purchase_order_list
    where id = current_setting('test.po1')::uuid),
  array[2, 15]::numeric[], 'the order lists its receipts'
);
select ok(
  (select bool_and(reference_number like 'RCV-PTA-%') from public.stock_movement_list
    where type = 'purchase_receipt' and location_id = 'f7000000-0000-0000-0000-000000000001'),
  'movement history names the receipt'
);
select throws_ok(
  format($$ select public.receive_purchase_order('%s', '[]') $$, current_setting('test.po1')),
  '22023', 'Everything on this order was already received.', 'nothing more to receive'
);
select throws_ok(
  format($$ select public.cancel_purchase_order('%s', 'x') $$, current_setting('test.po1')),
  '22023', 'This purchase order can''t be cancelled any more.', 'a received order can''t be cancelled'
);

-- ---------------------------------------------------------------------------
-- Closing and cancelling
-- ---------------------------------------------------------------------------
select set_config('test.po2', (public.save_purchase_order('{
  "supplier_id": "57000000-0000-0000-0000-000000000002", "location_id": "f7000000-0000-0000-0000-000000000001",
  "items": [{"variant_id": "e7000000-0000-0000-0000-000000000001", "quantity": 4, "unit_cost": 5}]}') ->> 'id'), true);
select is(
  (select array[number, currency] from public.purchase_order_list where id = current_setting('test.po2')::uuid),
  array['PO-PTA-000002', 'USD'], 'orders are numbered per location, in each supplier''s currency'
);
select lives_ok(format($$ select public.order_purchase_order('%s') $$, current_setting('test.po2')), 'placed');
select throws_ok(
  format($$ select public.cancel_purchase_order('%s') $$, current_setting('test.po2')),
  '22023', 'Say why the order is cancelled.', 'cancelling a placed order needs a reason'
);
select lives_ok(
  format($$ select public.receive_purchase_order('%s', jsonb_build_array(jsonb_build_object(
    'item_id', (select id from public.purchase_order_item_list where purchase_order_id = '%s'), 'quantity', 1))) $$,
    current_setting('test.po2'), current_setting('test.po2')),
  'receiving part of it'
);
select throws_ok(
  format($$ select public.cancel_purchase_order('%s', 'late') $$, current_setting('test.po2')),
  '22023', 'Part of this order was received. Close it instead.', 'a partly received order is closed, not cancelled'
);
select lives_ok(format($$ select public.close_purchase_order('%s') $$, current_setting('test.po2')),
  'closing it');
select is((select status from public.purchase_order_list where id = current_setting('test.po2')::uuid),
  'closed', 'nothing more is expected');

-- ---------------------------------------------------------------------------
-- Returns to the supplier
-- ---------------------------------------------------------------------------
select is(
  (public.create_purchase_return('{
     "supplier_id": "57000000-0000-0000-0000-000000000001", "location_id": "f7000000-0000-0000-0000-000000000001",
     "reason": "damaged",
     "items": [{"variant_id": "e7000000-0000-0000-0000-000000000001", "quantity": 3}]}') ->> 'number'),
  'RTN-PTA-000001', 'a return gets a number'
);
select is(pg_temp.on_hand('e7000000-0000-0000-0000-000000000001', 'f7000000-0000-0000-0000-000000000001'),
  8::numeric, 'and takes the stock out');
select is(
  (select array[unit_cost, unit_cost_base] from public.purchase_return_item_list ri
    join public.purchase_return_list r on r.id = ri.return_id where r.number = 'RTN-PTA-000001'),
  array[12, 6]::numeric[], 'at the supplier''s last cost by default'
);
select throws_ok(
  $$ select public.create_purchase_return('{
       "supplier_id": "57000000-0000-0000-0000-000000000001", "location_id": "f7000000-0000-0000-0000-000000000001",
       "reason": "overstock",
       "items": [{"variant_id": "e7000000-0000-0000-0000-000000000002", "quantity": 99}]}') $$,
  '22023', 'Not enough stock of zz Pur Oil at zz Pur Test Store A: 5 on hand, 99 needed.',
  'returns can''t send back stock that isn''t there'
);
select throws_ok(
  $$ select public.create_purchase_return('{
       "supplier_id": "57000000-0000-0000-0000-000000000001", "location_id": "f7000000-0000-0000-0000-000000000001",
       "reason": "other",
       "items": [{"variant_id": "e7000000-0000-0000-0000-000000000002", "quantity": 1}]}') $$,
  '22023', 'Add a note saying why the goods go back.', 'reason "other" needs a note'
);

-- ---------------------------------------------------------------------------
-- Preferred supplier, reorder suggestions
-- ---------------------------------------------------------------------------
update public.supplier_variants set is_preferred = true, pack_size = 5
 where supplier_id = '57000000-0000-0000-0000-000000000001' and variant_id = 'e7000000-0000-0000-0000-000000000002';
insert into public.supplier_variants (supplier_id, variant_id, is_preferred)
values ('57000000-0000-0000-0000-000000000002', 'e7000000-0000-0000-0000-000000000002', true);
select is(
  (select array_agg(supplier_name order by supplier_name) from public.supplier_variant_list
    where variant_id = 'e7000000-0000-0000-0000-000000000002' and is_preferred),
  array['zz Pur Supplier Two'], 'an item has one preferred supplier'
);
update public.supplier_variants set is_preferred = true
 where supplier_id = '57000000-0000-0000-0000-000000000001' and variant_id = 'e7000000-0000-0000-0000-000000000002';

select lives_ok(
  $$ select public.set_reorder_levels('[{"variant_id": "e7000000-0000-0000-0000-000000000002",
       "location_id": "f7000000-0000-0000-0000-000000000001", "reorder_point": 10, "reorder_qty": 12}]') $$,
  'reorder level for the oil at A'
);
select is(
  (select array[trim_scale(suggested_qty)::text, supplier_name, on_hand::text] from public.reorder_suggestions('f7000000-0000-0000-0000-000000000001')
    where variant_id = 'e7000000-0000-0000-0000-000000000002'),
  array['15', 'zz Pur Supplier One', '5.0000'],
  'under the reorder point: the reorder quantity in whole packs, from the preferred supplier'
);
select is(
  (select count(*)::int from public.reorder_suggestions('f7000000-0000-0000-0000-000000000001')
    where variant_id = 'e7000000-0000-0000-0000-000000000001'),
  0, 'items without a reorder point are not suggested'
);

select set_config('test.reorder', public.create_reorder_purchase_orders('f7000000-0000-0000-0000-000000000001',
  '[{"variant_id": "e7000000-0000-0000-0000-000000000002", "supplier_id": "57000000-0000-0000-0000-000000000001", "quantity": 15}]')::text,
  true);
select is(jsonb_array_length(current_setting('test.reorder')::jsonb), 1, 'one draft per supplier');
select is(
  (select array[quantity, unit_cost] from public.purchase_order_item_list
    where purchase_order_id = (current_setting('test.reorder')::jsonb -> 0 ->> 'id')::uuid),
  array[15, 30]::numeric[], 'priced at the supplier''s last cost'
);
select is(
  (select count(*)::int from public.reorder_suggestions('f7000000-0000-0000-0000-000000000001')
    where variant_id = 'e7000000-0000-0000-0000-000000000002'),
  0, 'once on order, it is no longer suggested'
);

-- ---------------------------------------------------------------------------
-- Suppliers with open orders can't be deleted
-- ---------------------------------------------------------------------------
select pg_temp.act_as('{*}');
select throws_ok(
  $$ update public.suppliers set deleted_at = now() where id = '57000000-0000-0000-0000-000000000001' $$,
  '22023', '1 purchase order(s) with this supplier are still open. Close or cancel them first.',
  'a supplier with open orders can''t be deleted'
);
select lives_ok(
  format($$ select public.cancel_purchase_order('%s') $$, current_setting('test.reorder')::jsonb -> 0 ->> 'id'),
  'cancelling the draft'
);
select lives_ok(
  $$ update public.suppliers set deleted_at = now() where id = '57000000-0000-0000-0000-000000000001' $$,
  'then the supplier can be deleted'
);

select * from finish();
rollback;
