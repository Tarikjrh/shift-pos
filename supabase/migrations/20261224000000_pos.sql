-- =============================================================================
-- Shift POS: phase 5 — the till (see PLAN.md §8, §9, §10)
--
-- Register sessions (per till): open with a float per currency, cash in/out,
-- close with a count per currency -> expected vs counted, Z-report.
--
-- Sales: the till generates the sale id, so complete_sale() is idempotent (a
-- retry returns the sale already made). Held (parked) sales keep the cart as
-- JSON and touch neither stock nor money; completing one turns it into
-- immutable lines, payments and change. The server prices the cart again
-- (location prices, line and cart discounts, tax), refuses a total that
-- differs from the till's, checks discount limits / price overrides (or a
-- manager approval), snapshots the exchange rates, posts stock (services
-- consume their components), updates the client's stats and numbers the sale
-- per location (HAMR-000123).
--
-- Money: prices are in the base currency. Payments and change are in any
-- active currency at the current rate; the gap left by cash rounding
-- (LBP 5,000 steps) is recorded as the sale's `rounding`, never hidden.
--
-- Every POS function takes the device's till token (private.till_register):
-- sales and cash always belong to a registered till and its open session.
-- Commission per line arrives with commission rules (phase 8); lines already
-- record their seller (staff_id).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------

-- The till behind a device token, checked against the caller's locations.
create or replace function private.till_register(p_token text)
returns public.registers
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_register public.registers := private.register_from_token(p_token);
begin
  if v_register.id is null then
    raise exception using errcode = '42501', message = 'This device isn''t a registered till.';
  end if;
  if not private.has_location_access(v_register.location_id) then
    raise exception using errcode = '42501', message = 'You don''t work at this till''s store.';
  end if;
  return v_register;
end;
$$;

-- Decimals of the base currency (2 for USD).
create or replace function private.base_decimals()
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce((select decimals from public.currencies where is_base and deleted_at is null limit 1), 2)::integer;
$$;

