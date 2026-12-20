-- Phase 3: inventory (ledger, levels, adjustments, reorder points, transfers, counts).
begin;

create extension if not exists pgtap with schema extensions;

select plan(77);

create or replace function pg_temp.act_as(p_permissions text[], p_locations text[] default '{*}')
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', 'c0000000-0000-0000-0000-000000000001', 'role', 'authenticated',
    'app_permissions', p_permissions, 'location_ids', p_locations
  )::text, true);
$$;

create or replace function pg_temp.on_hand(p_variant uuid, p_location uuid)
returns numeric language sql as $$
  select on_hand from public.stock_levels where variant_id = p_variant and location_id = p_location;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures (as the system). Names, codes and SKUs are unique to this test.
-- Store A and B (B allows negative stock), a warehouse; the business blocks it.
-- ---------------------------------------------------------------------------
update public.business set allow_negative_stock = false where singleton;

insert into public.locations (id, name, code, type, allow_negative_stock) values
  ('f6000000-0000-0000-0000-000000000001', 'zz Inv Test Store A', 'ITA', 'store', null),
  ('f6000000-0000-0000-0000-000000000002', 'zz Inv Test Store B', 'ITB', 'store', true),
  ('f6000000-0000-0000-0000-000000000003', 'zz Inv Test Warehouse', 'ITW', 'warehouse', null);

insert into public.products (id, type, name, track_stock) values
  ('a6000000-0000-0000-0000-000000000001', 'product', 'zz Inv Shampoo', true),
  ('a6000000-0000-0000-0000-000000000002', 'product', 'zz Inv Oil', true),
  ('a6000000-0000-0000-0000-000000000003', 'service', 'zz Inv Wash', false),
  ('a6000000-0000-0000-0000-000000000004', 'product', 'zz Inv Gift Wrap', false);

insert into public.product_variants (id, product_id, sku, price, cost) values
  ('e6000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000001', 'ZZI-SH', 10, 4),
  ('e6000000-0000-0000-0000-000000000002', 'a6000000-0000-0000-0000-000000000002', 'ZZI-OIL', 20, 7),
  ('e6000000-0000-0000-0000-000000000003', 'a6000000-0000-0000-0000-000000000003', 'ZZI-WASH', 15, 0),
  ('e6000000-0000-0000-0000-000000000004', 'a6000000-0000-0000-0000-000000000004', 'ZZI-WRAP', 1, 0);

set local role authenticated;

-- ---------------------------------------------------------------------------
-- Permissions and location access
-- ---------------------------------------------------------------------------
select pg_temp.act_as((select permissions from public.roles where key = 'staff'));

select throws_ok(
  $$ select public.adjust_stock('f6000000-0000-0000-0000-000000000001', 'found',
       '[{"variant_id": "e6000000-0000-0000-0000-000000000001", "quantity": 1}]') $$,
  '42501', 'Missing permission: stock.adjust', 'staff cannot adjust stock'
);
select throws_ok(
  $$ insert into public.stock_movements (variant_id, location_id, type, quantity, on_hand_after, currency)
     values ('e6000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000001',
             'adjustment', 5, 5, 'USD') $$,
  '42501', null, 'nobody writes the ledger directly'
);

-- Manager (stock.*, view_cost) at stores A and B only
select pg_temp.act_as((select permissions from public.roles where key = 'manager'),
  '{f6000000-0000-0000-0000-000000000001,f6000000-0000-0000-0000-000000000002}');

select throws_ok(
  $$ select public.adjust_stock('f6000000-0000-0000-0000-000000000003', 'found',
       '[{"variant_id": "e6000000-0000-0000-0000-000000000001", "quantity": 1}]') $$,
  '42501', 'You don''t have access to that location.', 'no adjustments at a location you don''t work at'
);

