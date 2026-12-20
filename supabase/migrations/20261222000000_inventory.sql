-- =============================================================================
-- Shift POS: phase 3 — inventory (see PLAN.md §2, §7 "Inventory", §9)
--
-- Ledger, not counter:
-- * stock_movements is the ledger: one row per change of stock of a variant at a
--   location (+ in, − out), with its unit cost in the base currency, a type,
--   a reason and the document it belongs to. Append-only: a mistake is fixed by
--   another movement, never by editing one.
-- * stock_levels is a cache of the ledger (on_hand per variant × location), kept
--   by the movement trigger and rebuildable with public.rebuild_stock_levels().
--   It also holds the reorder point / reorder quantity.
--
-- Stock changes only through SECURITY DEFINER functions that check permission
-- keys and location access:
--   adjust_stock                      stock.adjust     manual adjustments (+ reason)
--   set_reorder_levels                stock.adjust or purchasing.manage
--   save/send/receive/cancel_stock_transfer   stock.transfer
--   start/save/post/cancel_stock_count        stock.count
-- Nothing here is writable directly by the app.
--
-- Negative stock: business.allow_negative_stock, overridable per location
-- (locations.allow_negative_stock, null = the business setting). When it isn't
-- allowed, any movement that takes stock out (adjustment, transfer out, sale…)
-- and leaves it below zero is refused by the movement trigger.
--
-- Reading: the *_list views below run as their owner (so they can join names
-- the caller's RLS would hide, e.g. a destination store they don't work at) and
-- filter rows themselves with stock.view + location access. Cost columns are
-- null without products.view_cost.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Audit: cache columns that don't deserve a history row
--
-- private.set_audit_ignored_fields(table, fields) re-creates the table's audit
-- trigger so that an UPDATE changing only those fields (plus updated_at/by) is
-- not logged. Used for caches kept by triggers (stock on hand now, client stats
-- in phase 4). Re-running enable_standard_features() on the table resets it.
-- -----------------------------------------------------------------------------

create or replace function private.tg_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_action text;
  v_changed text[];
  v_location text := private.request_header('x-location-id');
  v_ip text := split_part(coalesce(private.request_header('x-forwarded-for'), ''), ',', 1);
begin
  if tg_op = 'INSERT' then
    v_new := to_jsonb(new);
    v_action := 'insert';
  elsif tg_op = 'DELETE' then
    v_old := to_jsonb(old);
    v_action := 'delete';
  else
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);

    select array_agg(n.key order by n.key)
      into v_changed
      from jsonb_each(v_new) as n
     where n.key not in ('updated_at', 'updated_by')
       and n.value is distinct from v_old -> n.key;

    -- Nothing meaningful changed (or only cache columns passed as trigger arguments): don't log.
    if v_changed is null or (tg_nargs > 0 and v_changed <@ tg_argv::text[]) then
      return null;
    end if;

    v_action := case
      when v_old ->> 'deleted_at' is null and v_new ->> 'deleted_at' is not null then 'soft_delete'
      when v_old ->> 'deleted_at' is not null and v_new ->> 'deleted_at' is null then 'restore'
      else 'update'
    end;
  end if;

  insert into public.audit_log (
    table_name, record_id, action, changed_fields, old_data, new_data,
    actor_id, staff_id, actor_role, device_id, location_id, ip, via
  ) values (
    tg_table_name,
    (coalesce(v_new, v_old) ->> 'id')::uuid,
    v_action,
    v_changed,
    v_old,
    v_new,
    auth.uid(),
    private.current_staff_id(),
    auth.jwt() ->> 'app_role',
    private.request_header('x-device-id'),
    case when v_location ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         then v_location::uuid end,
    nullif(trim(v_ip), ''),
    case when auth.uid() is null then 'system' else 'app' end
  );

  return null;
end;
$$;

create or replace function private.set_audit_ignored_fields(p_table regclass, p_fields text[])
returns void
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from unnest(p_fields) f where f !~ '^[a-z][a-z0-9_]*$') then
    raise exception 'Field names must be snake_case';
  end if;

  execute format('drop trigger if exists tg_zz_audit on %s', p_table);
  execute format(
    'create trigger tg_zz_audit after insert or update or delete on %s
       for each row execute function private.tg_audit(%s)',
    p_table,
    (select string_agg(quote_literal(f), ', ') from unnest(p_fields) f));
end;
$$;

-- -----------------------------------------------------------------------------
-- Document numbers: <KIND>-<LOCATION CODE>-000123, sequential per location.
-- (Phase 5 uses the same table for sale and refund numbers.)
-- -----------------------------------------------------------------------------

create table private.numbering_sequences (
  kind text not null check (kind ~ '^[A-Z]{1,5}$'),
  location_id uuid not null references public.locations (id),
  last_value bigint not null default 0,
  primary key (kind, location_id)
);

create or replace function private.next_document_number(p_kind text, p_location_id uuid)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_value bigint;
  v_code text;
begin
  insert into private.numbering_sequences as s (kind, location_id, last_value)
  values (p_kind, p_location_id, 1)
  on conflict (kind, location_id) do update set last_value = s.last_value + 1
  returning s.last_value into v_value;

  select code into v_code from public.locations where id = p_location_id;

  return format('%s-%s-%s', p_kind, v_code, lpad(v_value::text, 6, '0'));
end;
$$;

-- -----------------------------------------------------------------------------
-- Small helpers
-- -----------------------------------------------------------------------------

-- "Argan Oil · 50ml" (or just the product name for a default variant).
create or replace function private.variant_label(p_variant_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case when v.title = '' then p.name else p.name || ' · ' || v.title end
    from public.product_variants v
    join public.products p on p.id = v.product_id
   where v.id = p_variant_id;
$$;

-- The location's rule, or the business rule when the location doesn't override it.
create or replace function private.allows_negative_stock(p_location_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select l.allow_negative_stock from public.locations l where l.id = p_location_id),
    (select b.allow_negative_stock from public.business b where b.singleton),
    false);
$$;

create or replace function private.base_currency()
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select code from public.currencies where is_base and deleted_at is null limit 1),
    (select base_currency from public.business where singleton),
    'USD');
$$;

