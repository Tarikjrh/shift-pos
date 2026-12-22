-- Phase 10: performance. The per-row permission checks stay inlinable, and the checks that read
-- the caller once (private.caller()) give the same answers as the helpers they stand in for.
begin;

create extension if not exists pgtap with schema extensions;

select plan(25);

create or replace function pg_temp.act_as_admin_at(p_location uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', 'c0000000-0000-0000-0000-000000000098', 'role', 'authenticated',
    'app_permissions', (select permissions from public.roles where key = 'admin'),
    'location_ids', array[p_location])::text, true);
$$;

-- 1. the per-row helpers stay inlinable (SQL, invoker, no settings), and the checks against
--    private.caller() stay cheap plpgsql
select is(
  (select count(*)::int from pg_proc p
    where p.oid in ('private.is_privileged()'::regprocedure, 'private.has_permission(text)'::regprocedure,
                    'private.current_staff_id()'::regprocedure, 'private.has_location_access(uuid)'::regprocedure,
                    'private.can_see_sale(uuid, uuid, text)'::regprocedure,
                    'private.can_see_time(uuid, uuid)'::regprocedure,
                    'private.can_see_commission(uuid, uuid)'::regprocedure,
                    'private.can_see_payroll()'::regprocedure, 'private.can_see_purchase_costs()'::regprocedure)
      and p.prolang = (select oid from pg_language where lanname = 'sql')
      and not p.prosecdef and p.proconfig is null),
  9, 'per-row permission helpers can be inlined (sql, invoker, no settings)');
select is(
  (select count(*)::int from pg_proc p
    where p.oid in ('private.caller_can(jsonb, text)'::regprocedure, 'private.caller_at(jsonb, uuid)'::regprocedure,
                    'private.can_see_sale(uuid, uuid, text, jsonb)'::regprocedure,
                    'private.can_see_time(uuid, uuid, jsonb)'::regprocedure,
                    'private.can_see_commission(uuid, uuid, jsonb)'::regprocedure,
                    'private.can_see_expense(uuid, jsonb)'::regprocedure)
      and p.prolang = (select oid from pg_language where lanname = 'plpgsql')
      and p.provolatile = 'i' and not p.prosecdef),
  6, 'checks against the caller are immutable plpgsql, not definer');

select is((select prorows::int from pg_proc where oid = 'private.report_filters(jsonb)'::regprocedure), 1,
          'report_filters is known to return one row (reports use the date indexes)');

-- 2. same answers, for a range of callers and rows
create temporary table callers (n serial, claims jsonb);
insert into callers (claims) values
  (null),  -- direct database session: privileged
  ('{"role": "service_role"}'),
  ('{"role": "authenticated"}'),
  ('{"role": "authenticated", "app_permissions": [], "location_ids": []}'),
  ('{"role": "authenticated", "app_permissions": ["pos.sell"], "location_ids": ["f9800000-0000-0000-0000-000000000001"],
     "staff_id": "c9800000-0000-0000-0000-000000000001"}'),
  ('{"role": "authenticated", "app_permissions": ["sales.view_own", "time.manage", "commissions.view_own"],
     "location_ids": ["f9800000-0000-0000-0000-000000000001"], "staff_id": "c9800000-0000-0000-0000-000000000001"}'),
  ('{"role": "authenticated", "app_permissions": ["sales.view_all", "commissions.view_all", "stock.view"],
     "location_ids": ["f9800000-0000-0000-0000-000000000002"], "staff_id": "c9800000-0000-0000-0000-000000000002"}'),
  ('{"role": "authenticated", "app_permissions": ["payroll.view"], "location_ids": ["*"]}'),
  ('{"role": "authenticated", "app_permissions": ["*"], "location_ids": ["f9800000-0000-0000-0000-000000000001"],
     "staff_id": ""}');
insert into callers (claims)
select jsonb_build_object('role', 'authenticated', 'app_permissions', to_jsonb(r.permissions),
                          'location_ids', jsonb_build_array('f9800000-0000-0000-0000-000000000001'),
                          'staff_id', 'c9800000-0000-0000-0000-000000000001')
  from public.roles r;

create temporary table cases as
select l.id as location_id, s.id as staff_id, st.status, p.permission
  from (values ('f9800000-0000-0000-0000-000000000001'::uuid), ('f9800000-0000-0000-0000-000000000002'), (null)) l(id)
 cross join (values ('c9800000-0000-0000-0000-000000000001'::uuid), ('c9800000-0000-0000-0000-000000000002'), (null)) s(id)
 cross join (values ('completed'), ('held'), ('voided')) st(status)
 cross join (values ('pos.sell'), ('sales.view_all'), ('stock.view'), ('payroll.run'), ('nope')) p(permission);

