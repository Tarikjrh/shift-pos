-- =============================================================================
-- Shift POS: phase 2 — CSV import / export of products and variants
--
-- The app turns CSV rows into one payload per product (see
-- src/sections/product/product-csv.js) and calls:
--
--   public.import_products(payloads, dry_run)
--
-- Each payload goes through private.upsert_product(…, merge => true): a product
-- is matched by id or by one of its SKUs, categories ("Hair > Color") and brands
-- are created when missing, variants are matched by id, SKU or options, and
-- nothing missing from the file is removed.
--
-- All or nothing: if any product fails, nothing is saved, and the result lists
-- every product's outcome. With dry_run the same checks run and everything is
-- rolled back (the preview).
--
-- public.export_products(filters) returns the variants of the filtered products
-- as JSON rows (cost only with products.view_cost). JSON, not a table, so the
-- API's row limit doesn't cut the file short.
-- =============================================================================

create or replace function public.import_products(p_products jsonb, p_dry_run boolean default true)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_item jsonb;
  v_result jsonb;
  v_results jsonb := '[]';
  v_index integer := 0;
  v_errors integer := 0;
  v_created integer := 0;
  v_updated integer := 0;
begin
  if not private.has_permission('products.manage') then
    raise exception using errcode = '42501', message = 'Missing permission: products.manage';
  end if;
  if jsonb_typeof(p_products) <> 'array' then
    raise exception using errcode = '22023', message = 'Expected a list of products.';
  end if;
  if jsonb_array_length(p_products) > 2000 then
    raise exception using errcode = '22023', message = 'Import at most 2,000 products at a time.';
  end if;

  begin
    for v_item in select value from jsonb_array_elements(p_products) loop
      begin
        v_result := private.upsert_product(v_item, true);
        v_results := v_results || jsonb_build_array(jsonb_build_object(
          'index', v_index, 'ok', true, 'id', v_result ->> 'id', 'action', v_result ->> 'action'));
        if v_result ->> 'action' = 'created' then
          v_created := v_created + 1;
        else
          v_updated := v_updated + 1;
        end if;
      exception when others then
        v_errors := v_errors + 1;
        v_results := v_results || jsonb_build_array(jsonb_build_object(
          'index', v_index, 'ok', false, 'error', sqlerrm));
      end;
      v_index := v_index + 1;
    end loop;

    -- roll everything back for a preview, or when anything failed
    if p_dry_run or v_errors > 0 then
      raise exception using errcode = 'SPRBK', message = 'rollback';
    end if;
  exception when sqlstate 'SPRBK' then
    null;
  end;

  return jsonb_build_object(
    'dry_run', p_dry_run,
    'saved', not p_dry_run and v_errors = 0,
    'created', v_created,
    'updated', v_updated,
    'errors', v_errors,
    'results', v_results);
end;
$$;

comment on function public.import_products(jsonb, boolean) is
  'Imports products (all or nothing). dry_run = true checks everything and saves nothing.';

revoke all on function public.import_products(jsonb, boolean) from public, anon;
grant execute on function public.import_products(jsonb, boolean) to authenticated, service_role;

-- -----------------------------------------------------------------------------

create or replace function public.export_products(
  p_q text default null,
  p_type text default null,
  p_category_ids uuid[] default null,
  p_brand_id uuid default null,
  p_status text default null
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with filtered as (
    select p.*
      from public.products p
      left join private.product_search s on s.product_id = p.id
     where private.has_permission('products.view')
       and case p_status
             when 'deleted' then p.deleted_at is not null
             when 'active' then p.deleted_at is null and p.is_active
             when 'inactive' then p.deleted_at is null and not p.is_active
             else p.deleted_at is null
           end
       and (p_type is null or p.type = p_type)
       and (p_brand_id is null or p.brand_id = p_brand_id)
       and (p_category_ids is null or p.category_id = any(p_category_ids))
       and (nullif(trim(p_q), '') is null
            or coalesce(s.search, p.name) ilike
               '%' || replace(replace(replace(trim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%')
  )
  select coalesce(jsonb_agg(r.data order by r.data ->> 'name', (r.data ->> 'sort')::int), '[]'::jsonb)
    from (
      select jsonb_build_object(
               'product_id', p.id,
               'variant_id', v.id,
               'type', p.type,
               'name', p.name,
               'description', p.description,
               'category', ct.path,
               'brand', b.name,
               'tax_class', t.name,
               'track_stock', p.track_stock,
               'product_active', p.is_active,
               'option1_name', opt.names[1], 'option1_value', opt.vals[1],
               'option2_name', opt.names[2], 'option2_value', opt.vals[2],
               'option3_name', opt.names[3], 'option3_value', opt.vals[3],
               'sku', v.sku,
               'barcodes', (select string_agg(vb.barcode, '|' order by vb.created_at)
                              from public.variant_barcodes vb
                             where vb.variant_id = v.id and vb.deleted_at is null),
               'price', v.price,
               'cost', case when private.has_permission('products.view_cost') then v.cost end,
               'variant_active', v.is_active,
               'sort', v.sort
             ) as data
        from filtered p
        join public.product_variants v on v.product_id = p.id and v.deleted_at is null
        left join public.category_tree ct on ct.id = p.category_id
        left join public.brands b on b.id = p.brand_id
        left join public.tax_classes t on t.id = p.tax_class_id
        left join lateral (
          select array_agg(o.name order by o.sort, o.created_at) as names,
                 array_agg(ov.value order by o.sort, o.created_at) as vals
            from public.product_options o
            left join public.product_option_values ov
              on ov.option_id = o.id and ov.id = any(v.option_value_ids)
           where o.product_id = p.id and o.deleted_at is null
        ) opt on true
    ) r;
$$;

comment on function public.export_products(text, text, uuid[], uuid, text) is
  'Variants of the filtered products as JSON rows for CSV export (cost only with products.view_cost).';

revoke all on function public.export_products(text, text, uuid[], uuid, text) from public, anon;
grant execute on function public.export_products(text, text, uuid[], uuid, text) to authenticated, service_role;
