-- =============================================================================
-- Shift POS: phase 3 — purchasing (see PLAN.md §7 "Purchasing", §8)
--
-- * suppliers (currency, payment terms) and supplier_variants (supplier SKU,
--   last cost in its currency, pack size, preferred supplier of a variant)
-- * purchase_orders + items: draft -> ordered -> partially_received -> received
--   (or closed / cancelled), in any active currency. The exchange rate is
--   snapshotted when the order is placed; receipts use the order's rate.
-- * purchase_receipts + items: receiving (partial) into the order's location.
--   Posts purchase_receipt movements at the cost in the base currency and
--   updates the variant cost as a weighted average over stock on hand.
-- * purchase_returns + items: goods sent back to a supplier (purchase_return
--   movements; the negative-stock rule applies).
-- * reorder_suggestions(location): variants at or under their reorder point
--   (minus what's already on order), with their preferred supplier;
--   create_reorder_purchase_orders() turns them into one draft per supplier.
--
-- Permissions: purchasing.view (see), purchasing.manage (suppliers, orders,
-- returns), purchasing.receive (receive), purchasing.delete (delete suppliers).
-- Purchase costs are only visible with products.view_cost or purchasing.manage
-- (the Warehouse role receives without seeing prices).
-- Money and stock change only through the SECURITY DEFINER functions below;
-- suppliers and supplier products are plain table writes.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------

-- Units of the currency per 1 base unit (1 for the base currency, null without a rate).
create or replace function private.current_rate(p_currency text)
returns numeric
language sql
stable
set search_path = ''
as $$
  select case
           when c.is_base then 1::numeric
           else (select er.rate from public.exchange_rates er
                  where er.currency_code = c.code and er.deleted_at is null
                  order by er.effective_from desc, er.created_at desc
                  limit 1)
         end
    from public.currencies c
   where c.code = p_currency and c.deleted_at is null and c.is_active;
$$;

-- Raises unless the currency is active and has a rate. Returns the rate.
create or replace function private.require_rate(p_currency text)
returns numeric
language plpgsql
stable
set search_path = ''
as $$
declare
  v_rate numeric := private.current_rate(p_currency);
begin
  if v_rate is null then
    raise exception using errcode = '22023',
      message = format('%s isn''t an active currency with an exchange rate. Set its rate in Settings first.',
                       coalesce(p_currency, 'That'));
  end if;
  return v_rate;
end;
$$;

create or replace function private.can_see_purchase_costs()
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.has_permission('products.view_cost') or private.has_permission('purchasing.manage');
$$;

grant execute on function private.can_see_purchase_costs() to authenticated;

-- -----------------------------------------------------------------------------
-- Suppliers
-- -----------------------------------------------------------------------------

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  contact_name text check (length(contact_name) <= 120),
  phone text check (length(phone) <= 40),
  email text check (length(email) <= 200),
  address text check (length(address) <= 500),
  -- the currency the supplier invoices in (default for new orders)
  currency text not null,
  payment_terms text check (length(payment_terms) <= 120),
  notes text check (length(notes) <= 2000),
  is_active boolean not null default true
);

select private.enable_standard_features('public.suppliers', 'purchasing');

create unique index suppliers_name_unique on public.suppliers (lower(name)) where deleted_at is null;
create index suppliers_name_trgm on public.suppliers using gin (name extensions.gin_trgm_ops)
  where deleted_at is null;

