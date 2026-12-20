-- =============================================================================
-- Import: ids from another shop's export are ignored instead of failing.
-- A CSV exported from one tenant and imported into another carries product and
-- variant ids that don't exist there. Unknown ids are dropped, so the rows are
-- matched by SKU / options (or created) like rows without ids.
-- =============================================================================

create or replace function private.import_known_ids(p jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_product uuid;
begin
  if nullif(p ->> 'id', '') is not null then
    select id into v_product from public.products
     where id = (p ->> 'id')::uuid and deleted_at is null;
    if v_product is null then
      p := p - 'id';
    end if;
  end if;

  if jsonb_typeof(p -> 'variants') = 'array' then
    p := jsonb_set(p, '{variants}', coalesce((
      select jsonb_agg(
               case
                 when nullif(x ->> 'id', '') is null then x
                 when v_product is not null and exists (
                   select 1 from public.product_variants v
                    where v.id = (x ->> 'id')::uuid and v.product_id = v_product and v.deleted_at is null)
                   then x
                 else x - 'id'
               end
               order by ord)
        from jsonb_array_elements(p -> 'variants') with ordinality as t(x, ord)
    ), '[]'::jsonb));
  end if;

  return p;
end;
$$;

grant execute on function private.import_known_ids(jsonb) to authenticated, service_role;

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
        v_result := private.upsert_product(private.import_known_ids(v_item), true);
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
