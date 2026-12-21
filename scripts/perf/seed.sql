-- A busy fake shop for performance tests (yarn perf:seed). NEVER on a tenant's database: the
-- runner only targets PERF_DB_URL (or the dev project with --dev). It adds its own stores, staff,
-- products and clients next to what's there (names start with Perf / Client); clean.sql removes
-- them all. It stops if the perf data is already there.
--
-- psql -v scale=1 (default): 4 locations (3 stores + a warehouse), 6 tills, 30 staff, 60
-- categories, 150 brands, 4,000 products / services with ~10,000 variants and barcodes,
-- 20,000 clients, 60,000 sales over the last 365 days (~150,000 lines, payments, stock and
-- commission entries), a till session per till and day, ~7,500 shifts, 400 purchase orders,
-- ~75,000 audit rows. About 190 MB at scale 0.5, ~400 MB at scale 1 (see README: free plan).
--
-- Loaded with user triggers off (fast), then the caches are rebuilt (stock levels, client stats,
-- product search) and the tables analyzed. Data is plausible, not exact (on_hand_after, numbers).

\set ON_ERROR_STOP on
\if :{?scale}
\else
  \set scale 1
\endif

begin;

do $$
begin
  if exists (select 1 from public.locations where code in ('PS1', 'PS2', 'PS3', 'PW1')) then
    raise exception 'The perf data is already here (stores PS1-PS3, PW1). Run yarn perf:clean first.';
  end if;
end $$;

select set_config('perf.scale', :'scale', true);

-- triggers off while loading (audit, stamps, guards, stock / client / commission side effects)
do $$
declare
  t text;
begin
  foreach t in array array['locations', 'registers', 'staff', 'categories', 'brands', 'products',
    'product_options', 'product_option_values', 'product_variants', 'variant_barcodes', 'clients', 'register_sessions', 'register_session_currencies',
    'sales', 'sale_items', 'sale_payments', 'stock_movements', 'stock_levels', 'time_entries',
    'commission_entries', 'suppliers', 'purchase_orders', 'purchase_order_items', 'exchange_rates']
  loop
    execute format('alter table public.%I disable trigger user', t);
  end loop;
end $$;

-- an LBP rate if the database has none yet
insert into public.exchange_rates (currency_code, rate, effective_from, note)
select 'LBP', 89500, now() - interval '400 days', 'perf seed'
 where exists (select 1 from public.currencies where code = 'LBP')
   and not exists (select 1 from public.exchange_rates where currency_code = 'LBP');

-- locations and tills
insert into public.locations (id, name, code, type)
select gen_random_uuid(), x.name, x.code, x.type
  from (values ('Perf Hamra', 'PS1', 'store'), ('Perf Achrafieh', 'PS2', 'store'),
               ('Perf Jounieh', 'PS3', 'store'), ('Perf Warehouse', 'PW1', 'warehouse')) x(name, code, type);
create temporary table perf_stores on commit drop as
  select id, code, row_number() over (order by code) as n from public.locations where code like 'PS_';
insert into public.registers (location_id, name)
select s.id, 'Till ' || r from perf_stores s cross join generate_series(1, 2) r;
create temporary table perf_registers on commit drop as
  select r.id, r.location_id, row_number() over (order by r.location_id, r.name) as n
    from public.registers r join perf_stores s on s.id = r.location_id;

-- staff: 2 managers + 8 cashiers per store, 1 admin, 5 warehouse
insert into public.staff (first_name, last_name, role_id, all_locations, location_ids, status)
select 'Perf', 'Cashier ' || s.code || '-' || i, (select id from public.roles where key = 'staff'), false,
       array[s.id], 'active'
  from perf_stores s cross join generate_series(1, 8) i
union all
select 'Perf', 'Manager ' || s.code || '-' || i, (select id from public.roles where key = 'manager'), false,
       array[s.id], 'active'
  from perf_stores s cross join generate_series(1, 2) i
