-- Phase 10: performance with a year of a busy shop (scripts/perf: 30,000 sales, 10,000 clients,
-- 4,000 products). Lists, reports and history took seconds to minutes; the cost was per-row
-- permission checks, not the data. Numbers before / after: docs/PLAN.md §18.
--
-- 1. The small permission helpers (has_permission, has_location_access, can_see_*, ...) had
--    `set search_path`, which stops Postgres from inlining a SQL function: every row paid for a
--    few nested function calls. They aren't SECURITY DEFINER (the security suite only pins the
--    search path of definer functions) and name everything in full, so the setting goes. The
--    operators they use (->, ->>, ?, =) are built in: pg_catalog is searched first.
-- 2. Hot views and policies read the caller's rights once per query: (select private.caller())
--    is computed once, and private.caller_can / caller_at / can_see_*(…, caller) check rows
--    against it. Those are plpgsql: Postgres won't inline a SQL function whose sub-select
--    argument it uses more than once, and a plpgsql call costs a fraction of a SQL one. The older
--    helpers stay for single-row checks in functions.
-- 3. Indexes in the order the lists sort, so a page of 25 doesn't sort the whole table.
-- 4. report_filters returns one row: saying so lets the reports use the date indexes.
-- 5. record_history looks up each target's audit rows by index before the visibility check.
-- 6. Indexes on foreign keys of tables that grow (refunds, commissions).
-- 7. run_report trims numbers (trailing zeros) on the page it returns, not on every row: big
--    reports (dead stock: tens of thousands of rows) spent seconds on it. Totals and sorting are
--    the same on untrimmed numbers; report_rows (CSV, PDF) still trims everything.

-- 1 -------------------------------------------------------------------------------------------
alter function private.is_privileged() reset search_path;
alter function private.has_permission(text) reset search_path;
alter function private.current_staff_id() reset search_path;
alter function private.has_location_access(uuid) reset search_path;
alter function private.can_see_sale(uuid, uuid, text) reset search_path;
alter function private.can_see_time(uuid, uuid) reset search_path;
alter function private.can_see_commission(uuid, uuid) reset search_path;
alter function private.can_see_payroll() reset search_path;
alter function private.can_see_purchase_costs() reset search_path;

-- 2 -------------------------------------------------------------------------------------------
-- The caller's rights as one value. Use it as (select private.caller()) so it runs once per query.
create or replace function private.caller()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'all', private.is_privileged() or coalesce(auth.jwt() -> 'app_permissions' ? '*', false),
    'permissions', coalesce(auth.jwt() -> 'app_permissions', '[]'::jsonb),
    'all_locations', private.is_privileged() or coalesce(auth.jwt() -> 'location_ids' ? '*', false),
    'locations', coalesce(auth.jwt() -> 'location_ids', '[]'::jsonb),
    'staff_id', private.current_staff_id());
$$;

-- same answers as has_permission / has_location_access, from private.caller()
create or replace function private.caller_can(p_caller jsonb, p_permission text)
returns boolean
language plpgsql
immutable
as $$
begin
  return (coalesce((p_caller ->> 'all')::boolean, false)
      or coalesce(p_caller -> 'permissions' ? p_permission, false));
end;
$$;

create or replace function private.caller_at(p_caller jsonb, p_location_id uuid)
returns boolean
language plpgsql
immutable
as $$
begin
  return (coalesce((p_caller ->> 'all_locations')::boolean, false)
      or coalesce(p_caller -> 'locations' ? p_location_id::text, false));
end;
$$;

-- same rules as the three-argument versions (a test keeps them equal)
create or replace function private.can_see_sale(p_location_id uuid, p_staff_id uuid, p_status text, p_caller jsonb)
returns boolean
language plpgsql
immutable
as $$
begin
  return (private.caller_at(p_caller, p_location_id)
     and (private.caller_can(p_caller, 'sales.view_all')
          or (p_staff_id = (p_caller ->> 'staff_id')::uuid
              and (private.caller_can(p_caller, 'sales.view_own') or private.caller_can(p_caller, 'pos.sell')))
          or (p_status = 'held' and private.caller_can(p_caller, 'pos.sell'))));