create temporary table mismatches (claims jsonb, check_name text, location_id uuid, staff_id uuid, status text, permission text);
grant all on mismatches, cases, callers to authenticated;

do $$
declare
  c record;
begin
  for c in select * from callers order by n loop
    perform set_config('request.jwt.claims', coalesce(c.claims::text, ''), true);
    insert into mismatches
    select c.claims, x.check_name, k.location_id, k.staff_id, k.status, k.permission
      from cases k
     cross join lateral (values
       ('has_permission', private.has_permission(k.permission)
                          is distinct from private.caller_can(private.caller(), k.permission)),
       ('has_location_access', private.has_location_access(k.location_id)
                          is distinct from private.caller_at(private.caller(), k.location_id)),
       ('can_see_sale', coalesce(private.can_see_sale(k.location_id, k.staff_id, k.status), false)
                          is distinct from coalesce(private.can_see_sale(k.location_id, k.staff_id, k.status, private.caller()), false)),
       ('can_see_time', coalesce(private.can_see_time(k.staff_id, k.location_id), false)
                          is distinct from coalesce(private.can_see_time(k.staff_id, k.location_id, private.caller()), false)),
       ('can_see_commission', coalesce(private.can_see_commission(k.staff_id, k.location_id), false)
                          is distinct from coalesce(private.can_see_commission(k.staff_id, k.location_id, private.caller()), false))
     ) x(check_name, differs)
     where x.differs;
  end loop;
  perform set_config('request.jwt.claims', '', true);
end $$;

select is((select count(*)::int from mismatches where check_name = 'has_permission'), 0,
          'caller_can answers like has_permission');
select is((select count(*)::int from mismatches where check_name = 'has_location_access'), 0,
          'caller_at answers like has_location_access');
select is((select count(*)::int from mismatches where check_name = 'can_see_sale'), 0,
          'can_see_sale with the caller answers like can_see_sale');
select is((select count(*)::int from mismatches where check_name = 'can_see_time'), 0,
          'can_see_time with the caller answers like can_see_time');
select is((select count(*)::int from mismatches where check_name = 'can_see_commission'), 0,
          'can_see_commission with the caller answers like can_see_commission');

-- the same, as the signed-in role (the way policies run)
select set_config('request.jwt.claims', (select claims::text from callers where n = 6), true);
set local role authenticated;
select ok(private.can_see_sale('f9800000-0000-0000-0000-000000000001', 'c9800000-0000-0000-0000-000000000001',
                               'completed', private.caller()),
          'a seller sees their own sale at their store');
select ok(not private.can_see_sale('f9800000-0000-0000-0000-000000000001', 'c9800000-0000-0000-0000-000000000002',
                                   'completed', private.caller()),
          'a seller does not see a colleague''s sale');
select ok(not private.can_see_sale('f9800000-0000-0000-0000-000000000002', 'c9800000-0000-0000-0000-000000000001',
                                   'completed', private.caller()),
          'a seller does not see sales at another store');
reset role;

-- 3. the views read the caller once (an InitPlan), not per row
select ok(pg_get_viewdef('public.sale_list'::regclass) ~ '\(\s*SELECT private\.caller\(\)',
          'sale_list checks rows against (select private.caller())');
select ok((select qual from pg_policies where schemaname = 'public' and tablename = 'sales' and policyname = 'sales_select')
            ~ '\(\s*SELECT private\.caller\(\)',
          'the sales policy checks rows against (select private.caller())');

-- 4. stock lines keep their first movement and last sale (the dead stock report reads them)
select set_config('request.jwt.claims', '', true);  -- as the system again
insert into public.locations (id, name, code, type) values
  ('f9800000-0000-0000-0000-000000000011', 'zz Perf Test Store', 'ZPT', 'store');
insert into public.products (id, type, name, track_stock) values
  ('a9800000-0000-0000-0000-000000000011', 'product', 'zz Perf Test Shampoo', true);
insert into public.product_variants (id, product_id, sku, price, cost) values
  ('e9800000-0000-0000-0000-000000000011', 'a9800000-0000-0000-0000-000000000011', 'ZZP-SH', 10, 4);

create or replace function pg_temp.level() returns public.stock_levels language sql as $$
  select * from public.stock_levels
   where variant_id = 'e9800000-0000-0000-0000-000000000011' and location_id = 'f9800000-0000-0000-0000-000000000011';
$$;

select private.post_stock_movement('e9800000-0000-0000-0000-000000000011', 'f9800000-0000-0000-0000-000000000011',
                                   5, 'adjustment', null, null, 'found');
