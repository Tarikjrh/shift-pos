-- =============================================================================
-- Shift POS: phase 5 — the till's current data for a list of variants
-- (resuming a held sale: names, prices here, tax rates and stock as they are now,
-- not as they were when the cart was parked).
-- =============================================================================

create or replace function public.pos_cart_variants(p_token text, p_variant_ids uuid[])
returns table (
  variant_id uuid, product_id uuid, product_name text, product_type text, title text, sku text,
  price numeric, tax_rate numeric, track_stock boolean, on_hand numeric, is_active boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
  v_tax_on boolean := coalesce((select b.tax_enabled from public.business b where b.singleton), false);
  v_default_rate numeric := (select tc.rate from public.tax_classes tc
                              where tc.is_default and tc.is_active and tc.deleted_at is null limit 1);
begin
  perform private.require_permission('pos.sell');
  v_register := private.till_register(p_token);

  return query
  select v.id, p.id, p.name, p.type, v.title, v.sku,
         coalesce((select lp.price from public.variant_location_prices lp
                    where lp.variant_id = v.id and lp.location_id = v_register.location_id
                      and lp.deleted_at is null), v.price),
         case when v_tax_on then coalesce((select tc.rate from public.tax_classes tc
                                            where tc.id = p.tax_class_id and tc.is_active and tc.deleted_at is null),
                                           v_default_rate) end,
         p.track_stock and p.type = 'product',
         case when p.track_stock and p.type = 'product' then
           coalesce((select sl.on_hand from public.stock_levels sl
                      where sl.variant_id = v.id and sl.location_id = v_register.location_id), 0) end,
         v.deleted_at is null and v.is_active and p.deleted_at is null and p.is_active
    from public.product_variants v
    join public.products p on p.id = v.product_id
   where v.id = any (coalesce(p_variant_ids, '{}'));
end;
$$;

revoke all on function public.pos_cart_variants(text, uuid[]) from public, anon;
grant execute on function public.pos_cart_variants(text, uuid[]) to authenticated;