end;
$$;

create or replace function private.can_see_time(p_staff_id uuid, p_location_id uuid, p_caller jsonb)
returns boolean
language plpgsql
immutable
as $$
begin
  return ((private.caller_can(p_caller, 'time.manage') and private.caller_at(p_caller, p_location_id))
      or (p_staff_id is not null and p_staff_id = (p_caller ->> 'staff_id')::uuid));
end;
$$;

create or replace function private.can_see_commission(p_staff_id uuid, p_location_id uuid, p_caller jsonb)
returns boolean
language plpgsql
immutable
as $$
begin
  return (private.caller_can(p_caller, 'payroll.view') or private.caller_can(p_caller, 'payroll.run')
      or (private.caller_can(p_caller, 'commissions.view_all') and private.caller_at(p_caller, p_location_id))
      or (p_staff_id is not null and p_staff_id = (p_caller ->> 'staff_id')::uuid
          and (private.caller_can(p_caller, 'commissions.view_own')
               or private.caller_can(p_caller, 'commissions.view_all'))));
end;
$$;

create or replace view public.sale_list as
select s.id,
       s.number,
       s.status,
       s.location_id,
       l.name as location_name,
       s.register_id,
       r.name as register_name,
       s.session_id,
       rs.number as session_number,
       s.staff_id,
       st.display_name as staff_name,
       s.client_id,
       c.full_name as client_name,
       c.phone as client_phone,
       s.currency,
       s.item_count,
       s.subtotal,
       s.discount_total,
       s.tax_total,
       s.total,
       s.refunded_total,
       case when s.status = 'voided' then 0 else s.total - s.refunded_total end as net_total,
       s.paid_total,
       s.change_total,
       s.rounding,
       s.revision_count,
       s.completed_at,
       s.voided_at,
       s.note,
       coalesce((select array_agg(distinct i.staff_id) from public.sale_items i
                  where i.sale_id = s.id and i.staff_id is not null), '{}'::uuid[]) as seller_ids,
       coalesce((select array_agg(distinct p.method) from public.sale_payments p
                  where p.sale_id = s.id), '{}'::text[]) as payment_methods,
       coalesce((select array_agg(distinct p.currency) from public.sale_payments p
                  where p.sale_id = s.id), '{}'::text[]) as payment_currencies,
       concat_ws(' ', s.number, c.full_name, c.search, st.display_name, s.note) as search
  from public.sales s
  join public.locations l on l.id = s.location_id
  left join public.registers r on r.id = s.register_id
  left join public.register_sessions rs on rs.id = s.session_id
  left join public.staff st on st.id = s.staff_id
  left join public.clients c on c.id = s.client_id
 where s.status not in ('held', 'cancelled')
   and private.can_see_sale(s.location_id, s.staff_id, s.status, (select private.caller()));

create or replace view public.commission_entry_list as
select e.id,
       e.created_at,
       e.earned_at,
       e.kind,
       e.staff_id,
       st.display_name as staff_name,
       e.sale_id,
       s.number as sale_number,
       e.sale_item_id,
       case when i.variant_title = '' then i.name else i.name || ' · ' || i.variant_title end as item_name,
       e.refund_id,
       r.number as refund_number,
       e.location_id,
       l.name as location_name,
       e.quantity,
       e.base_amount,
       e.rule_scope,
       e.rate_type,
       e.rate,
       e.amount,
       e.currency,
       e.payroll_run_id,
       pr.number as payroll_number,
       pr.status as payroll_status,
       concat_ws(' ', s.number, r.number, st.display_name, i.name, i.sku) as search
  from public.commission_entries e
  join public.staff st on st.id = e.staff_id
  join public.sales s on s.id = e.sale_id
  join public.sale_items i on i.id = e.sale_item_id
  join public.locations l on l.id = e.location_id
  left join public.refunds r on r.id = e.refund_id
  left join public.payroll_runs pr on pr.id = e.payroll_run_id and pr.deleted_at is null
 where private.can_see_commission(e.staff_id, e.location_id, (select private.caller()));

