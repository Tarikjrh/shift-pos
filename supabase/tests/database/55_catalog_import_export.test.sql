-- Phase 2: CSV import (all or nothing, dry run) and export of products.
begin;

create extension if not exists pgtap with schema extensions;

select plan(24);

create or replace function pg_temp.act_as(p_permissions text[])
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', 'c0000000-0000-0000-0000-000000000002', 'role', 'authenticated',
    'app_permissions', p_permissions, 'location_ids', array['*']
  )::text, true);
$$;

set local role authenticated;

-- One product with two sizes, as the app builds it from CSV rows
select set_config('test.tee', jsonb_build_array(jsonb_build_object(
  'type', 'product', 'name', 'zz Imp Tee',
  'category_path', 'zz Imp Clothes > Tops', 'brand_name', 'zz Imp Brand',
  'options', jsonb_build_array(jsonb_build_object('name', 'Size', 'values', jsonb_build_array('S', 'M'))),
  'variants', jsonb_build_array(
    jsonb_build_object('options', jsonb_build_object('Size', 'S'), 'sku', 'ZZI-TEE-S', 'price', 10, 'cost', 4,
                       'barcodes', jsonb_build_array('8880000000011')),
    jsonb_build_object('options', jsonb_build_object('Size', 'M'), 'sku', 'ZZI-TEE-M', 'price', 11, 'cost', 4))
))::text, true);

select pg_temp.act_as((select permissions from public.roles where key = 'staff'));
select throws_ok(
  format($$ select public.import_products(%L::jsonb, false) $$, current_setting('test.tee')),
  '42501', 'Missing permission: products.manage', 'staff cannot import'
);

select pg_temp.act_as((select permissions from public.roles where key = 'manager'));

-- Dry run
select is(
  (select r ->> 'created' from public.import_products(current_setting('test.tee')::jsonb, true) r),
  '1', 'a dry run reports what would be created'
);
select is((select count(*)::int from public.products where name = 'zz Imp Tee'), 0, 'and saves nothing');
select is((select count(*)::int from public.categories where name = 'zz Imp Clothes'), 0, 'not even categories');

-- For real
select is(
  (select r ->> 'saved' from public.import_products(current_setting('test.tee')::jsonb, false) r),
  'true', 'importing saves'
);
select is((select count(*)::int from public.product_variants v join public.products p on p.id = v.product_id
            where p.name = 'zz Imp Tee' and v.deleted_at is null),
  2, 'with its variants');
select is((select path from public.category_tree ct join public.products p on p.category_id = ct.id
            where p.name = 'zz Imp Tee'),
  'zz Imp Clothes > Tops', 'missing categories are created from the path');
select is((select b.name from public.brands b join public.products p on p.brand_id = b.id where p.name = 'zz Imp Tee'),
  'zz Imp Brand', 'missing brands are created');

-- Re-import: matched by SKU, updated in place, new size added, nothing removed
select is(
  (select r -> 'results' -> 0 ->> 'action' from public.import_products(jsonb_build_array(jsonb_build_object(
     'name', 'zz Imp Tee', 'brand_name', 'ZZ IMP BRAND',
     'options', jsonb_build_array(jsonb_build_object('name', 'Size', 'values', jsonb_build_array('S', 'L'))),
     'variants', jsonb_build_array(
       jsonb_build_object('options', jsonb_build_object('Size', 'S'), 'sku', 'ZZI-TEE-S', 'price', 12),
       jsonb_build_object('options', jsonb_build_object('Size', 'L'), 'sku', 'ZZI-TEE-L', 'price', 13)))), false) r),
  'updated', 're-importing a SKU updates its product'
);
select is((select count(*)::int from public.products where name = 'zz Imp Tee' and deleted_at is null),
  1, 'no duplicate product');
