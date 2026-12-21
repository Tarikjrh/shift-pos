-- =============================================================================
-- Phase 9: reports & dashboard
--
-- Every report is a private function `private.report_<key>(filters jsonb) returns jsonb`
-- (an array of row objects). The app reaches them through:
--   public.available_reports()            the report keys the caller may run
--   public.run_report(key, params)        one page of rows (sorted on the server) + totals
--   public.report_csv(key, params)        the whole filtered result as CSV text
--   public.dashboard(location)            the dashboard widgets
--
-- Filters (all optional): from / to ('YYYY-MM-DD', both included, days in the business time
-- zone; default the last 30 days), location_id, staff_id, category_id (with its
-- subcategories), currency, group (day | week | month), days (lapsed clients / dead stock).
--
-- Amounts are in the base currency unless the report is about tenders or cash drawers
-- (then per currency, never added across currencies). Sales reports count completed sales
-- (voided ones are left out); net = total - refunded, refunds counted against the sale's day.
-- Report functions are SECURITY DEFINER: they check the caller's permissions and location
-- access themselves (run_report), and show costs only to people who may see them.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Indexes the reports lean on
-- -----------------------------------------------------------------------------

create index if not exists sales_completed_idx on public.sales (completed_at)
  where status in ('completed', 'refunded', 'partially_refunded', 'voided');
create index if not exists sales_voided_idx on public.sales (voided_at) where voided_at is not null;
create index if not exists refunds_created_idx on public.refunds (created_at);
create index if not exists register_sessions_opened_idx on public.register_sessions (opened_at);
create index if not exists register_sessions_closed_idx on public.register_sessions (closed_at) where closed_at is not null;
create index if not exists commission_entries_earned_idx on public.commission_entries (earned_at);
create index if not exists time_entries_clock_in_idx on public.time_entries (clock_in) where deleted_at is null;
create index if not exists purchase_receipts_created_idx on public.purchase_receipts (created_at);
create index if not exists purchase_returns_created_idx on public.purchase_returns (created_at);
create index if not exists stock_transfers_received_idx on public.stock_transfers (received_at) where status = 'received';
create index if not exists stock_counts_posted_idx on public.stock_counts (posted_at) where status = 'posted';

-- -----------------------------------------------------------------------------
-- Who may run what. Each report lists groups of permissions: the caller needs one
-- permission from every group.
-- -----------------------------------------------------------------------------

create or replace function private.report_permissions()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    -- sales
    'sales_by_period',         '[["reports.view","reports.financial"]]'::jsonb,
    'sales_by_hour',           '[["reports.view","reports.financial"]]'::jsonb,
    'sales_by_location',       '[["reports.view","reports.financial"]]'::jsonb,
    'sales_by_register',       '[["reports.view","reports.financial"]]'::jsonb,
    'sales_by_staff',          '[["reports.view","reports.financial"]]'::jsonb,
    'sales_by_product',        '[["reports.view","reports.financial"]]'::jsonb,
    'sales_by_variant',        '[["reports.view","reports.financial"]]'::jsonb,
    'sales_by_category',       '[["reports.view","reports.financial"]]'::jsonb,
    'sales_by_payment_method', '[["reports.view","reports.financial"]]'::jsonb,
    'discounts',               '[["reports.view","reports.financial"]]'::jsonb,
    'voids',                   '[["reports.view","reports.financial"]]'::jsonb,
    'refunds',                 '[["reports.view","reports.financial"]]'::jsonb,
    -- currency
    'tenders',                 '[["reports.view","reports.financial"]]'::jsonb,
    'rate_history',            '[["reports.view","reports.financial"]]'::jsonb,
    'rounding',                '[["reports.view","reports.financial"]]'::jsonb,
    -- profit (costs)
    'profit_by_period',        '[["reports.financial"]]'::jsonb,
    'profit_by_product',       '[["reports.financial"]]'::jsonb,
    'profit_by_category',      '[["reports.financial"]]'::jsonb,
    -- inventory
    'stock_value',             '[["reports.view","reports.financial"],["products.view_cost","reports.financial"]]'::jsonb,
    'low_stock',               '[["reports.view","reports.financial"]]'::jsonb,
    'dead_stock',              '[["reports.view","reports.financial"]]'::jsonb,
    'transfer_variance',       '[["reports.view","reports.financial"]]'::jsonb,
    'count_variance',          '[["reports.view","reports.financial"]]'::jsonb,
    -- purchasing
    'open_purchase_orders',    '[["reports.view","reports.financial"]]'::jsonb,
    'received_vs_ordered',     '[["reports.view","reports.financial"]]'::jsonb,
    'supplier_spend',          '[["reports.view","reports.financial"],["products.view_cost","purchasing.manage","reports.financial"]]'::jsonb,
    -- clients
    'top_clients',             '[["reports.view","reports.financial"]]'::jsonb,
    'new_vs_returning',        '[["reports.view","reports.financial"]]'::jsonb,
    'lapsed_clients',          '[["reports.view","reports.financial"]]'::jsonb,
    -- staff
    'commissions',             '[["reports.view","reports.financial"],["commissions.view_all","payroll.view","payroll.run","reports.financial"]]'::jsonb,
    'hours',                   '[["reports.view","reports.financial"]]'::jsonb,
    'payroll_summary',         '[["reports.view","reports.financial"],["payroll.view","payroll.run","reports.financial"]]'::jsonb,
    -- cash
    'register_sessions',       '[["reports.view","reports.financial"]]'::jsonb,
    'cash_over_short',         '[["reports.view","reports.financial"]]'::jsonb,
    -- tax
    'tax_collected',           '[["reports.financial"]]'::jsonb
  );
$$;