create or replace view public.time_entry_list as
select e.id,
       e.staff_id,
       st.display_name as staff_name,
       st.color as staff_color,
       e.location_id,
       l.name as location_name,
       e.register_id,
       r.name as register_name,
       e.clock_in,
       e.clock_out,
       private.local_date(e.clock_in) as work_date,
       e.breaks,
       case when e.clock_out is not null then 'closed'
            when exists (select 1 from jsonb_array_elements(e.breaks) b where nullif(b ->> 'end', '') is null)
              then 'break'
            else 'open' end as status,
       private.worked_minutes(e.clock_in, e.clock_out, e.breaks) as worked_minutes,
       round(private.break_minutes(e.breaks, coalesce(e.clock_out, now())))::integer as break_minutes,
       e.source,
       e.note,
       e.corrected_at,
       e.correction_reason,
       cs.display_name as corrected_by_name,
       (private.locked_payroll_run(private.local_date(e.clock_in))).number as payroll_number,
       concat_ws(' ', st.display_name, l.name, e.note, e.correction_reason) as search
  from public.time_entries e
  join public.staff st on st.id = e.staff_id
  join public.locations l on l.id = e.location_id
  left join public.registers r on r.id = e.register_id
  left join public.staff cs on cs.id = e.corrected_by
 where e.deleted_at is null
   and private.can_see_time(e.staff_id, e.location_id, (select private.caller()));

create or replace view public.stock_movement_list as
select m.id,
       m.created_at,
       m.variant_id,
       v.product_id,
       p.name as product_name,
       v.title as variant_title,
       case when v.title = '' then p.name else p.name || ' · ' || v.title end as label,
       v.sku,
       m.location_id,
       l.name as location_name,
       m.type,
       m.reason,
       m.quantity,
       m.on_hand_after,
       case when (select private.has_permission('products.view_cost')) then m.unit_cost end as unit_cost,
       m.currency,
       m.reference_type,
       m.reference_id,
       coalesce(a.number, t.number, k.number, pr.number, prt.number, sa.number, rf.number) as reference_number,
       m.note,
       m.staff_id,
       st.display_name as staff_name,
       concat_ws(' ', p.name, nullif(v.title, ''), v.sku,
                 coalesce(a.number, t.number, k.number, pr.number, prt.number, sa.number, rf.number), m.note) as search
  from public.stock_movements m
  join public.product_variants v on v.id = m.variant_id
  join public.products p on p.id = v.product_id
  join public.locations l on l.id = m.location_id
  left join public.stock_adjustments a on m.reference_type = 'stock_adjustment' and a.id = m.reference_id
  left join public.stock_transfers t on m.reference_type = 'stock_transfer' and t.id = m.reference_id
  left join public.stock_counts k on m.reference_type = 'stock_count' and k.id = m.reference_id
  left join public.purchase_receipts pr on m.reference_type = 'purchase_receipt' and pr.id = m.reference_id
  left join public.purchase_returns prt on m.reference_type = 'purchase_return' and prt.id = m.reference_id
  left join public.sales sa on m.reference_type = 'sale' and sa.id = m.reference_id
  left join public.refunds rf on m.reference_type = 'refund' and rf.id = m.reference_id
  left join public.staff st on st.id = m.staff_id
 where private.caller_can((select private.caller()), 'stock.view')
   and private.caller_at((select private.caller()), m.location_id);

drop policy sales_select on public.sales;
create policy sales_select on public.sales
  for select to authenticated
  using (private.can_see_sale(location_id, staff_id, status, (select private.caller())));

drop policy commission_entries_select on public.commission_entries;
create policy commission_entries_select on public.commission_entries
  for select to authenticated
  using (private.can_see_commission(staff_id, location_id, (select private.caller())));

drop policy time_entries_select on public.time_entries;
create policy time_entries_select on public.time_entries
  for select to authenticated
  using (private.can_see_time(staff_id, location_id, (select private.caller())));