select ok((pg_temp.level()).first_movement_at is not null and (pg_temp.level()).last_sold_at is null,
          'the first movement sets first_movement_at, not last_sold_at');

select private.post_stock_movement('e9800000-0000-0000-0000-000000000011', 'f9800000-0000-0000-0000-000000000011',
                                   -1, 'sale', null, null);
select ok((pg_temp.level()).last_sold_at is not null, 'a sale sets last_sold_at');

update public.stock_levels
   set first_movement_at = now() - interval '100 days', last_sold_at = now() - interval '90 days'
 where id = (pg_temp.level()).id;
select private.post_stock_movement('e9800000-0000-0000-0000-000000000011', 'f9800000-0000-0000-0000-000000000011',
                                   2, 'adjustment', null, null, 'found');
select ok((pg_temp.level()).first_movement_at < now() - interval '99 days'
          and (pg_temp.level()).last_sold_at < now() - interval '89 days',
          'later movements keep the first movement, and non-sales keep the last sale');

select ok(exists (
  select 1 from jsonb_array_elements(private.report_dead_stock(
                  '{"location_id": "f9800000-0000-0000-0000-000000000011", "days": 60}')) r
   where r ->> 'variant_id' = 'e9800000-0000-0000-0000-000000000011'),
  'dead stock lists a line in stock 100 days with no sale in 90');

update public.stock_levels set last_sold_at = now() - interval '1 day' where id = (pg_temp.level()).id;
select ok(not exists (
  select 1 from jsonb_array_elements(private.report_dead_stock(
                  '{"location_id": "f9800000-0000-0000-0000-000000000011", "days": 60}')) r
   where r ->> 'variant_id' = 'e9800000-0000-0000-0000-000000000011'),
  'dead stock skips a line sold yesterday');

update public.stock_levels set first_movement_at = null, last_sold_at = null where id = (pg_temp.level()).id;
select public.rebuild_stock_levels('f9800000-0000-0000-0000-000000000011');
select ok((pg_temp.level()).first_movement_at is not null and (pg_temp.level()).last_sold_at is not null,
          'rebuild_stock_levels restores both dates from the ledger');

-- 5. the sales list search text follows the sale, its client and its seller
insert into public.registers (id, location_id, name) values
  ('b9800000-0000-0000-0000-000000000011', 'f9800000-0000-0000-0000-000000000011', 'zz Perf Till');
insert into public.clients (id, first_name, last_name, phone) values
  ('d9800000-0000-0000-0000-000000000011', 'Zelda', 'Perftest', '+96170998877');
insert into public.staff (id, first_name, last_name, role_id) values
  ('c9800000-0000-0000-0000-000000000011', 'Quincy', 'Perfseller', (select id from public.roles where key = 'staff'));
insert into public.sales (id, number, location_id, register_id, staff_id, client_id, status, currency, completed_at)
values ('59800000-0000-0000-0000-000000000011', 'ZZPT-000001', 'f9800000-0000-0000-0000-000000000011',
        'b9800000-0000-0000-0000-000000000011', 'c9800000-0000-0000-0000-000000000011',
        'd9800000-0000-0000-0000-000000000011', 'completed', 'USD', now());

create or replace function pg_temp.sale_search() returns text language sql as $$
  select search from private.sale_search where sale_id = '59800000-0000-0000-0000-000000000011';
$$;

select ok(pg_temp.sale_search() like '%zzpt-000001%' and pg_temp.sale_search() like '%zelda perftest%'
          and pg_temp.sale_search() like '%70998877%' and pg_temp.sale_search() like '%quincy%',
          'a new sale is searchable by number, client name and phone, and seller');

update public.clients set first_name = 'Zora' where id = 'd9800000-0000-0000-0000-000000000011';
select ok(pg_temp.sale_search() like '%zora perftest%' and pg_temp.sale_search() not like '%zelda%',
          'renaming the client updates their sales'' search');

update public.staff set first_name = 'Quentin' where id = 'c9800000-0000-0000-0000-000000000011';
select ok(pg_temp.sale_search() like '%quentin%', 'renaming the seller updates their sales'' search');

update public.sales set note = 'gift wrapped' where id = '59800000-0000-0000-0000-000000000011';
select ok(pg_temp.sale_search() like '%gift wrapped%', 'a sale''s note is searchable');

select pg_temp.act_as_admin_at('f9800000-0000-0000-0000-000000000011');
set local role authenticated;
select is((select count(*)::int from public.sale_list where search ilike '%zora perf%'), 1,
          'the sales list finds it by client name');
select is((select count(*)::int from public.sale_list where search ilike '%ZZPT-000001%'), 1,
          'the sales list finds it by number, any case');
reset role;

select * from finish();
rollback;