union all
select 'Perf', 'Admin', (select id from public.roles where key = 'admin'), true, '{}', 'active'
union all
select 'Perf', 'Warehouse ' || i, (select id from public.roles where key = 'warehouse'), false,
       array[(select id from public.locations where code = 'PW1')], 'active'
  from generate_series(1, 5) i;
create temporary table perf_cashiers on commit drop as
  select st.id, st.location_ids[1] as location_id,
         row_number() over (partition by st.location_ids[1] order by st.last_name) as n
    from public.staff st where st.last_name like 'Cashier %';

-- catalog
insert into public.categories (name, sort) select 'Perf Category ' || i, i from generate_series(1, 12) i;
insert into public.categories (name, parent_id, sort)
select 'Perf Sub ' || p.name || ' ' || i, p.id, i
  from public.categories p cross join generate_series(1, 4) i where p.name like 'Perf Category %';
insert into public.brands (name) select 'Perf Brand ' || i from generate_series(1, 150) i;

create temporary table perf_cats on commit drop as
  select id, row_number() over (order by name) as n from public.categories where parent_id is not null;
create temporary table perf_brands on commit drop as
  select id, row_number() over (order by name) as n from public.brands where name like 'Perf Brand %';

insert into public.products (name, type, category_id, brand_id, track_stock, is_active)
select case when i % 8 = 0 then 'Perf Service ' else 'Perf Product ' end || i,
       case when i % 8 = 0 then 'service' else 'product' end,
       (select id from perf_cats where n = 1 + i % (select count(*) from perf_cats)),
       (select id from perf_brands where n = 1 + i % 150),
       i % 8 <> 0, i % 50 <> 0
  from generate_series(1, 4000) i;

-- 1 to 5 variants each (services 1); products with several get a Size option
create temporary table perf_vcount on commit drop as
  select p.id, case when p.type = 'service' then 1 else 1 + abs(hashtext(p.id::text)) % 5 end as n
    from public.products p where p.name ~ '^Perf (Product|Service) [0-9]+$';
insert into public.product_options (product_id, name, sort)
select id, 'Size', 1 from perf_vcount where n > 1;
insert into public.product_option_values (option_id, value, sort)
select o.id, 'Size ' || k, k
  from public.product_options o join perf_vcount c on c.id = o.product_id
  cross join lateral generate_series(1, c.n) k;
insert into public.product_variants (product_id, option_value_ids, title, sku, price, cost, sort)
select c.id,
       case when ov.id is null then '{}'::uuid[] else array[ov.id] end,
       coalesce(ov.value, ''),
       'PERF-' || left(replace(c.id::text, '-', ''), 10) || '-' || k,
       round((2 + abs(hashtext(c.id::text || k)) % 9800 / 100.0)::numeric, 2),
       round((1 + abs(hashtext(c.id::text || k)) % 4000 / 100.0)::numeric, 2),
       k
  from perf_vcount c
  cross join lateral generate_series(1, c.n) k
  left join public.product_options o on o.product_id = c.id
  left join public.product_option_values ov on ov.option_id = o.id and ov.sort = k;
insert into public.variant_barcodes (variant_id, barcode)
select v.id, (2000000000000 + row_number() over (order by v.id))::text
  from public.product_variants v join public.products p on p.id = v.product_id where p.name like 'Perf %';

create temporary table perf_variants on commit drop as
  select v.id, v.product_id, p.type, p.name, v.title, v.sku, v.price, v.cost, p.track_stock,
         row_number() over (order by v.id) as n
    from public.product_variants v join public.products p on p.id = v.product_id
   where p.name like 'Perf %' and p.is_active;
create index on perf_variants (n);

-- clients
insert into public.clients (first_name, last_name, phone, email, birth_day, birth_month, language,
                            sms_consent, whatsapp_consent, email_consent)
select 'Client' || i, 'Perf' || (i % 997),
       '+9617' || lpad((1000000 + i)::text, 7, '0'),
       case when i % 3 = 0 then 'client' || i || '@example.com' end,
       1 + i % 28, 1 + i % 12, case when i % 5 = 0 then 'ar' when i % 7 = 0 then 'fr' end,
       i % 2 = 0, i % 3 = 0, i % 4 = 0
  from generate_series(1, (20000 * current_setting('perf.scale')::numeric)::int) i;
