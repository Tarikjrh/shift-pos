-- Phase 2: catalog (categories, brands, products, variants, barcodes, prices, components).
begin;

create extension if not exists pgtap with schema extensions;

select plan(53);

create or replace function pg_temp.act_as(p_permissions text[], p_locations text[] default '{*}')
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', 'c0000000-0000-0000-0000-000000000001', 'role', 'authenticated',
    'app_permissions', p_permissions, 'location_ids', p_locations
  )::text, true);
$$;

-- Fixtures (as the system). Names, SKUs and barcodes are unique to this test.
insert into public.locations (id, name, code, type) values
  ('f5000000-0000-0000-0000-000000000001', 'Cat Test Store A', 'CTA', 'store'),
  ('f5000000-0000-0000-0000-000000000002', 'Cat Test Store B', 'CTB', 'store');

set local role authenticated;

-- ---------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------
select pg_temp.act_as((select permissions from public.roles where key = 'staff'));

select throws_ok(
  $$ insert into public.categories (name) values ('zz Test Staff Cat') $$,
  '42501', null, 'staff cannot create categories'
);
select throws_ok(
  $$ select public.save_product('{"name": "zz Test Nope"}') $$,
  '42501', 'Missing permission: products.manage', 'staff cannot save products'
);

-- Manager (products.manage, view_cost, delete), only at store A
select pg_temp.act_as((select permissions from public.roles where key = 'manager'),
  '{f5000000-0000-0000-0000-000000000001}');

-- ---------------------------------------------------------------------------
-- Categories & brands
-- ---------------------------------------------------------------------------
insert into public.categories (id, name) values ('c5000000-0000-0000-0000-000000000001', '  zz Test Hair ');
insert into public.categories (id, parent_id, name) values
  ('c5000000-0000-0000-0000-000000000002', 'c5000000-0000-0000-0000-000000000001', 'zz Test Color');

select is((select name from public.categories where id = 'c5000000-0000-0000-0000-000000000001'),
  'zz Test Hair', 'category names are trimmed');
select is((select path from public.category_tree where id = 'c5000000-0000-0000-0000-000000000002'),
  'zz Test Hair > zz Test Color', 'the tree view gives the full path');
select is((select depth from public.category_tree where id = 'c5000000-0000-0000-0000-000000000002'),
  1, 'and the depth');
select throws_ok(
  $$ insert into public.categories (parent_id, name) values ('c5000000-0000-0000-0000-000000000001', 'ZZ TEST COLOR') $$,
  '23505', null, 'sibling categories have unique names (case-insensitive)'
);
select lives_ok(
  $$ insert into public.categories (name) values ('zz Test Color') $$,
  'the same name is fine under another parent'
);
select throws_ok(
  $$ update public.categories set parent_id = 'c5000000-0000-0000-0000-000000000002'
      where id = 'c5000000-0000-0000-0000-000000000001' $$,
  '22023', 'A category can''t be inside itself or its subcategories.', 'no loops in the tree'
);
select throws_ok(
  $$ update public.categories set deleted_at = now() where id = 'c5000000-0000-0000-0000-000000000001' $$,
  '22023', 'This category has subcategories. Move or delete them first.',
  'a category with subcategories cannot be deleted'
);

insert into public.brands (id, name) values ('b5000000-0000-0000-0000-000000000001', 'zz Test Brand');
select throws_ok(
  $$ insert into public.brands (name) values ('ZZ TEST BRAND') $$,
  '23505', null, 'brand names are unique'
);

-- ---------------------------------------------------------------------------
-- A simple product: one default variant
-- ---------------------------------------------------------------------------
select set_config('test.simple', public.save_product(jsonb_build_object(
  'name', 'zz Test Shampoo',
  'category_id', 'c5000000-0000-0000-0000-000000000002',
  'brand_id', 'b5000000-0000-0000-0000-000000000001',
  'variants', jsonb_build_array(jsonb_build_object(
    'options', '{}'::jsonb, 'sku', 'ZZT-SHAMPOO', 'price', 12.5, 'cost', 6,
    'barcodes', jsonb_build_array('9990000000011', ' 9990000000028 ', '9990000000011')))
))::text, true);