drop policy stock_levels_select on public.stock_levels;
create policy stock_levels_select on public.stock_levels
  for select to authenticated
  using (private.caller_can((select private.caller()), 'stock.view')
         and private.caller_at((select private.caller()), location_id));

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
           ls.last_sold_at,
           ((select private.local_date(now())) - (ls.last_sold_at at time zone (select private.business_timezone()))::date)
             as days_since_sale,
           ls.first_at as in_stock_since
      from public.stock_levels sl
      cross join f
      join public.product_variants v on v.id = sl.variant_id
      join public.products pr on pr.id = v.product_id
      join public.locations lo on lo.id = sl.location_id
      -- one look at the stock line's movements: last sale and first movement
      left join lateral (
        select max(m.created_at) filter (where m.type in ('sale', 'service_consumption')) as last_sold_at,
               min(m.created_at) as first_at
          from public.stock_movements m
         where m.variant_id = sl.variant_id and m.location_id = sl.location_id
      ) ls on true
     where sl.on_hand > 0
       and v.deleted_at is null and pr.deleted_at is null and lo.deleted_at is null
       and pr.type = 'product' and pr.track_stock
       and ls.first_at < now() - make_interval(days => f.days)
       and (ls.last_sold_at is null or ls.last_sold_at < now() - make_interval(days => f.days))
       and private.caller_at((select private.caller()), sl.location_id)
       and (f.location_id is null or sl.location_id = f.location_id)
       and (f.category_ids is null or pr.category_id = any (f.category_ids))
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.last_sold_at nulls first, rows.label), '[]'::jsonb)
    from rows;
$$;

-- 3 -------------------------------------------------------------------------------------------
create index sales_list_order_idx on public.sales (completed_at desc nulls last, id)
  where status not in ('held', 'cancelled');
create index stock_movements_list_order_idx on public.stock_movements (created_at desc nulls last, id);
create index commission_entries_list_order_idx on public.commission_entries (earned_at desc nulls last, id);
create index time_entries_list_order_idx on public.time_entries (clock_in desc nulls last, id)
  where deleted_at is null;

-- 4 -------------------------------------------------------------------------------------------
alter function private.report_filters(jsonb) rows 1;

-- 5 -------------------------------------------------------------------------------------------
-- tells the planner the audit check is costly, so it checks found rows rather than scanning
alter function private.can_see_audit_row(text, uuid, jsonb) cost 1000;

create or replace function public.record_history(
  p_table text,
  p_id uuid,
  p_related jsonb default '[]',
  p_offset integer default 0,
  p_limit integer default 25
)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_targets jsonb := '[]';
  v_rel jsonb;
  v_table text;
  v_column text;
  v_values uuid[];
  v_ids uuid[];
  v_result jsonb;
  v_audit_ids bigint[] := '{}';
begin
  perform private.require_permission('audit.view');

  if p_table is null or p_id is null then
    raise exception using errcode = '22023', message = 'Which record?';
  end if;
  p_offset := greatest(coalesce(p_offset, 0), 0);
  p_limit := least(greatest(coalesce(p_limit, 25), 1), 100);

  v_targets := jsonb_build_array(jsonb_build_object('t', p_table, 'ids', jsonb_build_array(p_id)));

  for v_rel in select * from jsonb_array_elements(coalesce(p_related, '[]'))
  loop
    v_table := v_rel ->> 'table';
    v_column := v_rel ->> 'column';
    select coalesce(array_agg(x::uuid), '{}') into v_values
      from jsonb_array_elements_text(coalesce(v_rel -> 'values', '[]')) x
     where x ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
    continue when cardinality(v_values) = 0;

    -- only audited tables, by a uuid column they have
    if not exists (select 1 from pg_trigger t
                    where t.tgrelid = to_regclass(format('public.%I', v_table)) and t.tgname = 'tg_zz_audit')
       or not exists (select 1 from pg_attribute a
                       where a.attrelid = to_regclass(format('public.%I', v_table)) and a.attname = v_column
                         and a.atttypid = 'uuid'::regtype and not a.attisdropped) then
      raise exception using errcode = '22023', message = format('No history for %s.%s', v_table, v_column);
    end if;

    execute format('select coalesce(array_agg(t.id), ''{}'') from public.%I t where t.%I = any($1)', v_table, v_column)
       into v_ids
      using v_values;
    if cardinality(v_ids) > 0 then
      v_targets := v_targets || jsonb_build_array(jsonb_build_object('t', v_table, 'ids', to_jsonb(v_ids)));
    end if;
  end loop;

  -- each target's audit rows through the (table_name, record_id) index; the visibility check
  -- (audit_log's RLS) then runs on those rows only
  for v_rel in select * from jsonb_array_elements(v_targets)
  loop
    v_table := v_rel ->> 't';
    v_values := array(select jsonb_array_elements_text(v_rel -> 'ids'))::uuid[];
    v_audit_ids := v_audit_ids || array(
      select l.id from public.audit_log l where l.table_name = v_table and l.record_id = any (v_values));
  end loop;

  with hits as (
    select a.id, a.created_at, a.table_name, a.record_id, a.action, a.changed_fields, a.old_data, a.new_data,
           a.actor_id, a.staff_id, a.actor_role, a.device_id, a.location_id, a.via
      from public.audit_log a
     where a.id = any (v_audit_ids)
  )
  select jsonb_build_object(
    'total', (select count(*) from hits),
    'rows', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc, p.id desc)
                        from (select * from hits order by created_at desc, id desc
                               offset p_offset limit p_limit) p), '[]'))
    into v_result;

  return v_result;
