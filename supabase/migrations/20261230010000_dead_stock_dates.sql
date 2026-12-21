-- Phase 10: the dead stock report without looking into the movements.
-- It looked up every stock line's last sale and first movement in stock_movements: 1.7-3.5 s for
-- 31,000 lines, up to 12 s on a cold disk (over the app's 8 s limit). Both dates now live on
-- stock_levels, kept by the same trigger as on_hand (and by rebuild_stock_levels), so the report
-- reads stock_levels alone. Expand only: two new columns, nothing removed.

alter table public.stock_levels
  add column first_movement_at timestamptz,
  add column last_sold_at timestamptz;

comment on column public.stock_levels.first_movement_at is 'When the first movement of this item reached this location.';
comment on column public.stock_levels.last_sold_at is 'Last sale or service use of this item at this location (null: never).';

-- existing lines, from the ledger (triggers off: a cache filled in, not an edit to record)
alter table public.stock_levels disable trigger user;
with dates as (
  select m.variant_id, m.location_id, min(m.created_at) as first_at,
         max(m.created_at) filter (where m.type in ('sale', 'service_consumption')) as last_sold_at
    from public.stock_movements m
   group by m.variant_id, m.location_id
)
update public.stock_levels sl
   set first_movement_at = d.first_at,
       last_sold_at = d.last_sold_at
  from dates d
 where d.variant_id = sl.variant_id and d.location_id = sl.location_id;
alter table public.stock_levels enable trigger user;

create or replace function private.tg_stock_movements_post()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_on_hand numeric;
begin
  new.created_at := now();
  new.created_by := auth.uid();
  new.staff_id := private.current_staff_id();
  new.currency := private.base_currency();

  -- services are never stocked (their components are)
  if not exists (
    select 1 from public.product_variants v join public.products p on p.id = v.product_id
     where v.id = new.variant_id and p.type = 'product'
  ) then
    raise exception using errcode = '22023',
      message = coalesce(format('%s isn''t a stocked product.', private.variant_label(new.variant_id)),
                         'That item doesn''t exist.');
  end if;

  if new.unit_cost is null then
    select v.cost into new.unit_cost from public.product_variants v where v.id = new.variant_id;
  end if;

  perform set_config('shiftpos.stock_posting', 'on', true);
  insert into public.stock_levels as sl (variant_id, location_id, on_hand, last_movement_at,
                                         first_movement_at, last_sold_at)
  values (new.variant_id, new.location_id, new.quantity, new.created_at, new.created_at,
          case when new.type in ('sale', 'service_consumption') then new.created_at end)
  on conflict (variant_id, location_id) do update
     set on_hand = sl.on_hand + excluded.on_hand,
         last_movement_at = excluded.last_movement_at,
         first_movement_at = coalesce(sl.first_movement_at, excluded.first_movement_at),
         last_sold_at = coalesce(excluded.last_sold_at, sl.last_sold_at)
  returning sl.on_hand into v_on_hand;
  perform set_config('shiftpos.stock_posting', 'off', true);

  if new.quantity < 0 and v_on_hand < 0
     and new.type in ('adjustment', 'transfer_out', 'sale', 'service_consumption', 'purchase_return')
     and not private.allows_negative_stock(new.location_id) then
    raise exception using errcode = '22023',
      message = format('Not enough stock of %s at %s: %s on hand, %s needed.',
                       private.variant_label(new.variant_id),
                       (select name from public.locations where id = new.location_id),
                       trim_scale(v_on_hand - new.quantity),
                       trim_scale(-new.quantity));
  end if;

  new.on_hand_after := v_on_hand;
  return new;
end;
$$;

create or replace function public.rebuild_stock_levels(p_location_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fixed integer;
begin
  if not (private.is_privileged() or private.has_permission('*')) then
    raise exception using errcode = '42501', message = 'Only an admin can rebuild stock levels.';
  end if;

  perform set_config('shiftpos.stock_posting', 'on', true);

  -- levels missing for movements that exist
  insert into public.stock_levels (variant_id, location_id)
  select distinct m.variant_id, m.location_id
    from public.stock_movements m
   where p_location_id is null or m.location_id = p_location_id
  on conflict (variant_id, location_id) do nothing;

  with sums as (
    select sl.id,
           coalesce((select sum(m.quantity) from public.stock_movements m
                      where m.variant_id = sl.variant_id and m.location_id = sl.location_id), 0) as qty
      from public.stock_levels sl
     where p_location_id is null or sl.location_id = p_location_id
  )
  update public.stock_levels sl
     set on_hand = sums.qty
    from sums
   where sums.id = sl.id
     and sl.on_hand <> sums.qty;
  get diagnostics v_fixed = row_count;

  -- first movement and last sale (the dead stock report reads them)
  with dates as (
    select m.variant_id, m.location_id, min(m.created_at) as first_at,
           max(m.created_at) filter (where m.type in ('sale', 'service_consumption')) as last_sold_at
      from public.stock_movements m
     where p_location_id is null or m.location_id = p_location_id
     group by m.variant_id, m.location_id
  )
  update public.stock_levels sl
     set first_movement_at = d.first_at,
         last_sold_at = d.last_sold_at
    from dates d
   where d.variant_id = sl.variant_id and d.location_id = sl.location_id
     and (sl.first_movement_at is distinct from d.first_at or sl.last_sold_at is distinct from d.last_sold_at);

  perform set_config('shiftpos.stock_posting', 'off', true);
  return v_fixed;
end;
$$;

create or replace function private.report_dead_stock(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  rows as (
    select sl.id as key,
           v.id as variant_id,
           pr.id as product_id,
           case when v.title = '' then pr.name else pr.name || ' · ' || v.title end as label,
           v.sku,
           coalesce((select c.name from public.categories c where c.id = pr.category_id), '') as category,
           lo.name as location,
           sl.on_hand,
           case when (select private.report_sees_cost()) then round(sl.on_hand * v.cost, f.decimals) end as value,
           sl.last_sold_at,
           ((select private.local_date(now())) - (sl.last_sold_at at time zone (select private.business_timezone()))::date)
             as days_since_sale,
           sl.first_movement_at as in_stock_since
      from public.stock_levels sl
      cross join f
      join public.product_variants v on v.id = sl.variant_id
      join public.products pr on pr.id = v.product_id
      join public.locations lo on lo.id = sl.location_id
     where sl.on_hand > 0
       and v.deleted_at is null and pr.deleted_at is null and lo.deleted_at is null
       and pr.type = 'product' and pr.track_stock
       and sl.first_movement_at < now() - make_interval(days => f.days)
       and (sl.last_sold_at is null or sl.last_sold_at < now() - make_interval(days => f.days))
       and private.caller_at((select private.caller()), sl.location_id)
       and (f.location_id is null or sl.location_id = f.location_id)
       and (f.category_ids is null or pr.category_id = any (f.category_ids))
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.last_sold_at nulls first, rows.label), '[]'::jsonb)
    from rows;
$$;