-- Open orders of a supplier (the guard runs as the caller, who can't read orders directly).
create or replace function private.open_purchase_order_count(p_supplier_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (select count(*)::int
            from public.purchase_orders
           where supplier_id = p_supplier_id and deleted_at is null
             and status in ('draft', 'ordered', 'partially_received'));
end;
$$;

grant execute on function private.open_purchase_order_count(uuid) to authenticated;

create or replace function private.tg_suppliers_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_open integer;
begin
  new.name := trim(new.name);
  new.contact_name := nullif(trim(new.contact_name), '');
  new.phone := nullif(trim(new.phone), '');
  new.email := nullif(lower(trim(new.email)), '');
  new.address := nullif(trim(new.address), '');
  new.payment_terms := nullif(trim(new.payment_terms), '');
  new.notes := nullif(trim(new.notes), '');
  new.currency := upper(trim(new.currency));

  if (tg_op = 'INSERT' or new.currency is distinct from old.currency)
     and not exists (select 1 from public.currencies where code = new.currency and deleted_at is null) then
    raise exception using errcode = '22023', message = format('Unknown currency %s.', new.currency);
  end if;

  if tg_op = 'UPDATE' and old.deleted_at is null and new.deleted_at is not null then
    v_open := private.open_purchase_order_count(new.id);
    if v_open > 0 then
      raise exception using errcode = '22023',
        message = format('%s purchase order(s) with this supplier are still open. Close or cancel them first.', v_open);
    end if;
  end if;

  return new;
end;
$$;

create trigger tg_10_suppliers_guard
  before insert or update on public.suppliers
  for each row execute function private.tg_suppliers_guard();

create policy suppliers_select on public.suppliers
  for select to authenticated using (private.has_permission('purchasing.view'));
create policy suppliers_insert on public.suppliers
  for insert to authenticated with check (private.has_permission('purchasing.manage'));
create policy suppliers_update on public.suppliers
  for update to authenticated
  using (private.has_permission('purchasing.manage') or private.has_permission('purchasing.delete'))
  with check (private.has_permission('purchasing.manage') or private.has_permission('purchasing.delete'));

-- -----------------------------------------------------------------------------
-- Supplier products
-- -----------------------------------------------------------------------------

create table public.supplier_variants (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers (id),
  variant_id uuid not null references public.product_variants (id),
  supplier_sku text check (length(supplier_sku) <= 64),
  -- what we last paid, in last_cost_currency (set by receiving)
  last_cost numeric(20, 4) check (last_cost >= 0),
  last_cost_currency text,
  last_received_at timestamptz,
  -- units per pack: suggested quantities are rounded up to whole packs
  pack_size numeric(20, 4) not null default 1 check (pack_size > 0),
  -- the supplier reorder suggestions use for this variant
  is_preferred boolean not null default false
);

select private.enable_standard_features('public.supplier_variants', 'purchasing');

create unique index supplier_variants_unique on public.supplier_variants (supplier_id, variant_id)
  where deleted_at is null;
create unique index supplier_variants_one_preferred on public.supplier_variants (variant_id)
  where is_preferred and deleted_at is null;
create index supplier_variants_variant_idx on public.supplier_variants (variant_id) where deleted_at is null;

create or replace function private.tg_supplier_variants_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.supplier_sku := nullif(trim(new.supplier_sku), '');

  if tg_op = 'UPDATE' and (new.supplier_id <> old.supplier_id or new.variant_id <> old.variant_id) then
    raise exception using errcode = '22023', message = 'Remove the item and add it again instead.';
  end if;
  if tg_op = 'INSERT' then
    perform private.assert_stocked_variant(new.variant_id);
  end if;

  -- one preferred supplier per variant: picking this one unpicks the others
  if new.is_preferred and new.deleted_at is null
     and (tg_op = 'INSERT' or not old.is_preferred) then
    update public.supplier_variants
       set is_preferred = false
     where variant_id = new.variant_id and id <> new.id and is_preferred and deleted_at is null;
  end if;
  if new.deleted_at is not null then
    new.is_preferred := false;
  end if;

  return new;
end;
$$;

create trigger tg_10_supplier_variants_guard
  before insert or update on public.supplier_variants
  for each row execute function private.tg_supplier_variants_guard();

grant execute on function private.assert_stocked_variant(uuid), private.variant_label(uuid) to authenticated;

create policy supplier_variants_select on public.supplier_variants
  for select to authenticated using (private.has_permission('purchasing.view'));
create policy supplier_variants_insert on public.supplier_variants
  for insert to authenticated with check (private.has_permission('purchasing.manage'));
create policy supplier_variants_update on public.supplier_variants
  for update to authenticated
  using (private.has_permission('purchasing.manage') or private.has_permission('purchasing.delete'))
  with check (private.has_permission('purchasing.manage') or private.has_permission('purchasing.delete'));

-- last cost is set by receiving and read through supplier_variant_list (masked)
revoke select, insert, update on public.supplier_variants from anon, authenticated;
grant select (
  id, supplier_id, variant_id, supplier_sku, pack_size, is_preferred, last_received_at,
  created_at, created_by, updated_at, updated_by, deleted_at, deleted_by
) on public.supplier_variants to authenticated;
grant insert (supplier_id, variant_id, supplier_sku, pack_size, is_preferred)
  on public.supplier_variants to authenticated;
grant update (supplier_sku, pack_size, is_preferred, deleted_at)
  on public.supplier_variants to authenticated;

-- -----------------------------------------------------------------------------
-- Purchase orders
-- -----------------------------------------------------------------------------

create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  number text not null,
  supplier_id uuid not null references public.suppliers (id),
  -- where the goods are delivered
  location_id uuid not null references public.locations (id),
  status text not null default 'draft'
    check (status in ('draft', 'ordered', 'partially_received', 'received', 'closed', 'cancelled')),
  currency text not null,
  -- units of `currency` per 1 base unit: current while draft, fixed when ordered
  exchange_rate numeric(20, 6) not null check (exchange_rate > 0),
  expected_at date,
  supplier_reference text check (length(supplier_reference) <= 80),
  note text check (length(note) <= 1000),
  ordered_at timestamptz,
  ordered_by uuid,
  closed_at timestamptz,
  closed_by uuid,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text check (length(cancel_reason) <= 500)
);

select private.enable_standard_features('public.purchase_orders', 'purchasing');

create unique index purchase_orders_number_unique on public.purchase_orders (number);
create index purchase_orders_supplier_idx on public.purchase_orders (supplier_id, created_at desc);
create index purchase_orders_location_idx on public.purchase_orders (location_id, status);

create table public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references public.purchase_orders (id),
  variant_id uuid not null references public.product_variants (id),
  quantity numeric(20, 4) not null check (quantity > 0),
  -- kept by receiving
  quantity_received numeric(20, 4) not null default 0 check (quantity_received >= 0),
  -- per unit, in the order's currency
  unit_cost numeric(20, 4) not null check (unit_cost >= 0),
  supplier_sku text check (length(supplier_sku) <= 64)
);

select private.enable_standard_features('public.purchase_order_items', 'purchasing');

create unique index purchase_order_items_unique on public.purchase_order_items (purchase_order_id, variant_id)
  where deleted_at is null;
create index purchase_order_items_variant_idx on public.purchase_order_items (variant_id) where deleted_at is null;

-- -----------------------------------------------------------------------------
-- Receipts
-- -----------------------------------------------------------------------------

create table public.purchase_receipts (
  id uuid primary key default gen_random_uuid(),
  number text not null,
  purchase_order_id uuid not null references public.purchase_orders (id),
  supplier_id uuid not null references public.suppliers (id),
  location_id uuid not null references public.locations (id),
  currency text not null,
  exchange_rate numeric(20, 6) not null check (exchange_rate > 0),
  supplier_invoice text check (length(supplier_invoice) <= 80),
  note text check (length(note) <= 1000)
);

select private.enable_standard_features('public.purchase_receipts', 'purchasing');

create unique index purchase_receipts_number_unique on public.purchase_receipts (number);
create index purchase_receipts_order_idx on public.purchase_receipts (purchase_order_id);

create table public.purchase_receipt_items (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references public.purchase_receipts (id),
  purchase_order_item_id uuid not null references public.purchase_order_items (id),
  variant_id uuid not null references public.product_variants (id),
  quantity numeric(20, 4) not null check (quantity > 0),
  -- per unit, in the receipt's currency, and in the base currency
  unit_cost numeric(20, 4) not null check (unit_cost >= 0),
  unit_cost_base numeric(20, 4) not null check (unit_cost_base >= 0)
);

select private.enable_standard_features('public.purchase_receipt_items', 'purchasing');

create index purchase_receipt_items_receipt_idx on public.purchase_receipt_items (receipt_id);

-- -----------------------------------------------------------------------------
-- Returns to suppliers
-- -----------------------------------------------------------------------------