end;
$$;

-- 6 -------------------------------------------------------------------------------------------
create index refund_items_sale_idx on public.refund_items (sale_id);
create index refund_payments_sale_idx on public.refund_payments (sale_id);
create index refunds_client_idx on public.refunds (client_id) where client_id is not null;
create index commission_entries_refund_idx on public.commission_entries (refund_id) where refund_id is not null;

-- 7 -------------------------------------------------------------------------------------------
-- report_rows without the trim, for run_report
create or replace function private.report_raw_rows(p_report text, p_filters jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if p_report is null or not (private.report_permissions() ? p_report) then
    raise exception using errcode = '22023', message = format('Unknown report: %s', coalesce(p_report, ''));
  end if;
  if not private.can_run_report(p_report) then
    raise exception using errcode = '42501', message = 'You don''t have access to this report.';
  end if;

  execute format('select private.%I($1)', 'report_' || p_report) into v_rows using coalesce(p_filters, '{}'::jsonb);

  return coalesce(v_rows, '[]'::jsonb);
end;
$$;

revoke all on function private.report_raw_rows(text, jsonb) from public, anon, authenticated;

create or replace function private.report_rows(p_report text, p_filters jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.report_trim(private.report_raw_rows(p_report, p_filters));
$$;

create or replace function public.run_report(p_report text, p_params jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_params jsonb := coalesce(p_params, '{}'::jsonb);
  v_rows jsonb := private.report_raw_rows(p_report, v_params -> 'filters');
  v_offset integer;
  v_limit integer;
  v_desc boolean;
  v_totals jsonb;
  v_page jsonb;
begin
  begin
    v_offset := greatest(coalesce((v_params ->> 'offset')::integer, 0), 0);
    v_limit := least(greatest(coalesce((v_params ->> 'limit')::integer, 100), 1), 5000);
    v_desc := coalesce((v_params ->> 'desc')::boolean, false);
  exception when others then
    raise exception using errcode = '22023', message = 'Paging or sorting isn''t valid.';
  end;

  select coalesce(jsonb_object_agg(t.k, t.total), '{}'::jsonb) into v_totals
    from (
      select k.k, coalesce(sum((x.r ->> k.k)::numeric) filter (where jsonb_typeof(x.r -> k.k) = 'number'), 0) as total
        from jsonb_array_elements_text(
               case when jsonb_typeof(v_params -> 'totals') = 'array' then v_params -> 'totals' else '[]'::jsonb end) k(k)
        left join jsonb_array_elements(v_rows) x(r) on true
       group by k.k
    ) t;

  select coalesce(jsonb_agg(s.r order by s.n), '[]'::jsonb) into v_page
    from private.report_sorted(v_rows, v_params ->> 'sort', v_desc) s
   where s.n > v_offset and s.n <= v_offset + v_limit;

  return jsonb_build_object('total', jsonb_array_length(v_rows), 'totals', v_totals, 'rows', private.report_trim(v_page));
end;
$$;
