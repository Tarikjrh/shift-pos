-- Removes everything seed.sql added (yarn perf:clean), leaving the rest of the database as it was.
-- Rows are found by the perf stores (PS1-PS3, PW1) and the seed's names. Triggers are off while
-- deleting (they forbid hard deletes and would write history). Fails, changing nothing, if
-- something made by hand since then still points at perf data.

\set ON_ERROR_STOP on
begin;

create temporary table perf_locs on commit drop as
  select id from public.locations where code in ('PS1', 'PS2', 'PS3', 'PW1');
create temporary table perf_products on commit drop as
  select id from public.products where name ~ '^Perf (Product|Service) [0-9]+$';
create temporary table perf_variants on commit drop as
  select v.id from public.product_variants v join perf_products p on p.id = v.product_id;
create temporary table perf_sales on commit drop as
  select id from public.sales where location_id in (select id from perf_locs);
create temporary table perf_staff on commit drop as
  select id from public.staff where first_name = 'Perf'
     and last_name ~ '^(Admin|Cashier PS[1-3]-[0-9]+|Manager PS[1-3]-[0-9]+|Warehouse [0-9]+)$';
create temporary table perf_orders on commit drop as
  select id from public.purchase_orders where number like 'PO-PERF-%';

do $$
declare
  t text;
begin
  foreach t in array array['locations', 'registers', 'staff', 'categories', 'brands', 'products',
    'product_options', 'product_option_values', 'product_variants', 'variant_barcodes', 'clients', 'register_sessions', 'register_session_currencies',
    'sales', 'sale_items', 'sale_payments', 'stock_movements', 'stock_levels', 'time_entries',
    'commission_entries', 'suppliers', 'purchase_orders', 'purchase_order_items', 'exchange_rates', 'audit_log']
  loop
    execute format('alter table public.%I disable trigger user', t);
  end loop;
end $$;

delete from public.audit_log
 where (table_name = 'sales' and record_id in (select id from perf_sales))
    or (table_name = 'products' and record_id in (select id from perf_products))
    or (table_name = 'product_variants' and record_id in (select id from perf_variants));
delete from public.commission_entries where sale_id in (select id from perf_sales);
delete from public.sale_payments where sale_id in (select id from perf_sales);
delete from public.sale_items where sale_id in (select id from perf_sales);
delete from public.sales where id in (select id from perf_sales);
delete from public.register_session_currencies
 where session_id in (select id from public.register_sessions where location_id in (select id from perf_locs));
delete from public.register_sessions where location_id in (select id from perf_locs);
delete from private.register_tokens
 where register_id in (select id from public.registers where location_id in (select id from perf_locs));
delete from public.registers where location_id in (select id from perf_locs);
delete from public.stock_movements where location_id in (select id from perf_locs);
delete from public.stock_levels where location_id in (select id from perf_locs);
delete from public.time_entries where staff_id in (select id from perf_staff);
delete from public.purchase_order_items where purchase_order_id in (select id from perf_orders);
delete from public.purchase_orders where id in (select id from perf_orders);
delete from public.suppliers where name ~ '^Perf Supplier [0-9]+$';
delete from public.staff where id in (select id from perf_staff);
delete from public.locations where id in (select id from perf_locs);
delete from private.product_search where product_id in (select id from perf_products);
delete from public.variant_barcodes where variant_id in (select id from perf_variants);
delete from public.product_variants where id in (select id from perf_variants);
delete from public.product_option_values
 where option_id in (select id from public.product_options where product_id in (select id from perf_products));
delete from public.product_options where product_id in (select id from perf_products);
delete from public.products where id in (select id from perf_products);
delete from public.categories where name ~ '^Perf Sub Perf Category [0-9]+ [0-9]+$';
delete from public.categories where name ~ '^Perf Category [0-9]+$';
delete from public.brands where name ~ '^Perf Brand [0-9]+$';
delete from public.clients where first_name ~ '^Client[0-9]+$' and last_name ~ '^Perf[0-9]+$';
delete from public.exchange_rates where note = 'perf seed';

do $$
declare
  t text;
begin
  foreach t in array array['locations', 'registers', 'staff', 'categories', 'brands', 'products',
    'product_options', 'product_option_values', 'product_variants', 'variant_barcodes', 'clients', 'register_sessions', 'register_session_currencies',
    'sales', 'sale_items', 'sale_payments', 'stock_movements', 'stock_levels', 'time_entries',
    'commission_entries', 'suppliers', 'purchase_orders', 'purchase_order_items', 'exchange_rates', 'audit_log']
  loop
    execute format('alter table public.%I enable trigger user', t);
  end loop;
end $$;

commit;
select pg_size_pretty(pg_database_size(current_database())) as database_size,
       (select count(*) from public.sales) as sales_left;