update public.clients
   set full_name = concat_ws(' ', first_name, last_name),
       search = private.client_search_text(first_name, last_name, email, phone)
 where first_name like 'Client%';
create temporary table perf_clients on commit drop as
  select id, row_number() over (order by id) as n from public.clients where first_name like 'Client%';

-- a till session per till and day (closed), with its currencies
insert into public.register_sessions (register_id, location_id, number, status, opened_at, opened_by, closed_at, closed_by)
select r.id, r.location_id, 'Z-PERF-' || r.n || '-' || to_char(d, 'YYYYMMDD'), 'closed',
       d + interval '8 hours', c.id, d + interval '22 hours', c.id
  from perf_registers r
  cross join generate_series(current_date - 365, current_date - 1, interval '1 day') d
  join perf_cashiers c on c.location_id = r.location_id and c.n = 1;
insert into public.register_session_currencies (session_id, currency, opening_float, expected, counted, difference)
select s.id, cur, case when cur = 'USD' then 100 else 1000000 end, 0, 0, 0
  from public.register_sessions s cross join (values ('USD'), ('LBP')) c(cur)
 where s.number like 'Z-PERF-%';

-- sales: spread over the last 365 days (business hours), 2 tills per store
create temporary table perf_sales on commit drop as
select gen_random_uuid() as id, i,
       r.id as register_id, r.location_id,
       (current_date - 1 - (i % 365))::timestamp + interval '9 hours' + (i % 600) * interval '1 minute'
         + random() * interval '50 seconds' as completed_at,
       (select id from perf_cashiers c where c.location_id = r.location_id and c.n = 1 + i % 8) as staff_id,
       case when i % 5 < 2 then (select id from perf_clients where n = 1 + abs(hashtext(i::text)) %
                                    (select count(*) from perf_clients)) end as client_id
  from generate_series(1, (60000 * current_setting('perf.scale')::numeric)::int) i
  join perf_registers r on r.n = 1 + i % 6;
alter table perf_sales add column session_id uuid;
update perf_sales s
   set session_id = rs.id
  from public.register_sessions rs
 where rs.register_id = s.register_id and rs.opened_at::date = s.completed_at::date;

create temporary table perf_lines on commit drop as
select s.id as sale_id, l.n as line_no, v.id as variant_id, v.product_id, v.type, v.name, v.title, v.sku,
       v.price, v.cost, v.track_stock, 1 + abs(hashtext(s.id::text || l.n)) % 2 as quantity,
       s.location_id, s.staff_id, s.completed_at
  from perf_sales s
  cross join lateral generate_series(1, 1 + abs(hashtext(s.id::text)) % 4) l(n)
  join perf_variants v on v.n = 1 + abs(hashtext(s.id::text || 'v' || l.n)) % (select count(*) from perf_variants);

insert into public.sales (id, number, location_id, register_id, session_id, staff_id, client_id, status, currency,
                          rates, item_count, subtotal, discount_total, tax_enabled, prices_include_tax, tax_total,
                          total, paid_total, change_total, rounding, completed_at, refunded_total, created_at)
select s.id, ps.code || '-' || lpad(row_number() over (partition by s.location_id order by s.completed_at)::text, 6, '0'),
       s.location_id, s.register_id, s.session_id, s.staff_id, s.client_id,
       case when s.i % 150 = 0 then 'voided' else 'completed' end, 'USD',
       '{"USD": 1, "LBP": 89500}'::jsonb, t.items, t.total, 0, false, true, 0,
       t.total, t.total, 0, 0, s.completed_at, 0, s.completed_at
  from perf_sales s
  join perf_stores ps on ps.id = s.location_id
  join (select sale_id, sum(quantity) as items, sum(quantity * price) as total from perf_lines group by sale_id) t
    on t.sale_id = s.id;
update public.sales set voided_at = completed_at + interval '5 minutes', void_reason = 'perf'
 where status = 'voided' and number like 'PS%';