create table public.purchase_returns (
  id uuid primary key default gen_random_uuid(),
  number text not null,
  supplier_id uuid not null references public.suppliers (id),
  location_id uuid not null references public.locations (id),
  purchase_order_id uuid references public.purchase_orders (id),
  reason text not null check (reason in ('damaged', 'wrong_item', 'expired', 'overstock', 'other')),
  note text check (length(note) <= 1000),
  currency text not null,
  exchange_rate numeric(20, 6) not null check (exchange_rate > 0)
);

select private.enable_standard_features('public.purchase_returns', 'purchasing');

create unique index purchase_returns_number_unique on public.purchase_returns (number);
create index purchase_returns_supplier_idx on public.purchase_returns (supplier_id, created_at desc);

create table public.purchase_return_items (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null references public.purchase_returns (id),
  variant_id uuid not null references public.product_variants (id),
  quantity numeric(20, 4) not null check (quantity > 0),
  unit_cost numeric(20, 4) not null check (unit_cost >= 0),
  unit_cost_base numeric(20, 4) not null check (unit_cost_base >= 0)
);

select private.enable_standard_features('public.purchase_return_items', 'purchasing');

create index purchase_return_items_return_idx on public.purchase_return_items (return_id);

-- Documents are written by the functions below and read through the *_list views.
do $$
declare
  t text;
begin
  foreach t in array array[
    'purchase_orders', 'purchase_order_items', 'purchase_receipts', 'purchase_receipt_items',
    'purchase_returns', 'purchase_return_items'
  ] loop
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Cost of a variant: weighted average over stock on hand (all locations)
-- Call BEFORE posting the receipt movement.
-- -----------------------------------------------------------------------------

create or replace function private.apply_receipt_cost(p_variant_id uuid, p_quantity numeric, p_unit_cost_base numeric)
returns numeric
language plpgsql
set search_path = ''
as $$
declare
  v_on_hand numeric;
  v_cost numeric;
  v_new numeric;
begin
  select coalesce(sum(on_hand), 0) into v_on_hand from public.stock_levels where variant_id = p_variant_id;
  select cost into v_cost from public.product_variants where id = p_variant_id for update;

  if v_on_hand <= 0 or v_cost is null then
    v_new := p_unit_cost_base;
  else
    v_new := round((v_on_hand * v_cost + p_quantity * p_unit_cost_base) / (v_on_hand + p_quantity), 4);
  end if;

  update public.product_variants set cost = v_new where id = p_variant_id and cost is distinct from v_new;
  return v_new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Saving and placing orders
-- -----------------------------------------------------------------------------