-- ---------------------------------------------------------------------------
-- Adjustments
-- ---------------------------------------------------------------------------
select is(
  (public.adjust_stock('f6000000-0000-0000-0000-000000000001', 'opening_stock',
     '[{"variant_id": "e6000000-0000-0000-0000-000000000001", "quantity": 10},
       {"variant_id": "e6000000-0000-0000-0000-000000000002", "set_to": 5}]', 'First stock') ->> 'number'),
  'ADJ-ITA-000001', 'an adjustment gets a number per location'
);
select is(pg_temp.on_hand('e6000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000001'),
  10::numeric, 'a quantity adds to stock');
select is(pg_temp.on_hand('e6000000-0000-0000-0000-000000000002', 'f6000000-0000-0000-0000-000000000001'),
  5::numeric, 'set_to sets the count');
select is(
  (select unit_cost from public.stock_movement_list
    where variant_id = 'e6000000-0000-0000-0000-000000000001' and type = 'adjustment'),
  4::numeric, 'the movement snapshots the unit cost'
);
select is(
  (select currency from public.stock_movement_list
    where variant_id = 'e6000000-0000-0000-0000-000000000001' and type = 'adjustment'),
  (select code from public.currencies where is_base and deleted_at is null), 'in the base currency'
);
select is(
  (select reference_number from public.stock_movement_list
    where variant_id = 'e6000000-0000-0000-0000-000000000002'),
  'ADJ-ITA-000001', 'movements show their document number'
);

select is(
  (public.adjust_stock('f6000000-0000-0000-0000-000000000001', 'damaged',
     '[{"variant_id": "e6000000-0000-0000-0000-000000000001", "quantity": -3}]') ->> 'number'),
  'ADJ-ITA-000002', 'numbers are sequential'
);
select is(pg_temp.on_hand('e6000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000001'),
  7::numeric, 'a negative quantity takes stock out');
select is(
  (select on_hand_after from public.stock_movement_list
    where variant_id = 'e6000000-0000-0000-0000-000000000001' and reason = 'damaged'),
  7::numeric, 'each movement records on hand after it'
);
select is(
  (select array[line_count, units_in, units_out]::numeric[] from public.stock_adjustment_list
    where number = 'ADJ-ITA-000001'),
  array[2, 15, 0]::numeric[], 'the adjustment list sums its lines'
);

-- Negative stock: blocked at A (business rule), allowed at B (location override)
select throws_ok(
  $$ select public.adjust_stock('f6000000-0000-0000-0000-000000000001', 'lost',
       '[{"variant_id": "e6000000-0000-0000-0000-000000000001", "quantity": -8}]') $$,
  '22023', 'Not enough stock of zz Inv Shampoo at zz Inv Test Store A: 7 on hand, 8 needed.',
  'taking out more than on hand is refused where negative stock is not allowed'
);
select is(pg_temp.on_hand('e6000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000001'),
  7::numeric, 'and nothing changed');
select is(
  (public.adjust_stock('f6000000-0000-0000-0000-000000000002', 'lost',
     '[{"variant_id": "e6000000-0000-0000-0000-000000000001", "quantity": -2}]') -> 'negative'),
  '["zz Inv Shampoo"]'::jsonb, 'where it is allowed, it goes through and says what went negative'
);
select is(pg_temp.on_hand('e6000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000002'),
  -2::numeric, 'stock can be negative there');

select throws_ok(
  $$ select public.adjust_stock('f6000000-0000-0000-0000-000000000001', 'other',
       '[{"variant_id": "e6000000-0000-0000-0000-000000000001", "quantity": 1}]') $$,
  '22023', 'Add a note saying why stock changed.', 'reason "other" needs a note'
);
select throws_ok(
  $$ select public.adjust_stock('f6000000-0000-0000-0000-000000000001', 'found',
       '[{"variant_id": "e6000000-0000-0000-0000-000000000003", "quantity": 1}]') $$,
  '22023', 'zz Inv Wash doesn''t track stock.', 'services have no stock'
);
select throws_ok(
  $$ select public.adjust_stock('f6000000-0000-0000-0000-000000000001', 'found',
       '[{"variant_id": "e6000000-0000-0000-0000-000000000004", "quantity": 1}]') $$,
  '22023', 'zz Inv Gift Wrap doesn''t track stock.', 'nor products that don''t track it'
);
select throws_ok(
  $$ select public.adjust_stock('f6000000-0000-0000-0000-000000000001', 'correction',
       '[{"variant_id": "e6000000-0000-0000-0000-000000000001", "set_to": 7}]') $$,
  '22023', 'Nothing to change: the quantities are already right.', 'an adjustment that changes nothing is refused'
);
select throws_ok(
  $$ select public.adjust_stock('f6000000-0000-0000-0000-000000000001', 'found',
       '[{"variant_id": "e6000000-0000-0000-0000-000000000001", "quantity": 1},
         {"variant_id": "e6000000-0000-0000-0000-000000000001", "quantity": 2}]') $$,
  '22023', 'zz Inv Shampoo is in the list twice.', 'each item once per adjustment'
);
select throws_ok(
  $$ select public.adjust_stock('f6000000-0000-0000-0000-000000000001', 'found',
       '[{"variant_id": "e6000000-0000-0000-0000-000000000001", "quantity": 1, "set_to": 2}]') $$,
  '22023', 'Give each item either a quantity or a new count.', 'quantity or set_to, not both'
);

-- The ledger is append-only and the cache only follows it
select throws_ok(
  $$ update public.stock_levels set on_hand = 99
      where variant_id = 'e6000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'the app cannot write stock levels'
);
reset role;
select throws_ok(
  $$ update public.stock_movements set quantity = 99
      where variant_id = 'e6000000-0000-0000-0000-000000000001' $$,
  '42501', 'public.stock_movements is append-only', 'movements can never be edited'
);
select throws_ok(
  $$ update public.stock_levels set on_hand = 99
      where variant_id = 'e6000000-0000-0000-0000-000000000001'
        and location_id = 'f6000000-0000-0000-0000-000000000001' $$,
  '42501', 'Stock on hand changes only through stock movements.', 'not even the system edits on hand directly'
);
set local role authenticated;

-- Audit: documents are logged; on-hand cache changes are not
select ok(
  (select count(*) > 0 from public.audit_log a join public.stock_adjustments s on s.id = a.record_id
    where a.table_name = 'stock_adjustments' and s.number = 'ADJ-ITA-000001'),
  'adjustments are in the audit log'
);
select is(
  (select count(*)::int from public.audit_log a join public.stock_levels sl on sl.id = a.record_id
    where a.table_name = 'stock_levels'
      and sl.variant_id = 'e6000000-0000-0000-0000-000000000001'
      and sl.location_id = 'f6000000-0000-0000-0000-000000000001'),
  1, 'a stock level is logged when created, not on every on-hand change'
);

-- ---------------------------------------------------------------------------
-- Reorder points and the stock list
-- ---------------------------------------------------------------------------
select is(
  public.set_reorder_levels('[{"variant_id": "e6000000-0000-0000-0000-000000000002",
     "location_id": "f6000000-0000-0000-0000-000000000001", "reorder_point": 5, "reorder_qty": 12}]'),
  1, 'reorder levels can be set'
);
select is(
  (select array[stock_status, below_reorder_point::text] from public.stock_level_list
    where variant_id = 'e6000000-0000-0000-0000-000000000002'
      and location_id = 'f6000000-0000-0000-0000-000000000001'),
  array['low', 'true'], 'at or under the reorder point it is low stock'
);
select is(
  (select count(*)::int from public.audit_log a join public.stock_levels sl on sl.id = a.record_id
    where a.table_name = 'stock_levels' and a.action = 'update'
      and sl.variant_id = 'e6000000-0000-0000-0000-000000000002'
      and sl.location_id = 'f6000000-0000-0000-0000-000000000001'),
  1, 'reorder changes are audited'
);
select throws_ok(
  $$ select public.set_reorder_levels('[{"variant_id": "e6000000-0000-0000-0000-000000000002",
       "location_id": "f6000000-0000-0000-0000-000000000001", "reorder_point": -1}]') $$,
  '22023', 'The reorder point can''t be negative.', 'reorder points are not negative'
);
select is(
  (select array[on_hand::text, stock_status] from public.stock_level_list
    where variant_id = 'e6000000-0000-0000-0000-000000000002'
      and location_id = 'f6000000-0000-0000-0000-000000000002'),
  array['0', 'out'], 'items never moved at a location show as out of stock there'
);
select is(
  (select stock_status from public.stock_level_list
    where variant_id = 'e6000000-0000-0000-0000-000000000001'
      and location_id = 'f6000000-0000-0000-0000-000000000002'),
  'negative', 'and below zero as negative'
);
select is(
  (select count(*)::int from public.stock_level_list where location_id = 'f6000000-0000-0000-0000-000000000003'),
  0, 'the list only has locations you work at'
);
select is(
  (select count(*)::int from public.stock_level_list where variant_id = 'e6000000-0000-0000-0000-000000000003'),
  0, 'services are not in the stock list'
);
select is(
  (select array[unit_cost, stock_value]::numeric[] from public.stock_level_list
    where variant_id = 'e6000000-0000-0000-0000-000000000001'
      and location_id = 'f6000000-0000-0000-0000-000000000001'),
  array[4, 28]::numeric[], 'with products.view_cost the list shows cost and value'
);
select pg_temp.act_as((select permissions from public.roles where key = 'staff'));
select is(
  (select array[unit_cost, stock_value]::numeric[] from public.stock_level_list
    where variant_id = 'e6000000-0000-0000-0000-000000000001'
      and location_id = 'f6000000-0000-0000-0000-000000000001'),
  array[null, null]::numeric[], 'without it, costs are hidden'
);
select is(
  (select unit_cost from public.stock_movement_list
    where variant_id = 'e6000000-0000-0000-0000-000000000001' and reason = 'damaged'),
  null, 'also in the movement history'
);

