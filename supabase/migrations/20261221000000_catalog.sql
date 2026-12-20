-- =============================================================================
-- Shift POS: phase 2 — catalog (see PLAN.md §7 "Catalog")
--
-- * tax_classes (optional tax: used only when business.tax_enabled)
-- * categories (tree) and brands
-- * products (type product | service) with up to 3 options (Size, Color…)
-- * product_variants: THE sellable item. A product without options has exactly
--   one variant (option_value_ids = '{}'). Prices and costs are in the base
--   currency (USD), so there is no currency column.
-- * variant_barcodes (several per variant), variant_location_prices (override
--   the price at one location), variant_components (a service or bundle that
--   consumes stock of other variants when sold), product_images (storage bucket
--   `product-images`).
--
-- Cost prices are hidden from people without products.view_cost: the `cost`
-- column of product_variants is not readable through the API at all (column
-- privileges). Read it with public.variant_costs(product_id).
-- ⚠ So never `select *` from product_variants, and when adding a column to it,
--   grant select on that column to authenticated.
--
-- Products are saved as a whole by public.save_product(jsonb) (next migration),
-- in one transaction. Categories, brands and tax classes are plain table writes.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tax classes (e.g. VAT 11%). Managed in Settings (settings.manage).
-- -----------------------------------------------------------------------------

create table public.tax_classes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  rate numeric(7, 4) not null check (rate >= 0 and rate <= 100),
  is_default boolean not null default false,
  is_active boolean not null default true,
  sort integer not null default 0
);

comment on column public.tax_classes.rate is 'Percent, e.g. 11 for 11% VAT.';

-- Deleting needs products.delete (plus settings.manage through RLS).
select private.enable_standard_features('public.tax_classes', 'products');

create unique index tax_classes_name_unique on public.tax_classes (lower(name)) where deleted_at is null;
create unique index tax_classes_one_default on public.tax_classes (is_default)
  where is_default and deleted_at is null;

create policy tax_classes_select on public.tax_classes
  for select to authenticated using (true);
create policy tax_classes_insert on public.tax_classes
  for insert to authenticated with check (private.has_permission('settings.manage'));
create policy tax_classes_update on public.tax_classes
  for update to authenticated
  using (private.has_permission('settings.manage'))
  with check (private.has_permission('settings.manage'));

-- Lebanon's VAT. Tax stays off until the business turns it on.
insert into public.tax_classes (name, rate, is_default, sort) values ('VAT', 11, true, 0);

-- -----------------------------------------------------------------------------
-- Categories (tree)
-- -----------------------------------------------------------------------------

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.categories (id),
  name text not null check (length(trim(name)) between 1 and 80),
  color text check (color ~ '^#[0-9a-fA-F]{6}$'),
  sort integer not null default 0,
  is_active boolean not null default true
);

select private.enable_standard_features('public.categories', 'products');

create unique index categories_name_unique
  on public.categories (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  where deleted_at is null;
create index categories_parent_idx on public.categories (parent_id) where deleted_at is null;

create policy categories_select on public.categories
  for select to authenticated using (private.has_permission('products.view'));
create policy categories_insert on public.categories
  for insert to authenticated with check (private.has_permission('products.manage'));
create policy categories_update on public.categories
  for update to authenticated
  using (private.has_permission('products.manage') or private.has_permission('products.delete'))
  with check (private.has_permission('products.manage') or private.has_permission('products.delete'));

-- -----------------------------------------------------------------------------
-- Brands
-- -----------------------------------------------------------------------------

create table public.brands (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  is_active boolean not null default true
);

select private.enable_standard_features('public.brands', 'products');

create unique index brands_name_unique on public.brands (lower(name)) where deleted_at is null;
create index brands_name_trgm on public.brands using gin (name extensions.gin_trgm_ops)
  where deleted_at is null;

create policy brands_select on public.brands
  for select to authenticated using (private.has_permission('products.view'));
create policy brands_insert on public.brands
  for insert to authenticated with check (private.has_permission('products.manage'));
create policy brands_update on public.brands
  for update to authenticated
  using (private.has_permission('products.manage') or private.has_permission('products.delete'))
  with check (private.has_permission('products.manage') or private.has_permission('products.delete'));

-- -----------------------------------------------------------------------------
-- Products & services
-- -----------------------------------------------------------------------------

create table public.products (
  id uuid primary key default gen_random_uuid(),
  type text not null default 'product' check (type in ('product', 'service')),
  name text not null check (length(trim(name)) between 1 and 200),
  description text check (length(description) <= 5000),
  category_id uuid references public.categories (id),
  brand_id uuid references public.brands (id),
  -- null = the default tax class (when tax is on)
  tax_class_id uuid references public.tax_classes (id),
  -- services never track stock themselves (their components do)
  track_stock boolean not null default true,
  is_active boolean not null default true
);

comment on table public.products is
  'Products and services. What is sold is always a variant (product_variants).';

select private.enable_standard_features('public.products', 'products');

create index products_category_idx on public.products (category_id) where deleted_at is null;
create index products_brand_idx on public.products (brand_id) where deleted_at is null;
create index products_name_idx on public.products (lower(name));
create index products_created_idx on public.products (created_at desc);

create policy products_select on public.products
  for select to authenticated using (private.has_permission('products.view'));
create policy products_insert on public.products
  for insert to authenticated with check (private.has_permission('products.manage'));
create policy products_update on public.products
  for update to authenticated
  using (private.has_permission('products.manage') or private.has_permission('products.delete'))
  with check (private.has_permission('products.manage') or private.has_permission('products.delete'));

-- -----------------------------------------------------------------------------
-- Options (Size, Color…) and their values (S, M, L…)
-- -----------------------------------------------------------------------------

create table public.product_options (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id),
  name text not null check (length(trim(name)) between 1 and 50),
  sort integer not null default 0
);