insert into public.sale_items (sale_id, line_no, variant_id, product_id, product_type, name, variant_title, sku,
                               quantity, list_price, unit_price, line_discount, cart_discount, tax_rate, tax_amount,
                               net_total, total, unit_cost, staff_id)
select sale_id, line_no, variant_id, product_id, type, name, title, sku, quantity, price, price, 0, 0, 0, 0,
       quantity * price, quantity * price, cost, staff_id
  from perf_lines;

insert into public.sale_payments (sale_id, session_id, method, currency, amount, rate, amount_base, staff_id, created_at)
select s.id, s.session_id,
       case when s.i % 10 < 7 then 'cash' when s.i % 10 < 9 then 'card' else 'transfer' end,
       case when s.i % 10 = 6 then 'LBP' else 'USD' end,
       case when s.i % 10 = 6 then x.total * 89500 else x.total end,
       case when s.i % 10 = 6 then 89500 else 1 end, x.total, s.staff_id, s.completed_at
  from perf_sales s join public.sales x on x.id = s.id;

-- stock: an opening receipt per stocked variant and location, then a movement per sale line
insert into public.stock_movements (variant_id, location_id, type, quantity, on_hand_after, unit_cost, currency,
                                    note, created_at)
select v.id, l.id, 'adjustment', 500, 500, v.cost, 'USD', 'perf seed', now() - interval '400 days'
  from perf_variants v cross join public.locations l
 where v.track_stock and l.code like 'P__';
insert into public.stock_movements (staff_id, variant_id, location_id, type, quantity, on_hand_after, unit_cost,
                                    currency, reference_type, reference_id, created_at)
select staff_id, variant_id, location_id, 'sale', -quantity, 0, cost, 'USD', 'sale', sale_id, completed_at
  from perf_lines where track_stock;
insert into public.stock_levels (variant_id, location_id, on_hand, reorder_point, reorder_qty, last_movement_at)
select variant_id, location_id, sum(quantity), case when abs(hashtext(variant_id::text)) % 4 = 0 then 480 end,
       case when abs(hashtext(variant_id::text)) % 4 = 0 then 24 end, max(created_at)
  from public.stock_movements
 where location_id in (select id from public.locations where code like 'P__')
 group by variant_id, location_id;

-- commissions: 5% of each line for its seller
insert into public.commission_entries (staff_id, kind, sale_id, sale_item_id, location_id, quantity, base_amount,
                                       rule_scope, rate_type, rate, amount, currency, earned_at)
select i.staff_id, 'sale', i.sale_id, i.id, s.location_id, i.quantity, i.net_total, 'default', 'percent', 5,
       round(i.net_total * 0.05, 2), 'USD', s.completed_at
  from public.sale_items i join perf_sales s on s.id = i.sale_id;

-- shifts: each cashier works 5 days a week
insert into public.time_entries (staff_id, location_id, clock_in, clock_out, breaks, source)
select c.id, c.location_id, d + interval '9 hours', d + interval '17 hours 30 minutes', '[]', 'till'
  from perf_cashiers c
  cross join generate_series(current_date - 365, current_date - 1, interval '1 day') d
 where extract(isodow from d) <> (1 + c.n % 7);

-- purchasing
insert into public.suppliers (name, currency, payment_terms)
select 'Perf Supplier ' || i, case when i % 4 = 0 then 'LBP' else 'USD' end, '30 days' from generate_series(1, 40) i;
insert into public.purchase_orders (number, supplier_id, location_id, status, currency, exchange_rate, ordered_at, created_at)
select 'PO-PERF-' || lpad(i::text, 6, '0'),
       (select id from public.suppliers where name = 'Perf Supplier ' || (1 + i % 40)),
       (select id from public.locations where code = case when i % 2 = 0 then 'PW1' else 'PS1' end),
       case when i % 10 = 0 then 'ordered' when i % 17 = 0 then 'draft' else 'received' end,
       'USD', 1, now() - (i % 365) * interval '1 day', now() - (i % 365) * interval '1 day'
  from generate_series(1, 400) i;