-- Creates or updates a draft. p_order:
-- { id?, supplier_id, location_id, currency? (default: the supplier's), expected_at?,
--   supplier_reference?, note?, items: [{ variant_id, quantity, unit_cost, supplier_sku? }] }
-- Returns { id, number }.
create or replace function public.save_purchase_order(p_order jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p_order ->> 'id', '')::uuid;
  v_existing public.purchase_orders;
  v_supplier public.suppliers;
  v_location uuid := (p_order ->> 'location_id')::uuid;
  v_currency text;
  v_rate numeric;
  v_number text;
  v_item jsonb;
  v_variant uuid;
  v_qty numeric;
  v_cost numeric;
  v_seen uuid[] := '{}';
begin
  perform private.require_permission('purchasing.manage');

  if v_id is not null then
    select * into v_existing from public.purchase_orders where id = v_id for update;
    if v_existing.id is null then
      raise exception using errcode = 'P0002', message = 'That purchase order doesn''t exist.';
    end if;
    if not private.has_location_access(v_existing.location_id) then
      raise exception using errcode = '42501', message = 'You don''t have access to that location.';
    end if;
    if v_existing.status <> 'draft' then
      raise exception using errcode = '22023', message = 'Only a draft purchase order can be changed.';
    end if;
  end if;

  select * into v_supplier from public.suppliers
   where id = (p_order ->> 'supplier_id')::uuid and deleted_at is null;
  if v_supplier.id is null then
    raise exception using errcode = '22023', message = 'Pick a supplier.';
  end if;
  if not v_supplier.is_active and (v_existing.id is null or v_existing.supplier_id <> v_supplier.id) then
    raise exception using errcode = '22023', message = format('%s is inactive.', v_supplier.name);
  end if;

  perform private.assert_stock_location(v_location);

  v_currency := upper(coalesce(nullif(trim(p_order ->> 'currency'), ''), v_supplier.currency));
  v_rate := private.require_rate(v_currency);

  if jsonb_typeof(p_order -> 'items') is distinct from 'array' or jsonb_array_length(p_order -> 'items') = 0 then
    raise exception using errcode = '22023', message = 'Add at least one item.';
  end if;
  if jsonb_array_length(p_order -> 'items') > 500 then
    raise exception using errcode = '22023', message = 'At most 500 items per purchase order.';
  end if;

  if v_id is null then
    v_number := private.next_document_number('PO', v_location);
    insert into public.purchase_orders (
      number, supplier_id, location_id, currency, exchange_rate, expected_at, supplier_reference, note
    ) values (
      v_number, v_supplier.id, v_location, v_currency, v_rate,
      nullif(p_order ->> 'expected_at', '')::date,
      nullif(trim(p_order ->> 'supplier_reference'), ''),
      nullif(trim(p_order ->> 'note'), '')
    )
    returning id into v_id;
  else
    v_number := v_existing.number;
    update public.purchase_orders
       set supplier_id = v_supplier.id,
           location_id = v_location,
           currency = v_currency,
           exchange_rate = v_rate,
           expected_at = nullif(p_order ->> 'expected_at', '')::date,
           supplier_reference = nullif(trim(p_order ->> 'supplier_reference'), ''),
           note = nullif(trim(p_order ->> 'note'), '')
     where id = v_id;
  end if;

  for v_item in select value from jsonb_array_elements(p_order -> 'items') loop
    v_variant := (v_item ->> 'variant_id')::uuid;
    perform private.assert_stocked_variant(v_variant);
    if v_variant = any (v_seen) then
      raise exception using errcode = '22023',
        message = format('%s is in the list twice.', private.variant_label(v_variant));
    end if;
    v_seen := v_seen || v_variant;

    v_qty := private.jsonb_quantity(v_item, 'quantity');
    v_cost := private.jsonb_quantity(v_item, 'unit_cost');
    if v_qty is null or v_qty <= 0 then
      raise exception using errcode = '22023',
        message = format('Enter how many %s to order.', private.variant_label(v_variant));
    end if;
    if v_cost is null or v_cost < 0 then
      raise exception using errcode = '22023',
        message = format('Enter the unit cost of %s.', private.variant_label(v_variant));
    end if;

    update public.purchase_order_items
       set quantity = v_qty,
           unit_cost = v_cost,
           supplier_sku = nullif(trim(v_item ->> 'supplier_sku'), '')
     where purchase_order_id = v_id and variant_id = v_variant and deleted_at is null;
    if not found then
      insert into public.purchase_order_items (purchase_order_id, variant_id, quantity, unit_cost, supplier_sku)
      values (v_id, v_variant, v_qty, v_cost, nullif(trim(v_item ->> 'supplier_sku'), ''));
    end if;
  end loop;

  -- lines taken off the draft (the caller may edit this draft, checked above)
  perform private.begin_system_action();
  update public.purchase_order_items
     set deleted_at = now()
   where purchase_order_id = v_id and deleted_at is null and not (variant_id = any (v_seen));
  perform private.end_system_action();

  return jsonb_build_object('id', v_id, 'number', v_number);
end;
$$;

revoke all on function public.save_purchase_order(jsonb) from public, anon;
grant execute on function public.save_purchase_order(jsonb) to authenticated;

-- Places a draft with the supplier: fixes today's exchange rate and links the
-- supplier to the items (supplier products).
create or replace function public.order_purchase_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.purchase_orders;
  v_item public.purchase_order_items;
begin
  perform private.require_permission('purchasing.manage');

  select * into v_order from public.purchase_orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception using errcode = 'P0002', message = 'That purchase order doesn''t exist.';
  end if;
  perform private.assert_stock_location(v_order.location_id);
  if v_order.status <> 'draft' then
    raise exception using errcode = '22023', message = 'This purchase order was already placed.';
  end if;
  if not exists (select 1 from public.purchase_order_items where purchase_order_id = p_order_id and deleted_at is null) then
    raise exception using errcode = '22023', message = 'Add at least one item.';
  end if;

  for v_item in
    select * from public.purchase_order_items where purchase_order_id = p_order_id and deleted_at is null
  loop
    insert into public.supplier_variants (supplier_id, variant_id, supplier_sku)
    select v_order.supplier_id, v_item.variant_id, v_item.supplier_sku
     where not exists (select 1 from public.supplier_variants
                        where supplier_id = v_order.supplier_id and variant_id = v_item.variant_id
                          and deleted_at is null);
    if v_item.supplier_sku is not null then
      update public.supplier_variants
         set supplier_sku = v_item.supplier_sku
       where supplier_id = v_order.supplier_id and variant_id = v_item.variant_id and deleted_at is null
         and supplier_sku is distinct from v_item.supplier_sku;
    end if;
  end loop;

  update public.purchase_orders
     set status = 'ordered',
         exchange_rate = private.require_rate(v_order.currency),
         ordered_at = now(),
         ordered_by = auth.uid()
   where id = p_order_id;

  return jsonb_build_object('id', v_order.id, 'number', v_order.number);
end;
$$;

revoke all on function public.order_purchase_order(uuid) from public, anon;
grant execute on function public.order_purchase_order(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Receiving
-- -----------------------------------------------------------------------------

-- p_items: [{ item_id, quantity, unit_cost? (order currency; changing it needs purchasing.manage) }]
-- Lines not listed (or 0) aren't received now. Returns { id, number, status }.
create or replace function public.receive_purchase_order(
  p_order_id uuid,
  p_items jsonb,
  p_supplier_invoice text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.purchase_orders;
  v_item public.purchase_order_items;
  v_given jsonb;
  v_qty numeric;
  v_cost numeric;
  v_cost_base numeric;
  v_receipt uuid;
  v_number text;
  v_lines integer := 0;
  v_status text;
begin
  perform private.require_permission('purchasing.receive');

  select * into v_order from public.purchase_orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception using errcode = 'P0002', message = 'That purchase order doesn''t exist.';
  end if;
  perform private.assert_stock_location(v_order.location_id);
  if v_order.status not in ('ordered', 'partially_received') then
    raise exception using errcode = '22023',
      message = case v_order.status
        when 'draft' then 'Place the order before receiving it.'
        when 'received' then 'Everything on this order was already received.'
        else 'This purchase order is closed.' end;
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Items must be a list.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
     where not exists (select 1 from public.purchase_order_items i
                        where i.id = (e.value ->> 'item_id')::uuid
                          and i.purchase_order_id = p_order_id and i.deleted_at is null)
  ) then
    raise exception using errcode = '22023', message = 'An item isn''t on this purchase order.';
  end if;

  v_number := private.next_document_number('RCV', v_order.location_id);
  insert into public.purchase_receipts (
    number, purchase_order_id, supplier_id, location_id, currency, exchange_rate, supplier_invoice, note
  ) values (
    v_number, p_order_id, v_order.supplier_id, v_order.location_id, v_order.currency, v_order.exchange_rate,
    nullif(trim(p_supplier_invoice), ''), nullif(trim(p_note), '')
  )
  returning id into v_receipt;

  for v_item in
    select * from public.purchase_order_items
     where purchase_order_id = p_order_id and deleted_at is null
     order by created_at, id
  loop
    select e.value into v_given
      from jsonb_array_elements(p_items) e
     where (e.value ->> 'item_id')::uuid = v_item.id
     limit 1;

    v_qty := coalesce(private.jsonb_quantity(v_given, 'quantity'), 0);
    if v_qty < 0 then
      raise exception using errcode = '22023', message = 'A received quantity can''t be negative.';
    end if;
    continue when v_qty = 0;

    v_cost := coalesce(private.jsonb_quantity(v_given, 'unit_cost'), v_item.unit_cost);
    if v_cost < 0 then
      raise exception using errcode = '22023', message = 'A unit cost can''t be negative.';
    end if;
    if v_cost <> v_item.unit_cost and not private.has_permission('purchasing.manage') then
      raise exception using errcode = '42501', message = 'Missing permission: purchasing.manage (to change a cost)';
    end if;
    v_cost_base := round(v_cost / v_order.exchange_rate, 4);

    perform private.apply_receipt_cost(v_item.variant_id, v_qty, v_cost_base);
    perform private.post_stock_movement(
      v_item.variant_id, v_order.location_id, v_qty, 'purchase_receipt', 'purchase_receipt', v_receipt,
      null, null, v_cost_base);

    insert into public.purchase_receipt_items (
      receipt_id, purchase_order_item_id, variant_id, quantity, unit_cost, unit_cost_base
    ) values (v_receipt, v_item.id, v_item.variant_id, v_qty, v_cost, v_cost_base);

    update public.purchase_order_items
       set quantity_received = quantity_received + v_qty
     where id = v_item.id;

    insert into public.supplier_variants (supplier_id, variant_id)
    select v_order.supplier_id, v_item.variant_id
     where not exists (select 1 from public.supplier_variants
                        where supplier_id = v_order.supplier_id and variant_id = v_item.variant_id
                          and deleted_at is null);
    update public.supplier_variants
       set last_cost = v_cost, last_cost_currency = v_order.currency, last_received_at = now()
     where supplier_id = v_order.supplier_id and variant_id = v_item.variant_id and deleted_at is null;

    v_lines := v_lines + 1;
  end loop;

  if v_lines = 0 then
    raise exception using errcode = '22023', message = 'Enter at least one quantity received.';
  end if;

  v_status := case
    when exists (select 1 from public.purchase_order_items
                  where purchase_order_id = p_order_id and deleted_at is null
                    and quantity_received < quantity)
    then 'partially_received' else 'received' end;

  update public.purchase_orders set status = v_status where id = p_order_id;

  return jsonb_build_object('id', v_receipt, 'number', v_number, 'status', v_status, 'lines', v_lines);
end;
$$;

revoke all on function public.receive_purchase_order(uuid, jsonb, text, text) from public, anon;
grant execute on function public.receive_purchase_order(uuid, jsonb, text, text) to authenticated;

-- Nothing more is expected (the rest of a partial delivery won't come).
create or replace function public.close_purchase_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.purchase_orders;
begin
  perform private.require_permission('purchasing.manage');
  select * into v_order from public.purchase_orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception using errcode = 'P0002', message = 'That purchase order doesn''t exist.';
  end if;
  perform private.assert_stock_location(v_order.location_id);
  if v_order.status not in ('ordered', 'partially_received') then
    raise exception using errcode = '22023', message = 'Only an open order that was placed can be closed.';
  end if;
  update public.purchase_orders
     set status = 'closed', closed_at = now(), closed_by = auth.uid()
   where id = p_order_id;
end;
$$;

revoke all on function public.close_purchase_order(uuid) from public, anon;
grant execute on function public.close_purchase_order(uuid) to authenticated;

-- A draft, or a placed order nothing was received on.
create or replace function public.cancel_purchase_order(p_order_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.purchase_orders;
begin
  perform private.require_permission('purchasing.manage');
  select * into v_order from public.purchase_orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception using errcode = 'P0002', message = 'That purchase order doesn''t exist.';
  end if;
  perform private.assert_stock_location(v_order.location_id);
  if v_order.status not in ('draft', 'ordered') then
    raise exception using errcode = '22023',
      message = case when v_order.status = 'partially_received'
                     then 'Part of this order was received. Close it instead.'
                     else 'This purchase order can''t be cancelled any more.' end;
  end if;
  if v_order.status = 'ordered' and nullif(trim(p_reason), '') is null then
    raise exception using errcode = '22023', message = 'Say why the order is cancelled.';
  end if;
  update public.purchase_orders
     set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(),
         cancel_reason = nullif(trim(p_reason), '')
   where id = p_order_id;
end;
$$;

revoke all on function public.cancel_purchase_order(uuid, text) from public, anon;
grant execute on function public.cancel_purchase_order(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Returns to suppliers
-- -----------------------------------------------------------------------------

-- p_return: { supplier_id, location_id, purchase_order_id?, reason, note?, currency?,
--   items: [{ variant_id, quantity, unit_cost? (default: the supplier's last cost, else the variant cost) }] }
-- Returns { id, number, negative: [labels now below zero] }.
create or replace function public.create_purchase_return(p_return jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_supplier public.suppliers;
  v_location uuid := (p_return ->> 'location_id')::uuid;
  v_order uuid := nullif(p_return ->> 'purchase_order_id', '')::uuid;
  v_reason text := p_return ->> 'reason';
  v_currency text;
  v_rate numeric;
  v_id uuid;
  v_number text;
  v_item jsonb;
  v_variant uuid;
  v_qty numeric;
  v_cost numeric;
  v_cost_base numeric;
  v_seen uuid[] := '{}';
  v_movement public.stock_movements;
  v_negative text[] := '{}';
begin
  perform private.require_permission('purchasing.manage');

  select * into v_supplier from public.suppliers
   where id = (p_return ->> 'supplier_id')::uuid and deleted_at is null;
  if v_supplier.id is null then
    raise exception using errcode = '22023', message = 'Pick a supplier.';
  end if;
  perform private.assert_stock_location(v_location);

  if v_reason is null or v_reason not in ('damaged', 'wrong_item', 'expired', 'overstock', 'other') then
    raise exception using errcode = '22023', message = 'Pick a reason for the return.';
  end if;
  if v_reason = 'other' and nullif(trim(p_return ->> 'note'), '') is null then
    raise exception using errcode = '22023', message = 'Add a note saying why the goods go back.';
  end if;
  if v_order is not null and not exists (
    select 1 from public.purchase_orders where id = v_order and supplier_id = v_supplier.id and deleted_at is null
  ) then
    raise exception using errcode = '22023', message = 'That purchase order isn''t from this supplier.';
  end if;

  v_currency := upper(coalesce(nullif(trim(p_return ->> 'currency'), ''), v_supplier.currency));
  v_rate := private.require_rate(v_currency);

  if jsonb_typeof(p_return -> 'items') is distinct from 'array' or jsonb_array_length(p_return -> 'items') = 0 then
    raise exception using errcode = '22023', message = 'Add at least one item.';
  end if;

  v_number := private.next_document_number('RTN', v_location);
  insert into public.purchase_returns (
    number, supplier_id, location_id, purchase_order_id, reason, note, currency, exchange_rate
  ) values (
    v_number, v_supplier.id, v_location, v_order, v_reason, nullif(trim(p_return ->> 'note'), ''), v_currency, v_rate
  )
  returning id into v_id;

  for v_item in select value from jsonb_array_elements(p_return -> 'items') loop
    v_variant := (v_item ->> 'variant_id')::uuid;
    perform private.assert_stocked_variant(v_variant);
    if v_variant = any (v_seen) then
      raise exception using errcode = '22023',
        message = format('%s is in the list twice.', private.variant_label(v_variant));
    end if;
    v_seen := v_seen || v_variant;

    v_qty := private.jsonb_quantity(v_item, 'quantity');
    if v_qty is null or v_qty <= 0 then
      raise exception using errcode = '22023',
        message = format('Enter how many %s go back.', private.variant_label(v_variant));
    end if;

    v_cost := private.jsonb_quantity(v_item, 'unit_cost');
    if v_cost is null then
      select sv.last_cost into v_cost
        from public.supplier_variants sv
       where sv.supplier_id = v_supplier.id and sv.variant_id = v_variant and sv.deleted_at is null
         and sv.last_cost_currency = v_currency;
    end if;
    if v_cost is null then
      select round(v.cost * v_rate, 4) into v_cost from public.product_variants v where v.id = v_variant;
    end if;
    if v_cost < 0 then
      raise exception using errcode = '22023', message = 'A unit cost can''t be negative.';
    end if;
    v_cost_base := round(v_cost / v_rate, 4);

    insert into public.purchase_return_items (return_id, variant_id, quantity, unit_cost, unit_cost_base)
    values (v_id, v_variant, v_qty, v_cost, v_cost_base);

    v_movement := private.post_stock_movement(
      v_variant, v_location, -v_qty, 'purchase_return', 'purchase_return', v_id,
      v_reason, null, v_cost_base);
    if v_movement.on_hand_after < 0 then
      v_negative := v_negative || private.variant_label(v_variant);
    end if;
  end loop;

  return jsonb_build_object('id', v_id, 'number', v_number, 'negative', to_jsonb(v_negative));
end;
$$;

revoke all on function public.create_purchase_return(jsonb) from public, anon;
grant execute on function public.create_purchase_return(jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- Reorder suggestions
-- -----------------------------------------------------------------------------

-- Variants at p_location_id whose on hand + still on order (drafts and placed
-- orders) is at or under the reorder point. Suggested quantity: the reorder
-- quantity, else enough to get back above the reorder point; rounded up to
-- whole packs of the supplier. Supplier: the preferred one, else the one
-- received from last.
create or replace function public.reorder_suggestions(p_location_id uuid)
returns table (
  variant_id uuid, product_id uuid, label text, sku text,
  on_hand numeric, on_order numeric, reorder_point numeric, reorder_qty numeric, suggested_qty numeric,
  supplier_id uuid, supplier_name text, supplier_currency text, supplier_sku text, pack_size numeric,
  last_cost numeric, last_cost_currency text
)
language sql
stable
security definer
set search_path = ''
as $$
  with base as (
    select sl.variant_id, sl.on_hand, sl.reorder_point, sl.reorder_qty,
           coalesce((select sum(greatest(i.quantity - i.quantity_received, 0))
                       from public.purchase_order_items i
                       join public.purchase_orders o on o.id = i.purchase_order_id
                      where i.variant_id = sl.variant_id and i.deleted_at is null
                        and o.location_id = sl.location_id and o.deleted_at is null
                        and o.status in ('draft', 'ordered', 'partially_received')), 0) as on_order
      from public.stock_levels sl
      join public.product_variants v on v.id = sl.variant_id and v.deleted_at is null
      join public.products p on p.id = v.product_id and p.deleted_at is null and p.track_stock
     where sl.location_id = p_location_id
       and sl.reorder_point is not null
       and private.has_permission('purchasing.view')
       and private.has_location_access(p_location_id)
  )
  select b.variant_id,
         v.product_id,
         private.variant_label(b.variant_id),
         v.sku,
         b.on_hand,
         b.on_order,
         b.reorder_point,
         b.reorder_qty,
         ceil(greatest(coalesce(b.reorder_qty, b.reorder_point - b.on_hand - b.on_order + 1), 1)
              / coalesce(sv.pack_size, 1)) * coalesce(sv.pack_size, 1),
         s.id,
         s.name,
         s.currency,
         sv.supplier_sku,
         sv.pack_size,
         case when private.can_see_purchase_costs() then sv.last_cost end,
         sv.last_cost_currency
    from base b
    join public.product_variants v on v.id = b.variant_id
    left join lateral (
      select x.*
        from public.supplier_variants x
        join public.suppliers xs on xs.id = x.supplier_id and xs.deleted_at is null and xs.is_active
       where x.variant_id = b.variant_id and x.deleted_at is null
       order by x.is_preferred desc, x.last_received_at desc nulls last, x.created_at desc
       limit 1
    ) sv on true
    left join public.suppliers s on s.id = sv.supplier_id
   where b.on_hand + b.on_order <= b.reorder_point
   order by s.name nulls last, 3;
$$;

revoke all on function public.reorder_suggestions(uuid) from public, anon;
grant execute on function public.reorder_suggestions(uuid) to authenticated;

-- p_items: [{ variant_id, supplier_id, quantity }] -> one draft order per supplier,
-- priced at the supplier's last cost (in its currency) or the variant cost.
-- Returns [{ id, number, supplier_id, lines }].
create or replace function public.create_reorder_purchase_orders(p_location_id uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_supplier record;
  v_currency text;
  v_rate numeric;
  v_lines jsonb;
  v_saved jsonb;
  v_result jsonb := '[]'::jsonb;
begin
  perform private.require_permission('purchasing.manage');
  perform private.assert_stock_location(p_location_id);

  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception using errcode = '22023', message = 'Pick at least one item.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e where nullif(e.value ->> 'supplier_id', '') is null) then
    raise exception using errcode = '22023', message = 'Pick a supplier for every item.';
  end if;

  for v_supplier in
    select distinct (e.value ->> 'supplier_id')::uuid as id
      from jsonb_array_elements(p_items) e
  loop
    select currency into v_currency from public.suppliers where id = v_supplier.id and deleted_at is null;
    if v_currency is null then
      raise exception using errcode = '22023', message = 'That supplier doesn''t exist.';
    end if;
    v_rate := private.require_rate(v_currency);

    select jsonb_agg(jsonb_build_object(
             'variant_id', e.value ->> 'variant_id',
             'quantity', e.value -> 'quantity',
             'supplier_sku', sv.supplier_sku,
             'unit_cost', coalesce(
               case when sv.last_cost_currency = v_currency then sv.last_cost end,
               round(v.cost * v_rate, 4))))
      into v_lines
      from jsonb_array_elements(p_items) e
      join public.product_variants v on v.id = (e.value ->> 'variant_id')::uuid
      left join public.supplier_variants sv
        on sv.supplier_id = v_supplier.id and sv.variant_id = v.id and sv.deleted_at is null
     where (e.value ->> 'supplier_id')::uuid = v_supplier.id;

    v_saved := public.save_purchase_order(jsonb_build_object(
      'supplier_id', v_supplier.id, 'location_id', p_location_id, 'currency', v_currency,
      'note', 'From reorder suggestions', 'items', v_lines));

    v_result := v_result || jsonb_build_array(v_saved || jsonb_build_object(
      'supplier_id', v_supplier.id, 'lines', jsonb_array_length(v_lines)));
  end loop;

  return v_result;
end;
$$;

revoke all on function public.create_reorder_purchase_orders(uuid, jsonb) from public, anon;
grant execute on function public.create_reorder_purchase_orders(uuid, jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- Read models (run as their owner; filter rows themselves; costs masked)
-- -----------------------------------------------------------------------------

create view public.supplier_list as
select s.id,
       s.name,
       s.contact_name,
       s.phone,
       s.email,
       s.address,
       s.currency,
       s.payment_terms,
       s.notes,
       s.is_active,
       s.created_at,
       s.deleted_at,
       (select count(*)::int from public.supplier_variants sv
         where sv.supplier_id = s.id and sv.deleted_at is null) as product_count,
       (select count(*)::int from public.purchase_orders o
         where o.supplier_id = s.id and o.deleted_at is null
           and o.status in ('draft', 'ordered', 'partially_received')) as open_orders,
       concat_ws(' ', s.name, s.contact_name, s.phone, s.email) as search
  from public.suppliers s
 where private.has_permission('purchasing.view');

create view public.supplier_variant_list as
select sv.id,
       sv.supplier_id,
       s.name as supplier_name,
       s.currency as supplier_currency,
       sv.variant_id,
       v.product_id,
       private.variant_label(sv.variant_id) as label,
       v.sku,
       sv.supplier_sku,
       case when private.can_see_purchase_costs() then sv.last_cost end as last_cost,
       sv.last_cost_currency,
       sv.last_received_at,
       sv.pack_size,
       sv.is_preferred,
       sv.created_at,
       concat_ws(' ', private.variant_label(sv.variant_id), v.sku, sv.supplier_sku) as search
  from public.supplier_variants sv
  join public.suppliers s on s.id = sv.supplier_id
  join public.product_variants v on v.id = sv.variant_id
 where sv.deleted_at is null
   and private.has_permission('purchasing.view');

create view public.purchase_order_list as
select o.id,
       o.number,
       o.status,
       o.supplier_id,
       s.name as supplier_name,
       o.location_id,
       l.name as location_name,
       o.currency,
       o.exchange_rate,
       o.expected_at,
       o.supplier_reference,
       o.note,
       o.created_at,
       sc.display_name as created_by_name,
       o.ordered_at,
       so.display_name as ordered_by_name,
       o.closed_at,
       o.cancelled_at,
       o.cancel_reason,
       coalesce(i.item_count, 0) as item_count,
       coalesce(i.quantity, 0) as quantity,
       coalesce(i.quantity_received, 0) as quantity_received,
       case when private.can_see_purchase_costs() then coalesce(i.total, 0) end as total,
       case when private.can_see_purchase_costs() then round(coalesce(i.total, 0) / o.exchange_rate, 4) end as total_base,
       (select count(*)::int from public.purchase_receipts r
         where r.purchase_order_id = o.id and r.deleted_at is null) as receipt_count,
       concat_ws(' ', o.number, s.name, o.supplier_reference, o.note) as search
  from public.purchase_orders o
  join public.suppliers s on s.id = o.supplier_id
  join public.locations l on l.id = o.location_id
  left join public.staff sc on sc.user_id = o.created_by
  left join public.staff so on so.user_id = o.ordered_by
  left join lateral (
    select count(*)::int as item_count,
           sum(oi.quantity) as quantity,
           sum(oi.quantity_received) as quantity_received,
           round(sum(oi.quantity * oi.unit_cost), 4) as total
      from public.purchase_order_items oi
     where oi.purchase_order_id = o.id and oi.deleted_at is null
  ) i on true
 where o.deleted_at is null
   and private.has_permission('purchasing.view')
   and private.has_location_access(o.location_id);

create view public.purchase_order_item_list as
select oi.id,
       oi.purchase_order_id,
       oi.variant_id,
       v.product_id,
       private.variant_label(oi.variant_id) as label,
       v.sku,
       oi.supplier_sku,
       oi.quantity,
       oi.quantity_received,
       greatest(oi.quantity - oi.quantity_received, 0) as quantity_remaining,
       case when private.can_see_purchase_costs() then oi.unit_cost end as unit_cost,
       case when private.can_see_purchase_costs() then round(oi.quantity * oi.unit_cost, 4) end as line_total,
       coalesce(sl.on_hand, 0) as on_hand,
       oi.created_at
  from public.purchase_order_items oi
  join public.purchase_orders o on o.id = oi.purchase_order_id
  join public.product_variants v on v.id = oi.variant_id
  left join public.stock_levels sl on sl.variant_id = oi.variant_id and sl.location_id = o.location_id
 where oi.deleted_at is null
   and o.deleted_at is null
   and private.has_permission('purchasing.view')
   and private.has_location_access(o.location_id);

create view public.purchase_receipt_list as
select r.id,
       r.number,
       r.created_at,
       r.purchase_order_id,
       o.number as purchase_order_number,
       r.supplier_id,
       s.name as supplier_name,
       r.location_id,
       l.name as location_name,
       r.currency,
       r.exchange_rate,
       r.supplier_invoice,
       r.note,
       st.display_name as staff_name,
       coalesce(i.item_count, 0) as item_count,
       coalesce(i.quantity, 0) as quantity,
       case when private.can_see_purchase_costs() then i.total end as total,
       case when private.can_see_purchase_costs() then i.total_base end as total_base
  from public.purchase_receipts r
  join public.purchase_orders o on o.id = r.purchase_order_id
  join public.suppliers s on s.id = r.supplier_id
  join public.locations l on l.id = r.location_id
  left join public.staff st on st.user_id = r.created_by
  left join lateral (
    select count(*)::int as item_count,
           sum(ri.quantity) as quantity,
           round(sum(ri.quantity * ri.unit_cost), 4) as total,
           round(sum(ri.quantity * ri.unit_cost_base), 4) as total_base
      from public.purchase_receipt_items ri
     where ri.receipt_id = r.id and ri.deleted_at is null
  ) i on true
 where r.deleted_at is null
   and private.has_permission('purchasing.view')
   and private.has_location_access(r.location_id);

create view public.purchase_receipt_item_list as
select ri.id,
       ri.receipt_id,
       ri.purchase_order_item_id,
       ri.variant_id,
       private.variant_label(ri.variant_id) as label,
       v.sku,
       ri.quantity,
       case when private.can_see_purchase_costs() then ri.unit_cost end as unit_cost,
       case when private.can_see_purchase_costs() then ri.unit_cost_base end as unit_cost_base
  from public.purchase_receipt_items ri
  join public.purchase_receipts r on r.id = ri.receipt_id
  join public.product_variants v on v.id = ri.variant_id
 where ri.deleted_at is null
   and private.has_permission('purchasing.view')
   and private.has_location_access(r.location_id);

create view public.purchase_return_list as
select rt.id,
       rt.number,
       rt.created_at,
       rt.supplier_id,
       s.name as supplier_name,
       rt.location_id,
       l.name as location_name,
       rt.purchase_order_id,
       o.number as purchase_order_number,
       rt.reason,
       rt.note,
       rt.currency,
       rt.exchange_rate,
       st.display_name as staff_name,
       coalesce(i.item_count, 0) as item_count,
       coalesce(i.quantity, 0) as quantity,
       case when private.can_see_purchase_costs() then i.total end as total,
       case when private.can_see_purchase_costs() then i.total_base end as total_base,
       concat_ws(' ', rt.number, s.name, rt.note, o.number) as search
  from public.purchase_returns rt
  join public.suppliers s on s.id = rt.supplier_id
  join public.locations l on l.id = rt.location_id
  left join public.purchase_orders o on o.id = rt.purchase_order_id
  left join public.staff st on st.user_id = rt.created_by
  left join lateral (
    select count(*)::int as item_count,
           sum(ri.quantity) as quantity,
           round(sum(ri.quantity * ri.unit_cost), 4) as total,
           round(sum(ri.quantity * ri.unit_cost_base), 4) as total_base
      from public.purchase_return_items ri
     where ri.return_id = rt.id and ri.deleted_at is null
  ) i on true
 where rt.deleted_at is null
   and private.has_permission('purchasing.view')
   and private.has_location_access(rt.location_id);

create view public.purchase_return_item_list as
select ri.id,
       ri.return_id,
       ri.variant_id,
       private.variant_label(ri.variant_id) as label,
       v.sku,
       ri.quantity,
       case when private.can_see_purchase_costs() then ri.unit_cost end as unit_cost,
       case when private.can_see_purchase_costs() then ri.unit_cost_base end as unit_cost_base
  from public.purchase_return_items ri
  join public.purchase_returns rt on rt.id = ri.return_id
  join public.product_variants v on v.id = ri.variant_id
 where ri.deleted_at is null
   and private.has_permission('purchasing.view')
   and private.has_location_access(rt.location_id);

revoke all on
  public.supplier_list, public.supplier_variant_list, public.purchase_order_list, public.purchase_order_item_list,
  public.purchase_receipt_list, public.purchase_receipt_item_list, public.purchase_return_list,
  public.purchase_return_item_list
from anon, authenticated;
grant select on
  public.supplier_list, public.supplier_variant_list, public.purchase_order_list, public.purchase_order_item_list,
  public.purchase_receipt_list, public.purchase_receipt_item_list, public.purchase_return_list,
  public.purchase_return_item_list
to authenticated;

-- Movement history: also name receipts and returns.
create or replace view public.stock_movement_list as
select m.id,
       m.created_at,
       m.variant_id,
       v.product_id,
       p.name as product_name,
       v.title as variant_title,
       case when v.title = '' then p.name else p.name || ' · ' || v.title end as label,
       v.sku,
       m.location_id,
       l.name as location_name,
       m.type,
       m.reason,
       m.quantity,
       m.on_hand_after,
       case when private.has_permission('products.view_cost') then m.unit_cost end as unit_cost,
       m.currency,
       m.reference_type,
       m.reference_id,
       coalesce(a.number, t.number, k.number, pr.number, prt.number) as reference_number,
       m.note,
       m.staff_id,
       st.display_name as staff_name,
       concat_ws(' ', p.name, nullif(v.title, ''), v.sku,
                 coalesce(a.number, t.number, k.number, pr.number, prt.number), m.note) as search
  from public.stock_movements m
  join public.product_variants v on v.id = m.variant_id
  join public.products p on p.id = v.product_id
  join public.locations l on l.id = m.location_id
  left join public.stock_adjustments a on m.reference_type = 'stock_adjustment' and a.id = m.reference_id
  left join public.stock_transfers t on m.reference_type = 'stock_transfer' and t.id = m.reference_id
  left join public.stock_counts k on m.reference_type = 'stock_count' and k.id = m.reference_id
  left join public.purchase_receipts pr on m.reference_type = 'purchase_receipt' and pr.id = m.reference_id
  left join public.purchase_returns prt on m.reference_type = 'purchase_return' and prt.id = m.reference_id
  left join public.staff st on st.id = m.staff_id
 where private.has_permission('stock.view')
   and private.has_location_access(m.location_id);
