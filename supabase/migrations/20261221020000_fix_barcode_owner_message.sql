-- =============================================================================
-- Fix: "Barcode … is already used by …" was lost (and the unique index error
-- shown instead) when the other variant had no title: text || null is null.
-- =============================================================================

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
    select concat(p.name,
                  case when v.title <> '' then ' (' || v.title || ')' end,
                  case when p.deleted_at is not null then ' (deleted)' end)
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