-- Raises unless the location exists, is active, and the caller works there.
create or replace function private.assert_stock_location(p_location_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_location_id is null
     or not exists (select 1 from public.locations
                     where id = p_location_id and deleted_at is null and is_active) then
    raise exception using errcode = '22023', message = 'That location doesn''t exist or is inactive.';
  end if;
  if not private.has_location_access(p_location_id) then
    raise exception using errcode = '42501', message = 'You don''t have access to that location.';
  end if;
end;
$$;

-- Raises unless the variant can be put on a new stock document.
create or replace function private.assert_stocked_variant(p_variant_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_ok boolean;
  v_deleted boolean;
begin
  select p.type = 'product' and p.track_stock, v.deleted_at is not null or p.deleted_at is not null
    into v_ok, v_deleted
    from public.product_variants v
    join public.products p on p.id = v.product_id
   where v.id = p_variant_id;

  if v_ok is null then
    raise exception using errcode = '22023', message = 'That item doesn''t exist.';
  end if;
  if v_deleted then
    raise exception using errcode = '22023',
      message = format('%s was deleted.', private.variant_label(p_variant_id));
  end if;
  if not v_ok then
    raise exception using errcode = '22023',
      message = format('%s doesn''t track stock.', private.variant_label(p_variant_id));
  end if;
end;
$$;

create or replace function private.require_permission(p_permission text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not private.has_permission(p_permission) then
    raise exception using errcode = '42501', message = format('Missing permission: %s', p_permission);
  end if;
end;
$$;

-- jsonb value -> numeric with a readable error.
create or replace function private.jsonb_quantity(p_item jsonb, p_key text)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_item -> p_key is null or jsonb_typeof(p_item -> p_key) = 'null' then
    return null;
  end if;
  return round((p_item ->> p_key)::numeric, 4);
exception
  when invalid_text_representation then
    raise exception using errcode = '22023', message = format('%s must be a number.', p_key);
end;
$$;

-- -----------------------------------------------------------------------------
-- Stock levels (cache of the ledger + reorder settings)
-- -----------------------------------------------------------------------------

create table public.stock_levels (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants (id),
  location_id uuid not null references public.locations (id),
  on_hand numeric(20, 4) not null default 0,
  -- low-stock alert when on_hand <= reorder_point (null = no alert)
  reorder_point numeric(20, 4) check (reorder_point >= 0),
  -- how much to reorder (used by reorder suggestions)
  reorder_qty numeric(20, 4) check (reorder_qty > 0),
  last_movement_at timestamptz
);

comment on table public.stock_levels is
  'Stock on hand per variant x location: a cache of sum(stock_movements.quantity), kept by trigger. '
  'Rebuild with public.rebuild_stock_levels(). Also holds reorder settings.';

select private.enable_standard_features('public.stock_levels', 'stock');
select private.set_audit_ignored_fields('public.stock_levels', '{on_hand,last_movement_at}');

create unique index stock_levels_unique on public.stock_levels (variant_id, location_id);
create index stock_levels_location_idx on public.stock_levels (location_id);

-- on_hand only changes while a movement is being posted (or levels are rebuilt).
create or replace function private.tg_stock_levels_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' and new.on_hand <> 0) or (tg_op = 'UPDATE' and new.on_hand <> old.on_hand) then
    if coalesce(current_setting('shiftpos.stock_posting', true), '') <> 'on' then
      raise exception using errcode = '42501',
        message = 'Stock on hand changes only through stock movements.';
    end if;
  end if;
  if tg_op = 'UPDATE' and (new.variant_id <> old.variant_id or new.location_id <> old.location_id) then
    raise exception using errcode = '22023', message = 'A stock level can''t move to another item or location.';
  end if;
  if new.deleted_at is not null then
    raise exception using errcode = '42501', message = 'Stock levels are never deleted.';
  end if;
  return new;
end;
$$;

create trigger tg_10_stock_levels_guard
  before insert or update on public.stock_levels
  for each row execute function private.tg_stock_levels_guard();

create policy stock_levels_select on public.stock_levels
  for select to authenticated
  using (private.has_permission('stock.view') and private.has_location_access(location_id));

revoke insert, update, delete, truncate on public.stock_levels from anon, authenticated;

-- -----------------------------------------------------------------------------
-- Stock movements (the ledger, append-only)
-- -----------------------------------------------------------------------------

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid,
  staff_id uuid,
  variant_id uuid not null references public.product_variants (id),
  location_id uuid not null references public.locations (id),
  type text not null check (type in (
    'adjustment', 'transfer_out', 'transfer_in', 'count_correction',
    'sale', 'refund', 'service_consumption', 'purchase_receipt', 'purchase_return'
  )),
  -- why (adjustments): see public.adjust_stock()
  reason text,
  -- + into the location, − out of it
  quantity numeric(20, 4) not null check (quantity <> 0),
  -- on hand at this location right after this movement
  on_hand_after numeric(20, 4) not null,
  -- cost of one unit, in `currency` (the base currency)
  unit_cost numeric(20, 4) check (unit_cost >= 0),
  currency text not null,
  reference_type text check (reference_type in (
    'stock_adjustment', 'stock_transfer', 'stock_count', 'sale', 'refund', 'purchase_receipt', 'purchase_return'
  )),
  reference_id uuid,
  note text check (length(note) <= 500)
);

comment on table public.stock_movements is
  'Stock ledger: stock on hand = sum(quantity). Append-only; written only by server functions.';

create index stock_movements_variant_idx on public.stock_movements (variant_id, location_id, created_at desc);
create index stock_movements_location_idx on public.stock_movements (location_id, created_at desc);
create index stock_movements_reference_idx on public.stock_movements (reference_type, reference_id);
create index stock_movements_created_idx on public.stock_movements (created_at desc);

alter table public.stock_movements enable row level security;
-- Read through public.stock_movement_list (costs hidden without products.view_cost).
revoke all on public.stock_movements from anon, authenticated;

create trigger stock_movements_immutable
  before update or delete on public.stock_movements
  for each row execute function private.tg_immutable();

-- BEFORE INSERT: stamp, snapshot the cost, update the stock level, enforce the
-- negative-stock rule, record on_hand_after.
create or replace function private.tg_stock_movements_post()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_on_hand numeric;
begin
  new.created_at := now();
  new.created_by := auth.uid();
  new.staff_id := private.current_staff_id();
  new.currency := private.base_currency();

  -- services are never stocked (their components are)
  if not exists (
    select 1 from public.product_variants v join public.products p on p.id = v.product_id
     where v.id = new.variant_id and p.type = 'product'
  ) then
    raise exception using errcode = '22023',
      message = coalesce(format('%s isn''t a stocked product.', private.variant_label(new.variant_id)),
                         'That item doesn''t exist.');
  end if;

  if new.unit_cost is null then
    select v.cost into new.unit_cost from public.product_variants v where v.id = new.variant_id;
  end if;

  perform set_config('shiftpos.stock_posting', 'on', true);
  insert into public.stock_levels as sl (variant_id, location_id, on_hand, last_movement_at)
  values (new.variant_id, new.location_id, new.quantity, new.created_at)
  on conflict (variant_id, location_id) do update
     set on_hand = sl.on_hand + excluded.on_hand,
         last_movement_at = excluded.last_movement_at
  returning sl.on_hand into v_on_hand;
  perform set_config('shiftpos.stock_posting', 'off', true);

  if new.quantity < 0 and v_on_hand < 0
     and new.type in ('adjustment', 'transfer_out', 'sale', 'service_consumption', 'purchase_return')
     and not private.allows_negative_stock(new.location_id) then
    raise exception using errcode = '22023',
      message = format('Not enough stock of %s at %s: %s on hand, %s needed.',
                       private.variant_label(new.variant_id),
                       (select name from public.locations where id = new.location_id),
                       trim_scale(v_on_hand - new.quantity),
                       trim_scale(-new.quantity));
  end if;

  new.on_hand_after := v_on_hand;
  return new;
end;
$$;

create trigger tg_10_stock_movements_post
  before insert on public.stock_movements
  for each row execute function private.tg_stock_movements_post();

-- The one way server functions post a movement.
create or replace function private.post_stock_movement(
  p_variant_id uuid,
  p_location_id uuid,
  p_quantity numeric,
  p_type text,
  p_reference_type text,
  p_reference_id uuid,
  p_reason text default null,
  p_note text default null,
  p_unit_cost numeric default null
)
returns public.stock_movements
language sql
set search_path = ''
as $$
  insert into public.stock_movements (
    variant_id, location_id, quantity, type, reference_type, reference_id, reason, note, unit_cost,
    on_hand_after, currency
  ) values (
    p_variant_id, p_location_id, p_quantity, p_type, p_reference_type, p_reference_id, p_reason,
    nullif(trim(p_note), ''), p_unit_cost,
    0, ''  -- set by the trigger
  )
  returning *;
$$;

-- Recomputes stock_levels.on_hand from the ledger. Returns how many levels were wrong.
create or replace function public.rebuild_stock_levels(p_location_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fixed integer;
begin
  if not (private.is_privileged() or private.has_permission('*')) then
    raise exception using errcode = '42501', message = 'Only an admin can rebuild stock levels.';
  end if;

  perform set_config('shiftpos.stock_posting', 'on', true);

  -- levels missing for movements that exist
  insert into public.stock_levels (variant_id, location_id)
  select distinct m.variant_id, m.location_id
    from public.stock_movements m
   where p_location_id is null or m.location_id = p_location_id
  on conflict (variant_id, location_id) do nothing;

  with sums as (
    select sl.id,
           coalesce((select sum(m.quantity) from public.stock_movements m
                      where m.variant_id = sl.variant_id and m.location_id = sl.location_id), 0) as qty
      from public.stock_levels sl
     where p_location_id is null or sl.location_id = p_location_id
  )
  update public.stock_levels sl
     set on_hand = sums.qty
    from sums
   where sums.id = sl.id
     and sl.on_hand <> sums.qty;
  get diagnostics v_fixed = row_count;

  perform set_config('shiftpos.stock_posting', 'off', true);
  return v_fixed;
end;
$$;

revoke all on function public.rebuild_stock_levels(uuid) from public, anon;
grant execute on function public.rebuild_stock_levels(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Reorder settings
-- -----------------------------------------------------------------------------

-- p_items: [{ variant_id, location_id, reorder_point (null = no alert), reorder_qty (null) }]
create or replace function public.set_reorder_levels(p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_point numeric;
  v_qty numeric;
  v_count integer := 0;
begin
  if not (private.has_permission('stock.adjust') or private.has_permission('purchasing.manage')) then
    raise exception using errcode = '42501', message = 'Missing permission: stock.adjust';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Items must be a list.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    perform private.assert_stock_location((v_item ->> 'location_id')::uuid);
    perform private.assert_stocked_variant((v_item ->> 'variant_id')::uuid);
    v_point := private.jsonb_quantity(v_item, 'reorder_point');
    v_qty := private.jsonb_quantity(v_item, 'reorder_qty');
    if v_point < 0 then
      raise exception using errcode = '22023', message = 'The reorder point can''t be negative.';
    end if;
    if v_qty <= 0 then
      raise exception using errcode = '22023', message = 'The reorder quantity must be more than 0.';
    end if;

    insert into public.stock_levels as sl (variant_id, location_id, reorder_point, reorder_qty)
    values ((v_item ->> 'variant_id')::uuid, (v_item ->> 'location_id')::uuid, v_point, v_qty)
    on conflict (variant_id, location_id) do update
       set reorder_point = excluded.reorder_point,
           reorder_qty = excluded.reorder_qty;
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.set_reorder_levels(jsonb) from public, anon;
grant execute on function public.set_reorder_levels(jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- Manual adjustments
-- -----------------------------------------------------------------------------

create table public.stock_adjustments (
  id uuid primary key default gen_random_uuid(),
  number text not null,
  location_id uuid not null references public.locations (id),
  reason text not null check (reason in (
    'opening_stock', 'received', 'returned', 'found',
    'damaged', 'expired', 'lost', 'theft', 'internal_use',
    'correction', 'other'
  )),
  note text check (length(note) <= 500)
);

comment on table public.stock_adjustments is
  'A manual stock adjustment (one reason, several lines). Its lines are the stock_movements that reference it.';

select private.enable_standard_features('public.stock_adjustments', 'stock');

create unique index stock_adjustments_number_unique on public.stock_adjustments (number);
create index stock_adjustments_location_idx on public.stock_adjustments (location_id, created_at desc);

create policy stock_adjustments_select on public.stock_adjustments
  for select to authenticated
  using (private.has_permission('stock.view') and private.has_location_access(location_id));

revoke insert, update, delete, truncate on public.stock_adjustments from anon, authenticated;

-- p_items: [{ variant_id, quantity (+/−) | set_to (new on hand), note? }]
-- Returns { id, number, movements, negative: [labels of items now below zero] }.
create or replace function public.adjust_stock(
  p_location_id uuid,
  p_reason text,
  p_items jsonb,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_number text;
  v_item jsonb;
  v_variant uuid;
  v_qty numeric;
  v_set_to numeric;
  v_on_hand numeric;
  v_seen uuid[] := '{}';
  v_movement public.stock_movements;
  v_count integer := 0;
  v_negative text[] := '{}';
begin
  perform private.require_permission('stock.adjust');
  perform private.assert_stock_location(p_location_id);

  if p_reason is null or p_reason not in (
    'opening_stock', 'received', 'returned', 'found', 'damaged', 'expired', 'lost', 'theft',
    'internal_use', 'correction', 'other'
  ) then
    raise exception using errcode = '22023', message = 'Pick a reason for the adjustment.';
  end if;
  if p_reason = 'other' and nullif(trim(p_note), '') is null then
    raise exception using errcode = '22023', message = 'Add a note saying why stock changed.';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception using errcode = '22023', message = 'Add at least one item.';
  end if;
  if jsonb_array_length(p_items) > 500 then
    raise exception using errcode = '22023', message = 'At most 500 items per adjustment.';
  end if;

  v_number := private.next_document_number('ADJ', p_location_id);
  insert into public.stock_adjustments (number, location_id, reason, note)
  values (v_number, p_location_id, p_reason, nullif(trim(p_note), ''))
  returning id into v_id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_variant := (v_item ->> 'variant_id')::uuid;
    perform private.assert_stocked_variant(v_variant);
    if v_variant = any (v_seen) then
      raise exception using errcode = '22023',
        message = format('%s is in the list twice.', private.variant_label(v_variant));
    end if;
    v_seen := v_seen || v_variant;

    v_qty := private.jsonb_quantity(v_item, 'quantity');
    v_set_to := private.jsonb_quantity(v_item, 'set_to');
    if (v_qty is null) = (v_set_to is null) then
      raise exception using errcode = '22023', message = 'Give each item either a quantity or a new count.';
    end if;

    if v_set_to is not null then
      if v_set_to < 0 then
        raise exception using errcode = '22023', message = 'A new count can''t be negative.';
      end if;
      select on_hand into v_on_hand
        from public.stock_levels
       where variant_id = v_variant and location_id = p_location_id
         for update;
      v_qty := v_set_to - coalesce(v_on_hand, 0);
    end if;

    continue when v_qty = 0;

    v_movement := private.post_stock_movement(
      v_variant, p_location_id, v_qty, 'adjustment', 'stock_adjustment', v_id,
      p_reason, coalesce(nullif(trim(v_item ->> 'note'), ''), p_note));
    v_count := v_count + 1;
    if v_movement.on_hand_after < 0 then
      v_negative := v_negative || private.variant_label(v_variant);
    end if;
  end loop;

  if v_count = 0 then
    raise exception using errcode = '22023', message = 'Nothing to change: the quantities are already right.';
  end if;

  return jsonb_build_object('id', v_id, 'number', v_number, 'movements', v_count, 'negative', to_jsonb(v_negative));
end;
$$;

revoke all on function public.adjust_stock(uuid, text, jsonb, text) from public, anon;
grant execute on function public.adjust_stock(uuid, text, jsonb, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Transfers: draft -> sent -> received (or cancelled), between any two locations
--
-- * The sender needs stock.transfer and access to the "from" location; anyone
--   can be the destination (a store sends to a warehouse it doesn't work at).
-- * Sending takes the stock out of "from" (transfer_out). Receiving puts what
--   actually arrived into "to" (transfer_in) at the sent cost. A shortage stays
--   recorded on the line as a discrepancy (written off in transit); receiving
--   with differences needs a note.
-- * Cancelling a sent transfer (from either end) puts the stock back at "from".
-- -----------------------------------------------------------------------------

create table public.stock_transfers (
  id uuid primary key default gen_random_uuid(),
  number text not null,
  from_location_id uuid not null references public.locations (id),
  to_location_id uuid not null references public.locations (id),
  status text not null default 'draft' check (status in ('draft', 'sent', 'received', 'cancelled')),
  note text check (length(note) <= 500),
  sent_at timestamptz,
  sent_by uuid,
  received_at timestamptz,
  received_by uuid,
  receive_note text check (length(receive_note) <= 500),
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text check (length(cancel_reason) <= 500),
  check (from_location_id <> to_location_id)
);

select private.enable_standard_features('public.stock_transfers', 'stock');

create unique index stock_transfers_number_unique on public.stock_transfers (number);
create index stock_transfers_from_idx on public.stock_transfers (from_location_id, created_at desc);
create index stock_transfers_to_idx on public.stock_transfers (to_location_id, created_at desc);

create table public.stock_transfer_items (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references public.stock_transfers (id),
  variant_id uuid not null references public.product_variants (id),
  -- planned while draft, then what was sent
  quantity numeric(20, 4) not null check (quantity > 0),
  -- null until received
  quantity_received numeric(20, 4) check (quantity_received >= 0)
);

select private.enable_standard_features('public.stock_transfer_items', 'stock');

create unique index stock_transfer_items_unique on public.stock_transfer_items (transfer_id, variant_id)
  where deleted_at is null;

create policy stock_transfers_select on public.stock_transfers
  for select to authenticated
  using (private.has_permission('stock.view')
         and (private.has_location_access(from_location_id) or private.has_location_access(to_location_id)));

create policy stock_transfer_items_select on public.stock_transfer_items
  for select to authenticated
  using (exists (select 1 from public.stock_transfers t where t.id = transfer_id));

revoke insert, update, delete, truncate on public.stock_transfers, public.stock_transfer_items from anon, authenticated;

-- Every active location, for picking where to send stock (people only see the
-- locations they work at otherwise).
create or replace function public.transfer_destinations()
returns table (id uuid, name text, code text, type text)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.name, l.code, l.type
    from public.locations l
   where l.deleted_at is null
     and l.is_active
     and private.has_permission('stock.transfer')
   order by l.name;
$$;

revoke all on function public.transfer_destinations() from public, anon;
grant execute on function public.transfer_destinations() to authenticated;

-- Creates or updates a draft. p_transfer:
-- { id?, from_location_id, to_location_id, note?, items: [{ variant_id, quantity }] }
-- Lines missing from items are removed. Returns { id, number }.
create or replace function public.save_stock_transfer(p_transfer jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p_transfer ->> 'id', '')::uuid;
  v_existing public.stock_transfers;
  v_from uuid := (p_transfer ->> 'from_location_id')::uuid;
  v_to uuid := (p_transfer ->> 'to_location_id')::uuid;
  v_number text;
  v_item jsonb;
  v_variant uuid;
  v_qty numeric;
  v_seen uuid[] := '{}';
begin
  perform private.require_permission('stock.transfer');

  if v_id is not null then
    select * into v_existing from public.stock_transfers where id = v_id for update;
    if v_existing.id is null then
      raise exception using errcode = 'P0002', message = 'That transfer doesn''t exist.';
    end if;
    if not private.has_location_access(v_existing.from_location_id) then
      raise exception using errcode = '42501', message = 'You don''t have access to that location.';
    end if;
    if v_existing.status <> 'draft' then
      raise exception using errcode = '22023', message = 'Only a draft transfer can be changed.';
    end if;
  end if;

  perform private.assert_stock_location(v_from);
  if v_to is null or not exists (select 1 from public.locations
                                  where id = v_to and deleted_at is null and is_active) then
    raise exception using errcode = '22023', message = 'Pick where the stock goes.';
  end if;
  if v_from = v_to then
    raise exception using errcode = '22023', message = 'A transfer goes to another location.';
  end if;

  if jsonb_typeof(p_transfer -> 'items') is distinct from 'array'
     or jsonb_array_length(p_transfer -> 'items') = 0 then
    raise exception using errcode = '22023', message = 'Add at least one item.';
  end if;
  if jsonb_array_length(p_transfer -> 'items') > 500 then
    raise exception using errcode = '22023', message = 'At most 500 items per transfer.';
  end if;

  if v_id is null then
    v_number := private.next_document_number('TR', v_from);
    insert into public.stock_transfers (number, from_location_id, to_location_id, note)
    values (v_number, v_from, v_to, nullif(trim(p_transfer ->> 'note'), ''))
    returning id into v_id;
  else
    v_number := v_existing.number;
    update public.stock_transfers
       set from_location_id = v_from,
           to_location_id = v_to,
           note = nullif(trim(p_transfer ->> 'note'), '')
     where id = v_id;
  end if;

  for v_item in select value from jsonb_array_elements(p_transfer -> 'items') loop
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
        message = format('Enter how many %s to send.', private.variant_label(v_variant));
    end if;

    update public.stock_transfer_items
       set quantity = v_qty
     where transfer_id = v_id and variant_id = v_variant and deleted_at is null
       and quantity <> v_qty;
    if not exists (select 1 from public.stock_transfer_items
                    where transfer_id = v_id and variant_id = v_variant and deleted_at is null) then
      insert into public.stock_transfer_items (transfer_id, variant_id, quantity)
      values (v_id, v_variant, v_qty);
    end if;
  end loop;

  -- lines taken off the draft (soft delete needs no extra permission here: the
  -- caller may edit this draft, checked above)
  perform private.begin_system_action();
  update public.stock_transfer_items
     set deleted_at = now()
   where transfer_id = v_id and deleted_at is null and not (variant_id = any (v_seen));
  perform private.end_system_action();

  return jsonb_build_object('id', v_id, 'number', v_number);
end;
$$;

revoke all on function public.save_stock_transfer(jsonb) from public, anon;
grant execute on function public.save_stock_transfer(jsonb) to authenticated;

-- Takes the stock out of the "from" location. Returns { id, number, negative: [labels] }.
create or replace function public.send_stock_transfer(p_transfer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transfer public.stock_transfers;
  v_item public.stock_transfer_items;
  v_movement public.stock_movements;
  v_negative text[] := '{}';
begin
  perform private.require_permission('stock.transfer');

  select * into v_transfer from public.stock_transfers where id = p_transfer_id for update;
  if v_transfer.id is null then
    raise exception using errcode = 'P0002', message = 'That transfer doesn''t exist.';
  end if;
  perform private.assert_stock_location(v_transfer.from_location_id);
  if v_transfer.status <> 'draft' then
    raise exception using errcode = '22023', message = 'This transfer was already sent or cancelled.';
  end if;
  if not exists (select 1 from public.locations
                  where id = v_transfer.to_location_id and deleted_at is null and is_active) then
    raise exception using errcode = '22023', message = 'The destination is inactive. Pick another one.';
  end if;
  if not exists (select 1 from public.stock_transfer_items
                  where transfer_id = p_transfer_id and deleted_at is null) then
    raise exception using errcode = '22023', message = 'Add at least one item.';
  end if;

  for v_item in
    select * from public.stock_transfer_items
     where transfer_id = p_transfer_id and deleted_at is null
     order by created_at, id
  loop
    perform private.assert_stocked_variant(v_item.variant_id);
    v_movement := private.post_stock_movement(
      v_item.variant_id, v_transfer.from_location_id, -v_item.quantity, 'transfer_out',
      'stock_transfer', p_transfer_id);
    if v_movement.on_hand_after < 0 then
      v_negative := v_negative || private.variant_label(v_item.variant_id);
    end if;
  end loop;

  update public.stock_transfers
     set status = 'sent', sent_at = now(), sent_by = auth.uid()
   where id = p_transfer_id;

  return jsonb_build_object('id', v_transfer.id, 'number', v_transfer.number, 'negative', to_jsonb(v_negative));
end;
$$;

revoke all on function public.send_stock_transfer(uuid) from public, anon;
grant execute on function public.send_stock_transfer(uuid) to authenticated;

-- Puts what arrived into the "to" location.
-- p_items: [{ item_id, quantity_received }]; lines not listed arrived as sent
-- (null p_items = everything arrived). Returns { id, number, discrepancies }.
create or replace function public.receive_stock_transfer(
  p_transfer_id uuid,
  p_items jsonb default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transfer public.stock_transfers;
  v_item public.stock_transfer_items;
  v_given jsonb;
  v_received numeric;
  v_cost numeric;
  v_discrepancies integer := 0;
begin
  perform private.require_permission('stock.transfer');

  select * into v_transfer from public.stock_transfers where id = p_transfer_id for update;
  if v_transfer.id is null then
    raise exception using errcode = 'P0002', message = 'That transfer doesn''t exist.';
  end if;
  if not private.has_location_access(v_transfer.to_location_id) then
    raise exception using errcode = '42501', message = 'Only the receiving location can receive this transfer.';
  end if;
  if v_transfer.status <> 'sent' then
    raise exception using errcode = '22023',
      message = case v_transfer.status
        when 'draft' then 'This transfer hasn''t been sent yet.'
        when 'received' then 'This transfer was already received.'
        else 'This transfer was cancelled.' end;
  end if;
  if p_items is not null and jsonb_typeof(p_items) <> 'array' then
    raise exception using errcode = '22023', message = 'Items must be a list.';
  end if;
  if p_items is not null and exists (
    select 1 from jsonb_array_elements(p_items) e
     where not exists (select 1 from public.stock_transfer_items i
                        where i.id = (e.value ->> 'item_id')::uuid
                          and i.transfer_id = p_transfer_id and i.deleted_at is null)
  ) then
    raise exception using errcode = '22023', message = 'An item isn''t on this transfer.';
  end if;

  for v_item in
    select * from public.stock_transfer_items
     where transfer_id = p_transfer_id and deleted_at is null
     order by created_at, id
  loop
    select e.value into v_given
      from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e
     where (e.value ->> 'item_id')::uuid = v_item.id
     limit 1;

    v_received := coalesce(private.jsonb_quantity(v_given, 'quantity_received'), v_item.quantity);
    if v_received < 0 then
      raise exception using errcode = '22023', message = 'A received quantity can''t be negative.';
    end if;
    if v_received <> v_item.quantity then
      v_discrepancies := v_discrepancies + 1;
    end if;

    update public.stock_transfer_items set quantity_received = v_received where id = v_item.id;

    if v_received > 0 then
      -- arrives at the cost it left with
      select m.unit_cost into v_cost
        from public.stock_movements m
       where m.reference_type = 'stock_transfer' and m.reference_id = p_transfer_id
         and m.variant_id = v_item.variant_id and m.type = 'transfer_out'
       order by m.created_at desc
       limit 1;
      perform private.post_stock_movement(
        v_item.variant_id, v_transfer.to_location_id, v_received, 'transfer_in',
        'stock_transfer', p_transfer_id, null, null, v_cost);
    end if;
  end loop;

  if v_discrepancies > 0 and nullif(trim(p_note), '') is null then
    raise exception using errcode = '22023',
      message = 'Some quantities differ from what was sent. Add a note saying why.';
  end if;

  update public.stock_transfers
     set status = 'received', received_at = now(), received_by = auth.uid(),
         receive_note = nullif(trim(p_note), '')
   where id = p_transfer_id;

  return jsonb_build_object('id', v_transfer.id, 'number', v_transfer.number, 'discrepancies', v_discrepancies);
end;
$$;

revoke all on function public.receive_stock_transfer(uuid, jsonb, text) from public, anon;
grant execute on function public.receive_stock_transfer(uuid, jsonb, text) to authenticated;

-- Draft: just cancelled (from the sending end). Sent: the stock goes back to "from"
-- (either end may cancel). Received transfers can't be cancelled.
create or replace function public.cancel_stock_transfer(p_transfer_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transfer public.stock_transfers;
  v_item public.stock_transfer_items;
  v_cost numeric;
begin
  perform private.require_permission('stock.transfer');

  select * into v_transfer from public.stock_transfers where id = p_transfer_id for update;
  if v_transfer.id is null then
    raise exception using errcode = 'P0002', message = 'That transfer doesn''t exist.';
  end if;

  if v_transfer.status = 'draft' then
    if not private.has_location_access(v_transfer.from_location_id) then
      raise exception using errcode = '42501', message = 'You don''t have access to that location.';
    end if;
  elsif v_transfer.status = 'sent' then
    if not (private.has_location_access(v_transfer.from_location_id)
            or private.has_location_access(v_transfer.to_location_id)) then
      raise exception using errcode = '42501', message = 'You don''t have access to that location.';
    end if;
    if nullif(trim(p_reason), '') is null then
      raise exception using errcode = '22023', message = 'Say why the transfer is cancelled.';
    end if;
    for v_item in
      select * from public.stock_transfer_items
       where transfer_id = p_transfer_id and deleted_at is null
       order by created_at, id
    loop
      select m.unit_cost into v_cost
        from public.stock_movements m
       where m.reference_type = 'stock_transfer' and m.reference_id = p_transfer_id
         and m.variant_id = v_item.variant_id and m.type = 'transfer_out'
       order by m.created_at desc
       limit 1;
      perform private.post_stock_movement(
        v_item.variant_id, v_transfer.from_location_id, v_item.quantity, 'transfer_in',
        'stock_transfer', p_transfer_id, null, 'Transfer cancelled', v_cost);
    end loop;
  else
    raise exception using errcode = '22023',
      message = case v_transfer.status
        when 'received' then 'A received transfer can''t be cancelled. Send the stock back with a new transfer.'
        else 'This transfer is already cancelled.' end;
  end if;

  update public.stock_transfers
     set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(),
         cancel_reason = nullif(trim(p_reason), '')
   where id = p_transfer_id;
end;
$$;

revoke all on function public.cancel_stock_transfer(uuid, text) from public, anon;
grant execute on function public.cancel_stock_transfer(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Stock counts (stocktake)
--
-- * full: every stocked variant is on the count; anything left uncounted when
--   posting counts as 0. partial: only the listed / counted items; uncounted
--   lines are skipped.
-- * blind: expected quantities are hidden while counting (from people without
--   stock.adjust).
-- * Posting compares each counted quantity with on hand at that moment and
--   posts a count_correction movement for the difference.
-- -----------------------------------------------------------------------------

create table public.stock_counts (
  id uuid primary key default gen_random_uuid(),
  number text not null,
  location_id uuid not null references public.locations (id),
  scope text not null check (scope in ('full', 'partial')),
  blind boolean not null default false,
  -- partial counts started from a category (with its subcategories)
  category_id uuid references public.categories (id),
  status text not null default 'open' check (status in ('open', 'posted', 'cancelled')),
  note text check (length(note) <= 500),
  posted_at timestamptz,
  posted_by uuid,
  cancelled_at timestamptz,
  cancelled_by uuid
);

select private.enable_standard_features('public.stock_counts', 'stock');

create unique index stock_counts_number_unique on public.stock_counts (number);
create index stock_counts_location_idx on public.stock_counts (location_id, created_at desc);

create table public.stock_count_items (
  id uuid primary key default gen_random_uuid(),
  count_id uuid not null references public.stock_counts (id),
  variant_id uuid not null references public.product_variants (id),
  -- null = not counted yet
  counted_qty numeric(20, 4) check (counted_qty >= 0),
  counted_at timestamptz,
  -- on hand when the count was posted
  expected_qty numeric(20, 4)
);

select private.enable_standard_features('public.stock_count_items', 'stock');

create unique index stock_count_items_unique on public.stock_count_items (count_id, variant_id)
  where deleted_at is null;

create policy stock_counts_select on public.stock_counts
  for select to authenticated
  using ((private.has_permission('stock.view') or private.has_permission('stock.count'))
         and private.has_location_access(location_id));

create policy stock_count_items_select on public.stock_count_items
  for select to authenticated
  using (exists (select 1 from public.stock_counts c where c.id = count_id));

revoke insert, update, delete, truncate on public.stock_counts, public.stock_count_items from anon, authenticated;

create or replace function public.start_stock_count(
  p_location_id uuid,
  p_scope text,
  p_blind boolean default false,
  p_note text default null,
  p_category_id uuid default null,
  p_variant_ids uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_number text;
  v_items integer;
begin
  perform private.require_permission('stock.count');
  perform private.assert_stock_location(p_location_id);

  if p_scope is null or p_scope not in ('full', 'partial') then
    raise exception using errcode = '22023', message = 'A count is full or partial.';
  end if;
  if p_category_id is not null
     and not exists (select 1 from public.categories where id = p_category_id and deleted_at is null) then
    raise exception using errcode = '22023', message = 'That category doesn''t exist.';
  end if;

  v_number := private.next_document_number('CNT', p_location_id);
  insert into public.stock_counts (number, location_id, scope, blind, category_id, note)
  values (v_number, p_location_id, p_scope, coalesce(p_blind, false),
          case when p_scope = 'partial' then p_category_id end, nullif(trim(p_note), ''))
  returning id into v_id;

  insert into public.stock_count_items (count_id, variant_id)
  select v_id, v.id
    from public.product_variants v
    join public.products p on p.id = v.product_id
   where v.deleted_at is null
     and p.deleted_at is null
     and p.type = 'product'
     and p.track_stock
     and (
       p_scope = 'full'
       or (p_category_id is not null and p.category_id in (
             with recursive tree as (
               select id from public.categories where id = p_category_id
               union
               select c.id from public.categories c join tree on c.parent_id = tree.id
                where c.deleted_at is null
             )
             select id from tree))
       or v.id = any (coalesce(p_variant_ids, '{}'))
     );
  get diagnostics v_items = row_count;

  return jsonb_build_object('id', v_id, 'number', v_number, 'items', v_items);
end;
$$;

revoke all on function public.start_stock_count(uuid, text, boolean, text, uuid, uuid[]) from public, anon;
grant execute on function public.start_stock_count(uuid, text, boolean, text, uuid, uuid[]) to authenticated;

-- Records counted quantities. p_items: [{ variant_id, counted_qty (null = clear) }].
-- Items not on the count yet are added. Returns how many lines changed.
create or replace function public.save_stock_count(p_count_id uuid, p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count public.stock_counts;
  v_item jsonb;
  v_variant uuid;
  v_qty numeric;
  v_changed integer := 0;
  v_rows integer;
begin
  perform private.require_permission('stock.count');

  select * into v_count from public.stock_counts where id = p_count_id for update;
  if v_count.id is null then
    raise exception using errcode = 'P0002', message = 'That count doesn''t exist.';
  end if;
  perform private.assert_stock_location(v_count.location_id);
  if v_count.status <> 'open' then
    raise exception using errcode = '22023', message = 'This count is closed.';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Items must be a list.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_variant := (v_item ->> 'variant_id')::uuid;
    v_qty := private.jsonb_quantity(v_item, 'counted_qty');
    if v_qty < 0 then
      raise exception using errcode = '22023', message = 'A counted quantity can''t be negative.';
    end if;

    update public.stock_count_items
       set counted_qty = v_qty,
           counted_at = case when v_qty is null then null else now() end
     where count_id = p_count_id and variant_id = v_variant and deleted_at is null
       and counted_qty is distinct from v_qty;
    get diagnostics v_rows = row_count;
    v_changed := v_changed + v_rows;

    if v_rows = 0 and v_qty is not null and not exists (
      select 1 from public.stock_count_items
       where count_id = p_count_id and variant_id = v_variant and deleted_at is null
    ) then
      perform private.assert_stocked_variant(v_variant);
      insert into public.stock_count_items (count_id, variant_id, counted_qty, counted_at)
      values (p_count_id, v_variant, v_qty, now());
      v_changed := v_changed + 1;
    end if;
  end loop;

  return v_changed;
end;
$$;

revoke all on function public.save_stock_count(uuid, jsonb) from public, anon;
grant execute on function public.save_stock_count(uuid, jsonb) to authenticated;

-- Posts the corrections. Returns { id, number, corrections, units_added, units_removed, uncounted }.
create or replace function public.post_stock_count(p_count_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count public.stock_counts;
  v_item public.stock_count_items;
  v_expected numeric;
  v_counted numeric;
  v_diff numeric;
  v_corrections integer := 0;
  v_added numeric := 0;
  v_removed numeric := 0;
  v_uncounted integer := 0;
begin
  perform private.require_permission('stock.count');

  select * into v_count from public.stock_counts where id = p_count_id for update;
  if v_count.id is null then
    raise exception using errcode = 'P0002', message = 'That count doesn''t exist.';
  end if;
  perform private.assert_stock_location(v_count.location_id);
  if v_count.status <> 'open' then
    raise exception using errcode = '22023', message = 'This count is already closed.';
  end if;
  if not exists (select 1 from public.stock_count_items
                  where count_id = p_count_id and deleted_at is null and counted_qty is not null) then
    raise exception using errcode = '22023', message = 'Nothing has been counted yet.';
  end if;

  for v_item in
    select * from public.stock_count_items
     where count_id = p_count_id and deleted_at is null
     order by created_at, id
  loop
    if v_item.counted_qty is null then
      v_uncounted := v_uncounted + 1;
      -- partial: skip; full: what wasn't found counts as none
      continue when v_count.scope = 'partial';
    end if;

    select on_hand into v_expected
      from public.stock_levels
     where variant_id = v_item.variant_id and location_id = v_count.location_id
       for update;
    v_expected := coalesce(v_expected, 0);
    v_counted := coalesce(v_item.counted_qty, 0);
    v_diff := v_counted - v_expected;

    update public.stock_count_items set expected_qty = v_expected where id = v_item.id;

    if v_diff <> 0 then
      perform private.post_stock_movement(
        v_item.variant_id, v_count.location_id, v_diff, 'count_correction', 'stock_count', p_count_id,
        null, case when v_item.counted_qty is null then 'Not found during the count' end);
      v_corrections := v_corrections + 1;
      if v_diff > 0 then v_added := v_added + v_diff; else v_removed := v_removed - v_diff; end if;
    end if;
  end loop;

  update public.stock_counts
     set status = 'posted', posted_at = now(), posted_by = auth.uid()
   where id = p_count_id;

  return jsonb_build_object(
    'id', v_count.id, 'number', v_count.number, 'corrections', v_corrections,
    'units_added', v_added, 'units_removed', v_removed, 'uncounted', v_uncounted);
end;
$$;

revoke all on function public.post_stock_count(uuid) from public, anon;
grant execute on function public.post_stock_count(uuid) to authenticated;

create or replace function public.cancel_stock_count(p_count_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count public.stock_counts;
begin
  perform private.require_permission('stock.count');

  select * into v_count from public.stock_counts where id = p_count_id for update;
  if v_count.id is null then
    raise exception using errcode = 'P0002', message = 'That count doesn''t exist.';
  end if;
  perform private.assert_stock_location(v_count.location_id);
  if v_count.status <> 'open' then
    raise exception using errcode = '22023', message = 'This count is already closed.';
  end if;

  update public.stock_counts
     set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid()
   where id = p_count_id;
end;
$$;

revoke all on function public.cancel_stock_count(uuid) from public, anon;
grant execute on function public.cancel_stock_count(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Read models (run as their owner; filter rows themselves; costs masked)
-- -----------------------------------------------------------------------------

-- One row per stocked variant x location the caller works at (also when nothing
-- was ever moved there: on hand 0).
create view public.stock_level_list as
select v.id::text || ':' || l.id::text as id,
       v.id as variant_id,
       p.id as product_id,
       p.name as product_name,
       v.title as variant_title,
       case when v.title = '' then p.name else p.name || ' · ' || v.title end as label,
       v.sku,
       p.category_id,
       c.name as category_name,
       p.brand_id,
       b.name as brand_name,
       (v.is_active and p.is_active) as is_active,
       l.id as location_id,
       l.name as location_name,
       l.code as location_code,
       coalesce(sl.on_hand, 0) as on_hand,
       sl.reorder_point,
       sl.reorder_qty,
       sl.last_movement_at,
       (sl.reorder_point is not null and coalesce(sl.on_hand, 0) <= sl.reorder_point) as below_reorder_point,
       case
         when coalesce(sl.on_hand, 0) < 0 then 'negative'
         when coalesce(sl.on_hand, 0) = 0 then 'out'
         when sl.reorder_point is not null and sl.on_hand <= sl.reorder_point then 'low'
         else 'ok'
       end as stock_status,
       case when private.has_permission('products.view_cost') then v.cost end as unit_cost,
       case when private.has_permission('products.view_cost')
            then round(v.cost * coalesce(sl.on_hand, 0), 4) end as stock_value,
       concat_ws(' ', p.name, nullif(v.title, ''), v.sku,
                 (select string_agg(vb.barcode, ' ') from public.variant_barcodes vb
                   where vb.variant_id = v.id and vb.deleted_at is null)) as search
  from public.product_variants v
  join public.products p on p.id = v.product_id
  cross join public.locations l
  left join public.stock_levels sl on sl.variant_id = v.id and sl.location_id = l.id
  left join public.categories c on c.id = p.category_id
  left join public.brands b on b.id = p.brand_id
 where v.deleted_at is null
   and p.deleted_at is null
   and p.type = 'product'
   and p.track_stock
   and l.deleted_at is null
   and private.has_permission('stock.view')
   and private.has_location_access(l.id);

create view public.stock_movement_list as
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
       coalesce(a.number, t.number, k.number) as reference_number,
       m.note,
       m.staff_id,
       st.display_name as staff_name,
       concat_ws(' ', p.name, nullif(v.title, ''), v.sku, coalesce(a.number, t.number, k.number), m.note) as search
  from public.stock_movements m
  join public.product_variants v on v.id = m.variant_id
  join public.products p on p.id = v.product_id
  join public.locations l on l.id = m.location_id
  left join public.stock_adjustments a on m.reference_type = 'stock_adjustment' and a.id = m.reference_id
  left join public.stock_transfers t on m.reference_type = 'stock_transfer' and t.id = m.reference_id
  left join public.stock_counts k on m.reference_type = 'stock_count' and k.id = m.reference_id
  left join public.staff st on st.id = m.staff_id
 where private.has_permission('stock.view')
   and private.has_location_access(m.location_id);

create view public.stock_adjustment_list as
select a.id,
       a.number,
       a.created_at,
       a.location_id,
       l.name as location_name,
       a.reason,
       a.note,
       a.created_by,
       st.display_name as staff_name,
       coalesce(m.line_count, 0) as line_count,
       coalesce(m.units_in, 0) as units_in,
       coalesce(m.units_out, 0) as units_out,
       case when private.has_permission('products.view_cost') then m.value_change end as value_change,
       concat_ws(' ', a.number, a.note, m.labels) as search
  from public.stock_adjustments a
  join public.locations l on l.id = a.location_id
  left join public.staff st on st.user_id = a.created_by
  left join lateral (
    select count(*)::int as line_count,
           sum(greatest(sm.quantity, 0)) as units_in,
           sum(greatest(-sm.quantity, 0)) as units_out,
           round(sum(sm.quantity * coalesce(sm.unit_cost, 0)), 4) as value_change,
           string_agg(private.variant_label(sm.variant_id), ' ') as labels
      from public.stock_movements sm
     where sm.reference_type = 'stock_adjustment' and sm.reference_id = a.id
  ) m on true
 where a.deleted_at is null
   and private.has_permission('stock.view')
   and private.has_location_access(a.location_id);

create view public.stock_transfer_list as
select t.id,
       t.number,
       t.status,
       t.from_location_id,
       lf.name as from_location_name,
       t.to_location_id,
       lt.name as to_location_name,
       t.note,
       t.created_at,
       t.created_by,
       sc.display_name as created_by_name,
       t.sent_at,
       ss.display_name as sent_by_name,
       t.received_at,
       sr.display_name as received_by_name,
       t.receive_note,
       t.cancelled_at,
       t.cancel_reason,
       coalesce(i.item_count, 0) as item_count,
       coalesce(i.quantity, 0) as quantity,
       i.quantity_received,
       coalesce(i.discrepancies, 0) as discrepancies,
       private.has_location_access(t.from_location_id) as at_from,
       private.has_location_access(t.to_location_id) as at_to,
       concat_ws(' ', t.number, t.note, lf.name, lt.name) as search
  from public.stock_transfers t
  join public.locations lf on lf.id = t.from_location_id
  join public.locations lt on lt.id = t.to_location_id
  left join public.staff sc on sc.user_id = t.created_by
  left join public.staff ss on ss.user_id = t.sent_by
  left join public.staff sr on sr.user_id = t.received_by
  left join lateral (
    select count(*)::int as item_count,
           sum(ti.quantity) as quantity,
           sum(ti.quantity_received) as quantity_received,
           count(*) filter (where ti.quantity_received is not null
                              and ti.quantity_received <> ti.quantity)::int as discrepancies
      from public.stock_transfer_items ti
     where ti.transfer_id = t.id and ti.deleted_at is null
  ) i on true
 where t.deleted_at is null
   and private.has_permission('stock.view')
   and (private.has_location_access(t.from_location_id) or private.has_location_access(t.to_location_id));

create view public.stock_transfer_item_list as
select ti.id,
       ti.transfer_id,
       ti.variant_id,
       v.product_id,
       case when v.title = '' then p.name else p.name || ' · ' || v.title end as label,
       v.sku,
       ti.quantity,
       ti.quantity_received,
       (ti.quantity_received - ti.quantity) as discrepancy,
       -- on hand at the sending location (only for people who work there)
       case when private.has_location_access(t.from_location_id) then coalesce(sl.on_hand, 0) end as from_on_hand,
       ti.created_at
  from public.stock_transfer_items ti
  join public.stock_transfers t on t.id = ti.transfer_id
  join public.product_variants v on v.id = ti.variant_id
  join public.products p on p.id = v.product_id
  left join public.stock_levels sl on sl.variant_id = ti.variant_id and sl.location_id = t.from_location_id
 where ti.deleted_at is null
   and t.deleted_at is null
   and private.has_permission('stock.view')
   and (private.has_location_access(t.from_location_id) or private.has_location_access(t.to_location_id));

create view public.stock_count_list as
select k.id,
       k.number,
       k.location_id,
       l.name as location_name,
       k.scope,
       k.blind,
       k.category_id,
       c.name as category_name,
       k.status,
       k.note,
       k.created_at,
       k.created_by,
       sc.display_name as created_by_name,
       k.posted_at,
       sp.display_name as posted_by_name,
       k.cancelled_at,
       coalesce(i.item_count, 0) as item_count,
       coalesce(i.counted_count, 0) as counted_count,
       m.corrections,
       m.units_added,
       m.units_removed,
       concat_ws(' ', k.number, k.note, l.name) as search
  from public.stock_counts k
  join public.locations l on l.id = k.location_id
  left join public.categories c on c.id = k.category_id
  left join public.staff sc on sc.user_id = k.created_by
  left join public.staff sp on sp.user_id = k.posted_by
  left join lateral (
    select count(*)::int as item_count,
           count(ci.counted_qty)::int as counted_count
      from public.stock_count_items ci
     where ci.count_id = k.id and ci.deleted_at is null
  ) i on true
  left join lateral (
    select count(*)::int as corrections,
           sum(greatest(sm.quantity, 0)) as units_added,
           sum(greatest(-sm.quantity, 0)) as units_removed
      from public.stock_movements sm
     where sm.reference_type = 'stock_count' and sm.reference_id = k.id
  ) m on k.status = 'posted'
 where k.deleted_at is null
   and (private.has_permission('stock.view') or private.has_permission('stock.count'))
   and private.has_location_access(k.location_id);

-- Lines of a count. While a blind count is open, expected/variance are hidden
-- from people without stock.adjust. While open, "expected" is on hand right now;
-- once posted, it's what was on hand when posting.
create view public.stock_count_item_list as
select ci.id,
       ci.count_id,
       ci.variant_id,
       v.product_id,
       case when v.title = '' then p.name else p.name || ' · ' || v.title end as label,
       v.sku,
       p.category_id,
       ci.counted_qty,
       ci.counted_at,
       x.expected,
       case when ci.counted_qty is not null or k.scope = 'full'
            then coalesce(ci.counted_qty, 0) - x.expected end as variance,
       concat_ws(' ', p.name, nullif(v.title, ''), v.sku,
                 (select string_agg(vb.barcode, ' ') from public.variant_barcodes vb
                   where vb.variant_id = v.id and vb.deleted_at is null)) as search
  from public.stock_count_items ci
  join public.stock_counts k on k.id = ci.count_id
  join public.product_variants v on v.id = ci.variant_id
  join public.products p on p.id = v.product_id
  left join public.stock_levels sl on sl.variant_id = ci.variant_id and sl.location_id = k.location_id
  cross join lateral (
    select case
             when k.status = 'open' and k.blind and not private.has_permission('stock.adjust') then null
             when k.status = 'open' then coalesce(sl.on_hand, 0)
             else ci.expected_qty
           end as expected
  ) x
 where ci.deleted_at is null
   and k.deleted_at is null
   and (private.has_permission('stock.view') or private.has_permission('stock.count'))
   and private.has_location_access(k.location_id);

revoke all on
  public.stock_level_list, public.stock_movement_list, public.stock_adjustment_list,
  public.stock_transfer_list, public.stock_transfer_item_list,
  public.stock_count_list, public.stock_count_item_list
from anon, authenticated;
grant select on
  public.stock_level_list, public.stock_movement_list, public.stock_adjustment_list,
  public.stock_transfer_list, public.stock_transfer_item_list,
  public.stock_count_list, public.stock_count_item_list
to authenticated;

-- Variants for pickers (adjustments, transfers, counts): an exact barcode or SKU
-- match first, then by name. on_hand is at p_location_id (null without access).
create or replace function public.search_stock_variants(p_q text, p_location_id uuid default null, p_limit integer default 20)
returns table (
  variant_id uuid, product_id uuid, label text, sku text, exact boolean, on_hand numeric, is_active boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with q as (select nullif(trim(p_q), '') as term)
  select v.id,
         p.id,
         case when v.title = '' then p.name else p.name || ' · ' || v.title end,
         v.sku,
         (lower(v.sku) = lower(q.term)
          or exists (select 1 from public.variant_barcodes vb
                      where vb.variant_id = v.id and vb.deleted_at is null and vb.barcode = q.term)),
         case when p_location_id is not null and private.has_location_access(p_location_id) then
           coalesce((select sl.on_hand from public.stock_levels sl
                      where sl.variant_id = v.id and sl.location_id = p_location_id), 0)
         end,
         (v.is_active and p.is_active)
    from public.product_variants v
    join public.products p on p.id = v.product_id
    cross join q
    left join private.product_search s on s.product_id = p.id
   where v.deleted_at is null
     and p.deleted_at is null
     and p.type = 'product'
     and p.track_stock
     and (private.has_permission('stock.view') or private.has_permission('stock.count'))
     and (q.term is null or s.search ilike '%' || replace(replace(replace(q.term, '\', '\\'), '%', '\%'), '_', '\_') || '%')
   order by 5 desc, 3
   limit least(greatest(coalesce(p_limit, 20), 1), 100);
$$;

revoke all on function public.search_stock_variants(text, uuid, integer) from public, anon;
grant execute on function public.search_stock_variants(text, uuid, integer) to authenticated;