create or replace function private.can_run_report(p_report text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(bool_and(exists (
           select 1 from jsonb_array_elements_text(g) perm where private.has_permission(perm))), false)
    from jsonb_array_elements(private.report_permissions() -> p_report) g;
$$;

-- Cost columns (stock value, dead stock, variances) for people who may see costs.
create or replace function private.report_sees_cost()
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.has_permission('products.view_cost') or private.has_permission('reports.financial');
$$;

-- Purchase prices (open orders, received vs ordered).
create or replace function private.report_sees_purchase_cost()
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.can_see_purchase_costs() or private.has_permission('reports.financial');
$$;

-- -----------------------------------------------------------------------------
-- Filters
-- -----------------------------------------------------------------------------

create or replace function private.report_filters(p jsonb)
returns table (
  date_from date, date_to date, start_at timestamptz, end_at timestamptz,
  location_id uuid, staff_id uuid, category_ids uuid[], currency text, grp text, days integer,
  decimals integer, tz text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_filters jsonb := coalesce(p, '{}'::jsonb);
  v_today date := private.local_date(now());
  v_from date;
  v_to date;
  v_location uuid;
  v_staff uuid;
  v_category uuid;
  v_days integer;
  v_group text := coalesce(nullif(v_filters ->> 'group', ''), 'day');
begin
  begin
    v_to := coalesce(nullif(v_filters ->> 'to', '')::date, v_today);
    v_from := coalesce(nullif(v_filters ->> 'from', '')::date, v_to - 29);
    v_location := nullif(v_filters ->> 'location_id', '')::uuid;
    v_staff := nullif(v_filters ->> 'staff_id', '')::uuid;
    v_category := nullif(v_filters ->> 'category_id', '')::uuid;
    v_days := coalesce(nullif(v_filters ->> 'days', '')::integer, 60);
  exception when others then
    raise exception using errcode = '22023', message = 'A report filter isn''t valid.';
  end;

  if v_from > v_to then
    raise exception using errcode = '22023', message = 'The start date must be on or before the end date.';
  end if;
  if v_to - v_from > 1100 then
    raise exception using errcode = '22023', message = 'Pick a period of at most three years.';
  end if;
  if v_group not in ('day', 'week', 'month') then
    raise exception using errcode = '22023', message = 'Group by day, week or month.';
  end if;
  if v_days not between 1 and 3650 then
    raise exception using errcode = '22023', message = 'Pick between 1 and 3650 days.';
  end if;
  if v_location is not null and not private.has_location_access(v_location) then
    raise exception using errcode = '42501', message = 'You don''t work at that location.';
  end if;

  return query
  select v_from, v_to, private.local_start(v_from), private.local_start(v_to + 1), v_location, v_staff,
         case when v_category is null then null else (
           with recursive t as (
             select c.id from public.categories c where c.id = v_category
             union
             select c.id from public.categories c join t on c.parent_id = t.id
           )
           select array_agg(t.id) from t) end,
         nullif(upper(trim(v_filters ->> 'currency')), ''),
         v_group, v_days, private.base_decimals(), private.business_timezone();
end;
$$;

-- The first day of the day / week (Monday) / month a day falls in.
create or replace function private.report_bucket(p_day date, p_group text)
returns date
language sql
immutable
set search_path = ''
as $$
  select case p_group
           when 'week' then p_day - (extract(isodow from p_day)::integer - 1)
           when 'month' then date_trunc('month', p_day)::date
           else p_day
         end;
$$;

-- Every bucket between two days (charts show the empty ones too).
create or replace function private.report_buckets(p_from date, p_to date, p_group text)
returns setof date
language sql
immutable
set search_path = ''
as $$
  select g::date
    from generate_series(private.report_bucket(p_from, p_group)::timestamp,
                         private.report_bucket(p_to, p_group)::timestamp,
                         case p_group when 'month' then interval '1 month'
                                      when 'week' then interval '1 week'
                                      else interval '1 day' end) g;
$$;

-- "USD 6.10", "LBP 545,950" (currency decimals).
create or replace function private.report_amount_text(p_amount numeric, p_currency text)
returns text
language sql
stable
set search_path = ''
as $$
  select p_currency || ' ' || trim(to_char(
    round(p_amount, d.decimals),
    'FM999,999,999,999,990' || case when d.decimals > 0 then '.' || repeat('0', d.decimals) else '' end))
    from (select coalesce((select c.decimals from public.currencies c
                            where c.code = p_currency and c.deleted_at is null limit 1), 2)::integer as decimals) d;
$$;

-- -----------------------------------------------------------------------------
-- Sale lines: the base of every sales / profit / tax report
-- -----------------------------------------------------------------------------

create or replace function private.report_sale_lines(p jsonb)
returns table (
  sale_id uuid, completed_at timestamptz, local_day date, local_hour integer,
  location_id uuid, register_id uuid, cashier_id uuid, seller_id uuid, client_id uuid,
  sale_item_id uuid, variant_id uuid, product_id uuid, product_type text, category_id uuid,
  item_name text, variant_title text, sku text, tax_rate numeric,
  quantity numeric, gross numeric, discount numeric, tax numeric, total numeric,
  refunded_qty numeric, refunded numeric, refunded_tax numeric, restocked_qty numeric, unit_cost numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.completed_at,
         (s.completed_at at time zone f.tz)::date,
         extract(hour from s.completed_at at time zone f.tz)::integer,
         s.location_id, s.register_id, s.staff_id, i.staff_id, s.client_id,
         i.id, i.variant_id, i.product_id, i.product_type, p.category_id,
         i.name, i.variant_title, i.sku, i.tax_rate,
         i.quantity, round(i.quantity * i.unit_price, f.decimals), i.line_discount + i.cart_discount,
         i.tax_amount, i.total,
         coalesce(r.qty, 0), coalesce(r.amount, 0), coalesce(r.tax, 0), coalesce(r.restocked, 0), i.unit_cost
    from private.report_filters(p) f
    join public.sales s on s.completed_at >= f.start_at and s.completed_at < f.end_at
    join public.sale_items i on i.sale_id = s.id
    join public.products p on p.id = i.product_id
    left join lateral (
      select sum(ri.quantity) as qty, sum(ri.amount) as amount, sum(ri.tax_amount) as tax,
             sum(ri.quantity) filter (where ri.restock) as restocked
        from public.refund_items ri
       where ri.sale_item_id = i.id
    ) r on true
   where s.status in ('completed', 'refunded', 'partially_refunded')
     and s.deleted_at is null
     and private.has_location_access(s.location_id)
     and (f.location_id is null or s.location_id = f.location_id)
     and (f.staff_id is null or i.staff_id = f.staff_id)
     and (f.category_ids is null or p.category_id = any (f.category_ids));
$$;

-- Sales grouped by period | hour | location | register | staff (seller) | category |
-- product | variant. Every row: key, label, sub (secondary label), sales (distinct
-- sales with a matching line), lines, items, refunded_items, gross, discounts, tax, total,
-- refunded, net, avg_ticket.
create or replace function private.report_sales_grouped(p jsonb, p_by text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  l as (select * from private.report_sale_lines(p)),
  a as (
    select case p_by
             when 'period' then private.report_bucket(l.local_day, f.grp)::text
             when 'hour' then lpad(l.local_hour::text, 2, '0')
             when 'location' then l.location_id::text
             when 'register' then l.register_id::text
             when 'staff' then coalesce(l.seller_id::text, '')
             when 'category' then coalesce(l.category_id::text, '')
             when 'product' then l.product_id::text
             when 'variant' then l.variant_id::text
           end as key,
           count(distinct l.sale_id) as sales,
           count(*) as lines,
           sum(l.quantity) as items,
           sum(l.refunded_qty) as refunded_items,
           sum(l.gross) as gross,
           sum(l.discount) as discounts,
           sum(l.tax) as tax,
           sum(l.total) as total,
           sum(l.refunded) as refunded,
           sum(l.total - l.refunded) as net,
           min(l.item_name) as item_name,
           min(l.variant_title) as variant_title,
           min(l.sku) as sku,
           min(l.product_type) as product_type,
           min(l.category_id::text) as category_id,
           min(l.location_id::text) as location_id
      from l cross join f
     group by 1
  ),
  keys as (
    select a.key from a
    union
    select lpad(h::text, 2, '0') from generate_series(0, 23) h where p_by = 'hour'
    union
    select b::text from f, private.report_buckets(f.date_from, f.date_to, f.grp) b where p_by = 'period'
  ),
  rows as (
    select k.key,
           case p_by
             when 'period' then k.key
             when 'hour' then k.key || ':00'
             when 'location' then (select lo.name from public.locations lo where lo.id = k.key::uuid)
             when 'register' then (select r.name from public.registers r where r.id = k.key::uuid)
             when 'staff' then coalesce((select st.display_name from public.staff st where st.id::text = k.key), 'No seller')
             when 'category' then coalesce((select ct.path from public.category_tree ct where ct.id::text = k.key),
                                           (select c.name from public.categories c where c.id::text = k.key),
                                           'No category')
             when 'product' then coalesce((select pr.name from public.products pr where pr.id = k.key::uuid), a.item_name)
             when 'variant' then a.item_name || case when coalesce(a.variant_title, '') = '' then '' else ' · ' || a.variant_title end
           end as label,
           case p_by
             when 'register' then (select lo.name from public.locations lo where lo.id = a.location_id::uuid)
             when 'product' then coalesce((select c.name from public.categories c where c.id = a.category_id::uuid), '')
             when 'variant' then coalesce(a.sku, '')
           end as sub,
           case when p_by in ('product', 'variant') then a.product_type end as product_type,
           coalesce(a.sales, 0) as sales,
           coalesce(a.lines, 0) as lines,
           coalesce(a.items, 0) as items,
           coalesce(a.refunded_items, 0) as refunded_items,
           coalesce(a.gross, 0) as gross,
           coalesce(a.discounts, 0) as discounts,
           coalesce(a.tax, 0) as tax,
           coalesce(a.total, 0) as total,
           coalesce(a.refunded, 0) as refunded,
           coalesce(a.net, 0) as net,
           round(a.net / nullif(a.sales, 0), f.decimals) as avg_ticket
      from keys k
      cross join f
      left join a on a.key = k.key
  )
  select coalesce(jsonb_agg(to_jsonb(rows)
                            order by case when p_by in ('period', 'hour') then rows.key end,
                                     rows.net desc, rows.label), '[]'::jsonb)
    from rows;
$$;

create or replace function private.report_sales_by_period(p jsonb) returns jsonb
language sql stable security definer set search_path = ''
as $$ select private.report_sales_grouped(p, 'period'); $$;
create or replace function private.report_sales_by_hour(p jsonb) returns jsonb
language sql stable security definer set search_path = ''
as $$ select private.report_sales_grouped(p, 'hour'); $$;
create or replace function private.report_sales_by_location(p jsonb) returns jsonb
language sql stable security definer set search_path = ''
as $$ select private.report_sales_grouped(p, 'location'); $$;
create or replace function private.report_sales_by_register(p jsonb) returns jsonb
language sql stable security definer set search_path = ''
as $$ select private.report_sales_grouped(p, 'register'); $$;
create or replace function private.report_sales_by_staff(p jsonb) returns jsonb
language sql stable security definer set search_path = ''
as $$ select private.report_sales_grouped(p, 'staff'); $$;
create or replace function private.report_sales_by_category(p jsonb) returns jsonb
language sql stable security definer set search_path = ''
as $$ select private.report_sales_grouped(p, 'category'); $$;
create or replace function private.report_sales_by_product(p jsonb) returns jsonb
language sql stable security definer set search_path = ''
as $$ select private.report_sales_grouped(p, 'product'); $$;
create or replace function private.report_sales_by_variant(p jsonb) returns jsonb
language sql stable security definer set search_path = ''
as $$ select private.report_sales_grouped(p, 'variant'); $$;

-- Profit: revenue before tax, net of refunds; cost of what left the shelf
-- (sale_items.unit_cost x (quantity - units refunded back into stock)).
create or replace function private.report_profit_grouped(p jsonb, p_by text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  l as (select * from private.report_sale_lines(p)),
  a as (
    select case p_by
             when 'period' then private.report_bucket(l.local_day, f.grp)::text
             when 'category' then coalesce(l.category_id::text, '')
             when 'product' then l.product_id::text
           end as key,
           sum(l.quantity - l.refunded_qty) as quantity,
           sum((l.total - l.tax) - (l.refunded - l.refunded_tax)) as revenue,
           sum(round(l.unit_cost * (l.quantity - l.restocked_qty), f.decimals)) as cost,
           min(l.item_name) as item_name,
           min(l.category_id::text) as category_id
      from l cross join f
     group by 1
  ),
  keys as (
    select a.key from a
    union
    select b::text from f, private.report_buckets(f.date_from, f.date_to, f.grp) b where p_by = 'period'
  ),
  rows as (
    select k.key,
           case p_by
             when 'period' then k.key
             when 'category' then coalesce((select ct.path from public.category_tree ct where ct.id::text = k.key),
                                           (select c.name from public.categories c where c.id::text = k.key),
                                           'No category')
             when 'product' then coalesce((select pr.name from public.products pr where pr.id = k.key::uuid), a.item_name)
           end as label,
           case when p_by = 'product'
                then coalesce((select c.name from public.categories c where c.id = a.category_id::uuid), '') end as sub,
           coalesce(a.quantity, 0) as quantity,
           coalesce(a.revenue, 0) as revenue,
           coalesce(a.cost, 0) as cost,
           coalesce(a.revenue, 0) - coalesce(a.cost, 0) as margin,
           round((a.revenue - a.cost) * 100 / nullif(a.revenue, 0), 1) as margin_pct
      from keys k
      left join a on a.key = k.key
  )
  select coalesce(jsonb_agg(to_jsonb(rows)
                            order by case when p_by = 'period' then rows.key end, rows.margin desc, rows.label),
                  '[]'::jsonb)
    from rows;
$$;

create or replace function private.report_profit_by_period(p jsonb) returns jsonb
language sql stable security definer set search_path = ''
as $$ select private.report_profit_grouped(p, 'period'); $$;
create or replace function private.report_profit_by_product(p jsonb) returns jsonb
language sql stable security definer set search_path = ''
as $$ select private.report_profit_grouped(p, 'product'); $$;
create or replace function private.report_profit_by_category(p jsonb) returns jsonb
language sql stable security definer set search_path = ''
as $$ select private.report_profit_grouped(p, 'category'); $$;

-- -----------------------------------------------------------------------------
-- Tenders: payments (+), change (-) and refund payments (-) per method and currency.
-- Payments and change count on the sale's day, refunds on the refund's day. Staff = the
-- cashier / the person who refunded. Category filters don't apply.
-- -----------------------------------------------------------------------------

create or replace function private.report_tender_events(p jsonb)
returns table (kind text, method text, currency text, amount numeric, amount_base numeric, sale_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  s as (
    select s.id
      from public.sales s cross join f
     where s.completed_at >= f.start_at and s.completed_at < f.end_at
       and s.status in ('completed', 'refunded', 'partially_refunded')
       and s.deleted_at is null
       and private.has_location_access(s.location_id)
       and (f.location_id is null or s.location_id = f.location_id)
       and (f.staff_id is null or s.staff_id = f.staff_id)
  )
  select 'payment', sp.method, sp.currency, sp.amount, sp.amount_base, sp.sale_id
    from public.sale_payments sp join s on s.id = sp.sale_id cross join f
   where f.currency is null or sp.currency = f.currency
  union all
  select 'change', 'cash', sc.currency, sc.amount, sc.amount_base, sc.sale_id
    from public.sale_change sc join s on s.id = sc.sale_id cross join f
   where f.currency is null or sc.currency = f.currency
  union all
  select 'refund', rp.method, rp.currency, rp.amount, rp.amount_base, r.sale_id
    from public.refunds r
    join public.refund_payments rp on rp.refund_id = r.id
    cross join f
   where r.created_at >= f.start_at and r.created_at < f.end_at
     and r.deleted_at is null
     and private.has_location_access(r.location_id)
     and (f.location_id is null or r.location_id = f.location_id)
     and (f.staff_id is null or r.staff_id = f.staff_id)
     and (f.currency is null or rp.currency = f.currency);
$$;

-- Per method, in the base currency.
create or replace function private.report_sales_by_payment_method(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with e as (select * from private.report_tender_events(p)),
  f as (select private.base_decimals() as decimals),
  rows as (
    select e.method as key,
           initcap(e.method) as label,
           count(*) filter (where e.kind = 'payment') as payments,
           count(distinct e.sale_id) filter (where e.kind = 'payment') as sales,
           round(coalesce(sum(e.amount_base) filter (where e.kind = 'payment'), 0), f.decimals) as received,
           round(coalesce(sum(e.amount_base) filter (where e.kind = 'change'), 0), f.decimals) as change,
           round(coalesce(sum(e.amount_base) filter (where e.kind = 'refund'), 0), f.decimals) as refunded,
           round(coalesce(sum(case e.kind when 'payment' then e.amount_base else -e.amount_base end), 0),
                 f.decimals) as net
      from e cross join f
     group by e.method, f.decimals
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.net desc), '[]'::jsonb) from rows;
$$;

-- Per currency and method, in that currency (and its base value at the rates used).
create or replace function private.report_tenders(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with e as (select * from private.report_tender_events(p)),
  rows as (
    select e.currency || ':' || e.method as key,
           e.currency,
           e.method,
           count(*) filter (where e.kind = 'payment') as payments,
           coalesce(sum(e.amount) filter (where e.kind = 'payment'), 0) as received,
           coalesce(sum(e.amount) filter (where e.kind = 'change'), 0) as change,
           coalesce(sum(e.amount) filter (where e.kind = 'refund'), 0) as refunded,
           coalesce(sum(case e.kind when 'payment' then e.amount else -e.amount end), 0) as net,
           round(coalesce(sum(case e.kind when 'payment' then e.amount_base else -e.amount_base end), 0),
                 private.base_decimals()) as net_base
      from e
     group by e.currency, e.method
  )
  select coalesce(jsonb_agg(to_jsonb(rows)
                            order by (select c.is_base from public.currencies c
                                       where c.code = rows.currency and c.deleted_at is null limit 1) desc nulls last,
                                     rows.currency, rows.method), '[]'::jsonb)
    from rows;
$$;

-- -----------------------------------------------------------------------------
-- Discounts, voids, refunds (lists)
-- -----------------------------------------------------------------------------

create or replace function private.report_discounts(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  rows as (
    select s.id as key,
           s.id as sale_id,
           s.number,
           s.completed_at,
           lo.name as location,
           st.display_name as cashier,
           cl.full_name as client,
           s.subtotal,
           s.discount_total - s.cart_discount_amount as line_discounts,
           s.cart_discount_amount as cart_discount,
           s.discount_total as discounts,
           s.total,
           s.discount_reason as reason,
           ap.display_name as approved_by
      from public.sales s
      cross join f
      join public.locations lo on lo.id = s.location_id
      left join public.staff st on st.id = s.staff_id
      left join public.staff ap on ap.id = s.discount_approved_by
      left join public.clients cl on cl.id = s.client_id
     where s.completed_at >= f.start_at and s.completed_at < f.end_at
       and s.status in ('completed', 'refunded', 'partially_refunded')
       and s.deleted_at is null
       and s.discount_total > 0
       and private.has_location_access(s.location_id)
       and (f.location_id is null or s.location_id = f.location_id)
       and (f.staff_id is null or s.staff_id = f.staff_id)
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.completed_at desc), '[]'::jsonb) from rows;
$$;

create or replace function private.report_voids(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  rows as (
    select s.id as key,
           s.id as sale_id,
           s.number,
           s.completed_at,
           s.voided_at,
           lo.name as location,
           st.display_name as cashier,
           vb.display_name as voided_by,
           ap.display_name as approved_by,
           s.void_reason as reason,
           s.item_count as items,
           s.total
      from public.sales s
      cross join f
      join public.locations lo on lo.id = s.location_id
      left join public.staff st on st.id = s.staff_id
      left join public.staff vb on vb.id = s.voided_by
      left join public.staff ap on ap.id = s.void_approved_by
     where s.status = 'voided'
       and s.voided_at >= f.start_at and s.voided_at < f.end_at
       and s.deleted_at is null
       and private.has_location_access(s.location_id)
       and (f.location_id is null or s.location_id = f.location_id)
       and (f.staff_id is null or s.staff_id = f.staff_id or s.voided_by = f.staff_id)
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.voided_at desc), '[]'::jsonb) from rows;
$$;

create or replace function private.report_refunds(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  rows as (
    select r.id as key,
           r.id as refund_id,
           r.number,
           r.created_at,
           r.sale_id,
           s.number as sale_number,
           lo.name as location,
           st.display_name as staff,
           ap.display_name as approved_by,
           r.reason,
           (select coalesce(sum(ri.quantity), 0) from public.refund_items ri where ri.refund_id = r.id) as items,
           (select coalesce(sum(ri.quantity), 0) from public.refund_items ri
             where ri.refund_id = r.id and ri.restock) as restocked,
           r.total,
           r.tax_total as tax,
           r.paid_out,
           r.rounding,
           (select string_agg(distinct rp.method, ', ') from public.refund_payments rp
             where rp.refund_id = r.id) as methods
      from public.refunds r
      cross join f
      join public.sales s on s.id = r.sale_id
      join public.locations lo on lo.id = r.location_id
      left join public.staff st on st.id = r.staff_id
      left join public.staff ap on ap.id = r.approved_by
     where r.created_at >= f.start_at and r.created_at < f.end_at
       and r.deleted_at is null
       and private.has_location_access(r.location_id)
       and (f.location_id is null or r.location_id = f.location_id)
       and (f.staff_id is null or r.staff_id = f.staff_id)
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.created_at desc), '[]'::jsonb) from rows;
$$;

-- -----------------------------------------------------------------------------
-- Currency: rate history, rounding
-- -----------------------------------------------------------------------------

create or replace function private.report_rate_history(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  r as (
    select er.*,
           lag(er.rate) over (partition by er.currency_code order by er.effective_from, er.created_at) as previous_rate
      from public.exchange_rates er
     where er.deleted_at is null
  ),
  rows as (
    select r.id as key,
           r.effective_from,
           r.currency_code as currency,
           r.rate,
           r.previous_rate,
           round((r.rate - r.previous_rate) * 100 / nullif(r.previous_rate, 0), 2) as change_pct,
           st.display_name as set_by,
           r.note
      from r
      cross join f
      left join public.staff st on st.user_id = r.created_by
     where r.effective_from >= f.start_at and r.effective_from < f.end_at
       and (f.currency is null or r.currency_code = f.currency)
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.effective_from desc), '[]'::jsonb) from rows;
$$;

-- Cash rounding: + on a sale = the customer paid a little more (cash steps); + on a
-- refund = more was handed back. Net = what rounding left the business with.
create or replace function private.report_rounding(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  e as (
    select private.report_bucket((s.completed_at at time zone f.tz)::date, f.grp) as period,
           s.rounding as sale_rounding, 0::numeric as refund_rounding, (s.rounding <> 0) as rounded_sale
      from public.sales s cross join f
     where s.completed_at >= f.start_at and s.completed_at < f.end_at
       and s.status in ('completed', 'refunded', 'partially_refunded')
       and s.deleted_at is null
       and private.has_location_access(s.location_id)
       and (f.location_id is null or s.location_id = f.location_id)
       and (f.staff_id is null or s.staff_id = f.staff_id)
    union all
    select private.report_bucket((r.created_at at time zone f.tz)::date, f.grp), 0, r.rounding, false
      from public.refunds r cross join f
     where r.created_at >= f.start_at and r.created_at < f.end_at
       and r.deleted_at is null
       and private.has_location_access(r.location_id)
       and (f.location_id is null or r.location_id = f.location_id)
       and (f.staff_id is null or r.staff_id = f.staff_id)
  ),
  a as (
    select e.period,
           sum(e.sale_rounding) as sales_rounding,
           count(*) filter (where e.rounded_sale) as rounded_sales,
           sum(e.refund_rounding) as refunds_rounding
      from e group by e.period
  ),
  rows as (
    select b::text as key,
           b as period,
           coalesce(a.rounded_sales, 0) as rounded_sales,
           coalesce(a.sales_rounding, 0) as sales_rounding,
           coalesce(a.refunds_rounding, 0) as refunds_rounding,
           coalesce(a.sales_rounding, 0) - coalesce(a.refunds_rounding, 0) as net
      from f
      cross join private.report_buckets(f.date_from, f.date_to, f.grp) b
      left join a on a.period = b
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.period), '[]'::jsonb) from rows;
$$;

-- -----------------------------------------------------------------------------
-- Inventory (current stock; dates apply to transfer / count variance only)
-- -----------------------------------------------------------------------------

-- Stock value per location and category (on hand > 0 at today's average cost).
create or replace function private.report_stock_value(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  rows as (
    select lo.id::text || ':' || coalesce(pr.category_id::text, '') as key,
           lo.name as location,
           coalesce((select ct.path from public.category_tree ct where ct.id = pr.category_id),
                    (select c.name from public.categories c where c.id = pr.category_id),
                    'No category') as category,
           count(*) filter (where sl.on_hand > 0) as items,
           sum(greatest(sl.on_hand, 0)) as units,
           count(*) filter (where sl.on_hand < 0) as negative_items,
           round(sum(greatest(sl.on_hand, 0) * v.cost), f.decimals) as value
      from public.stock_levels sl
      cross join f
      join public.product_variants v on v.id = sl.variant_id
      join public.products pr on pr.id = v.product_id
      join public.locations lo on lo.id = sl.location_id
     where sl.on_hand <> 0
       and v.deleted_at is null and pr.deleted_at is null and lo.deleted_at is null
       and pr.type = 'product' and pr.track_stock
       and private.has_location_access(sl.location_id)
       and (f.location_id is null or sl.location_id = f.location_id)
       and (f.category_ids is null or pr.category_id = any (f.category_ids))
     group by lo.id, lo.name, pr.category_id, f.decimals
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.location, rows.value desc), '[]'::jsonb) from rows;
$$;

-- At or under the reorder point, or below zero.
create or replace function private.report_low_stock(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  rows as (
    select sl.id as key,
           v.id as variant_id,
           pr.id as product_id,
           case when v.title = '' then pr.name else pr.name || ' · ' || v.title end as label,
           v.sku,
           coalesce((select c.name from public.categories c where c.id = pr.category_id), '') as category,
           lo.name as location,
           sl.on_hand,
           sl.reorder_point,
           sl.reorder_qty,
           case when sl.on_hand < 0 then 'negative' when sl.on_hand = 0 then 'out' else 'low' end as status,
           sl.last_movement_at
      from public.stock_levels sl
      cross join f
      join public.product_variants v on v.id = sl.variant_id
      join public.products pr on pr.id = v.product_id
      join public.locations lo on lo.id = sl.location_id
     where (sl.on_hand < 0 or (sl.reorder_point is not null and sl.on_hand <= sl.reorder_point))
       and v.deleted_at is null and pr.deleted_at is null and lo.deleted_at is null
       and v.is_active and pr.is_active and lo.is_active
       and pr.type = 'product' and pr.track_stock
       and private.has_location_access(sl.location_id)
       and (f.location_id is null or sl.location_id = f.location_id)
       and (f.category_ids is null or pr.category_id = any (f.category_ids))
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.on_hand - coalesce(rows.reorder_point, 0), rows.label),
                  '[]'::jsonb)
    from rows;
$$;

-- In stock for longer than `days` with no sale (or service use) in that time.
create or replace function private.report_dead_stock(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  rows as (
    select sl.id as key,
           v.id as variant_id,
           pr.id as product_id,
           case when v.title = '' then pr.name else pr.name || ' · ' || v.title end as label,
           v.sku,
           coalesce((select c.name from public.categories c where c.id = pr.category_id), '') as category,
           lo.name as location,
           sl.on_hand,
           case when private.report_sees_cost() then round(sl.on_hand * v.cost, f.decimals) end as value,
           ls.last_sold_at,
           (private.local_date(now()) - private.local_date(ls.last_sold_at)) as days_since_sale,
           fm.first_at as in_stock_since
      from public.stock_levels sl
      cross join f
      join public.product_variants v on v.id = sl.variant_id
      join public.products pr on pr.id = v.product_id
      join public.locations lo on lo.id = sl.location_id
      left join lateral (
        select max(m.created_at) as last_sold_at
          from public.stock_movements m
         where m.variant_id = sl.variant_id and m.location_id = sl.location_id
           and m.type in ('sale', 'service_consumption')
      ) ls on true
      left join lateral (
        select min(m.created_at) as first_at
          from public.stock_movements m
         where m.variant_id = sl.variant_id and m.location_id = sl.location_id
      ) fm on true
     where sl.on_hand > 0
       and v.deleted_at is null and pr.deleted_at is null and lo.deleted_at is null
       and pr.type = 'product' and pr.track_stock
       and fm.first_at < now() - make_interval(days => f.days)
       and (ls.last_sold_at is null or ls.last_sold_at < now() - make_interval(days => f.days))
       and private.has_location_access(sl.location_id)
       and (f.location_id is null or sl.location_id = f.location_id)
       and (f.category_ids is null or pr.category_id = any (f.category_ids))
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.last_sold_at nulls first, rows.label), '[]'::jsonb)
    from rows;
$$;

-- Received transfers whose lines didn't arrive as sent (value at the sent cost).
create or replace function private.report_transfer_variance(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  rows as (
    select i.id as key,
           t.id as transfer_id,
           t.number,
           t.received_at,
           fl.name as from_location,
           tl.name as to_location,
           case when v.title = '' then pr.name else pr.name || ' · ' || v.title end as label,
           v.sku,
           i.quantity as sent,
           i.quantity_received as received,
           i.quantity_received - i.quantity as difference,
           case when private.report_sees_cost() then round((i.quantity_received - i.quantity) * coalesce(
             (select m.unit_cost from public.stock_movements m
               where m.reference_type = 'stock_transfer' and m.reference_id = t.id
                 and m.variant_id = i.variant_id and m.type = 'transfer_out'
               order by m.created_at limit 1), v.cost), f.decimals) end as value,
           t.receive_note as note
      from public.stock_transfers t
      cross join f
      join public.stock_transfer_items i on i.transfer_id = t.id and i.deleted_at is null
      join public.product_variants v on v.id = i.variant_id
      join public.products pr on pr.id = v.product_id
      join public.locations fl on fl.id = t.from_location_id
      join public.locations tl on tl.id = t.to_location_id
     where t.status = 'received' and t.deleted_at is null
       and t.received_at >= f.start_at and t.received_at < f.end_at
       and i.quantity_received is distinct from i.quantity
       and (private.has_location_access(t.from_location_id) or private.has_location_access(t.to_location_id))
       and (f.location_id is null or f.location_id in (t.from_location_id, t.to_location_id))
       and (f.category_ids is null or pr.category_id = any (f.category_ids))
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.received_at desc, rows.label), '[]'::jsonb) from rows;
$$;

-- Posted counts: what was found against what was expected (full counts zero what wasn't
-- counted). Value from the posted correction.
create or replace function private.report_count_variance(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  rows as (
    select i.id as key,
           c.id as count_id,
           c.number,
           c.posted_at,
           lo.name as location,
           c.scope,
           case when v.title = '' then pr.name else pr.name || ' · ' || v.title end as label,
           v.sku,
           coalesce(i.expected_qty, 0) as expected,
           coalesce(i.counted_qty, 0) as counted,
           coalesce(i.counted_qty, 0) - coalesce(i.expected_qty, 0) as difference,
           case when private.report_sees_cost() then round(
             (coalesce(i.counted_qty, 0) - coalesce(i.expected_qty, 0)) * coalesce(
               (select m.unit_cost from public.stock_movements m
                 where m.reference_type = 'stock_count' and m.reference_id = c.id and m.variant_id = i.variant_id
                 order by m.created_at limit 1), v.cost), f.decimals) end as value
      from public.stock_counts c
      cross join f
      join public.stock_count_items i on i.count_id = c.id and i.deleted_at is null
      join public.product_variants v on v.id = i.variant_id
      join public.products pr on pr.id = v.product_id
      join public.locations lo on lo.id = c.location_id
     where c.status = 'posted' and c.deleted_at is null
       and c.posted_at >= f.start_at and c.posted_at < f.end_at
       and (i.counted_qty is not null or c.scope = 'full')
       and coalesce(i.counted_qty, 0) <> coalesce(i.expected_qty, 0)
       and private.has_location_access(c.location_id)
       and (f.location_id is null or c.location_id = f.location_id)
       and (f.category_ids is null or pr.category_id = any (f.category_ids))
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.posted_at desc, rows.label), '[]'::jsonb) from rows;
$$;

-- -----------------------------------------------------------------------------
-- Purchasing
-- -----------------------------------------------------------------------------

-- Orders placed and not fully received (dates don't apply). Prices for people who may see them.
create or replace function private.report_open_purchase_orders(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  rows as (
    select po.id as key,
           po.id as purchase_order_id,
           po.number,
           su.name as supplier,
           lo.name as location,
           po.status,
           po.ordered_at,
           po.expected_at,
           (po.expected_at is not null and po.expected_at < private.local_date(now())) as overdue,
           sum(i.quantity) as ordered,
           sum(least(i.quantity_received, i.quantity)) as received,
           sum(greatest(i.quantity - i.quantity_received, 0)) as outstanding,
           po.currency,
           case when private.report_sees_purchase_cost()
                then sum(greatest(i.quantity - i.quantity_received, 0) * i.unit_cost) end as outstanding_value,
           case when private.report_sees_purchase_cost()
                then round(sum(greatest(i.quantity - i.quantity_received, 0) * i.unit_cost) / po.exchange_rate,
                           f.decimals) end as outstanding_base
      from public.purchase_orders po
      cross join f
      join public.suppliers su on su.id = po.supplier_id
      join public.locations lo on lo.id = po.location_id
      join public.purchase_order_items i on i.purchase_order_id = po.id and i.deleted_at is null
     where po.status in ('ordered', 'partially_received')
       and po.deleted_at is null
       and private.has_location_access(po.location_id)
       and (f.location_id is null or po.location_id = f.location_id)
     group by po.id, su.name, lo.name, f.decimals
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.expected_at nulls last, rows.ordered_at), '[]'::jsonb)
    from rows;
$$;

-- Orders placed in the period: what came in against what was ordered.
create or replace function private.report_received_vs_ordered(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  rows as (
    select po.id as key,
           po.id as purchase_order_id,
           po.number,
           su.name as supplier,
           lo.name as location,
           po.status,
           po.ordered_at,
           sum(i.quantity) as ordered,
           sum(i.quantity_received) as received,
           round(sum(least(i.quantity_received, i.quantity)) * 100 / nullif(sum(i.quantity), 0), 1) as fill_pct,
           case when private.report_sees_purchase_cost()
                then round(sum(i.quantity * i.unit_cost) / po.exchange_rate, f.decimals) end as ordered_base,
           case when private.report_sees_purchase_cost()
                then (select round(coalesce(sum(ri.quantity * ri.unit_cost_base), 0), f.decimals)
                        from public.purchase_receipts pr
                        join public.purchase_receipt_items ri on ri.receipt_id = pr.id and ri.deleted_at is null
                       where pr.purchase_order_id = po.id and pr.deleted_at is null) end as received_base
      from public.purchase_orders po
      cross join f
      join public.suppliers su on su.id = po.supplier_id
      join public.locations lo on lo.id = po.location_id
      join public.purchase_order_items i on i.purchase_order_id = po.id and i.deleted_at is null
     where po.status not in ('draft', 'cancelled')
       and po.deleted_at is null
       and po.ordered_at >= f.start_at and po.ordered_at < f.end_at
       and private.has_location_access(po.location_id)
       and (f.location_id is null or po.location_id = f.location_id)
     group by po.id, su.name, lo.name, f.decimals
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.ordered_at desc), '[]'::jsonb) from rows;
$$;

-- Receipts less returns per supplier and invoice currency.
create or replace function private.report_supplier_spend(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  e as (
    select r.supplier_id, r.currency, r.id as receipt_id, null::uuid as return_id,
           ri.quantity, ri.quantity * ri.unit_cost as amount, ri.quantity * ri.unit_cost_base as amount_base
      from public.purchase_receipts r
      cross join f
      join public.purchase_receipt_items ri on ri.receipt_id = r.id and ri.deleted_at is null
     where r.deleted_at is null
       and r.created_at >= f.start_at and r.created_at < f.end_at
       and private.has_location_access(r.location_id)
       and (f.location_id is null or r.location_id = f.location_id)
       and (f.currency is null or r.currency = f.currency)
    union all
    select r.supplier_id, r.currency, null, r.id,
           -ri.quantity, -(ri.quantity * ri.unit_cost), -(ri.quantity * ri.unit_cost_base)
      from public.purchase_returns r
      cross join f
      join public.purchase_return_items ri on ri.return_id = r.id and ri.deleted_at is null
     where r.deleted_at is null
       and r.created_at >= f.start_at and r.created_at < f.end_at
       and private.has_location_access(r.location_id)
       and (f.location_id is null or r.location_id = f.location_id)
       and (f.currency is null or r.currency = f.currency)
  ),
  rows as (
    select e.supplier_id::text || ':' || e.currency as key,
           e.supplier_id,
           su.name as supplier,
           e.currency,
           count(distinct e.receipt_id) as receipts,
           coalesce(sum(e.quantity) filter (where e.receipt_id is not null), 0) as units,
           coalesce(sum(e.amount) filter (where e.receipt_id is not null), 0) as received,
           coalesce(-sum(e.amount) filter (where e.return_id is not null), 0) as returned,
           sum(e.amount) as net,
           round(sum(e.amount_base), f.decimals) as net_base
      from e
      cross join f
      join public.suppliers su on su.id = e.supplier_id
     group by e.supplier_id, su.name, e.currency, f.decimals
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.net_base desc), '[]'::jsonb) from rows;
$$;

-- -----------------------------------------------------------------------------
-- Clients
-- -----------------------------------------------------------------------------

create or replace function private.report_top_clients(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  rows as (
    select c.id as key,
           c.id as client_id,
           c.full_name as client,
           c.phone,
           count(*) as visits,
           sum(s.total - s.refunded_total) as net,
           round(sum(s.total - s.refunded_total) / count(*), f.decimals) as avg_ticket,
           max(s.completed_at) as last_visit,
           c.total_spent as lifetime_spent,
           c.visit_count as lifetime_visits
      from public.sales s
      cross join f
      join public.clients c on c.id = s.client_id
     where s.completed_at >= f.start_at and s.completed_at < f.end_at
       and s.status in ('completed', 'refunded', 'partially_refunded')
       and s.deleted_at is null
       and private.has_location_access(s.location_id)
       and (f.location_id is null or s.location_id = f.location_id)
     group by c.id, f.decimals
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.net desc, rows.client), '[]'::jsonb) from rows;
$$;

-- Per period: clients buying for the first time ever vs clients who bought before, and walk-ins.
create or replace function private.report_new_vs_returning(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  s as (
    select s.client_id,
           private.report_bucket((s.completed_at at time zone f.tz)::date, f.grp) as period,
           s.total - s.refunded_total as net
      from public.sales s cross join f
     where s.completed_at >= f.start_at and s.completed_at < f.end_at
       and s.status in ('completed', 'refunded', 'partially_refunded')
       and s.deleted_at is null
       and private.has_location_access(s.location_id)
       and (f.location_id is null or s.location_id = f.location_id)
  ),
  firsts as (
    select x.client_id,
           private.report_bucket((min(x.completed_at) at time zone (select f.tz from f))::date,
                                 (select f.grp from f)) as first_period
      from public.sales x
     where x.client_id in (select s.client_id from s where s.client_id is not null)
       and x.status in ('completed', 'refunded', 'partially_refunded')
       and x.deleted_at is null
     group by x.client_id
  ),
  a as (
    select s.period,
           count(*) filter (where s.client_id is null) as walk_in_sales,
           count(*) filter (where s.client_id is not null) as client_sales,
           count(distinct s.client_id) filter (where fi.first_period = s.period) as new_clients,
           count(distinct s.client_id) filter (where fi.first_period < s.period) as returning_clients,
           coalesce(sum(s.net) filter (where fi.first_period = s.period), 0) as new_net,
           coalesce(sum(s.net) filter (where fi.first_period < s.period), 0) as returning_net,
           coalesce(sum(s.net) filter (where s.client_id is null), 0) as walk_in_net
      from s left join firsts fi on fi.client_id = s.client_id
     group by s.period
  ),
  rows as (
    select b::text as key,
           b as period,
           coalesce(a.new_clients, 0) as new_clients,
           coalesce(a.returning_clients, 0) as returning_clients,
           coalesce(a.client_sales, 0) as client_sales,
           coalesce(a.walk_in_sales, 0) as walk_in_sales,
           coalesce(a.new_net, 0) as new_net,
           coalesce(a.returning_net, 0) as returning_net,
           coalesce(a.walk_in_net, 0) as walk_in_net
      from f
      cross join private.report_buckets(f.date_from, f.date_to, f.grp) b
      left join a on a.period = b
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.period), '[]'::jsonb) from rows;
$$;

-- Clients who bought before but not in the last `days` days (all locations; dates don't apply).
create or replace function private.report_lapsed_clients(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  rows as (
    select c.id as key,
           c.id as client_id,
           c.full_name as client,
           c.phone,
           c.email,
           c.visit_count as visits,
           c.total_spent,
           c.avg_ticket,
           c.last_visit_at,
           private.local_date(now()) - private.local_date(c.last_visit_at) as days_since,
           c.sms_consent,
           c.whatsapp_consent,
           c.email_consent
      from public.clients c
      cross join f
     where c.deleted_at is null
       and c.visit_count > 0
       and c.last_visit_at < now() - make_interval(days => f.days)
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.total_spent desc, rows.client), '[]'::jsonb) from rows;
$$;

-- -----------------------------------------------------------------------------
-- Staff
-- -----------------------------------------------------------------------------

-- Commission ledger per person (earned_at in the period).
create or replace function private.report_commissions(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  rows as (
    select e.staff_id as key,
           e.staff_id,
           st.display_name as staff,
           count(*) filter (where e.kind in ('sale', 'reassign_in')) as lines,
           coalesce(sum(e.base_amount), 0) as sales,
           coalesce(sum(e.amount) filter (where e.amount > 0), 0) as earned,
           coalesce(sum(e.amount) filter (where e.amount < 0), 0) as reversed,
           coalesce(sum(e.amount), 0) as net,
           coalesce(sum(e.amount) filter (where pr.id is not null and pr.status = 'paid'), 0) as paid,
           coalesce(sum(e.amount) filter (where pr.id is null or pr.status <> 'paid'), 0) as unpaid
      from public.commission_entries e
      cross join f
      join public.staff st on st.id = e.staff_id
      left join public.payroll_runs pr on pr.id = e.payroll_run_id and pr.deleted_at is null
     where e.earned_at >= f.start_at and e.earned_at < f.end_at
       and private.has_location_access(e.location_id)
       and (f.location_id is null or e.location_id = f.location_id)
       and (f.staff_id is null or e.staff_id = f.staff_id)
     group by e.staff_id, st.display_name
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.net desc, rows.staff), '[]'::jsonb) from rows;
$$;

-- Hours per person: closed shifts by the local day they started, overtime by the business rule
-- (days or Monday-Sunday weeks inside the period). Open shifts are counted, not timed.
create or replace function private.report_hours(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  b as (select bu.overtime_period, bu.overtime_after_hours from public.business bu where bu.singleton),
  e as (
    select t.staff_id,
           (t.clock_in at time zone f.tz)::date as day,
           t.clock_out is null as open,
           case when t.clock_out is not null then private.worked_minutes(t.clock_in, t.clock_out, t.breaks) end as minutes
      from public.time_entries t
      cross join f
     where t.deleted_at is null
       and t.clock_in >= f.start_at and t.clock_in < f.end_at
       and private.has_location_access(t.location_id)
       and (f.location_id is null or t.location_id = f.location_id)
       and (f.staff_id is null or t.staff_id = f.staff_id)
  ),
  d as (
    select e.staff_id, e.day, sum(e.minutes) as minutes
      from e where not e.open group by e.staff_id, e.day
  ),
  per as (
    select st.id as staff_id,
           st.display_name as staff,
           (select count(*) from e where e.staff_id = st.id and not e.open) as shifts,
           (select count(*) from e where e.staff_id = st.id and e.open) as open_shifts,
           (select count(*) from d where d.staff_id = st.id) as days,
           coalesce((select sum(d.minutes) from d where d.staff_id = st.id), 0) as minutes,
           private.split_overtime(
             coalesce((select jsonb_agg(jsonb_build_object('date', d.day, 'minutes', d.minutes) order by d.day)
                         from d where d.staff_id = st.id), '[]'::jsonb),
             b.overtime_period, b.overtime_after_hours) as split
      from public.staff st
      cross join b
     where st.id in (select e.staff_id from e)
  ),
  rows as (
    select per.staff_id as key,
           per.staff_id,
           per.staff,
           per.shifts,
           per.open_shifts,
           per.days,
           per.minutes,
           round(per.minutes / 60.0, 2) as hours,
           round(coalesce((per.split ->> 'regular')::numeric, 0) / 60.0, 2) as regular_hours,
           round(coalesce((per.split ->> 'overtime')::numeric, 0) / 60.0, 2) as overtime_hours
      from per
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.minutes desc, rows.staff), '[]'::jsonb) from rows;
$$;

-- Paid payroll runs (paid in the period): base-currency totals and the net per pay currency.
create or replace function private.report_payroll_summary(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  rows as (
    select pr.id as key,
           pr.id as run_id,
           pr.number,
           pr.period_start,
           pr.period_end,
           pr.paid_at,
           pr.staff_count,
           coalesce(sum(pl.base_pay + pl.hours_pay), 0) as base_pay,
           coalesce(sum(pl.overtime_pay), 0) as overtime_pay,
           coalesce(sum(pl.commissions), 0) as commissions,
           coalesce(sum(pl.bonuses), 0) as bonuses,
           coalesce(sum(pl.deductions), 0) as deductions,
           coalesce(sum(pl.advances), 0) as advances,
           pr.gross_total as gross,
           pr.net_total as net,
           pr.totals,
           (select string_agg(private.report_amount_text((t ->> 'amount')::numeric, t ->> 'currency'), ' · '
                              order by t ->> 'currency')
              from jsonb_array_elements(pr.totals) t) as paid_in
      from public.payroll_runs pr
      cross join f
      left join public.payroll_lines pl on pl.run_id = pr.id and pl.deleted_at is null
     where pr.status = 'paid'
       and pr.deleted_at is null
       and pr.paid_at >= f.start_at and pr.paid_at < f.end_at
     group by pr.id
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.period_start desc), '[]'::jsonb) from rows;
$$;

-- -----------------------------------------------------------------------------
-- Cash
-- -----------------------------------------------------------------------------

-- Register sessions opened in the period, one row per currency in the drawer.
-- Closed sessions show what was expected / counted at close; open ones what's expected now.
create or replace function private.report_register_sessions(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  rows as (
    select rs.id::text || ':' || k.currency as key,
           rs.id as session_id,
           rs.number,
           rg.name as register,
           lo.name as location,
           rs.status,
           rs.opened_at,
           so.display_name as opened_by,
           rs.closed_at,
           sc.display_name as closed_by,
           k.currency,
           k.opening_float,
           k.cash_sales,
           k.change_given,
           k.cash_refunds,
           k.cash_in,
           k.cash_out,
           coalesce(rc.expected, k.expected) as expected,
           rc.counted,
           rc.difference
      from public.register_sessions rs
      cross join f
      join public.registers rg on rg.id = rs.register_id
      join public.locations lo on lo.id = rs.location_id
      left join public.staff so on so.id = rs.opened_by
      left join public.staff sc on sc.id = rs.closed_by
      cross join lateral private.session_cash(rs.id) k
      left join public.register_session_currencies rc on rc.session_id = rs.id and rc.currency = k.currency
     where rs.deleted_at is null
       and rs.opened_at >= f.start_at and rs.opened_at < f.end_at
       and private.has_location_access(rs.location_id)
       and (f.location_id is null or rs.location_id = f.location_id)
       and (f.staff_id is null or f.staff_id in (rs.opened_by, rs.closed_by))
       and (f.currency is null or k.currency = f.currency)
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.opened_at desc, rows.currency), '[]'::jsonb) from rows;
$$;

-- Over / short per location and currency, for sessions closed in the period.
create or replace function private.report_cash_over_short(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  rows as (
    select lo.id::text || ':' || rc.currency as key,
           lo.name as location,
           rc.currency,
           count(distinct rs.id) as sessions,
           count(*) filter (where rc.difference > 0) as sessions_over,
           count(*) filter (where rc.difference < 0) as sessions_short,
           coalesce(sum(rc.expected), 0) as expected,
           coalesce(sum(rc.counted), 0) as counted,
           coalesce(sum(rc.difference) filter (where rc.difference > 0), 0) as over,
           coalesce(sum(rc.difference) filter (where rc.difference < 0), 0) as short,
           coalesce(sum(rc.difference), 0) as net
      from public.register_sessions rs
      cross join f
      join public.register_session_currencies rc on rc.session_id = rs.id and rc.deleted_at is null
      join public.locations lo on lo.id = rs.location_id
     where rs.status = 'closed'
       and rs.deleted_at is null
       and rs.closed_at >= f.start_at and rs.closed_at < f.end_at
       and rc.counted is not null
       and private.has_location_access(rs.location_id)
       and (f.location_id is null or rs.location_id = f.location_id)
       and (f.staff_id is null or f.staff_id in (rs.opened_by, rs.closed_by))
       and (f.currency is null or rc.currency = f.currency)
     group by lo.id, lo.name, rc.currency
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.location, rows.currency), '[]'::jsonb) from rows;
$$;

-- -----------------------------------------------------------------------------
-- Tax collected per period and rate: sales on their day, refunds on the refund's day.
-- -----------------------------------------------------------------------------

create or replace function private.report_tax_collected(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  e as (
    select private.report_bucket(l.local_day, f.grp) as period, l.tax_rate,
           l.total - l.tax as sales_ex_tax, l.tax, 0::numeric as refunded_ex_tax, 0::numeric as refunded_tax
      from private.report_sale_lines(p) l cross join f
    union all
    select private.report_bucket((r.created_at at time zone f.tz)::date, f.grp), i.tax_rate,
           0, 0, ri.amount - ri.tax_amount, ri.tax_amount
      from public.refunds r
      cross join f
      join public.refund_items ri on ri.refund_id = r.id
      join public.sale_items i on i.id = ri.sale_item_id
      join public.products pr on pr.id = i.product_id
     where r.created_at >= f.start_at and r.created_at < f.end_at
       and r.deleted_at is null
       and private.has_location_access(r.location_id)
       and (f.location_id is null or r.location_id = f.location_id)
       and (f.staff_id is null or i.staff_id = f.staff_id)
       and (f.category_ids is null or pr.category_id = any (f.category_ids))
  ),
  rows as (
    select e.period::text || ':' || coalesce(e.tax_rate::text, '') as key,
           e.period,
           e.tax_rate,
           case when e.tax_rate is null then 'No tax' else trim_scale(e.tax_rate)::text || '%' end as rate_label,
           sum(e.sales_ex_tax) as sales_ex_tax,
           sum(e.tax) as tax,
           sum(e.refunded_ex_tax) as refunded_ex_tax,
           sum(e.refunded_tax) as refunded_tax,
           sum(e.tax) - sum(e.refunded_tax) as net_tax
      from e
     group by e.period, e.tax_rate
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.period, rows.tax_rate nulls first), '[]'::jsonb) from rows;
$$;

-- -----------------------------------------------------------------------------
-- Running reports: permission check, dispatch, sorting, paging, totals, CSV
-- -----------------------------------------------------------------------------

-- Rows with numbers trimmed of trailing zeros (5.0000 -> 5).
create or replace function private.report_trim(p_rows jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce((
    select jsonb_agg((select jsonb_object_agg(e.key,
                               case when jsonb_typeof(e.value) = 'number'
                                    then to_jsonb(trim_scale((e.value #>> '{}')::numeric))
                                    else e.value end)
                        from jsonb_each(x.r) e) order by x.ord)
      from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) with ordinality x(r, ord)), '[]'::jsonb);
$$;

-- All rows of a report the caller may run, numbers trimmed of trailing zeros.
create or replace function private.report_rows(p_report text, p_filters jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if p_report is null or not (private.report_permissions() ? p_report) then
    raise exception using errcode = '22023', message = format('Unknown report: %s', coalesce(p_report, ''));
  end if;
  if not private.can_run_report(p_report) then
    raise exception using errcode = '42501', message = 'You don''t have access to this report.';
  end if;

  execute format('select private.%I($1)', 'report_' || p_report) into v_rows using coalesce(p_filters, '{}'::jsonb);

  return private.report_trim(v_rows);
end;
$$;

-- Rows in order: by `sort` (numbers as numbers, nulls last), then the report's own order.
create or replace function private.report_sorted(p_rows jsonb, p_sort text, p_desc boolean)
returns table (n bigint, r jsonb)
language sql
immutable
set search_path = ''
as $$
  select row_number() over (order by
           case when not p_desc and jsonb_typeof(x.r -> p_sort) = 'number' then (x.r ->> p_sort)::numeric end asc nulls last,
           case when not p_desc then x.r ->> p_sort end asc nulls last,
           case when p_desc and jsonb_typeof(x.r -> p_sort) = 'number' then (x.r ->> p_sort)::numeric end desc nulls last,
           case when p_desc then x.r ->> p_sort end desc nulls last,
           x.ord),
         x.r
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) with ordinality x(r, ord);
$$;

-- p_params: { filters, sort, desc, offset (0), limit (100, at most 5000), totals: [keys to add up] }
-- Returns { total: row count, totals: { key: sum }, rows: [...] }.
create or replace function public.run_report(p_report text, p_params jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_params jsonb := coalesce(p_params, '{}'::jsonb);
  v_rows jsonb := private.report_rows(p_report, v_params -> 'filters');
  v_offset integer;
  v_limit integer;
  v_desc boolean;
  v_totals jsonb;
  v_page jsonb;
begin
  begin
    v_offset := greatest(coalesce((v_params ->> 'offset')::integer, 0), 0);
    v_limit := least(greatest(coalesce((v_params ->> 'limit')::integer, 100), 1), 5000);
    v_desc := coalesce((v_params ->> 'desc')::boolean, false);
  exception when others then
    raise exception using errcode = '22023', message = 'Paging or sorting isn''t valid.';
  end;

  select coalesce(jsonb_object_agg(t.k, t.total), '{}'::jsonb) into v_totals
    from (
      select k.k, coalesce(sum((x.r ->> k.k)::numeric) filter (where jsonb_typeof(x.r -> k.k) = 'number'), 0) as total
        from jsonb_array_elements_text(
               case when jsonb_typeof(v_params -> 'totals') = 'array' then v_params -> 'totals' else '[]'::jsonb end) k(k)
        left join jsonb_array_elements(v_rows) x(r) on true
       group by k.k
    ) t;

  select coalesce(jsonb_agg(s.r order by s.n), '[]'::jsonb) into v_page
    from private.report_sorted(v_rows, v_params ->> 'sort', v_desc) s
   where s.n > v_offset and s.n <= v_offset + v_limit;

  return jsonb_build_object('total', jsonb_array_length(v_rows), 'totals', v_totals, 'rows', v_page);
end;
$$;

-- A CSV cell: quoted when needed; text that a spreadsheet would run as a formula gets a '.
create or replace function private.csv_cell(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
           when p_text is null then ''
           else (with t as (select case when p_text ~ '^[=+\-@\t\r]' then '''' || p_text else p_text end as v)
                 select case when t.v ~ '[",\r\n]' then '"' || replace(t.v, '"', '""') || '"' else t.v end from t)
         end;
$$;

create or replace function private.report_csv_value(p_value jsonb, p_type text, p_tz text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
           when p_value is null or jsonb_typeof(p_value) = 'null' then ''
           when jsonb_typeof(p_value) = 'number' then p_value #>> '{}'
           when jsonb_typeof(p_value) = 'boolean' then case when (p_value #>> '{}')::boolean then 'yes' else 'no' end
           when p_type = 'datetime' then to_char((p_value #>> '{}')::timestamptz at time zone p_tz, 'YYYY-MM-DD HH24:MI')
           when jsonb_typeof(p_value) = 'string' then private.csv_cell(p_value #>> '{}')
           else private.csv_cell(p_value::text)
         end;
$$;

-- The whole filtered result as CSV (UTF-8 BOM, CRLF), in the order asked for.
-- p_params: { filters, sort, desc, columns: [{ key, label, type (datetime | ...) }] }
create or replace function public.report_csv(p_report text, p_params jsonb default '{}'::jsonb)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_params jsonb := coalesce(p_params, '{}'::jsonb);
  v_columns jsonb := v_params -> 'columns';
  v_rows jsonb := private.report_rows(p_report, v_params -> 'filters');
  v_tz text := private.business_timezone();
  v_desc boolean;
  v_header text;
  v_body text;
begin
  if jsonb_typeof(v_columns) is distinct from 'array' or jsonb_array_length(v_columns) = 0 then
    raise exception using errcode = '22023', message = 'Pick the columns to export.';
  end if;
  begin
    v_desc := coalesce((v_params ->> 'desc')::boolean, false);
  exception when others then
    raise exception using errcode = '22023', message = 'Sorting isn''t valid.';
  end;

  select string_agg(private.csv_cell(coalesce(c.c ->> 'label', c.c ->> 'key')), ',' order by c.ord)
    into v_header
    from jsonb_array_elements(v_columns) with ordinality c(c, ord);

  select string_agg(
           (select string_agg(private.report_csv_value(s.r -> (c.c ->> 'key'), c.c ->> 'type', v_tz), ','
                              order by c.ord)
              from jsonb_array_elements(v_columns) with ordinality c(c, ord)),
           E'\r\n' order by s.n)
    into v_body
    from private.report_sorted(v_rows, v_params ->> 'sort', v_desc) s;

  return E'\uFEFF' || v_header || E'\r\n' || coalesce(v_body || E'\r\n', '');
end;
$$;

create or replace function public.available_reports()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(k order by k), '{}')
    from jsonb_object_keys(private.report_permissions()) k
   where private.can_run_report(k);
$$;

-- -----------------------------------------------------------------------------
-- Dashboard: today's sales, live tills, current rates, low stock, top sellers.
-- Each part is there only for people who may see it. p_location_id null = every
-- location the caller works at.
-- -----------------------------------------------------------------------------

create or replace function public.dashboard(p_location_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb := '{}'::jsonb;
  v_today date := private.local_date(now());
  v_dec integer := private.base_decimals();
  v_sales boolean := private.has_permission('reports.view') or private.has_permission('reports.financial')
                     or private.has_permission('sales.view_all');
  v_filters jsonb;
begin
  if not private.has_permission('dashboard.view') then
    raise exception using errcode = '42501', message = 'Missing permission: dashboard.view';
  end if;
  if p_location_id is not null and not private.has_location_access(p_location_id) then
    raise exception using errcode = '42501', message = 'You don''t work at that location.';
  end if;

  v_result := v_result || jsonb_build_object(
    'today', v_today,
    'currency', private.base_currency(),
    'rates', coalesce((
      select jsonb_agg(jsonb_build_object(
               'code', r.code, 'symbol', r.symbol, 'rate', trim_scale(r.rate), 'effective_from', r.effective_from,
               'set_by', (select st.display_name from public.staff st where st.user_id = r.set_by))
             order by r.code)
        from public.current_exchange_rates r
       where not r.is_base), '[]'::jsonb));

  if v_sales then
    -- today, yesterday, and the last 14 days, from the sales lines (voided sales left out)
    v_filters := jsonb_build_object('from', v_today - 13, 'to', v_today, 'location_id', p_location_id);
    v_result := v_result || jsonb_build_object(
      'sales', (
        with l as (select * from private.report_sale_lines(v_filters))
        select jsonb_build_object(
          'today', jsonb_build_object(
            'sales', count(distinct l.sale_id) filter (where l.local_day = v_today),
            'items', coalesce(trim_scale(sum(l.quantity) filter (where l.local_day = v_today)), 0),
            'net', coalesce(trim_scale(sum(l.total - l.refunded) filter (where l.local_day = v_today)), 0),
            'discounts', coalesce(trim_scale(sum(l.discount) filter (where l.local_day = v_today)), 0)),
          'yesterday', jsonb_build_object(
            'sales', count(distinct l.sale_id) filter (where l.local_day = v_today - 1),
            'net', coalesce(trim_scale(sum(l.total - l.refunded) filter (where l.local_day = v_today - 1)), 0)),
          'days', (select jsonb_agg(jsonb_build_object(
                            'day', d::date,
                            'net', coalesce((select trim_scale(sum(x.total - x.refunded)) from l x where x.local_day = d::date), 0),
                            'sales', (select count(distinct x.sale_id) from l x where x.local_day = d::date))
                          order by d)
                     from generate_series((v_today - 13)::timestamp, v_today::timestamp, interval '1 day') d),
          'hours', (select jsonb_agg(jsonb_build_object(
                             'hour', h,
                             'net', coalesce((select trim_scale(sum(x.total - x.refunded)) from l x
                                               where x.local_day = v_today and x.local_hour = h), 0))
                           order by h)
                      from generate_series(0, 23) h))
          from l),
      'refunds_today', (
        select jsonb_build_object('count', count(*), 'total', coalesce(trim_scale(sum(r.total)), 0))
          from public.refunds r
         where r.created_at >= private.local_start(v_today) and r.created_at < private.local_start(v_today + 1)
           and r.deleted_at is null
           and private.has_location_access(r.location_id)
           and (p_location_id is null or r.location_id = p_location_id)),
      'top_sellers', coalesce((
        select jsonb_agg(t order by t.net desc, t.label)
          from (
            select l.variant_id,
                   min(l.item_name) || case when coalesce(min(l.variant_title), '') = '' then ''
                                            else ' · ' || min(l.variant_title) end as label,
                   min(l.product_type) as product_type,
                   trim_scale(sum(l.quantity - l.refunded_qty)) as quantity,
                   trim_scale(sum(l.total - l.refunded)) as net
              from private.report_sale_lines(jsonb_build_object('from', v_today - 6, 'to', v_today,
                                                                'location_id', p_location_id)) l
             group by l.variant_id
             order by sum(l.total - l.refunded) desc
             limit 5
          ) t), '[]'::jsonb));
  end if;

  if v_sales or private.has_permission('pos.register.open_close') or private.has_permission('registers.manage') then
    v_result := v_result || jsonb_build_object('tills', coalesce((
      select jsonb_agg(jsonb_build_object(
               'register_id', rg.id, 'register', rg.name, 'location', lo.name,
               'session_id', rs.id, 'session_number', rs.number, 'opened_at', rs.opened_at,
               'opened_by', so.display_name,
               'sales', case when v_sales then (
                 select count(*) from public.sales s
                  where s.session_id = rs.id and s.status in ('completed', 'refunded', 'partially_refunded')) end,
               'net', case when v_sales then (
                 select coalesce(trim_scale(sum(s.total - s.refunded_total)), 0) from public.sales s
                  where s.session_id = rs.id and s.status in ('completed', 'refunded', 'partially_refunded')) end,
               'last_sale_at', case when v_sales then (
                 select max(s.completed_at) from public.sales s
                  where s.session_id = rs.id and s.status in ('completed', 'refunded', 'partially_refunded')) end)
             order by (rs.id is null), lo.name, rg.name)
        from public.registers rg
        join public.locations lo on lo.id = rg.location_id
        left join public.register_sessions rs on rs.register_id = rg.id and rs.status = 'open' and rs.deleted_at is null
        left join public.staff so on so.id = rs.opened_by
       where rg.deleted_at is null and rg.is_active and lo.deleted_at is null
         and private.has_location_access(rg.location_id)
         and (p_location_id is null or rg.location_id = p_location_id)), '[]'::jsonb));
  end if;

  if private.has_permission('stock.view') or private.has_permission('reports.view') then
    v_result := v_result || jsonb_build_object('low_stock', (
      with rows as (
        select r
          from jsonb_array_elements(private.report_trim(private.report_low_stock(jsonb_build_object('location_id', p_location_id)))) r
      )
      select jsonb_build_object(
               'count', count(*),
               'items', coalesce((select jsonb_agg(x.r) from (select rows.r from rows limit 6) x), '[]'::jsonb))
        from rows));
  end if;

  return v_result;
end;
$$;

-- -----------------------------------------------------------------------------
-- Grants: the app calls the public functions; the private ones run inside them.
-- -----------------------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.run_report(text, jsonb)',
    'public.report_csv(text, jsonb)',
    'public.available_reports()',
    'public.dashboard(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