select private.enable_standard_features('public.product_options', 'products');

create unique index product_options_name_unique on public.product_options (product_id, lower(name))
  where deleted_at is null;

create table public.product_option_values (
  id uuid primary key default gen_random_uuid(),
  option_id uuid not null references public.product_options (id),
  value text not null check (length(trim(value)) between 1 and 80),
  sort integer not null default 0
);

select private.enable_standard_features('public.product_option_values', 'products');

create unique index product_option_values_unique on public.product_option_values (option_id, lower(value))
  where deleted_at is null;

-- -----------------------------------------------------------------------------
-- Variants: the sellable item
-- -----------------------------------------------------------------------------

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id),
  -- one value per option of the product, kept sorted; '{}' for the default variant
  option_value_ids uuid[] not null default '{}',
  -- "Red / M", kept in sync with the option values
  title text not null default '',
  sku text check (sku is null or sku ~ '^\S{1,64}$'),
  price numeric(20, 4) not null default 0 check (price >= 0),
  cost numeric(20, 4) not null default 0 check (cost >= 0),
  is_active boolean not null default true,
  sort integer not null default 0
);

comment on column public.product_variants.price is 'Sale price in the base currency.';
comment on column public.product_variants.cost is
  'Cost in the base currency. Not readable through the API: use public.variant_costs().';

select private.enable_standard_features('public.product_variants', 'products');

create unique index product_variants_combo_unique on public.product_variants (product_id, option_value_ids)
  where deleted_at is null;
create unique index product_variants_sku_unique on public.product_variants (lower(sku))
  where deleted_at is null and sku is not null;
create index product_variants_product_idx on public.product_variants (product_id) where deleted_at is null;

create policy product_variants_select on public.product_variants
  for select to authenticated using (private.has_permission('products.view'));
create policy product_variants_insert on public.product_variants
  for insert to authenticated with check (private.has_permission('products.manage'));
create policy product_variants_update on public.product_variants
  for update to authenticated
  using (private.has_permission('products.manage') or private.has_permission('products.delete'))
  with check (private.has_permission('products.manage') or private.has_permission('products.delete'));

-- Hide the cost column (RLS filters rows, not columns).
revoke select on public.product_variants from anon, authenticated;
grant select (
  id, product_id, option_value_ids, title, sku, price, is_active, sort,
  created_at, created_by, updated_at, updated_by, deleted_at, deleted_by
) on public.product_variants to authenticated;

-- -----------------------------------------------------------------------------
-- Barcodes (several per variant), per-location prices, components, images
-- -----------------------------------------------------------------------------

create table public.variant_barcodes (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants (id),
  barcode text not null check (barcode ~ '^\S{1,64}$')
);

select private.enable_standard_features('public.variant_barcodes', 'products');

create unique index variant_barcodes_unique on public.variant_barcodes (barcode) where deleted_at is null;
create index variant_barcodes_variant_idx on public.variant_barcodes (variant_id) where deleted_at is null;