select is((select count(*)::int from public.product_variants
            where product_id = current_setting('test.simple')::uuid and deleted_at is null),
  1, 'a product without options has one variant');
select is((select title from public.product_variants where product_id = current_setting('test.simple')::uuid),
  '', 'the default variant has no title');
select is((select price from public.product_variants where product_id = current_setting('test.simple')::uuid),
  12.5::numeric(20, 4), 'it has the sale price');
select is((select count(*)::int from public.variant_barcodes b
            join public.product_variants v on v.id = b.variant_id
           where v.product_id = current_setting('test.simple')::uuid and b.deleted_at is null),
  2, 'barcodes are trimmed and de-duplicated');
select is((select track_stock from public.products where id = current_setting('test.simple')::uuid),
  true, 'products track stock by default');
select ok((select count(*) > 0 from public.audit_log
            where table_name = 'products' and record_id = current_setting('test.simple')::uuid),
  'saving a product is audited');

-- Cost prices are hidden
select throws_ok(
  $$ select cost from public.product_variants limit 1 $$,
  '42501', null, 'the cost column is not readable directly'
);
select is((select cost from public.variant_costs(current_setting('test.simple')::uuid)),
  6::numeric, 'with products.view_cost, costs come from variant_costs()');

-- Search, list view
select is((select variant_count from public.product_list where id = current_setting('test.simple')::uuid),
  1, 'the list view counts variants');
select is((select sku from public.product_list where id = current_setting('test.simple')::uuid),
  'ZZT-SHAMPOO', 'and shows the SKU of a single-variant product');
select is((select count(*)::int from public.product_list where search ilike '%9990000000028%'),
  1, 'products can be found by barcode');
select is((select count(*)::int from public.product_list where search ilike '%zzt-shampoo%'),
  1, 'and by SKU');

-- Uniqueness with clear messages
select throws_ok(
  $$ select public.save_product('{"name": "zz Test Dup", "variants": [{"options": {}, "sku": "zzt-shampoo"}]}') $$,
  '23505', 'SKU zzt-shampoo is already used by zz Test Shampoo.', 'SKUs are unique (case-insensitive)'
);
select throws_ok(
  $$ select public.save_product('{"name": "zz Test Dup", "variants": [{"options": {}, "barcodes": ["9990000000011"]}]}') $$,
  '23505', 'Barcode 9990000000011 is already used by zz Test Shampoo.', 'barcodes are unique'
);
select is((select count(*)::int from public.products where name = 'zz Test Dup'),
  0, 'a failed save leaves nothing behind');

-- ---------------------------------------------------------------------------
-- Options & variants
-- ---------------------------------------------------------------------------
select set_config('test.tee', public.save_product(jsonb_build_object(
  'name', 'zz Test Tee',
  'options', jsonb_build_array(
    jsonb_build_object('name', 'Size', 'values', jsonb_build_array('S', 'M')),
    jsonb_build_object('name', 'Color', 'values', jsonb_build_array('Red'))),
  'variants', jsonb_build_array(
    jsonb_build_object('options', jsonb_build_object('Size', 'S', 'Color', 'Red'), 'sku', 'ZZT-TEE-S', 'price', 10),
    jsonb_build_object('options', jsonb_build_object('Size', 'M', 'Color', 'Red'), 'sku', 'ZZT-TEE-M', 'price', 11,
      'location_prices', jsonb_build_array(
        jsonb_build_object('location_id', 'f5000000-0000-0000-0000-000000000001', 'price', 9))))
))::text, true);

select is(
  (select array_agg(title order by sort) from public.product_variants
    where product_id = current_setting('test.tee')::uuid and deleted_at is null),
  array['S / Red', 'M / Red'], 'variant titles follow the option order'
);
select is((select price_min || '-' || price_max from public.product_list where id = current_setting('test.tee')::uuid),
  '10.0000-11.0000', 'the list shows the price range');