-- The caller has the permission (returns null), or p_approvals holds a manager approval for it
-- ({ "<permission>": approval id }), which is consumed (returns the approver's staff id).
create or replace function private.permission_or_approval(p_permission text, p_approvals jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_approval text := p_approvals ->> p_permission;
begin
  if private.has_permission(p_permission) then
    return null;
  end if;
  if v_approval is null then
    raise exception using errcode = '42501', message = format('Missing permission: %s', p_permission);
  end if;
  return private.consume_approval(v_approval::uuid, p_permission);
end;
$$;

-- The most a person may discount without approval (their role's limit), in percent.
create or replace function private.my_max_discount_percent()
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.has_permission('*') then 100 else
    coalesce((select r.max_discount_percent from public.staff s join public.roles r on r.id = s.role_id
               where s.id = private.current_staff_id()), 0) end;
$$;

-- Current rates of every active currency that has one: { "USD": 1, "LBP": 89500 }.
create or replace function private.rates_snapshot()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(c.code, private.current_rate(c.code)), '{}'::jsonb)
    from public.currencies c
   where c.deleted_at is null and c.is_active and private.current_rate(c.code) is not null;
$$;

-- Sale numbers: <LOCATION CODE>-000123, sequential per location.
create or replace function private.next_sale_number(p_location_id uuid)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_value bigint;
begin
  insert into private.numbering_sequences as s (kind, location_id, last_value)
  values ('SALE', p_location_id, 1)
  on conflict (kind, location_id) do update set last_value = s.last_value + 1
  returning s.last_value into v_value;

  return format('%s-%s', (select code from public.locations where id = p_location_id), lpad(v_value::text, 6, '0'));
end;
$$;

-- -----------------------------------------------------------------------------
-- Register sessions
-- -----------------------------------------------------------------------------

create table public.register_sessions (
  id uuid primary key default gen_random_uuid(),
  register_id uuid not null references public.registers (id),
  location_id uuid not null references public.locations (id),
  number text not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_at timestamptz not null default now(),
  opened_by uuid,
  opening_note text check (length(opening_note) <= 500),
  closed_at timestamptz,
  closed_by uuid,
  closing_note text check (length(closing_note) <= 500)
);

comment on table public.register_sessions is
  'A till''s shift: opened with a float per currency, closed with a count (Z-report). Written by RPCs only.';

select private.enable_standard_features('public.register_sessions', 'sales');

create unique index register_sessions_one_open on public.register_sessions (register_id) where status = 'open';
create index register_sessions_location_idx on public.register_sessions (location_id, opened_at desc);

create table public.register_session_currencies (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.register_sessions (id),
  currency text not null,
  opening_float numeric(20, 4) not null default 0 check (opening_float >= 0),
  -- set when the session closes
  expected numeric(20, 4),
  counted numeric(20, 4) check (counted >= 0),
  difference numeric(20, 4),
  unique (session_id, currency)
);

select private.enable_standard_features('public.register_session_currencies', 'sales');

-- Cash put in or taken out of the drawer (not sales): append-only.
create table public.register_cash_movements (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid,
  staff_id uuid,
  session_id uuid not null references public.register_sessions (id),
  currency text not null,
  -- + into the drawer, - out of it
  amount numeric(20, 4) not null check (amount <> 0),
  reason text not null check (length(trim(reason)) between 1 and 120),
  note text check (length(note) <= 500)
);

create index register_cash_movements_session_idx on public.register_cash_movements (session_id, created_at);

create trigger register_cash_movements_immutable
  before update or delete on public.register_cash_movements
  for each row execute function private.tg_immutable();

-- -----------------------------------------------------------------------------
-- Sales
-- -----------------------------------------------------------------------------

create table public.sales (
  -- generated by the till: completing the same id twice returns the first sale
  id uuid primary key,
  number text,
  location_id uuid not null references public.locations (id),
  register_id uuid not null references public.registers (id),
  session_id uuid references public.register_sessions (id),
  -- cashier
  staff_id uuid,
  -- null = walk-in
  client_id uuid references public.clients (id),
  status text not null check (status in (
    'held', 'cancelled', 'completed', 'voided', 'refunded', 'partially_refunded'
  )),
  -- amounts below are in this currency (the base currency)
  currency text not null,
  -- units of each currency per 1 base unit when the sale was completed
  rates jsonb not null default '{}'::jsonb,
  item_count numeric(20, 4) not null default 0,
  subtotal numeric(20, 4) not null default 0,
  discount_total numeric(20, 4) not null default 0,
  cart_discount_type text check (cart_discount_type in ('percent', 'amount')),
  cart_discount_value numeric(20, 4),
  cart_discount_amount numeric(20, 4) not null default 0,
  discount_reason text check (length(discount_reason) <= 200),
  discount_approved_by uuid,
  tax_enabled boolean not null default false,
  prices_include_tax boolean not null default true,
  tax_total numeric(20, 4) not null default 0,
  total numeric(20, 4) not null default 0,
  paid_total numeric(20, 4) not null default 0,
  change_total numeric(20, 4) not null default 0,
  -- paid - change - total: what cash rounding left over (+) or forgave (-)
  rounding numeric(20, 4) not null default 0,
  note text check (length(note) <= 500),
  -- held sales: the cart as the till sent it
  held_cart jsonb,
  held_at timestamptz,
  completed_at timestamptz
);

comment on table public.sales is 'Sales (and held carts). Written only by complete_sale / hold_sale.';

select private.enable_standard_features('public.sales', 'sales');

create unique index sales_number_unique on public.sales (number) where number is not null;
create index sales_location_idx on public.sales (location_id, completed_at desc);
create index sales_session_idx on public.sales (session_id);
create index sales_client_idx on public.sales (client_id, completed_at desc) where client_id is not null;
create index sales_held_idx on public.sales (location_id, held_at desc) where status = 'held';

create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales (id),
  line_no integer not null,
  variant_id uuid not null references public.product_variants (id),
  product_id uuid not null references public.products (id),
  product_type text not null,
  -- snapshots
  name text not null,
  variant_title text not null default '',
  sku text,
  quantity numeric(20, 4) not null check (quantity > 0),
  -- the catalog price at the location, and the price charged (differs when overridden)
  list_price numeric(20, 4) not null,
  unit_price numeric(20, 4) not null check (unit_price >= 0),
  price_approved_by uuid,
  discount_type text check (discount_type in ('percent', 'amount')),
  discount_value numeric(20, 4),
  line_discount numeric(20, 4) not null default 0,
  -- this line's share of the cart discount
  cart_discount numeric(20, 4) not null default 0,
  tax_rate numeric(7, 4),
  tax_amount numeric(20, 4) not null default 0,
  -- after discounts (includes tax when prices include tax)
  net_total numeric(20, 4) not null,
  -- what the customer pays for the line
  total numeric(20, 4) not null,
  -- cost of one unit (services: their components), base currency; hidden like product costs
  unit_cost numeric(20, 4) not null default 0,
  -- who sold it (commission, phase 8)
  staff_id uuid,
  note text check (length(note) <= 200),
  unique (sale_id, line_no)
);

create table public.sale_payments (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  sale_id uuid not null references public.sales (id),
  session_id uuid references public.register_sessions (id),
  method text not null check (method in ('cash', 'card', 'transfer', 'other')),
  currency text not null,
  amount numeric(20, 4) not null check (amount > 0),
  -- units of `currency` per 1 base unit, as used
  rate numeric(20, 6) not null check (rate > 0),
  amount_base numeric(20, 4) not null,
  reference text check (length(reference) <= 120),
  staff_id uuid
);

create table public.sale_change (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  sale_id uuid not null references public.sales (id),
  session_id uuid references public.register_sessions (id),
  currency text not null,
  amount numeric(20, 4) not null check (amount > 0),
  rate numeric(20, 6) not null check (rate > 0),
  amount_base numeric(20, 4) not null
);

comment on table public.sale_change is 'Change handed back, per currency (cash).';

create index sale_items_sale_idx on public.sale_items (sale_id);
create index sale_items_variant_idx on public.sale_items (variant_id);
create index sale_payments_sale_idx on public.sale_payments (sale_id);
create index sale_payments_session_idx on public.sale_payments (session_id);
create index sale_change_sale_idx on public.sale_change (sale_id);
create index sale_change_session_idx on public.sale_change (session_id);

create trigger sale_items_immutable before update or delete on public.sale_items
  for each row execute function private.tg_immutable();
create trigger sale_payments_immutable before update or delete on public.sale_payments
  for each row execute function private.tg_immutable();
create trigger sale_change_immutable before update or delete on public.sale_change
  for each row execute function private.tg_immutable();

alter table public.sale_items enable row level security;
alter table public.sale_payments enable row level security;
alter table public.sale_change enable row level security;
alter table public.register_cash_movements enable row level security;

-- Who sees a sale: everyone at the location with sales.view_all, the cashier with
-- sales.view_own, and held carts for anyone selling at that location.
create or replace function private.can_see_sale(p_location_id uuid, p_staff_id uuid, p_status text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.has_location_access(p_location_id)
     and (private.has_permission('sales.view_all')
          or (p_staff_id = private.current_staff_id()
              and (private.has_permission('sales.view_own') or private.has_permission('pos.sell')))
          or (p_status = 'held' and private.has_permission('pos.sell')));
$$;

grant execute on function private.can_see_sale(uuid, uuid, text) to authenticated;

create policy sales_select on public.sales
  for select to authenticated using (private.can_see_sale(location_id, staff_id, status));
create policy sale_items_select on public.sale_items
  for select to authenticated using (exists (select 1 from public.sales s where s.id = sale_id));
create policy sale_payments_select on public.sale_payments
  for select to authenticated using (exists (select 1 from public.sales s where s.id = sale_id));
create policy sale_change_select on public.sale_change
  for select to authenticated using (exists (select 1 from public.sales s where s.id = sale_id));

create policy register_sessions_select on public.register_sessions
  for select to authenticated
  using (private.has_location_access(location_id)
         and (private.has_permission('pos.sell') or private.has_permission('pos.register.open_close')
              or private.has_permission('sales.view_all') or private.has_permission('reports.view')));
create policy register_session_currencies_select on public.register_session_currencies
  for select to authenticated
  using (exists (select 1 from public.register_sessions s where s.id = session_id));

-- Nothing here is written by the app directly.
revoke all on public.register_sessions, public.register_session_currencies, public.register_cash_movements,
              public.sales, public.sale_items, public.sale_payments, public.sale_change
  from anon, authenticated;
grant select on public.register_sessions, public.register_session_currencies,
                public.sales, public.sale_payments, public.sale_change
  to authenticated;
grant select (
  id, sale_id, line_no, variant_id, product_id, product_type, name, variant_title, sku, quantity,
  list_price, unit_price, price_approved_by, discount_type, discount_value, line_discount, cart_discount,
  tax_rate, tax_amount, net_total, total, staff_id, note
) on public.sale_items to authenticated;

-- -----------------------------------------------------------------------------
-- Pricing a cart (shared by hold and complete; mirrored in src/pos/cart.js)
--
-- p_sale.items[]: { variant_id, quantity, unit_price (null = the price here),
--                   discount_type: percent|amount, discount_value, staff_id, note }
-- p_sale.cart_discount: { type: percent|amount, value }
--
-- Per line: gross = round(qty * unit_price); line discount = round(gross * % / 100)
-- or the amount (at most gross). The cart discount is taken from what's left and
-- shared across lines in proportion (the last line gets the rounding). Tax, when
-- on, is computed per line on what's left: included (net * r / (100 + r)) or
-- added (net * r / 100). Everything is rounded to the base currency's decimals.
-- -----------------------------------------------------------------------------

create or replace function private.price_sale(p_location_id uuid, p_sale jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_dec integer := private.base_decimals();
  v_tax_on boolean;
  v_inclusive boolean;
  v_default_rate numeric;
  v_item jsonb;
  v_lines jsonb := '[]'::jsonb;
  v_no integer := 0;
  v_v record;
  v_qty numeric;
  v_list numeric;
  v_price numeric;
  v_gross numeric;
  v_dtype text;
  v_dval numeric;
  v_ldisc numeric;
  v_seller uuid;
  v_sum_after numeric := 0;
  v_cart_type text := nullif(p_sale -> 'cart_discount' ->> 'type', '');
  v_cart_value numeric;
  v_cart numeric := 0;
  v_result jsonb;
begin
  select tax_enabled, prices_include_tax into v_tax_on, v_inclusive from public.business where singleton;
  v_tax_on := coalesce(v_tax_on, false);
  v_inclusive := coalesce(v_inclusive, true);
  select rate into v_default_rate from public.tax_classes
   where is_default and is_active and deleted_at is null limit 1;

  if jsonb_typeof(coalesce(p_sale -> 'items', '[]'::jsonb)) <> 'array' then
    raise exception using errcode = '22023', message = 'items must be a list.';
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_sale -> 'items', '[]'::jsonb)) loop
    v_no := v_no + 1;

    select v.id, v.product_id, v.title, v.sku, v.is_active and p.is_active as active,
           p.name, p.type, p.track_stock,
           coalesce((select lp.price from public.variant_location_prices lp
                      where lp.variant_id = v.id and lp.location_id = p_location_id and lp.deleted_at is null),
                    v.price) as price,
           (select tc.rate from public.tax_classes tc
             where tc.id = p.tax_class_id and tc.is_active and tc.deleted_at is null) as class_rate
      into v_v
      from public.product_variants v
      join public.products p on p.id = v.product_id
     where v.id = (v_item ->> 'variant_id')::uuid
       and v.deleted_at is null and p.deleted_at is null;

    if v_v.id is null then
      raise exception using errcode = '22023', message = format('Line %s: that item doesn''t exist.', v_no);
    end if;
    if not v_v.active then
      raise exception using errcode = '22023',
        message = format('%s isn''t for sale (inactive).', private.variant_label(v_v.id));
    end if;

    v_qty := private.jsonb_quantity(v_item, 'quantity');
    if v_qty is null or v_qty <= 0 then
      raise exception using errcode = '22023',
        message = format('%s: the quantity must be more than 0.', private.variant_label(v_v.id));
    end if;

    v_list := round(v_v.price, v_dec);
    v_price := coalesce(round((v_item ->> 'unit_price')::numeric, v_dec), v_list);
    if v_price < 0 then
      raise exception using errcode = '22023', message = 'A price can''t be negative.';
    end if;
    v_gross := round(v_qty * v_price, v_dec);

    v_dtype := nullif(v_item ->> 'discount_type', '');
    v_dval := coalesce((v_item ->> 'discount_value')::numeric, 0);
    if v_dtype is null or v_dval = 0 then
      v_dtype := null;
      v_dval := null;
      v_ldisc := 0;
    elsif v_dtype = 'percent' then
      if v_dval < 0 or v_dval > 100 then
        raise exception using errcode = '22023', message = 'A discount is between 0 and 100%.';
      end if;
      v_ldisc := round(v_gross * v_dval / 100, v_dec);
    elsif v_dtype = 'amount' then
      if v_dval < 0 or round(v_dval, v_dec) > v_gross then
        raise exception using errcode = '22023',
          message = format('%s: the discount is more than the line.', private.variant_label(v_v.id));
      end if;
      v_dval := round(v_dval, v_dec);
      v_ldisc := v_dval;
    else
      raise exception using errcode = '22023', message = 'Discounts are a percent or an amount.';
    end if;

    v_seller := nullif(v_item ->> 'staff_id', '')::uuid;
    if v_seller is not null
       and not exists (select 1 from public.staff where id = v_seller and deleted_at is null) then
      raise exception using errcode = '22023', message = 'The staff member picked for a line doesn''t exist.';
    end if;

    v_sum_after := v_sum_after + (v_gross - v_ldisc);
    v_lines := v_lines || jsonb_build_object(
      'line_no', v_no,
      'variant_id', v_v.id,
      'product_id', v_v.product_id,
      'product_type', v_v.type,
      'track_stock', v_v.track_stock,
      'name', v_v.name,
      'variant_title', v_v.title,
      'sku', v_v.sku,
      'quantity', v_qty,
      'list_price', v_list,
      'unit_price', v_price,
      'price_overridden', v_price <> v_list,
      'discount_type', v_dtype,
      'discount_value', v_dval,
      'gross', v_gross,
      'line_discount', v_ldisc,
      'after', v_gross - v_ldisc,
      'tax_rate', case when v_tax_on then coalesce(v_v.class_rate, v_default_rate) end,
      'staff_id', v_seller,
      'note', nullif(trim(v_item ->> 'note'), '')
    );
  end loop;

  -- cart discount
  if v_cart_type is not null then
    v_cart_value := coalesce((p_sale -> 'cart_discount' ->> 'value')::numeric, 0);
    if v_cart_type = 'percent' then
      if v_cart_value < 0 or v_cart_value > 100 then
        raise exception using errcode = '22023', message = 'A discount is between 0 and 100%.';
      end if;
      v_cart := round(v_sum_after * v_cart_value / 100, v_dec);
    elsif v_cart_type = 'amount' then
      v_cart_value := round(v_cart_value, v_dec);
      if v_cart_value < 0 or v_cart_value > v_sum_after then
        raise exception using errcode = '22023', message = 'The cart discount is more than the total.';
      end if;
      v_cart := v_cart_value;
    else
      raise exception using errcode = '22023', message = 'Discounts are a percent or an amount.';
    end if;
    if v_cart = 0 and v_cart_value = 0 then
      v_cart_type := null;
      v_cart_value := null;
    end if;
  end if;

  with l as (
    select x.value as line, (x.value ->> 'line_no')::integer as line_no, (x.value ->> 'after')::numeric as after
      from jsonb_array_elements(v_lines) x
  ), alloc as (
    select l.*,
           case
             when v_cart = 0 or v_sum_after = 0 or l.after = 0 then 0
             when l.line_no = max(l.line_no) filter (where l.after > 0) over () then
               v_cart - coalesce(sum(round(v_cart * l.after / v_sum_after, v_dec))
                                   filter (where l.after > 0)
                                   over (order by l.line_no rows between unbounded preceding and 1 preceding), 0)
             else round(v_cart * l.after / v_sum_after, v_dec)
           end as share
      from l
  ), taxed as (
    select a.*,
           a.after - a.share as net,
           case
             when (a.line ->> 'tax_rate') is null then 0
             when v_inclusive then round((a.after - a.share) * (a.line ->> 'tax_rate')::numeric
                                         / (100 + (a.line ->> 'tax_rate')::numeric), v_dec)
             else round((a.after - a.share) * (a.line ->> 'tax_rate')::numeric / 100, v_dec)
           end as tax
      from alloc a
  ), done as (
    select t.line_no,
           t.line || jsonb_build_object(
             'cart_discount', t.share,
             'net_total', t.net,
             'tax_amount', t.tax,
             'total', t.net + case when v_inclusive then 0 else t.tax end,
             'discount_percent', case when (t.line ->> 'gross')::numeric > 0
               then round(((t.line ->> 'line_discount')::numeric + t.share) * 100
                          / (t.line ->> 'gross')::numeric, 4) else 0 end
           ) as line,
           t.tax, t.net + case when v_inclusive then 0 else t.tax end as total
      from taxed t
  )
  select jsonb_build_object(
           'lines', coalesce(jsonb_agg(d.line order by d.line_no), '[]'::jsonb),
           'item_count', coalesce(sum((d.line ->> 'quantity')::numeric), 0),
           'subtotal', coalesce(sum((d.line ->> 'gross')::numeric), 0),
           'line_discount_total', coalesce(sum((d.line ->> 'line_discount')::numeric), 0),
           'cart_discount_type', v_cart_type,
           'cart_discount_value', v_cart_value,
           'cart_discount_amount', v_cart,
           'discount_total', coalesce(sum((d.line ->> 'line_discount')::numeric), 0) + v_cart,
           'tax_enabled', v_tax_on,
           'prices_include_tax', v_inclusive,
           'tax_total', coalesce(sum(d.tax), 0),
           'total', coalesce(sum(d.total), 0),
           'max_discount_percent', coalesce(max((d.line ->> 'discount_percent')::numeric), 0),
           'price_overridden', coalesce(bool_or((d.line ->> 'price_overridden')::boolean), false),
           'has_discount', coalesce(sum((d.line ->> 'line_discount')::numeric), 0) + v_cart > 0
         )
    into v_result
    from done d;

  return v_result;
end;
$$;

-- -----------------------------------------------------------------------------
-- The till's context: where it is, the open session, the business rules
-- -----------------------------------------------------------------------------

create or replace function private.open_session(p_register_id uuid)
returns public.register_sessions
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.register_sessions where register_id = p_register_id and status = 'open';
$$;

-- Expected cash per currency in a session: float + cash sales - change + cash in/out.
create or replace function private.session_cash(p_session_id uuid)
returns table (
  currency text, opening_float numeric, cash_sales numeric, change_given numeric,
  cash_in numeric, cash_out numeric, expected numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  with currencies as (
    select rc.currency from public.register_session_currencies rc where rc.session_id = p_session_id
    union select p.currency from public.sale_payments p where p.session_id = p_session_id and p.method = 'cash'
    union select c.currency from public.sale_change c where c.session_id = p_session_id
    union select m.currency from public.register_cash_movements m where m.session_id = p_session_id
  )
  select c.currency,
         coalesce(rc.opening_float, 0),
         coalesce((select sum(p.amount) from public.sale_payments p
                    where p.session_id = p_session_id and p.method = 'cash' and p.currency = c.currency), 0),
         coalesce((select sum(ch.amount) from public.sale_change ch
                    where ch.session_id = p_session_id and ch.currency = c.currency), 0),
         coalesce((select sum(m.amount) from public.register_cash_movements m
                    where m.session_id = p_session_id and m.currency = c.currency and m.amount > 0), 0),
         coalesce((select -sum(m.amount) from public.register_cash_movements m
                    where m.session_id = p_session_id and m.currency = c.currency and m.amount < 0), 0),
         coalesce(rc.opening_float, 0)
           + coalesce((select sum(p.amount) from public.sale_payments p
                        where p.session_id = p_session_id and p.method = 'cash' and p.currency = c.currency), 0)
           - coalesce((select sum(ch.amount) from public.sale_change ch
                        where ch.session_id = p_session_id and ch.currency = c.currency), 0)
           + coalesce((select sum(m.amount) from public.register_cash_movements m
                        where m.session_id = p_session_id and m.currency = c.currency), 0)
    from currencies c
    left join public.register_session_currencies rc on rc.session_id = p_session_id and rc.currency = c.currency
    left join public.currencies cur on cur.code = c.currency and cur.deleted_at is null
   order by cur.is_base desc nulls last, cur.sort, c.currency;
$$;

-- X / Z report of a session.
create or replace function private.session_report(p_session_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'session', jsonb_build_object(
      'id', s.id, 'number', s.number, 'status', s.status,
      'register_id', s.register_id, 'register_name', r.name,
      'location_id', s.location_id, 'location_name', l.name,
      'opened_at', s.opened_at, 'opened_by_name', so.display_name, 'opening_note', s.opening_note,
      'closed_at', s.closed_at, 'closed_by_name', sc.display_name, 'closing_note', s.closing_note
    ),
    'base_currency', private.base_currency(),
    'sales', (
      select jsonb_build_object(
        'count', count(*),
        'items', coalesce(sum(x.item_count), 0),
        'subtotal', coalesce(sum(x.subtotal), 0),
        'discounts', coalesce(sum(x.discount_total), 0),
        'tax', coalesce(sum(x.tax_total), 0),
        'total', coalesce(sum(x.total), 0),
        'rounding', coalesce(sum(x.rounding), 0)
      )
        from public.sales x
       where x.session_id = s.id and x.status in ('completed', 'refunded', 'partially_refunded')
    ),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('method', p.method, 'currency', p.currency,
                                          'amount', p.amount, 'amount_base', p.amount_base, 'count', p.n)
                       order by p.method, p.currency)
        from (select method, currency, sum(amount) as amount, sum(amount_base) as amount_base, count(*) as n
                from public.sale_payments where session_id = s.id group by method, currency) p
    ), '[]'::jsonb),
    'change', coalesce((
      select jsonb_agg(jsonb_build_object('currency', c.currency, 'amount', c.amount, 'amount_base', c.amount_base))
        from (select currency, sum(amount) as amount, sum(amount_base) as amount_base
                from public.sale_change where session_id = s.id group by currency) c
    ), '[]'::jsonb),
    'cash', coalesce((
      select jsonb_agg(jsonb_build_object(
               'currency', k.currency, 'opening_float', k.opening_float, 'cash_sales', k.cash_sales,
               'change_given', k.change_given, 'cash_in', k.cash_in, 'cash_out', k.cash_out,
               'expected', coalesce(rc.expected, k.expected), 'counted', rc.counted, 'difference', rc.difference))
        from private.session_cash(s.id) k
        left join public.register_session_currencies rc on rc.session_id = s.id and rc.currency = k.currency
    ), '[]'::jsonb),
    'cash_moves', coalesce((
      select jsonb_agg(jsonb_build_object('at', m.created_at, 'currency', m.currency, 'amount', m.amount,
                                          'reason', m.reason, 'note', m.note, 'staff_name', st.display_name)
                       order by m.created_at)
        from public.register_cash_movements m
        left join public.staff st on st.id = m.staff_id
       where m.session_id = s.id
    ), '[]'::jsonb)
  )
    from public.register_sessions s
    join public.registers r on r.id = s.register_id
    join public.locations l on l.id = s.location_id
    left join public.staff so on so.id = s.opened_by
    left join public.staff sc on sc.id = s.closed_by
   where s.id = p_session_id;