insert into public.purchase_order_items (purchase_order_id, variant_id, quantity, quantity_received, unit_cost)
select o.id, v.id, 24, case when o.status = 'received' then 24 else 0 end, v.cost
  from public.purchase_orders o
  cross join lateral generate_series(1, 10) k
  join perf_variants v on v.n = 1 + (abs(hashtext(o.id::text)) + k * 997) % (select count(*) from perf_variants)
 where o.number like 'PO-PERF-%';

-- history: an insert row per sale and per product / variant, an update per client
insert into public.audit_log (created_at, table_name, record_id, action, new_data, via)
select completed_at, 'sales', id, 'insert', jsonb_build_object('location_id', location_id, 'staff_id', staff_id), 'app'
  from perf_sales;
insert into public.audit_log (created_at, table_name, record_id, action, new_data, via)
select now() - interval '400 days', 'products', id, 'insert', jsonb_build_object('name', name), 'app'
  from public.products where name like 'Perf %';
insert into public.audit_log (created_at, table_name, record_id, action, new_data, via)
select now() - interval '400 days', 'product_variants', id, 'insert',
       jsonb_build_object('product_id', product_id, 'price', price, 'cost', cost), 'app'
  from perf_variants;

-- caches the triggers would have kept
insert into private.product_search (product_id, search)
select p.id, concat_ws(' ', p.name,
         (select string_agg(concat_ws(' ', v.sku, nullif(v.title, '')), ' ') from public.product_variants v where v.product_id = p.id),
         (select string_agg(b.barcode, ' ') from public.variant_barcodes b
            join public.product_variants v on v.id = b.variant_id where v.product_id = p.id))
  from public.products p where p.name like 'Perf %'
on conflict (product_id) do update set search = excluded.search;
update public.product_variants v set title = coalesce(v.title, '') where false;

with st as (
  select client_id, coalesce(sum(total) filter (where status <> 'voided'), 0) as spent,
         count(*) filter (where status <> 'voided') as visits,
         min(completed_at) as first_at, max(completed_at) as last_at
    from public.sales where client_id is not null group by client_id
)
update public.clients c
   set total_spent = st.spent, visit_count = st.visits,
       avg_ticket = case when st.visits > 0 then round(st.spent / st.visits, 2) end,
       first_visit_at = st.first_at, last_visit_at = st.last_at
  from st where st.client_id = c.id;

do $$
declare
  t text;
begin
  foreach t in array array['locations', 'registers', 'staff', 'categories', 'brands', 'products',
    'product_options', 'product_option_values', 'product_variants', 'variant_barcodes', 'clients', 'register_sessions', 'register_session_currencies',
    'sales', 'sale_items', 'sale_payments', 'stock_movements', 'stock_levels', 'time_entries',
    'commission_entries', 'suppliers', 'purchase_orders', 'purchase_order_items', 'exchange_rates']
  loop
    execute format('alter table public.%I enable trigger user', t);
  end loop;
end $$;

\if :{?dry_run}
  select 'dry run: counts' as note,
         (select count(*) from public.sales where number like 'PS%') as sales,
         (select count(*) from public.sale_items i join public.sales s on s.id = i.sale_id where s.number like 'PS%') as lines,
         (select count(*) from public.clients where first_name like 'Client%') as clients,
         (select count(*) from perf_variants) as variants;
  rollback;
\else
  commit;
  analyze public.locations, public.registers, public.staff, public.categories, public.brands, public.products,
          public.product_options, public.product_option_values, public.product_variants, public.variant_barcodes,
          public.clients, public.register_sessions, public.register_session_currencies, public.sales,
          public.sale_items, public.sale_payments, public.stock_movements, public.stock_levels, public.time_entries,
          public.commission_entries, public.suppliers, public.purchase_orders, public.purchase_order_items,
          public.audit_log, private.product_search;
  select pg_size_pretty(pg_database_size(current_database())) as database_size,
         (select count(*) from public.sales) as sales, (select count(*) from public.sale_items) as lines;
\endif