select is((select lp.price from public.variant_location_prices lp
            join public.product_variants v on v.id = lp.variant_id
           where v.sku = 'ZZT-TEE-M' and lp.deleted_at is null),
  9::numeric(20, 4), 'a variant can have its own price at a location');
select throws_ok(
  format($$ select public.save_product('{"id": "%s", "variants": [{"id": "%s", "options": {"Size": "M", "Color": "Red"},
      "location_prices": [{"location_id": "f5000000-0000-0000-0000-000000000002", "price": 8}]}]}') $$,
    current_setting('test.tee'), (select id from public.product_variants where sku = 'ZZT-TEE-M')),
  '42501', null, 'only at locations you work at'
);
select throws_ok(
  format($$ select public.save_product('{"id": "%s", "variants": [{"options": {"Size": "S"}}]}') $$, current_setting('test.tee')),
  '22023', 'Variant 1 needs one value for each option (Size, Color).', 'every variant has a value per option'
);
select throws_ok(
  format($$ select public.save_product('{"id": "%s", "variants": [{"options": {"Size": "XL", "Color": "Red"}}]}') $$, current_setting('test.tee')),
  '22023', '"XL" is not a value of the option "Size".', 'only known option values'
);
select throws_ok(
  $$ select public.save_product('{"name": "zz Test Many", "options": [{"name": "A", "values": ["1"]}, {"name": "B", "values": ["1"]},
      {"name": "C", "values": ["1"]}, {"name": "D", "values": ["1"]}]}') $$,
  '22023', 'A product can have up to 3 options (for example Size, Color and Material).', 'at most 3 options'
);

-- Rename a value: titles follow; drop a value: its variant goes
select lives_ok(
  format($$ select public.save_product(jsonb_build_object('id', %L,
      'options', jsonb_build_array(
        jsonb_build_object('name', 'Size', 'values', jsonb_build_array(
          jsonb_build_object('id', (select ov.id from public.product_option_values ov join public.product_options o on o.id = ov.option_id
                                     where o.product_id = %L and ov.value = 'M'), 'value', 'Medium'))),
        jsonb_build_object('name', 'Color', 'values', jsonb_build_array('Red'))),
      'variants', jsonb_build_array(jsonb_build_object(
        'id', (select id from public.product_variants where sku = 'ZZT-TEE-M'),
        'options', jsonb_build_object('Size', 'Medium', 'Color', 'Red'))))) $$,
    current_setting('test.tee'), current_setting('test.tee')),
  'renaming an option value and dropping another'
);
select is(
  (select array_agg(title) from public.product_variants
    where product_id = current_setting('test.tee')::uuid and deleted_at is null),
  array['Medium / Red'], 'the renamed title follows and the dropped variant is gone'
);
select is((select price from public.product_variants where sku = 'ZZT-TEE-M'),
  11::numeric(20, 4), 'fields left out keep their value');
select is((select count(*)::int from public.variant_location_prices lp
            join public.product_variants v on v.id = lp.variant_id
           where v.sku = 'ZZT-TEE-M' and lp.deleted_at is null),
  1, 'and lists left out are kept');

-- Remove all options: back to one default variant
select lives_ok(
  format($$ select public.save_product('{"id": "%s", "options": [], "variants": [{"options": {}, "price": 15}]}') $$,
    current_setting('test.tee')),
  'removing every option'
);
select is(
  (select array_agg(title || ':' || price) from public.product_variants
    where product_id = current_setting('test.tee')::uuid and deleted_at is null),
  array[':15.0000'], 'leaves a single default variant'
);
select is((select count(*)::int from public.variant_location_prices lp
            join public.product_variants v on v.id = lp.variant_id
           where v.sku = 'ZZT-TEE-M' and lp.deleted_at is null),
  0, 'a deleted variant takes its location prices with it');
select lives_ok(
  $$ select public.save_product('{"name": "zz Test Reuse", "variants": [{"options": {}, "sku": "ZZT-TEE-S"}]}') $$,
  'the SKU of a deleted variant can be reused'
);

