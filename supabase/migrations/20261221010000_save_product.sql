-- =============================================================================
-- Shift POS: phase 2 — saving a product as a whole
--
-- public.save_product(payload) creates or updates a product with its options,
-- values, variants, barcodes, location prices, components and images in one
-- transaction. It runs as the caller (SECURITY INVOKER), so RLS and the audit
-- log see the real person.
--
-- Payload (keys left out are left unchanged; lists that are given replace what
-- was there, and what's missing is soft-deleted):
-- {
--   "id": uuid | null,                       -- null = new product
--   "type": "product" | "service", "name", "description",
--   "category_id", "brand_id", "tax_class_id", "track_stock", "is_active",
--   "options":  [{ "id"?, "name": "Size", "values": [{ "id"?, "value": "M" } | "M", ...] }],  -- max 3
--   "variants": [{
--      "id"?, "options": { "Size": "M", "Color": "Red" },   -- {} for a product without options
--      "sku", "price", "cost" (needs products.view_cost), "is_active",
--      "barcodes": ["123", ...],
--      "location_prices": [{ "location_id", "price" }],
--      "components": [{ "variant_id", "quantity" }]
--   }],
--   "images": [{ "path": "products/…", "variant_id"? }]
-- }
--
-- private.upsert_product(payload, merge => true) is the import flavour: products
-- are matched by id or by any variant's SKU, references can be given by name
-- (category_path "Hair > Color", brand_name, tax_class_name; missing categories
-- and brands are created), variants are matched by id, SKU or options, new
-- option values are added, and nothing that's missing from the payload is
-- removed.
-- =============================================================================

-- "Hair > Color" -> category id, creating the missing levels. Blank -> null.
create or replace function private.resolve_category_path(p_path text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_parent uuid := null;
  v_id uuid;
  v_name text;
begin
  if nullif(trim(p_path), '') is null then
    return null;
  end if;

  foreach v_name in array regexp_split_to_array(trim(p_path), '\s*>\s*') loop
    v_name := trim(v_name);
    continue when v_name = '';
    select id into v_id
      from public.categories
     where deleted_at is null
       and parent_id is not distinct from v_parent
       and lower(name) = lower(v_name);
    if v_id is null then
      insert into public.categories (parent_id, name) values (v_parent, v_name) returning id into v_id;
    end if;
    v_parent := v_id;
    v_id := null;
  end loop;

  return v_parent;
end;
$$;

create or replace function private.resolve_brand(p_name text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if nullif(trim(p_name), '') is null then
    return null;
  end if;
  select id into v_id from public.brands where deleted_at is null and lower(name) = lower(trim(p_name));
  if v_id is null then
    insert into public.brands (name) values (trim(p_name)) returning id into v_id;
  end if;
  return v_id;
end;
$$;

create or replace function private.set_variant_barcodes(p_variant_id uuid, p_barcodes text[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_code text;
  v_owner text;
begin
  foreach v_code in array coalesce(p_barcodes, '{}') loop
    select p.name || nullif(' (' || nullif(v.title, '') || ')', ' ()') || case when p.deleted_at is not null then ' (deleted)' else '' end
      into v_owner
      from public.variant_barcodes b
      join public.product_variants v on v.id = b.variant_id
      join public.products p on p.id = v.product_id
     where b.barcode = v_code and b.deleted_at is null and b.variant_id <> p_variant_id
     limit 1;
    if v_owner is not null then
      raise exception using errcode = '23505',
        message = format('Barcode %s is already used by %s.', v_code, v_owner);
    end if;

    if not exists (select 1 from public.variant_barcodes
                    where variant_id = p_variant_id and barcode = v_code and deleted_at is null) then
      insert into public.variant_barcodes (variant_id, barcode) values (p_variant_id, v_code);
    end if;
  end loop;

  update public.variant_barcodes
     set deleted_at = now()
   where variant_id = p_variant_id
     and deleted_at is null
     and not (barcode = any(coalesce(p_barcodes, '{}')));
end;
$$;

create or replace function private.set_variant_location_prices(p_variant_id uuid, p_prices jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_item jsonb;
  v_location uuid;
  v_price numeric;
  v_keep uuid[] := '{}';
begin
  for v_item in select value from jsonb_array_elements(coalesce(p_prices, '[]')) loop
    v_location := nullif(v_item ->> 'location_id', '')::uuid;
    v_price := nullif(v_item ->> 'price', '')::numeric;
    continue when v_location is null or v_price is null;
    v_keep := v_keep || v_location;

    update public.variant_location_prices
       set price = v_price
     where variant_id = p_variant_id and location_id = v_location and deleted_at is null
       and price is distinct from v_price;
    if not exists (select 1 from public.variant_location_prices
                    where variant_id = p_variant_id and location_id = v_location and deleted_at is null) then
      insert into public.variant_location_prices (variant_id, location_id, price)
      values (p_variant_id, v_location, v_price);
    end if;
  end loop;

  update public.variant_location_prices
     set deleted_at = now()
   where variant_id = p_variant_id
     and deleted_at is null
     and not (location_id = any(v_keep));
end;
$$;

create or replace function private.set_variant_components(p_variant_id uuid, p_components jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_item jsonb;
  v_component uuid;
  v_qty numeric;
  v_keep uuid[] := '{}';
begin
  -- remove first, so a component that becomes a parent (or vice versa) is checked against the new set
  update public.variant_components
     set deleted_at = now()
   where variant_id = p_variant_id
     and deleted_at is null
     and not (component_variant_id = any(array(
       select (x ->> 'variant_id')::uuid from jsonb_array_elements(coalesce(p_components, '[]')) x
        where nullif(x ->> 'variant_id', '') is not null)));

  for v_item in select value from jsonb_array_elements(coalesce(p_components, '[]')) loop
    v_component := nullif(v_item ->> 'variant_id', '')::uuid;
    v_qty := coalesce(nullif(v_item ->> 'quantity', '')::numeric, 1);
    continue when v_component is null;
    if v_component = any(v_keep) then
      raise exception using errcode = '22023', message = 'The same component is listed twice.';
    end if;
    v_keep := v_keep || v_component;

    update public.variant_components
       set quantity = v_qty
     where variant_id = p_variant_id and component_variant_id = v_component and deleted_at is null
       and quantity is distinct from v_qty;
    if not exists (select 1 from public.variant_components
                    where variant_id = p_variant_id and component_variant_id = v_component and deleted_at is null) then
      insert into public.variant_components (variant_id, component_variant_id, quantity)
      values (p_variant_id, v_component, v_qty);
    end if;
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------

create or replace function private.upsert_product(p jsonb, p_merge boolean default false)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_action text;
  v_type text := coalesce(nullif(p ->> 'type', ''), 'product');
  v_category uuid;
  v_brand uuid;
  v_tax uuid;
  v_opt jsonb;
  v_opt_id uuid;
  v_opt_name text;
  v_opt_ids uuid[] := '{}';
  v_val jsonb;
  v_val_id uuid;
  v_val_text text;
  v_val_ids uuid[];
  v_var jsonb;
  v_var_id uuid;
  v_combo uuid[];
  v_listed_ids uuid[];
  v_keep_vars uuid[] := '{}';
  v_sku text;
  v_owner text;
  v_key text;
  v_value text;
  v_i integer;
  v_j integer;
  v_option_count integer;
  v_variant_count integer;
  v_img jsonb;
  v_img_paths text[] := '{}';
  v_can_cost boolean := private.has_permission('products.view_cost');
begin
  if not private.has_permission('products.manage') then
    raise exception using errcode = '42501', message = 'Missing permission: products.manage';
  end if;
  if v_type not in ('product', 'service') then
    raise exception using errcode = '22023', message = format('Unknown type "%s" (use product or service).', v_type);
  end if;

  -- References (by id, or by name when importing)
  if p ? 'category_path' then
    v_category := private.resolve_category_path(p ->> 'category_path');
  else
    v_category := nullif(p ->> 'category_id', '')::uuid;
  end if;
  if p ? 'brand_name' then
    v_brand := private.resolve_brand(p ->> 'brand_name');
  else
    v_brand := nullif(p ->> 'brand_id', '')::uuid;
  end if;
  if p ? 'tax_class_name' and nullif(trim(p ->> 'tax_class_name'), '') is not null then
    select id into v_tax from public.tax_classes
     where deleted_at is null and lower(name) = lower(trim(p ->> 'tax_class_name'));
    if v_tax is null then
      raise exception using errcode = '22023', message = format('Unknown tax class "%s".', trim(p ->> 'tax_class_name'));
    end if;
  else
    v_tax := nullif(p ->> 'tax_class_id', '')::uuid;
  end if;

  -- Importing: find the product by one of its SKUs
  if v_id is null and p_merge then
    select v.product_id into v_id
      from public.product_variants v
      join public.products pr on pr.id = v.product_id
     where v.deleted_at is null and pr.deleted_at is null
       and lower(v.sku) in (select lower(trim(x ->> 'sku'))
                              from jsonb_array_elements(coalesce(p -> 'variants', '[]')) x
                             where nullif(trim(x ->> 'sku'), '') is not null)
     limit 1;
  end if;

  -- ---------------------------------------------------------------------------
  -- The product
  -- ---------------------------------------------------------------------------
  if v_id is not null then
    if not exists (select 1 from public.products where id = v_id and deleted_at is null) then
      raise exception using errcode = '22023', message = 'This product no longer exists (it may have been deleted).';
    end if;

    update public.products set
      type = case when p ? 'type' then v_type else type end,
      name = case when p ? 'name' then p ->> 'name' else name end,
      description = case when p ? 'description' then p ->> 'description' else description end,
      category_id = case when p ? 'category_id' or p ? 'category_path' then v_category else category_id end,
      brand_id = case when p ? 'brand_id' or p ? 'brand_name' then v_brand else brand_id end,
      tax_class_id = case when p ? 'tax_class_id' or p ? 'tax_class_name' then v_tax else tax_class_id end,
      track_stock = case when p ? 'track_stock' then (p ->> 'track_stock')::boolean else track_stock end,
      is_active = case when p ? 'is_active' then (p ->> 'is_active')::boolean else is_active end
    where id = v_id;
    v_action := 'updated';
  else
    if nullif(trim(p ->> 'name'), '') is null then
      raise exception using errcode = '22023', message = 'A product needs a name.';
    end if;

    insert into public.products (type, name, description, category_id, brand_id, tax_class_id, track_stock, is_active)
    values (
      v_type,
      p ->> 'name',
      p ->> 'description',
      v_category,
      v_brand,
      v_tax,
      coalesce((p ->> 'track_stock')::boolean, v_type = 'product'),
      coalesce((p ->> 'is_active')::boolean, true)
    )
    returning id into v_id;
    v_action := 'created';
  end if;

  -- ---------------------------------------------------------------------------
  -- Variants that are no longer listed go first (so their options can go too)
  -- ---------------------------------------------------------------------------
  if not p_merge and p ? 'variants' then
    v_listed_ids := array(
      select nullif(x ->> 'id', '')::uuid
        from jsonb_array_elements(p -> 'variants') x
       where nullif(x ->> 'id', '') is not null);

    update public.product_variants
       set deleted_at = now()
     where product_id = v_id
       and deleted_at is null
       and not (id = any(v_listed_ids));
  end if;

  -- ---------------------------------------------------------------------------
  -- Options and values
  -- ---------------------------------------------------------------------------
  if p ? 'options' then
    if jsonb_array_length(p -> 'options') > 3 then
      raise exception using errcode = '22023',
        message = 'A product can have up to 3 options (for example Size, Color and Material).';
    end if;

    v_i := 0;
    for v_opt in select value from jsonb_array_elements(p -> 'options') loop
      v_opt_name := trim(v_opt ->> 'name');
      if coalesce(v_opt_name, '') = '' then
        raise exception using errcode = '22023', message = 'Every option needs a name (for example Size).';
      end if;

      v_opt_id := null;
      if nullif(v_opt ->> 'id', '') is not null then
        select id into v_opt_id from public.product_options
         where id = (v_opt ->> 'id')::uuid and product_id = v_id and deleted_at is null;
      end if;
      if v_opt_id is null then
        select id into v_opt_id from public.product_options
         where product_id = v_id and deleted_at is null and lower(name) = lower(v_opt_name);
      end if;
      if v_opt_id = any(v_opt_ids) then
        raise exception using errcode = '22023', message = format('The option "%s" is listed twice.', v_opt_name);
      end if;

      if v_opt_id is null then
        insert into public.product_options (product_id, name, sort)
        values (v_id, v_opt_name, v_i)
        returning id into v_opt_id;
      else
        update public.product_options
           set name = v_opt_name, sort = v_i
         where id = v_opt_id
           and (name is distinct from v_opt_name or sort is distinct from v_i);
      end if;
      v_opt_ids := v_opt_ids || v_opt_id;

      v_val_ids := '{}';
      v_j := 0;
      for v_val in select value from jsonb_array_elements(coalesce(v_opt -> 'values', '[]')) loop
        if jsonb_typeof(v_val) = 'object' then
          v_val_text := trim(v_val ->> 'value');
          v_val_id := nullif(v_val ->> 'id', '')::uuid;
        else
          v_val_text := trim(v_val #>> '{}');
          v_val_id := null;
        end if;
        if coalesce(v_val_text, '') = '' then
          raise exception using errcode = '22023', message = format('The option "%s" has an empty value.', v_opt_name);
        end if;

        if v_val_id is not null then
          select id into v_val_id from public.product_option_values
           where id = v_val_id and option_id = v_opt_id and deleted_at is null;
        end if;
        if v_val_id is null then
          select id into v_val_id from public.product_option_values
           where option_id = v_opt_id and deleted_at is null and lower(value) = lower(v_val_text);
        end if;
        if v_val_id = any(v_val_ids) then
          raise exception using errcode = '22023',
            message = format('"%s" is listed twice in the option "%s".', v_val_text, v_opt_name);
        end if;

        if v_val_id is null then
          insert into public.product_option_values (option_id, value, sort)
          values (v_opt_id, v_val_text, v_j)
          returning id into v_val_id;
        else
          update public.product_option_values
             set value = v_val_text, sort = v_j
           where id = v_val_id
             and (value is distinct from v_val_text or sort is distinct from v_j);
        end if;
        v_val_ids := v_val_ids || v_val_id;
        v_j := v_j + 1;
      end loop;

      if not p_merge then
        update public.product_option_values
           set deleted_at = now()
         where option_id = v_opt_id and deleted_at is null and not (id = any(v_val_ids));
      end if;

      v_i := v_i + 1;
    end loop;

    if not p_merge then
      update public.product_option_values ov
         set deleted_at = now()
        from public.product_options o
       where o.id = ov.option_id and o.product_id = v_id
         and ov.deleted_at is null and not (o.id = any(v_opt_ids));
      update public.product_options
         set deleted_at = now()
       where product_id = v_id and deleted_at is null and not (id = any(v_opt_ids));
    end if;
  end if;

  -- ---------------------------------------------------------------------------
  -- Variants
  -- ---------------------------------------------------------------------------
  if p ? 'variants' then
    select count(*) into v_option_count from public.product_options where product_id = v_id and deleted_at is null;

    v_i := 0;
    for v_var in select value from jsonb_array_elements(p -> 'variants') loop
      -- which option values?
      v_combo := '{}';
      for v_key, v_value in select key, value from jsonb_each_text(coalesce(v_var -> 'options', '{}')) loop
        continue when nullif(trim(v_value), '') is null;

        select id into v_opt_id from public.product_options
         where product_id = v_id and deleted_at is null and lower(name) = lower(trim(v_key));
        if v_opt_id is null then
          raise exception using errcode = '22023', message = format('This product has no option "%s".', trim(v_key));
        end if;

        select id into v_val_id from public.product_option_values
         where option_id = v_opt_id and deleted_at is null and lower(value) = lower(trim(v_value));
        if v_val_id is null then
          if not p_merge then
            raise exception using errcode = '22023',
              message = format('"%s" is not a value of the option "%s".', trim(v_value), trim(v_key));
          end if;
          insert into public.product_option_values (option_id, value, sort)
          values (v_opt_id, trim(v_value),
                  (select coalesce(max(sort) + 1, 0) from public.product_option_values
                    where option_id = v_opt_id and deleted_at is null))
          returning id into v_val_id;
        end if;
        v_combo := v_combo || v_val_id;
      end loop;
      v_combo := array(select x from unnest(v_combo) x order by x);

      if cardinality(v_combo) <> v_option_count then
        raise exception using errcode = '22023',
          message = format('Variant %s needs one value for each option (%s).', v_i + 1,
            (select string_agg(name, ', ' order by sort) from public.product_options
              where product_id = v_id and deleted_at is null));
      end if;

      -- which variant?
      v_var_id := null;
      v_sku := nullif(trim(v_var ->> 'sku'), '');
      if nullif(v_var ->> 'id', '') is not null then
        select id into v_var_id from public.product_variants
         where id = (v_var ->> 'id')::uuid and product_id = v_id and deleted_at is null;
        if v_var_id is null then
          raise exception using errcode = '22023', message = 'A variant was removed while you were editing. Reload and try again.';
        end if;
      end if;
      if v_var_id is null and p_merge and v_sku is not null then
        select id into v_var_id from public.product_variants
         where product_id = v_id and deleted_at is null and lower(sku) = lower(v_sku);
      end if;
      if v_var_id is null then
        select id into v_var_id from public.product_variants
         where product_id = v_id and deleted_at is null and option_value_ids = v_combo;
      end if;
      if v_var_id = any(v_keep_vars) then
        raise exception using errcode = '22023',
          message = format('Two variants have the same options (%s).', coalesce(nullif(private.variant_title(v_combo), ''), 'none'));
      end if;

      -- the SKU must be free
      if v_sku is not null then
        select pr.name || case when pr.deleted_at is not null then ' (deleted)' else '' end into v_owner
          from public.product_variants v
          join public.products pr on pr.id = v.product_id
         where lower(v.sku) = lower(v_sku) and v.deleted_at is null and v.id is distinct from v_var_id
         limit 1;
        if v_owner is not null then
          raise exception using errcode = '23505', message = format('SKU %s is already used by %s.', v_sku, v_owner);
        end if;
      end if;

      if v_var ? 'cost' and not v_can_cost then
        raise exception using errcode = '42501', message = 'Missing permission: products.view_cost (needed to set costs)';
      end if;

      if v_var_id is null then
        insert into public.product_variants (product_id, option_value_ids, sku, price, cost, is_active, sort)
        values (
          v_id, v_combo, v_sku,
          coalesce(nullif(v_var ->> 'price', '')::numeric, 0),
          coalesce(nullif(v_var ->> 'cost', '')::numeric, 0),
          coalesce((v_var ->> 'is_active')::boolean, true),
          v_i)
        returning id into v_var_id;
      else
        update public.product_variants set
          option_value_ids = v_combo,
          sku = case when v_var ? 'sku' then v_sku else sku end,
          price = case when v_var ? 'price' then coalesce(nullif(v_var ->> 'price', '')::numeric, 0) else price end,
          is_active = case when v_var ? 'is_active' then (v_var ->> 'is_active')::boolean else is_active end,
          sort = case when p_merge then sort else v_i end
        where id = v_var_id;

        -- cost isn't readable by the caller, so it's set on its own (no "else cost")
        if v_var ? 'cost' then
          update public.product_variants
             set cost = coalesce(nullif(v_var ->> 'cost', '')::numeric, 0)
           where id = v_var_id;
        end if;
      end if;

      if v_var ? 'barcodes' then
        perform private.set_variant_barcodes(v_var_id, array(
          select distinct trim(x) from jsonb_array_elements_text(v_var -> 'barcodes') x where trim(x) <> ''));
      end if;
      if v_var ? 'location_prices' then
        perform private.set_variant_location_prices(v_var_id, v_var -> 'location_prices');
      end if;
      if v_var ? 'components' then
        perform private.set_variant_components(v_var_id, v_var -> 'components');
      end if;

      v_keep_vars := v_keep_vars || v_var_id;
      v_i := v_i + 1;
    end loop;
  end if;

  -- ---------------------------------------------------------------------------
  -- Images (in order)
  -- ---------------------------------------------------------------------------
  if not p_merge and p ? 'images' then
    v_i := 0;
    for v_img in select value from jsonb_array_elements(p -> 'images') loop
      continue when nullif(v_img ->> 'path', '') is null;
      v_img_paths := v_img_paths || (v_img ->> 'path');
      update public.product_images
         set sort = v_i, variant_id = nullif(v_img ->> 'variant_id', '')::uuid
       where product_id = v_id and path = v_img ->> 'path' and deleted_at is null
         and (sort is distinct from v_i or variant_id is distinct from nullif(v_img ->> 'variant_id', '')::uuid);
      if not exists (select 1 from public.product_images
                      where product_id = v_id and path = v_img ->> 'path' and deleted_at is null) then
        insert into public.product_images (product_id, variant_id, path, sort)
        values (v_id, nullif(v_img ->> 'variant_id', '')::uuid, v_img ->> 'path', v_i);
      end if;
      v_i := v_i + 1;
    end loop;
    update public.product_images
       set deleted_at = now()
     where product_id = v_id and deleted_at is null and not (path = any(v_img_paths));
  end if;

  -- ---------------------------------------------------------------------------
  -- Every product ends up with valid variants
  -- ---------------------------------------------------------------------------
  select count(*) into v_option_count from public.product_options where product_id = v_id and deleted_at is null;
  select count(*) into v_variant_count from public.product_variants where product_id = v_id and deleted_at is null;

  if v_variant_count = 0 then
    if v_option_count > 0 then
      raise exception using errcode = '22023', message = 'Add at least one variant.';
    end if;
    insert into public.product_variants (product_id) values (v_id);
  elsif v_option_count = 0 and v_variant_count > 1 then
    raise exception using errcode = '22023', message = 'A product without options has a single variant.';
  end if;

  if exists (
    select 1
      from public.product_variants v
     where v.product_id = v_id
       and v.deleted_at is null
       and (cardinality(v.option_value_ids) <> v_option_count
            or exists (select 1 from public.product_option_values ov
                        where ov.id = any(v.option_value_ids) and ov.deleted_at is not null))
  ) then
    raise exception using errcode = '22023',
      message = 'Every variant needs one value for each option. Some variants are missing a value.';
  end if;

  perform private.refresh_variant_titles(v_id);

  return jsonb_build_object('id', v_id, 'action', v_action);
end;
$$;

create or replace function public.save_product(p_product jsonb)
returns uuid
language sql
set search_path = ''
as $$
  select (private.upsert_product(p_product, false) ->> 'id')::uuid;
$$;

comment on function public.save_product(jsonb) is
  'Creates or updates a product with its options, variants, barcodes, prices, components and images.';

grant execute on function
  private.resolve_category_path(text),
  private.resolve_brand(text),
  private.set_variant_barcodes(uuid, text[]),
  private.set_variant_location_prices(uuid, jsonb),
  private.set_variant_components(uuid, jsonb),
  private.upsert_product(jsonb, boolean)
to authenticated, service_role;

revoke all on function public.save_product(jsonb) from public, anon;
grant execute on function public.save_product(jsonb) to authenticated, service_role;