-- Rebuild the cache from the ledger (admin only)
reset role;
select set_config('shiftpos.stock_posting', 'on', true);
update public.stock_levels set on_hand = 999
 where variant_id = 'e6000000-0000-0000-0000-000000000001'
   and location_id = 'f6000000-0000-0000-0000-000000000001';
select set_config('shiftpos.stock_posting', 'off', true);
set local role authenticated;

select pg_temp.act_as((select permissions from public.roles where key = 'manager'),
  '{f6000000-0000-0000-0000-000000000001,f6000000-0000-0000-0000-000000000002}');
select throws_ok(
  $$ select public.rebuild_stock_levels('f6000000-0000-0000-0000-000000000001') $$,
  '42501', 'Only an admin can rebuild stock levels.', 'only admins rebuild stock levels'
);
select pg_temp.act_as('{*}');
select is(public.rebuild_stock_levels('f6000000-0000-0000-0000-000000000001'), 1,
  'rebuilding finds the wrong level');
select is(pg_temp.on_hand('e6000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000001'),
  7::numeric, 'and puts the ledger total back');

-- ---------------------------------------------------------------------------
-- Transfers
-- ---------------------------------------------------------------------------
select pg_temp.act_as((select permissions from public.roles where key = 'manager'),
  '{f6000000-0000-0000-0000-000000000001,f6000000-0000-0000-0000-000000000002}');