-- ---------------------------------------------------------------------------
-- Services and components
-- ---------------------------------------------------------------------------
select set_config('test.dye', (select id::text from public.product_variants
                                 where product_id = current_setting('test.simple')::uuid), true);

select set_config('test.service', public.save_product(jsonb_build_object(
  'type', 'service', 'name', 'zz Test Coloring', 'track_stock', true,
  'variants', jsonb_build_array(jsonb_build_object('options', '{}'::jsonb, 'price', 40,
    'components', jsonb_build_array(jsonb_build_object('variant_id', current_setting('test.dye'), 'quantity', 2))))
))::text, true);

select is((select track_stock from public.products where id = current_setting('test.service')::uuid),
  false, 'services never track stock themselves');
select is((select quantity from public.variant_components vc
            join public.product_variants v on v.id = vc.variant_id
           where v.product_id = current_setting('test.service')::uuid and vc.deleted_at is null),
  2::numeric(20, 4), 'a service consumes stock of another variant');
select throws_ok(
  format($$ select public.save_product(jsonb_build_object('name', 'zz Test Bad', 'variants', jsonb_build_array(
      jsonb_build_object('options', '{}'::jsonb, 'components', jsonb_build_array(jsonb_build_object('variant_id', %L)))))) $$,
    (select id from public.product_variants where product_id = current_setting('test.service')::uuid)),
  '22023', 'Components must be stocked products (not services).', 'a service cannot be a component'
);
select throws_ok(
  format($$ update public.product_variants set deleted_at = now() where id = %L $$, current_setting('test.dye')),
  '22023', '"zz Test Coloring" uses this variant as a component. Remove it there first.',
  'a variant used as a component cannot be deleted'
);
select throws_ok(
  format($$ update public.products set deleted_at = now() where id = %L $$, current_setting('test.simple')),
  '22023', '"zz Test Coloring" uses this product as a component. Remove it there first.',
  'nor its product'
);

-- ---------------------------------------------------------------------------
-- Deleting
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ update public.categories set deleted_at = now() where id = 'c5000000-0000-0000-0000-000000000002' $$,
  '22023', '1 product(s) are in this category. Move them to another category first.',
  'a category with products cannot be deleted'
);
select throws_ok(
  $$ update public.brands set deleted_at = now() where id = 'b5000000-0000-0000-0000-000000000001' $$,
  '22023', '1 product(s) use this brand. Change their brand first.',
  'a brand with products cannot be deleted'
);

select pg_temp.act_as('{products.view,products.manage}');
select throws_ok(
  format($$ update public.products set deleted_at = now() where id = %L $$, current_setting('test.tee')),
  '42501', 'Missing permission: products.delete', 'deleting a product needs products.delete'
);
select throws_ok(
  format($$ select public.save_product('{"id": "%s", "variants": [{"id": "%s", "options": {}, "cost": 1}]}') $$,
    current_setting('test.tee'), (select id from public.product_variants
                                   where product_id = current_setting('test.tee')::uuid and deleted_at is null)),
  '42501', 'Missing permission: products.view_cost (needed to set costs)', 'setting a cost needs products.view_cost'
);
select is((select count(*)::int from public.variant_costs(current_setting('test.simple')::uuid)),
  0, 'without products.view_cost, variant_costs() returns nothing');
select lives_ok(
  format($$ select public.save_product('{"id": "%s", "variants": [{"id": "%s", "options": {}, "price": 16}]}') $$,
    current_setting('test.tee'), (select id from public.product_variants
                                   where product_id = current_setting('test.tee')::uuid and deleted_at is null)),
  'without products.view_cost, prices can still be changed (cost untouched)'
);

select pg_temp.act_as((select permissions from public.roles where key = 'manager'),
  '{f5000000-0000-0000-0000-000000000001}');
select lives_ok(
  format($$ update public.products set deleted_at = now() where id = %L $$, current_setting('test.tee')),
  'a manager deletes a product'
);
select is((select count(*)::int from public.product_list where id = current_setting('test.tee')::uuid and deleted_at is null),
  0, 'deleted products drop out of the active list');

select * from finish();
rollback;