select is((select price from public.product_variants where sku = 'ZZI-TEE-S'), 12::numeric(20, 4), 'prices update');
select is(
  (select array_agg(v.title order by v.title) from public.product_variants v join public.products p on p.id = v.product_id
    where p.name = 'zz Imp Tee' and v.deleted_at is null),
  array['L', 'M', 'S'], 'new values are added and variants missing from the file are kept'
);
select is((select count(*)::int from public.brands where lower(name) = 'zz imp brand' and deleted_at is null),
  1, 'brands are matched case-insensitively');

-- Ids from another shop's export are ignored (matched by SKU instead)
select is(
  (select r -> 'results' -> 0 ->> 'action' from public.import_products(jsonb_build_array(jsonb_build_object(
     'id', 'dddddddd-0000-0000-0000-000000000001', 'name', 'zz Imp Tee',
     'variants', jsonb_build_array(jsonb_build_object(
       'id', 'dddddddd-0000-0000-0000-000000000002', 'options', jsonb_build_object('Size', 'S'),
       'sku', 'ZZI-TEE-S', 'price', 14)))), false) r),
  'updated', 'unknown ids are ignored and the SKU matches'
);
select is((select price from public.product_variants where sku = 'ZZI-TEE-S'), 14::numeric(20, 4), 'and the price updates');

-- All or nothing
select is(
  (select (r ->> 'errors') || '/' || (r ->> 'saved') from public.import_products(jsonb_build_array(
     jsonb_build_object('name', 'zz Imp Good', 'variants', jsonb_build_array(jsonb_build_object('options', '{}'::jsonb, 'price', 1))),
     jsonb_build_object('name', 'zz Imp Bad', 'tax_class_name', 'Nope',
                        'variants', jsonb_build_array(jsonb_build_object('options', '{}'::jsonb, 'price', 1)))
   ), false) r),
  '1/false', 'one bad product stops the whole import'
);
select is((select count(*)::int from public.products where name = 'zz Imp Good'), 0, 'so the good one is not saved either');
select is(
  (select r -> 'results' -> 1 ->> 'error' from public.import_products(jsonb_build_array(
     jsonb_build_object('name', 'zz Imp Good', 'variants', jsonb_build_array(jsonb_build_object('options', '{}'::jsonb, 'price', 1))),
     jsonb_build_object('name', 'zz Imp Bad', 'tax_class_name', 'Nope',
                        'variants', jsonb_build_array(jsonb_build_object('options', '{}'::jsonb, 'price', 1)))
   ), true) r),
  'Unknown tax class "Nope".', 'each failing product says why'
);

-- Export
select is(
  (select jsonb_array_length(public.export_products('zz Imp Tee'))),
  3, 'export has one row per variant'
);
select is(
  (select e ->> 'option1_name' || '=' || (e ->> 'option1_value') || ' ' || (e ->> 'barcodes') || ' ' || (e ->> 'category')
     from jsonb_array_elements(public.export_products('ZZI-TEE-S')) e where e ->> 'sku' = 'ZZI-TEE-S'),
  'Size=S 8880000000011 zz Imp Clothes > Tops', 'with options, barcodes and the category path'
);
select is(
  (select (e ->> 'cost')::numeric from jsonb_array_elements(public.export_products('ZZI-TEE-S')) e where e ->> 'sku' = 'ZZI-TEE-S'),
  4::numeric, 'and costs, with products.view_cost'
);
select is(
  (select jsonb_array_length(public.export_products('zz Imp Tee', 'service'))),
  0, 'filters apply (type)'
);

select pg_temp.act_as('{products.view}');
select is(
  (select e -> 'cost' from jsonb_array_elements(public.export_products('ZZI-TEE-S')) e where e ->> 'sku' = 'ZZI-TEE-S'),
  'null'::jsonb, 'no costs without products.view_cost'
);

select pg_temp.act_as('{pos.sell}');
select is(public.export_products('zz Imp Tee'), '[]'::jsonb, 'nothing without products.view');

select * from finish();
rollback;