select ok(
  exists (select 1 from public.transfer_destinations() where id = 'f6000000-0000-0000-0000-000000000003'),
  'any location can be a destination'
);

select set_config('test.tr1', (public.save_stock_transfer('{
  "from_location_id": "f6000000-0000-0000-0000-000000000001",
  "to_location_id": "f6000000-0000-0000-0000-000000000003",
  "items": [{"variant_id": "e6000000-0000-0000-0000-000000000001", "quantity": 3},
            {"variant_id": "e6000000-0000-0000-0000-000000000002", "quantity": 2}]
}') ->> 'id'), true);

select is((select array[number, status] from public.stock_transfer_list where id = current_setting('test.tr1')::uuid),
  array['TR-ITA-000001', 'draft'], 'a transfer starts as a numbered draft');
select is(pg_temp.on_hand('e6000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000001'),
  7::numeric, 'a draft moves no stock');

select lives_ok(
  format($$ select public.save_stock_transfer('{
    "id": "%s",
    "from_location_id": "f6000000-0000-0000-0000-000000000001",
    "to_location_id": "f6000000-0000-0000-0000-000000000003",
    "items": [{"variant_id": "e6000000-0000-0000-0000-000000000001", "quantity": 4}]}') $$,
    current_setting('test.tr1')),
  'a draft can be changed'
);
select is(
  (select array_agg(quantity) from public.stock_transfer_item_list where transfer_id = current_setting('test.tr1')::uuid),
  array[4]::numeric[], 'lines taken off the draft are removed, others updated'
);
select throws_ok(
  $$ select public.save_stock_transfer('{
    "from_location_id": "f6000000-0000-0000-0000-000000000003",
    "to_location_id": "f6000000-0000-0000-0000-000000000001",
    "items": [{"variant_id": "e6000000-0000-0000-0000-000000000001", "quantity": 1}]}') $$,
  '42501', 'You don''t have access to that location.', 'you can only send from where you work'
);

select lives_ok(
  format($$ select public.send_stock_transfer('%s') $$, current_setting('test.tr1')),
  'sending a transfer'
);
select is(pg_temp.on_hand('e6000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000001'),
  3::numeric, 'takes the stock out of the sending location');
select throws_ok(
  format($$ select public.send_stock_transfer('%s') $$, current_setting('test.tr1')),
  '22023', 'This transfer was already sent or cancelled.', 'a transfer is sent once'
);
select throws_ok(
  format($$ select public.receive_stock_transfer('%s') $$, current_setting('test.tr1')),
  '42501', 'Only the receiving location can receive this transfer.', 'only the destination receives'
);

-- Warehouse staff at the warehouse receive one short
select pg_temp.act_as((select permissions from public.roles where key = 'warehouse'),
  '{f6000000-0000-0000-0000-000000000003}');
select throws_ok(
  format($$ select public.receive_stock_transfer('%s',
    jsonb_build_array(jsonb_build_object('item_id',
      (select id from public.stock_transfer_items where transfer_id = '%s' and deleted_at is null), 'quantity_received', 3))) $$,
    current_setting('test.tr1'), current_setting('test.tr1')),
  '22023', 'Some quantities differ from what was sent. Add a note saying why.',
  'receiving with differences needs a note'
);
select is(
  (public.receive_stock_transfer(current_setting('test.tr1')::uuid,
     jsonb_build_array(jsonb_build_object('item_id',
       (select id from public.stock_transfer_items where transfer_id = current_setting('test.tr1')::uuid and deleted_at is null),
       'quantity_received', 3)),
     'One bottle broke') ->> 'discrepancies')::int,
  1, 'receiving reports the lines that differ'
);
select is(pg_temp.on_hand('e6000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000003'),
  3::numeric, 'what arrived is in stock at the destination');
select is(
  (select array[status, discrepancies::text, receive_note] from public.stock_transfer_list
    where id = current_setting('test.tr1')::uuid),
  array['received', '1', 'One bottle broke'], 'the transfer is received with its discrepancy'
);
select is(
  (select discrepancy from public.stock_transfer_item_list where transfer_id = current_setting('test.tr1')::uuid),
  -1::numeric, 'the line shows what was missing'
);
reset role;
select is(
  (select unit_cost from public.stock_movements
    where reference_id = current_setting('test.tr1')::uuid and type = 'transfer_in'),
  4::numeric, 'stock arrives at the cost it left with'
);
set local role authenticated;
select throws_ok(
  format($$ select public.cancel_stock_transfer('%s', 'oops') $$, current_setting('test.tr1')),
  '22023', 'A received transfer can''t be cancelled. Send the stock back with a new transfer.',
  'received transfers are final'
);

-- Back at store A: sending more than on hand is refused, cancelling a sent transfer returns stock
select pg_temp.act_as((select permissions from public.roles where key = 'manager'),
  '{f6000000-0000-0000-0000-000000000001,f6000000-0000-0000-0000-000000000002}');
select set_config('test.tr2', (public.save_stock_transfer('{
  "from_location_id": "f6000000-0000-0000-0000-000000000001",
  "to_location_id": "f6000000-0000-0000-0000-000000000002",
  "items": [{"variant_id": "e6000000-0000-0000-0000-000000000001", "quantity": 10}]}') ->> 'id'), true);
select throws_ok(
  format($$ select public.send_stock_transfer('%s') $$, current_setting('test.tr2')),
  '22023', 'Not enough stock of zz Inv Shampoo at zz Inv Test Store A: 3 on hand, 10 needed.',
  'a transfer cannot send stock that isn''t there'
);
select is((select status from public.stock_transfers where id = current_setting('test.tr2')::uuid),
  'draft', 'it stays a draft');

select lives_ok(
  format($$ select public.save_stock_transfer('{"id": "%s",
    "from_location_id": "f6000000-0000-0000-0000-000000000001",
    "to_location_id": "f6000000-0000-0000-0000-000000000002",
    "items": [{"variant_id": "e6000000-0000-0000-0000-000000000001", "quantity": 1}]}');
    select public.send_stock_transfer('%s') $$, current_setting('test.tr2'), current_setting('test.tr2')),
  'a smaller transfer is sent'
);
select throws_ok(
  format($$ select public.cancel_stock_transfer('%s') $$, current_setting('test.tr2')),
  '22023', 'Say why the transfer is cancelled.', 'cancelling a sent transfer needs a reason'
);
select lives_ok(
  format($$ select public.cancel_stock_transfer('%s', 'Wrong store') $$, current_setting('test.tr2')),
  'cancelling a sent transfer'
);
select is(pg_temp.on_hand('e6000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000001'),
  3::numeric, 'puts the stock back where it came from');

-- ---------------------------------------------------------------------------
-- Counts
-- ---------------------------------------------------------------------------
select set_config('test.cnt1', (public.start_stock_count(
  'f6000000-0000-0000-0000-000000000001', 'full', true, 'Year end') ->> 'id'), true);

select is(
  (select array_agg(label order by label) from public.stock_count_item_list
    where count_id = current_setting('test.cnt1')::uuid and label like 'zz Inv %'),
  array['zz Inv Oil', 'zz Inv Shampoo'], 'a full count lists every stocked item (not services)'
);
select is(
  (select expected from public.stock_count_item_list
    where count_id = current_setting('test.cnt1')::uuid and variant_id = 'e6000000-0000-0000-0000-000000000001'),
  3::numeric, 'managers (stock.adjust) see expected quantities on a blind count'
);
select pg_temp.act_as('{stock.count,stock.view}', '{f6000000-0000-0000-0000-000000000001}');
select is(
  (select expected from public.stock_count_item_list
    where count_id = current_setting('test.cnt1')::uuid and variant_id = 'e6000000-0000-0000-0000-000000000001'),
  null, 'counters don''t'
);
select is(
  public.save_stock_count(current_setting('test.cnt1')::uuid,
    '[{"variant_id": "e6000000-0000-0000-0000-000000000001", "counted_qty": 5}]'),
  1, 'counted quantities are saved'
);
select throws_ok(
  format($$ select public.save_stock_count('%s', '[{"variant_id": "e6000000-0000-0000-0000-000000000001", "counted_qty": -1}]') $$,
    current_setting('test.cnt1')),
  '22023', 'A counted quantity can''t be negative.', 'counts are not negative'
);
select is(
  (public.post_stock_count(current_setting('test.cnt1')::uuid) - 'id' - 'number' - 'uncounted'),
  '{"corrections": 2, "units_added": 2, "units_removed": 5}'::jsonb,
  'posting a full count corrects counted items and zeroes what wasn''t found'
);
select is(
  array[pg_temp.on_hand('e6000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000001'),
        pg_temp.on_hand('e6000000-0000-0000-0000-000000000002', 'f6000000-0000-0000-0000-000000000001')],
  array[5, 0]::numeric[], 'stock now matches the count'
);
select is(
  (select array[expected, variance]::numeric[] from public.stock_count_item_list
    where count_id = current_setting('test.cnt1')::uuid and variant_id = 'e6000000-0000-0000-0000-000000000001'),
  array[3, 2]::numeric[], 'after posting, expected and variance show (also on a blind count)'
);
select throws_ok(
  format($$ select public.post_stock_count('%s') $$, current_setting('test.cnt1')),
  '22023', 'This count is already closed.', 'a count is posted once'
);

-- Partial count: only what's counted changes
select set_config('test.cnt2', (public.start_stock_count(
  'f6000000-0000-0000-0000-000000000001', 'partial', false, null, null,
  '{e6000000-0000-0000-0000-000000000001}') ->> 'id'), true);
select is(
  public.save_stock_count(current_setting('test.cnt2')::uuid,
    '[{"variant_id": "e6000000-0000-0000-0000-000000000002", "counted_qty": 2}]'),
  1, 'items found during a count are added to it'
);
select is(
  (public.post_stock_count(current_setting('test.cnt2')::uuid) ->> 'corrections')::int,
  1, 'a partial count skips uncounted lines'
);
select is(
  array[pg_temp.on_hand('e6000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000001'),
        pg_temp.on_hand('e6000000-0000-0000-0000-000000000002', 'f6000000-0000-0000-0000-000000000001')],
  array[5, 2]::numeric[], 'and corrects only what was counted'
);

select * from finish();
rollback;