create table public.variant_location_prices (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants (id),
  location_id uuid not null references public.locations (id),
  price numeric(20, 4) not null check (price >= 0)
);

comment on table public.variant_location_prices is
  'Optional price of a variant at one location (base currency). Without a row, the variant price applies.';

select private.enable_standard_features('public.variant_location_prices', 'products');

create unique index variant_location_prices_unique on public.variant_location_prices (variant_id, location_id)
  where deleted_at is null;

create table public.variant_components (
  id uuid primary key default gen_random_uuid(),
  -- the service / bundle variant being sold
  variant_id uuid not null references public.product_variants (id),
  -- the stocked variant it consumes
  component_variant_id uuid not null references public.product_variants (id),
  quantity numeric(20, 4) not null check (quantity > 0)
);

comment on table public.variant_components is
  'Stock a variant consumes when sold, e.g. "Hair coloring" uses 1 x dye tube.';

select private.enable_standard_features('public.variant_components', 'products');

create unique index variant_components_unique on public.variant_components (variant_id, component_variant_id)
  where deleted_at is null;
create index variant_components_component_idx on public.variant_components (component_variant_id)
  where deleted_at is null;

create table public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id),
  -- optional: the picture of one variant (e.g. the red one)
  variant_id uuid references public.product_variants (id),
  path text not null check (path ~ '^products/'),
  sort integer not null default 0
);

select private.enable_standard_features('public.product_images', 'products');

create index product_images_product_idx on public.product_images (product_id, sort) where deleted_at is null;

-- Same rules for all the product child tables.
do $$
declare
  t text;