$$;

create or replace function public.pos_context(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
  v_session public.register_sessions;
begin
  if not (private.has_permission('pos.sell') or private.has_permission('pos.register.open_close')) then
    raise exception using errcode = '42501', message = 'Missing permission: pos.sell';
  end if;
  v_register := private.till_register(p_token);
  v_session := private.open_session(v_register.id);

  return jsonb_build_object(
    'register', jsonb_build_object('id', v_register.id, 'name', v_register.name),
    'location', (select jsonb_build_object('id', l.id, 'name', l.name, 'code', l.code)
                   from public.locations l where l.id = v_register.location_id),
    'business', (select jsonb_build_object(
                   'name', b.name, 'tax_enabled', b.tax_enabled, 'prices_include_tax', b.prices_include_tax,
                   'require_discount_reason', b.require_discount_reason, 'base_currency', private.base_currency(),
                   'allow_negative_stock', private.allows_negative_stock(v_register.location_id))
                   from public.business b where singleton),
    'me', jsonb_build_object(
      'staff_id', private.current_staff_id(),
      'name', (select display_name from public.staff where id = private.current_staff_id()),
      'max_discount_percent', private.my_max_discount_percent()),
    'session', case when v_session.id is null then null
               else private.session_report(v_session.id) end
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Opening, cash in/out, closing
-- -----------------------------------------------------------------------------

-- p_floats: [{ currency, amount }]. Every active currency gets a row (0 when not given).
create or replace function public.open_register_session(p_token text, p_floats jsonb default '[]', p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
  v_session_id uuid;
  v_float jsonb;
begin
  perform private.require_permission('pos.register.open_close');
  v_register := private.till_register(p_token);
  perform pg_advisory_xact_lock(hashtextextended(v_register.id::text, 7));

  if (private.open_session(v_register.id)).id is not null then
    raise exception using errcode = '22023', message = 'This till is already open.';
  end if;

  for v_float in select * from jsonb_array_elements(coalesce(p_floats, '[]'::jsonb)) loop
    if not exists (select 1 from public.currencies where code = v_float ->> 'currency'
                    and deleted_at is null and is_active) then
      raise exception using errcode = '22023', message = format('%s isn''t an active currency.', v_float ->> 'currency');
    end if;
    if coalesce((v_float ->> 'amount')::numeric, 0) < 0 then
      raise exception using errcode = '22023', message = 'A float can''t be negative.';
    end if;
  end loop;

  insert into public.register_sessions (register_id, location_id, number, opened_by, opening_note)
  values (v_register.id, v_register.location_id, private.next_document_number('Z', v_register.location_id),
          private.current_staff_id(), nullif(trim(p_note), ''))
  returning id into v_session_id;

  insert into public.register_session_currencies (session_id, currency, opening_float)
  select v_session_id, c.code,
         coalesce((select sum((f ->> 'amount')::numeric) from jsonb_array_elements(coalesce(p_floats, '[]'::jsonb)) f
                    where f ->> 'currency' = c.code), 0)
    from public.currencies c
   where c.deleted_at is null and c.is_active;

  return private.session_report(v_session_id);
end;
$$;

-- Cash put in (+) or taken out (-) of the drawer, with a reason.
create or replace function public.register_cash_move(
  p_token text, p_currency text, p_amount numeric, p_reason text, p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
  v_session public.register_sessions;
  v_expected numeric;
begin
  perform private.require_permission('pos.cash_in_out');
  v_register := private.till_register(p_token);
  v_session := private.open_session(v_register.id);
  if v_session.id is null then
    raise exception using errcode = '22023', message = 'Open the till first.';
  end if;
  if not exists (select 1 from public.currencies where code = p_currency and deleted_at is null and is_active) then
    raise exception using errcode = '22023', message = format('%s isn''t an active currency.', coalesce(p_currency, 'That'));
  end if;
  if coalesce(p_amount, 0) = 0 then
    raise exception using errcode = '22023', message = 'Enter an amount.';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception using errcode = '22023', message = 'Say why the cash moves.';
  end if;

  if p_amount < 0 then
    select expected into v_expected from private.session_cash(v_session.id) where currency = p_currency;
    if coalesce(v_expected, 0) + p_amount < 0 then
      raise exception using errcode = '22023',
        message = format('There should only be %s %s in the drawer.', trim_scale(coalesce(v_expected, 0)), p_currency);
    end if;
  end if;

  insert into public.register_cash_movements (created_by, staff_id, session_id, currency, amount, reason, note)
  values (auth.uid(), private.current_staff_id(), v_session.id, p_currency, p_amount, trim(p_reason),
          nullif(trim(p_note), ''));

  return private.session_report(v_session.id);
end;
$$;

-- p_counts: [{ currency, counted }]: every currency with cash expected must be counted.
create or replace function public.close_register_session(p_token text, p_counts jsonb, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
  v_session public.register_sessions;
  v_cash record;
  v_counted numeric;
begin
  perform private.require_permission('pos.register.open_close');
  v_register := private.till_register(p_token);
  perform pg_advisory_xact_lock(hashtextextended(v_register.id::text, 7));
  v_session := private.open_session(v_register.id);
  if v_session.id is null then
    raise exception using errcode = '22023', message = 'This till isn''t open.';
  end if;

  for v_cash in select * from private.session_cash(v_session.id) loop
    select (c ->> 'counted')::numeric into v_counted
      from jsonb_array_elements(coalesce(p_counts, '[]'::jsonb)) c
     where c ->> 'currency' = v_cash.currency
     limit 1;

    if v_counted is null and v_cash.expected <> 0 then
      raise exception using errcode = '22023', message = format('Count the %s in the drawer.', v_cash.currency);
    end if;
    if v_counted < 0 then
      raise exception using errcode = '22023', message = 'A count can''t be negative.';
    end if;

    insert into public.register_session_currencies as rc (session_id, currency, expected, counted, difference)
    values (v_session.id, v_cash.currency, v_cash.expected, coalesce(v_counted, 0),
            coalesce(v_counted, 0) - v_cash.expected)
    on conflict (session_id, currency) do update
       set expected = excluded.expected, counted = excluded.counted, difference = excluded.difference;
  end loop;

  update public.register_sessions
     set status = 'closed', closed_at = now(), closed_by = private.current_staff_id(),
         closing_note = nullif(trim(p_note), '')
   where id = v_session.id;

  return private.session_report(v_session.id);
end;
$$;

-- The report of any session the caller may see (X while open, Z once closed).
create or replace function public.register_session_report(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_location uuid;
begin
  select location_id into v_location from public.register_sessions where id = p_session_id;
  if v_location is null then
    raise exception using errcode = 'P0002', message = 'That register session doesn''t exist.';
  end if;
  if not private.has_location_access(v_location)
     or not (private.has_permission('pos.register.open_close') or private.has_permission('sales.view_all')
             or private.has_permission('reports.view')) then
    raise exception using errcode = '42501', message = 'Missing permission: pos.register.open_close';
  end if;
  return private.session_report(p_session_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Catalog for the till
-- -----------------------------------------------------------------------------

-- Products to show as tiles: search (name, SKU, barcode) and/or a category (and its children).
create or replace function public.pos_products(
  p_token text, p_q text default null, p_category_id uuid default null, p_limit integer default 60,
  p_offset integer default 0
)
returns table (
  product_id uuid, name text, type text, category_id uuid, image_path text, variant_count integer,
  min_price numeric, max_price numeric, variant_id uuid, sku text, on_hand numeric, track_stock boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
  v_term text := nullif(trim(p_q), '');
begin
  perform private.require_permission('pos.sell');
  v_register := private.till_register(p_token);

  return query
  with recursive cats as (
    select c.id from public.categories c where c.id = p_category_id
    union all
    select c.id from public.categories c join cats on c.parent_id = cats.id where c.deleted_at is null
  ), vars as (
    select v.id, v.product_id, v.sku,
           coalesce((select lp.price from public.variant_location_prices lp
                      where lp.variant_id = v.id and lp.location_id = v_register.location_id
                        and lp.deleted_at is null), v.price) as price
      from public.product_variants v
     where v.deleted_at is null and v.is_active
  )
  select p.id, p.name, p.type, p.category_id,
         (select i.path from public.product_images i
           where i.product_id = p.id and i.deleted_at is null order by i.sort, i.created_at limit 1),
         count(vr.id)::integer,
         min(vr.price), max(vr.price),
         case when count(vr.id) = 1 then min(vr.id::text)::uuid end,
         case when count(vr.id) = 1 then min(vr.sku) end,
         case when count(vr.id) = 1 and p.track_stock and p.type = 'product' then
           coalesce((select sl.on_hand from public.stock_levels sl
                      where sl.variant_id = min(vr.id::text)::uuid and sl.location_id = v_register.location_id), 0)
         end,
         p.track_stock and p.type = 'product'
    from public.products p
    join vars vr on vr.product_id = p.id
    left join private.product_search s on s.product_id = p.id
   where p.deleted_at is null and p.is_active
     and (p_category_id is null or p.category_id in (select id from cats))
     and (v_term is null or s.search ilike '%' || replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_') || '%')
   group by p.id
   order by p.name
   limit least(greatest(coalesce(p_limit, 60), 1), 200)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

-- Sellable variants with the price here: those of a product, or the one a scanned code
-- (barcode, else SKU) points to.
create or replace function public.pos_variants(p_token text, p_product_id uuid default null, p_code text default null)
returns table (
  variant_id uuid, product_id uuid, product_name text, product_type text, title text, sku text,
  price numeric, tax_rate numeric, track_stock boolean, on_hand numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
  v_code text := nullif(trim(p_code), '');
  v_tax_on boolean := coalesce((select tax_enabled from public.business where singleton), false);
  v_default_rate numeric := (select rate from public.tax_classes
                              where is_default and is_active and deleted_at is null limit 1);
begin
  perform private.require_permission('pos.sell');
  v_register := private.till_register(p_token);
  if p_product_id is null and v_code is null then
    return;
  end if;

  return query
  select v.id, p.id, p.name, p.type, v.title, v.sku,
         coalesce((select lp.price from public.variant_location_prices lp
                    where lp.variant_id = v.id and lp.location_id = v_register.location_id
                      and lp.deleted_at is null), v.price),
         case when v_tax_on then coalesce((select tc.rate from public.tax_classes tc
                                            where tc.id = p.tax_class_id and tc.is_active and tc.deleted_at is null),
                                           v_default_rate) end,
         p.track_stock and p.type = 'product',
         case when p.track_stock and p.type = 'product' then
           coalesce((select sl.on_hand from public.stock_levels sl
                      where sl.variant_id = v.id and sl.location_id = v_register.location_id), 0) end
    from public.product_variants v
    join public.products p on p.id = v.product_id
   where v.deleted_at is null and v.is_active and p.deleted_at is null and p.is_active
     and (p_product_id is null or v.product_id = p_product_id)
     and (v_code is null
          or v.id = coalesce(
               (select vb.variant_id from public.variant_barcodes vb
                 where vb.barcode = v_code and vb.deleted_at is null limit 1),
               (select v2.id from public.product_variants v2
                 where lower(v2.sku) = lower(v_code) and v2.deleted_at is null limit 1)))
   order by v.sort, v.title;
end;
$$;

-- -----------------------------------------------------------------------------
-- Held (parked) sales
-- -----------------------------------------------------------------------------

-- Saves (or updates) a held cart. p_sale: as for complete_sale, without payments.
create or replace function public.hold_sale(p_token text, p_sale jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
  v_id uuid := nullif(p_sale ->> 'id', '')::uuid;
  v_existing public.sales;
  v_priced jsonb;
  v_client uuid := nullif(p_sale ->> 'client_id', '')::uuid;
begin
  perform private.require_permission('pos.sell');
  v_register := private.till_register(p_token);
  if v_id is null then
    raise exception using errcode = '22023', message = 'A sale needs an id.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_id::text, 0));

  select * into v_existing from public.sales where id = v_id;
  if found and v_existing.status <> 'held' then
    raise exception using errcode = '22023', message = 'This sale is already finished.';
  end if;
  if found and v_existing.location_id <> v_register.location_id then
    raise exception using errcode = '22023', message = 'This held sale belongs to another store.';
  end if;

  v_priced := private.price_sale(v_register.location_id, p_sale);
  if jsonb_array_length(v_priced -> 'lines') = 0 then
    raise exception using errcode = '22023', message = 'The cart is empty.';
  end if;
  if v_client is not null then
    perform private.assert_client(v_client, true);
  end if;

  if found then
    update public.sales
       set held_cart = p_sale - 'payments' - 'change' - 'approvals',
           client_id = v_client,
           staff_id = private.current_staff_id(),
           register_id = v_register.id,
           item_count = (v_priced ->> 'item_count')::numeric,
           total = (v_priced ->> 'total')::numeric,
           note = nullif(trim(p_sale ->> 'note'), ''),
           held_at = now()
     where id = v_id;
  else
    insert into public.sales (id, location_id, register_id, staff_id, client_id, status, currency,
                              item_count, total, note, held_cart, held_at)
    values (v_id, v_register.location_id, v_register.id, private.current_staff_id(), v_client, 'held',
            private.base_currency(), (v_priced ->> 'item_count')::numeric, (v_priced ->> 'total')::numeric,
            nullif(trim(p_sale ->> 'note'), ''), p_sale - 'payments' - 'change' - 'approvals', now());
  end if;

  return jsonb_build_object('id', v_id, 'total', (v_priced ->> 'total')::numeric);
end;
$$;

-- Held sales at this till's store, newest first.
create or replace function public.held_sales(p_token text)
returns table (
  id uuid, held_at timestamptz, staff_name text, client_id uuid, client_name text, item_count numeric,
  total numeric, note text, cart jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
begin
  perform private.require_permission('pos.sell');
  v_register := private.till_register(p_token);

  return query
  select s.id, s.held_at, st.display_name, s.client_id, c.full_name, s.item_count, s.total, s.note, s.held_cart
    from public.sales s
    left join public.staff st on st.id = s.staff_id
    left join public.clients c on c.id = s.client_id
   where s.location_id = v_register.location_id and s.status = 'held'
   order by s.held_at desc;
end;
$$;

create or replace function public.discard_held_sale(p_token text, p_sale_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
begin
  perform private.require_permission('pos.sell');
  v_register := private.till_register(p_token);

  update public.sales
     set status = 'cancelled'
   where id = p_sale_id and status = 'held' and location_id = v_register.location_id;
  if not found then
    raise exception using errcode = '22023', message = 'That held sale is gone (completed or discarded).';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Completing a sale
-- -----------------------------------------------------------------------------

create or replace function private.sale_summary(p_sale_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', s.id, 'number', s.number, 'status', s.status, 'currency', s.currency,
    'total', s.total, 'paid_total', s.paid_total, 'change_total', s.change_total, 'rounding', s.rounding,
    'completed_at', s.completed_at,
    'change', coalesce((select jsonb_agg(jsonb_build_object('currency', c.currency, 'amount', c.amount))
                          from public.sale_change c where c.sale_id = s.id), '[]'::jsonb)
  )
    from public.sales s where s.id = p_sale_id;
$$;

-- p_sale: {
--   id (uuid from the till), client_id, note,
--   items: [{ variant_id, quantity, unit_price?, discount_type?, discount_value?, staff_id?, note? }],
--   cart_discount?: { type, value }, discount_reason?,
--   payments: [{ method: cash|card|transfer|other, currency, amount, reference? }],
--   change: [{ currency, amount }],
--   approvals?: { "<permission>": approval id },
--   expected_total?: what the till showed (refused if the server's total differs)
-- }
create or replace function public.complete_sale(p_token text, p_sale jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
  v_session public.register_sessions;
  v_id uuid := nullif(p_sale ->> 'id', '')::uuid;
  v_existing public.sales;
  v_priced jsonb;
  v_dec integer := private.base_decimals();
  v_base text := private.base_currency();
  v_total numeric;
  v_approvals jsonb := coalesce(p_sale -> 'approvals', '{}'::jsonb);
  v_discount_approver uuid;
  v_price_approver uuid;
  v_require_reason boolean;
  v_reason text := nullif(trim(p_sale ->> 'discount_reason'), '');
  v_client uuid := nullif(p_sale ->> 'client_id', '')::uuid;
  v_staff uuid := private.current_staff_id();
  v_rates jsonb := private.rates_snapshot();
  v_pay jsonb;
  v_cur public.currencies;
  v_rate numeric;
  v_amount numeric;
  v_method text;
  v_paid numeric := 0;
  v_cash_paid numeric := 0;
  v_change numeric := 0;
  v_tolerance numeric;
  v_rounding numeric;
  v_payments jsonb := '[]'::jsonb;
  v_changes jsonb := '[]'::jsonb;
  v_line jsonb;
  v_comp record;
  v_number text;
begin
  perform private.require_permission('pos.sell');
  v_register := private.till_register(p_token);
  if v_id is null then
    raise exception using errcode = '22023', message = 'A sale needs an id.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_id::text, 0));

  -- the same sale again (a retry after a lost connection): return what was done
  select * into v_existing from public.sales where id = v_id;
  if found then
    if v_existing.status in ('completed', 'voided', 'refunded', 'partially_refunded') then
      return private.sale_summary(v_id) || jsonb_build_object('repeated', true);
    elsif v_existing.status = 'cancelled' then
      raise exception using errcode = '22023', message = 'This held sale was discarded.';
    elsif v_existing.location_id <> v_register.location_id then
      raise exception using errcode = '22023', message = 'This held sale belongs to another store.';
    end if;
  end if;

  v_session := private.open_session(v_register.id);
  if v_session.id is null then
    raise exception using errcode = '22023', message = 'Open the till before selling.';
  end if;

  v_priced := private.price_sale(v_register.location_id, p_sale);
  if jsonb_array_length(v_priced -> 'lines') = 0 then
    raise exception using errcode = '22023', message = 'The cart is empty.';
  end if;
  v_total := (v_priced ->> 'total')::numeric;

  if p_sale ? 'expected_total' and round((p_sale ->> 'expected_total')::numeric, v_dec) <> v_total then
    raise exception using errcode = '22023',
      message = format('The total is %s %s, not %s (a price may have changed). Check the cart and try again.',
                       v_total, v_base, round((p_sale ->> 'expected_total')::numeric, v_dec));
  end if;

  -- discounts and prices: permission, limit, or a manager's approval
  if (v_priced ->> 'has_discount')::boolean then
    v_discount_approver := private.permission_or_approval('pos.discount.apply', v_approvals);
    if (v_priced ->> 'max_discount_percent')::numeric > private.my_max_discount_percent() then
      v_discount_approver := coalesce(
        private.permission_or_approval('pos.discount.override_limit', v_approvals), v_discount_approver);
    end if;
    select require_discount_reason into v_require_reason from public.business where singleton;
    if coalesce(v_require_reason, false) and v_reason is null then
      raise exception using errcode = '22023', message = 'Give a reason for the discount.';
    end if;
  else
    v_reason := null;
  end if;
  if (v_priced ->> 'price_overridden')::boolean then
    v_price_approver := private.permission_or_approval('pos.price.override', v_approvals);
  end if;

  if v_client is not null then
    perform private.assert_client(v_client, true);
  end if;

  -- payments and change, converted at today's rates
  v_tolerance := 0.5 * power(10::numeric, -v_dec);
  for v_pay in select * from jsonb_array_elements(coalesce(p_sale -> 'payments', '[]'::jsonb)) loop
    v_method := v_pay ->> 'method';
    if v_method is null or v_method not in ('cash', 'card', 'transfer', 'other') then
      raise exception using errcode = '22023', message = 'Payments are cash, card, transfer or other.';
    end if;
    select * into v_cur from public.currencies where code = v_pay ->> 'currency' and deleted_at is null and is_active;
    if v_cur.id is null then
      raise exception using errcode = '22023', message = format('%s isn''t an active currency.', coalesce(v_pay ->> 'currency', 'That'));
    end if;
    v_rate := private.require_rate(v_cur.code);
    v_amount := round((v_pay ->> 'amount')::numeric, v_cur.decimals);
    if v_amount is null or v_amount <= 0 then
      raise exception using errcode = '22023', message = 'A payment must be more than 0.';
    end if;
    v_paid := v_paid + v_amount / v_rate;
    if v_method = 'cash' then
      v_cash_paid := v_cash_paid + v_amount / v_rate;
      v_tolerance := greatest(v_tolerance, v_cur.cash_rounding / v_rate);
    end if;
    v_payments := v_payments || jsonb_build_object(
      'method', v_method, 'currency', v_cur.code, 'amount', v_amount, 'rate', v_rate,
      'amount_base', round(v_amount / v_rate, 4), 'reference', nullif(trim(v_pay ->> 'reference'), ''));
  end loop;

  for v_pay in select * from jsonb_array_elements(coalesce(p_sale -> 'change', '[]'::jsonb)) loop
    select * into v_cur from public.currencies where code = v_pay ->> 'currency' and deleted_at is null and is_active;
    if v_cur.id is null then
      raise exception using errcode = '22023', message = format('%s isn''t an active currency.', coalesce(v_pay ->> 'currency', 'That'));
    end if;
    v_rate := private.require_rate(v_cur.code);
    v_amount := round((v_pay ->> 'amount')::numeric, v_cur.decimals);
    if v_amount is null or v_amount < 0 then
      raise exception using errcode = '22023', message = 'Change can''t be negative.';
    end if;
    continue when v_amount = 0;
    v_change := v_change + v_amount / v_rate;
    v_tolerance := greatest(v_tolerance, v_cur.cash_rounding / v_rate);
    v_changes := v_changes || jsonb_build_object(
      'currency', v_cur.code, 'amount', v_amount, 'rate', v_rate, 'amount_base', round(v_amount / v_rate, 4));
  end loop;

  if v_change > v_cash_paid + 0.000001 then
    raise exception using errcode = '22023', message = 'Change can only be given back from cash.';
  end if;

  v_rounding := v_paid - v_change - v_total;
  if v_rounding < -v_tolerance - 0.000001 then
    raise exception using errcode = '22023',
      message = format('%s %s is still due.', round(-v_rounding, v_dec), v_base);
  end if;
  if v_rounding > v_tolerance + 0.000001 then
    raise exception using errcode = '22023',
      message = format('%s %s was paid on top of the total: give it back as change.', round(v_rounding, v_dec), v_base);
  end if;

  -- the sale (one write: a held sale becomes completed, a new one is inserted)
  v_number := private.next_sale_number(v_register.location_id);

  insert into public.sales as s (
    id, number, location_id, register_id, session_id, staff_id, client_id, status, currency, rates,
    item_count, subtotal, discount_total, cart_discount_type, cart_discount_value, cart_discount_amount,
    discount_reason, discount_approved_by, tax_enabled, prices_include_tax, tax_total, total,
    paid_total, change_total, rounding, note, held_cart, completed_at
  ) values (
    v_id, v_number, v_register.location_id, v_register.id, v_session.id, v_staff, v_client, 'completed', v_base,
    v_rates, (v_priced ->> 'item_count')::numeric, (v_priced ->> 'subtotal')::numeric,
    (v_priced ->> 'discount_total')::numeric, v_priced ->> 'cart_discount_type',
    (v_priced ->> 'cart_discount_value')::numeric, (v_priced ->> 'cart_discount_amount')::numeric,
    v_reason, v_discount_approver, (v_priced ->> 'tax_enabled')::boolean,
    (v_priced ->> 'prices_include_tax')::boolean, (v_priced ->> 'tax_total')::numeric, v_total,
    round(v_paid, 4), round(v_change, 4), round(v_rounding, 4), nullif(trim(p_sale ->> 'note'), ''), null, now()
  )
  on conflict (id) do update
     set number = excluded.number, register_id = excluded.register_id, session_id = excluded.session_id,
         staff_id = excluded.staff_id, client_id = excluded.client_id, status = excluded.status,
         currency = excluded.currency, rates = excluded.rates, item_count = excluded.item_count,
         subtotal = excluded.subtotal, discount_total = excluded.discount_total,
         cart_discount_type = excluded.cart_discount_type, cart_discount_value = excluded.cart_discount_value,
         cart_discount_amount = excluded.cart_discount_amount, discount_reason = excluded.discount_reason,
         discount_approved_by = excluded.discount_approved_by, tax_enabled = excluded.tax_enabled,
         prices_include_tax = excluded.prices_include_tax, tax_total = excluded.tax_total, total = excluded.total,
         paid_total = excluded.paid_total, change_total = excluded.change_total, rounding = excluded.rounding,
         note = excluded.note, held_cart = null, completed_at = excluded.completed_at
   where s.status = 'held';

  -- lines, stock
  for v_line in select * from jsonb_array_elements(v_priced -> 'lines') loop
    insert into public.sale_items (
      sale_id, line_no, variant_id, product_id, product_type, name, variant_title, sku, quantity,
      list_price, unit_price, price_approved_by, discount_type, discount_value, line_discount, cart_discount,
      tax_rate, tax_amount, net_total, total, unit_cost, staff_id, note
    ) values (
      v_id, (v_line ->> 'line_no')::integer, (v_line ->> 'variant_id')::uuid, (v_line ->> 'product_id')::uuid,
      v_line ->> 'product_type', v_line ->> 'name', coalesce(v_line ->> 'variant_title', ''), v_line ->> 'sku',
      (v_line ->> 'quantity')::numeric, (v_line ->> 'list_price')::numeric, (v_line ->> 'unit_price')::numeric,
      case when (v_line ->> 'price_overridden')::boolean then v_price_approver end,
      v_line ->> 'discount_type', (v_line ->> 'discount_value')::numeric,
      (v_line ->> 'line_discount')::numeric, (v_line ->> 'cart_discount')::numeric,
      (v_line ->> 'tax_rate')::numeric, (v_line ->> 'tax_amount')::numeric,
      (v_line ->> 'net_total')::numeric, (v_line ->> 'total')::numeric,
      case when v_line ->> 'product_type' = 'product' then
        (select v.cost from public.product_variants v where v.id = (v_line ->> 'variant_id')::uuid)
      else
        coalesce((select sum(cv.cost * vc.quantity) from public.variant_components vc
                    join public.product_variants cv on cv.id = vc.component_variant_id
                   where vc.variant_id = (v_line ->> 'variant_id')::uuid and vc.deleted_at is null), 0)
      end,
      coalesce((v_line ->> 'staff_id')::uuid, v_staff),
      v_line ->> 'note'
    );

    if v_line ->> 'product_type' = 'product' and (v_line ->> 'track_stock')::boolean then
      perform private.post_stock_movement(
        (v_line ->> 'variant_id')::uuid, v_register.location_id, -(v_line ->> 'quantity')::numeric,
        'sale', 'sale', v_id);
    elsif v_line ->> 'product_type' = 'service' then
      for v_comp in
        select vc.component_variant_id, vc.quantity
          from public.variant_components vc
          join public.product_variants cv on cv.id = vc.component_variant_id
          join public.products cp on cp.id = cv.product_id
         where vc.variant_id = (v_line ->> 'variant_id')::uuid and vc.deleted_at is null
           and cp.type = 'product' and cp.track_stock
      loop
        perform private.post_stock_movement(
          v_comp.component_variant_id, v_register.location_id,
          -(v_comp.quantity * (v_line ->> 'quantity')::numeric), 'service_consumption', 'sale', v_id);
      end loop;
    end if;
  end loop;

  insert into public.sale_payments (sale_id, session_id, method, currency, amount, rate, amount_base, reference, staff_id)
  select v_id, v_session.id, x ->> 'method', x ->> 'currency', (x ->> 'amount')::numeric, (x ->> 'rate')::numeric,
         (x ->> 'amount_base')::numeric, x ->> 'reference', v_staff
    from jsonb_array_elements(v_payments) x;

  insert into public.sale_change (sale_id, session_id, currency, amount, rate, amount_base)
  select v_id, v_session.id, x ->> 'currency', (x ->> 'amount')::numeric, (x ->> 'rate')::numeric,
         (x ->> 'amount_base')::numeric
    from jsonb_array_elements(v_changes) x;

  if v_client is not null then
    perform private.apply_client_sale(v_client, v_id, v_total, now());
  end if;

  return private.sale_summary(v_id);
end;
$$;

-- Everything a receipt shows.
create or replace function public.sale_receipt(p_sale_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
begin
  select * into v_sale from public.sales where id = p_sale_id;
  if v_sale.id is null or not private.can_see_sale(v_sale.location_id, v_sale.staff_id, v_sale.status) then
    raise exception using errcode = 'P0002', message = 'That sale doesn''t exist.';
  end if;

  return jsonb_build_object(
    'sale', jsonb_build_object(
      'id', v_sale.id, 'number', v_sale.number, 'status', v_sale.status, 'completed_at', v_sale.completed_at,
      'currency', v_sale.currency, 'rates', v_sale.rates, 'item_count', v_sale.item_count,
      'subtotal', v_sale.subtotal, 'discount_total', v_sale.discount_total,
      'cart_discount_amount', v_sale.cart_discount_amount, 'discount_reason', v_sale.discount_reason,
      'tax_enabled', v_sale.tax_enabled, 'prices_include_tax', v_sale.prices_include_tax,
      'tax_total', v_sale.tax_total, 'total', v_sale.total, 'paid_total', v_sale.paid_total,
      'change_total', v_sale.change_total, 'rounding', v_sale.rounding, 'note', v_sale.note),
    'business', (select jsonb_build_object('name', b.name, 'legal_name', b.legal_name, 'phone', b.phone,
                                           'address', b.address, 'tax_number', b.tax_number,
                                           'logo_path', b.logo_path, 'receipt_language', b.receipt_language)
                   from public.business b where singleton),
    'location', (select jsonb_build_object('name', l.name, 'phone', l.phone, 'address', l.address,
                                           'receipt_header', l.receipt_header, 'receipt_footer', l.receipt_footer)
                   from public.locations l where l.id = v_sale.location_id),
    'register', (select jsonb_build_object('name', r.name) from public.registers r where r.id = v_sale.register_id),
    'cashier', (select jsonb_build_object('name', s.display_name) from public.staff s where s.id = v_sale.staff_id),
    'client', (select jsonb_build_object('id', c.id, 'name', c.full_name, 'phone', c.phone, 'language', c.language)
                 from public.clients c where c.id = v_sale.client_id),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
                         'name', i.name, 'variant_title', i.variant_title, 'sku', i.sku, 'quantity', i.quantity,
                         'unit_price', i.unit_price, 'line_discount', i.line_discount,
                         'discount_type', i.discount_type, 'discount_value', i.discount_value,
                         'tax_rate', i.tax_rate, 'total', i.total, 'note', i.note) order by i.line_no)
                         from public.sale_items i where i.sale_id = v_sale.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('method', p.method, 'currency', p.currency,
                                                              'amount', p.amount, 'rate', p.rate,
                                                              'amount_base', p.amount_base, 'reference', p.reference)
                                           order by p.created_at, p.id)
                            from public.sale_payments p where p.sale_id = v_sale.id), '[]'::jsonb),
    'change', coalesce((select jsonb_agg(jsonb_build_object('currency', c.currency, 'amount', c.amount,
                                                            'rate', c.rate))
                          from public.sale_change c where c.sale_id = v_sale.id), '[]'::jsonb),
    'currencies', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'symbol', c.symbol,
                                                                'decimals', c.decimals, 'cash_rounding', c.cash_rounding,
                                                                'is_base', c.is_base) order by c.is_base desc, c.sort)
                              from public.currencies c where c.code in (select jsonb_object_keys(v_sale.rates))), '[]'::jsonb)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Stock movements now show sale numbers (same columns, same order)
-- -----------------------------------------------------------------------------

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
       coalesce(a.number, t.number, k.number, pr.number, prt.number, sa.number) as reference_number,
       m.note,
       m.staff_id,
       st.display_name as staff_name,
       concat_ws(' ', p.name, nullif(v.title, ''), v.sku,
                 coalesce(a.number, t.number, k.number, pr.number, prt.number, sa.number), m.note) as search
  from public.stock_movements m
  join public.product_variants v on v.id = m.variant_id
  join public.products p on p.id = v.product_id
  join public.locations l on l.id = m.location_id
  left join public.stock_adjustments a on m.reference_type = 'stock_adjustment' and a.id = m.reference_id
  left join public.stock_transfers t on m.reference_type = 'stock_transfer' and t.id = m.reference_id
  left join public.stock_counts k on m.reference_type = 'stock_count' and k.id = m.reference_id
  left join public.purchase_receipts pr on m.reference_type = 'purchase_receipt' and pr.id = m.reference_id
  left join public.purchase_returns prt on m.reference_type = 'purchase_return' and prt.id = m.reference_id
  left join public.sales sa on m.reference_type = 'sale' and sa.id = m.reference_id
  left join public.staff st on st.id = m.staff_id
 where private.has_permission('stock.view')
   and private.has_location_access(m.location_id);

-- -----------------------------------------------------------------------------
-- Function privileges
-- -----------------------------------------------------------------------------

revoke all on function
  private.till_register(text),
  private.permission_or_approval(text, jsonb),
  private.my_max_discount_percent(),
  private.rates_snapshot(),
  private.next_sale_number(uuid),
  private.price_sale(uuid, jsonb),
  private.open_session(uuid),
  private.session_cash(uuid),
  private.session_report(uuid),
  private.sale_summary(uuid)
from public, anon, authenticated;

grant execute on function private.base_decimals() to authenticated;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.pos_context(text)',
    'public.open_register_session(text, jsonb, text)',
    'public.register_cash_move(text, text, numeric, text, text)',
    'public.close_register_session(text, jsonb, text)',
    'public.register_session_report(uuid)',
    'public.pos_products(text, text, uuid, integer, integer)',
    'public.pos_variants(text, uuid, text)',
    'public.hold_sale(text, jsonb)',
    'public.held_sales(text)',
    'public.discard_held_sale(text, uuid)',
    'public.complete_sale(text, jsonb)',
    'public.sale_receipt(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