begin
  foreach t in array array[
    'product_options', 'product_option_values', 'variant_barcodes', 'variant_components', 'product_images'
  ] loop
    execute format(
      'create policy %1$s_select on public.%1$s for select to authenticated
         using (private.has_permission(''products.view''))', t);
    execute format(
      'create policy %1$s_insert on public.%1$s for insert to authenticated
         with check (private.has_permission(''products.manage''))', t);
    execute format(
      'create policy %1$s_update on public.%1$s for update to authenticated
         using (private.has_permission(''products.manage'') or private.has_permission(''products.delete''))
         with check (private.has_permission(''products.manage'') or private.has_permission(''products.delete''))', t);
  end loop;
end;
$$;

-- Location prices: only at locations you work at.
create policy variant_location_prices_select on public.variant_location_prices
  for select to authenticated using (private.has_permission('products.view'));
create policy variant_location_prices_insert on public.variant_location_prices
  for insert to authenticated
  with check (private.has_permission('products.manage') and private.has_location_access(location_id));
create policy variant_location_prices_update on public.variant_location_prices
  for update to authenticated
  using ((private.has_permission('products.manage') or private.has_permission('products.delete'))
         and private.has_location_access(location_id))
  with check ((private.has_permission('products.manage') or private.has_permission('products.delete'))
              and private.has_location_access(location_id));

-- -----------------------------------------------------------------------------
-- Guards
-- -----------------------------------------------------------------------------

create or replace function private.tg_categories_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  new.name := trim(new.name);

  if new.parent_id is not null
     and (tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id) then
    if not exists (select 1 from public.categories where id = new.parent_id and deleted_at is null) then
      raise exception using errcode = '22023', message = 'The parent category doesn''t exist.';
    end if;
    -- no loops: the new parent must not be this category or one of its subcategories
    if tg_op = 'UPDATE' and exists (
      with recursive up as (
        select c.id, c.parent_id from public.categories c where c.id = new.parent_id
        union
        select c.id, c.parent_id from public.categories c join up on c.id = up.parent_id
      )
      select 1 from up where up.id = new.id
    ) then
      raise exception using errcode = '22023', message = 'A category can''t be inside itself or its subcategories.';
    end if;
  end if;

  if tg_op = 'UPDATE' and old.deleted_at is null and new.deleted_at is not null then
    if exists (select 1 from public.categories where parent_id = new.id and deleted_at is null) then
      raise exception using errcode = '22023',
        message = 'This category has subcategories. Move or delete them first.';
    end if;
    select count(*) into v_count from public.products where category_id = new.id and deleted_at is null;
    if v_count > 0 then
      raise exception using errcode = '22023',
        message = format('%s product(s) are in this category. Move them to another category first.', v_count);
    end if;
  end if;

  return new;
end;
$$;

create trigger tg_10_categories_guard
  before insert or update on public.categories
  for each row execute function private.tg_categories_guard();

create or replace function private.tg_brands_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  new.name := trim(new.name);

  if tg_op = 'UPDATE' and old.deleted_at is null and new.deleted_at is not null then
    select count(*) into v_count from public.products where brand_id = new.id and deleted_at is null;
    if v_count > 0 then
      raise exception using errcode = '22023',
        message = format('%s product(s) use this brand. Change their brand first.', v_count);
    end if;
  end if;

  return new;
end;
$$;

create trigger tg_10_brands_guard
  before insert or update on public.brands
  for each row execute function private.tg_brands_guard();

create or replace function private.tg_tax_classes_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  new.name := trim(new.name);

  if tg_op = 'UPDATE' and old.deleted_at is null and new.deleted_at is not null then
    if new.is_default then
      raise exception using errcode = '22023',
        message = 'This is the default tax class. Make another one the default first.';
    end if;
    select count(*) into v_count from public.products where tax_class_id = new.id and deleted_at is null;
    if v_count > 0 then
      raise exception using errcode = '22023',
        message = format('%s product(s) use this tax class. Change them first.', v_count);
    end if;
  end if;

  return new;
end;
$$;

create trigger tg_10_tax_classes_guard
  before insert or update on public.tax_classes
  for each row execute function private.tg_tax_classes_guard();

create or replace function private.tg_products_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_used_by text;
begin
  new.name := trim(new.name);
  new.description := nullif(trim(new.description), '');

  -- a service is never stocked itself
  if new.type = 'service' then
    new.track_stock := false;
  end if;

  if new.category_id is not null and (tg_op = 'INSERT' or new.category_id is distinct from old.category_id)
     and not exists (select 1 from public.categories where id = new.category_id and deleted_at is null) then
    raise exception using errcode = '22023', message = 'That category doesn''t exist.';
  end if;
  if new.brand_id is not null and (tg_op = 'INSERT' or new.brand_id is distinct from old.brand_id)
     and not exists (select 1 from public.brands where id = new.brand_id and deleted_at is null) then
    raise exception using errcode = '22023', message = 'That brand doesn''t exist.';
  end if;
  if new.tax_class_id is not null and (tg_op = 'INSERT' or new.tax_class_id is distinct from old.tax_class_id)
     and not exists (select 1 from public.tax_classes where id = new.tax_class_id and deleted_at is null) then
    raise exception using errcode = '22023', message = 'That tax class doesn''t exist.';
  end if;

  if tg_op = 'UPDATE' and old.deleted_at is null and new.deleted_at is not null then
    select p.name into v_used_by
      from public.variant_components vc
      join public.product_variants cv on cv.id = vc.component_variant_id
      join public.product_variants v on v.id = vc.variant_id
      join public.products p on p.id = v.product_id
     where cv.product_id = new.id
       and vc.deleted_at is null
       and v.deleted_at is null
       and p.deleted_at is null
       and p.id <> new.id
     limit 1;
    if v_used_by is not null then
      raise exception using errcode = '22023',
        message = format('"%s" uses this product as a component. Remove it there first.', v_used_by);
    end if;
  end if;

  return new;
end;
$$;

create trigger tg_10_products_guard
  before insert or update on public.products
  for each row execute function private.tg_products_guard();

-- "Red / M" for a set of option value ids, in option order.
create or replace function private.variant_title(p_option_value_ids uuid[])
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(string_agg(ov.value, ' / ' order by o.sort, o.created_at), '')
    from public.product_option_values ov
    join public.product_options o on o.id = ov.option_id
   where ov.id = any(p_option_value_ids);
$$;

create or replace function private.tg_product_variants_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_used_by text;
begin
  new.sku := nullif(trim(new.sku), '');

  if tg_op = 'UPDATE' and new.product_id <> old.product_id then
    raise exception using errcode = '22023', message = 'A variant can''t move to another product.';
  end if;

  if tg_op = 'INSERT' or new.option_value_ids is distinct from old.option_value_ids then
    new.option_value_ids := array(select distinct x from unnest(new.option_value_ids) x order by x);

    if exists (
      select 1
        from unnest(new.option_value_ids) x(id)
        left join public.product_option_values ov on ov.id = x.id and ov.deleted_at is null
        left join public.product_options o on o.id = ov.option_id and o.deleted_at is null
       where o.id is null or o.product_id <> new.product_id
    ) then
      raise exception using errcode = '22023', message = 'A variant can only use its own product''s option values.';
    end if;

    if (select count(distinct ov.option_id)
          from public.product_option_values ov
         where ov.id = any(new.option_value_ids)) <> cardinality(new.option_value_ids) then
      raise exception using errcode = '22023', message = 'A variant has one value per option.';
    end if;

    new.title := private.variant_title(new.option_value_ids);
  end if;

  -- deleting a variant another product consumes would break that product
  if tg_op = 'UPDATE' and old.deleted_at is null and new.deleted_at is not null then
    select p.name into v_used_by
      from public.variant_components vc
      join public.product_variants v on v.id = vc.variant_id
      join public.products p on p.id = v.product_id
     where vc.component_variant_id = new.id
       and vc.deleted_at is null
       and v.deleted_at is null
       and p.deleted_at is null
       and p.id <> new.product_id
     limit 1;
    if v_used_by is not null then
      raise exception using errcode = '22023',
        message = format('"%s" uses this variant as a component. Remove it there first.', v_used_by);
    end if;
  end if;

  return new;
end;
$$;

create trigger tg_10_product_variants_guard
  before insert or update on public.product_variants
  for each row execute function private.tg_product_variants_guard();

-- A deleted variant takes its barcodes, location prices, components and images with it
-- (so its barcodes can be reused).
create or replace function private.tg_product_variants_cascade()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.deleted_at is null and new.deleted_at is not null then
    update public.variant_barcodes set deleted_at = now() where variant_id = new.id and deleted_at is null;
    update public.variant_location_prices set deleted_at = now() where variant_id = new.id and deleted_at is null;
    update public.variant_components set deleted_at = now() where variant_id = new.id and deleted_at is null;
    update public.product_images set deleted_at = now() where variant_id = new.id and deleted_at is null;
  end if;
  return null;
end;
$$;

create trigger tg_20_product_variants_cascade
  after update of deleted_at on public.product_variants
  for each row execute function private.tg_product_variants_cascade();

-- Option values renamed or reordered: refresh variant titles.
create or replace function private.refresh_variant_titles(p_product_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.product_variants v
     set title = private.variant_title(v.option_value_ids)
   where v.product_id = p_product_id
     and v.deleted_at is null
     and v.title is distinct from private.variant_title(v.option_value_ids);
$$;

create or replace function private.tg_variant_components_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.deleted_at is not null then
    return new;
  end if;

  if new.component_variant_id = new.variant_id then
    raise exception using errcode = '22023', message = 'An item can''t consume itself.';
  end if;

  if not exists (
    select 1
      from public.product_variants v
      join public.products p on p.id = v.product_id
     where v.id = new.component_variant_id
       and v.deleted_at is null
       and p.deleted_at is null
       and p.type = 'product'
       and p.track_stock
  ) then
    raise exception using errcode = '22023',
      message = 'Components must be stocked products (not services).';
  end if;

  -- one level only: a component can't have components, and an item with components isn't one
  if exists (select 1 from public.variant_components
              where variant_id = new.component_variant_id and deleted_at is null) then
    raise exception using errcode = '22023', message = 'A component can''t have components itself.';
  end if;
  if exists (select 1 from public.variant_components
              where component_variant_id = new.variant_id and deleted_at is null) then
    raise exception using errcode = '22023',
      message = 'This item is a component of something else, so it can''t have components.';
  end if;

  return new;
end;
$$;

create trigger tg_10_variant_components_guard
  before insert or update on public.variant_components
  for each row execute function private.tg_variant_components_guard();

create or replace function private.tg_variant_barcodes_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.barcode := trim(new.barcode);
  return new;
end;
$$;

create trigger tg_10_variant_barcodes_guard
  before insert or update on public.variant_barcodes
  for each row execute function private.tg_variant_barcodes_guard();

grant execute on function
  private.variant_title(uuid[]),
  private.refresh_variant_titles(uuid)
to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Search: one text per product (name, SKUs, variant titles, barcodes), trigram
-- indexed. Kept in the private schema so updating it doesn't touch the audited
-- products row.
-- -----------------------------------------------------------------------------

create table private.product_search (
  product_id uuid primary key references public.products (id),
  search text not null default ''
);

create index product_search_trgm on private.product_search using gin (search extensions.gin_trgm_ops);

grant select on private.product_search to authenticated, service_role;

create or replace function private.refresh_product_search(p_product_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.product_search (product_id, search)
  select p.id,
         concat_ws(' ',
           p.name,
           (select string_agg(concat_ws(' ', v.sku, nullif(v.title, '')), ' ')
              from public.product_variants v
             where v.product_id = p.id and v.deleted_at is null),
           (select string_agg(b.barcode, ' ')
              from public.variant_barcodes b
              join public.product_variants v on v.id = b.variant_id
             where v.product_id = p.id and v.deleted_at is null and b.deleted_at is null))
    from public.products p
   where p.id = p_product_id
  on conflict (product_id) do update set search = excluded.search;
$$;

create or replace function private.tg_refresh_product_search()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'products' then
    perform private.refresh_product_search(new.id);
  elsif tg_table_name = 'product_variants' then
    perform private.refresh_product_search(new.product_id);
  elsif tg_table_name = 'variant_barcodes' then
    perform private.refresh_product_search(
      (select v.product_id from public.product_variants v where v.id = new.variant_id));
  end if;
  return null;
end;
$$;

create trigger tg_30_search after insert or update on public.products
  for each row execute function private.tg_refresh_product_search();
create trigger tg_30_search after insert or update on public.product_variants
  for each row execute function private.tg_refresh_product_search();
create trigger tg_30_search after insert or update on public.variant_barcodes
  for each row execute function private.tg_refresh_product_search();

-- -----------------------------------------------------------------------------
-- Read models
-- -----------------------------------------------------------------------------

-- Categories in tree order with their path ("Hair > Color"), depth and product count.
create view public.category_tree
with (security_invoker = true)
as
with recursive t as (
  select c.id, c.parent_id, c.name, c.color, c.sort, c.is_active,
         0 as depth,
         c.name::text as path,
         array[c.id] as path_ids,
         array[to_char(c.sort, 'FM0000000000') || lower(c.name)] as sort_key
    from public.categories c
   where c.parent_id is null and c.deleted_at is null
  union all
  select c.id, c.parent_id, c.name, c.color, c.sort, c.is_active,
         t.depth + 1,
         t.path || ' > ' || c.name,
         t.path_ids || c.id,
         t.sort_key || (to_char(c.sort, 'FM0000000000') || lower(c.name))
    from public.categories c
    join t on c.parent_id = t.id
   where c.deleted_at is null
)
select t.*,
       (select count(*)::int from public.products p
         where p.category_id = t.id and p.deleted_at is null) as product_count
  from t;

-- One row per product for the server-side product list.
create view public.product_list
with (security_invoker = true)
as
select p.id,
       p.type,
       p.name,
       p.category_id,
       c.name as category_name,
       p.brand_id,
       b.name as brand_name,
       p.tax_class_id,
       p.track_stock,
       p.is_active,
       p.created_at,
       p.updated_at,
       p.deleted_at,
       coalesce(v.variant_count, 0) as variant_count,
       v.price_min,
       v.price_max,
       v.sku,
       img.path as image_path,
       coalesce(s.search, p.name) as search
  from public.products p
  left join public.categories c on c.id = p.category_id
  left join public.brands b on b.id = p.brand_id
  left join lateral (
    select count(*)::int as variant_count,
           min(pv.price) as price_min,
           max(pv.price) as price_max,
           case when count(*) = 1 then min(pv.sku) end as sku
      from public.product_variants pv
     where pv.product_id = p.id and pv.deleted_at is null
  ) v on true
  left join lateral (
    select pi.path
      from public.product_images pi
     where pi.product_id = p.id and pi.deleted_at is null
     order by pi.sort, pi.created_at
     limit 1
  ) img on true
  left join private.product_search s on s.product_id = p.id;

-- Cost prices of a product's variants (empty without products.view_cost).
create or replace function public.variant_costs(p_product_id uuid)
returns table (variant_id uuid, cost numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.cost
    from public.product_variants v
   where v.product_id = p_product_id
     and v.deleted_at is null
     and private.has_permission('products.view')
     and private.has_permission('products.view_cost');
$$;

revoke all on function public.variant_costs(uuid) from public, anon;
grant execute on function public.variant_costs(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Storage: product images (public read: tills and receipts show them)
-- -----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy product_images_read on storage.objects
  for select
  using (bucket_id = 'product-images');

create policy product_images_upload on storage.objects
  for insert to authenticated
  with check (bucket_id = 'product-images' and private.has_permission('products.manage'));
