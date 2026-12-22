-- Times the app's heavy reads on a database filled by seed.sql (yarn perf:measure).
-- Each query runs as a signed-in user (role authenticated + JWT claims, so RLS and permission
-- checks count) the way the app sends it: lists as PostgREST does (page of 25 + exact count),
-- RPCs as called. One warm-up run, then `runs` timed runs; prints the median and the slowest.
-- Read only: everything happens in a transaction that is rolled back.
--
-- psql -v runs=5 -v only=sale   (only: run the queries whose name contains this text)
--      -v try=migration.sql      (time a candidate migration without keeping it)

\set ON_ERROR_STOP on
\if :{?runs}
\else
  \set runs 5
\endif
\if :{?only}
\else
  \set only ''
\endif

begin;
select set_config('perf.runs', :'runs', true), set_config('perf.only', :'only', true) \g /dev/null

-- --try file.sql: apply a candidate migration first (rolled back with the rest)
\if :{?try}
  \i :try
\endif

-- a till device for the till RPCs (rolled back with the rest)
insert into private.register_tokens (register_id, token_hash)
select r.id, encode(extensions.digest('perf-measure-token', 'sha256'), 'hex')
  from public.registers r join public.locations l on l.id = r.location_id
 where l.code = 'PS1' order by r.name limit 1
on conflict (register_id) do update set token_hash = excluded.token_hash;

create temporary table perf_ids on commit drop as
select (select id from public.locations where code = 'PS1') as loc,
       (select id from public.staff where last_name = 'Admin' and first_name = 'Perf') as admin,
       (select id from public.staff where last_name = 'Cashier PS1-1') as cashier,
       (select id from public.sales where number like 'PS1-%' order by completed_at desc limit 1) as sale,
       (select client_id from public.sales where client_id is not null order by completed_at desc limit 1) as client,
       (select id from public.products where name = 'Perf Product 1234') as product,
       (select id from public.register_sessions where number like 'Z-PERF-1-%' order by opened_at desc limit 1) as session,
       (select array_agg(id) from public.locations where code like 'P__') as all_locs;

-- a year of expenses for the perf stores when the seed has none (rolled back with the rest):
-- ~10 a day across the stores and the whole business, some unpaid, a few recurring
do $$
begin
  if not exists (select 1 from public.expenses where payee like 'Perf Payee %')
     and exists (select 1 from public.locations where code = 'PS1') then
    alter table public.expenses disable trigger user;
    insert into public.expenses (number, status, location_id, category_id, payee, spent_on, due_on, currency,
                                 amount, exchange_rate, base_amount, paid_on, paid_method, paid_currency,
                                 paid_amount, paid_rate)
    select 'PEXP-' || lpad(i::text, 6, '0'),
           case when i % 7 = 0 then 'unpaid' else 'paid' end,
           (select id from public.locations where code = 'PS' || (1 + i % 4) and i % 4 < 3),
           (select id from public.expense_categories where deleted_at is null order by id offset i % 10 limit 1),
           'Perf Payee ' || (i % 300),
           current_date - (i % 365), current_date - (i % 365) + 14, 'USD', 10 + i % 500, 1, 10 + i % 500,
           case when i % 7 = 0 then null else current_date - (i % 365) end,
           case when i % 7 = 0 then null else 'cash' end,
           case when i % 7 = 0 then null else 'USD' end,
           case when i % 7 = 0 then null else 10 + i % 500 end,
           case when i % 7 = 0 then null else 1 end
      from generate_series(1, 3650) i;
    alter table public.expenses enable trigger user;
    analyze public.expenses;
  end if;
end $$;

create temporary table perf_q (n serial, who text, name text, sql text) on commit drop;

-- lists, as PostgREST sends them with count=exact: the count over `select 1` (so per-row columns
-- aren't built), and the page of 25 built in full (json, like the response)
create function pg_temp.list(p_from text, p_where text, p_order text) returns text language sql as $$
  select format('select (select count(*) from (select 1 from %1$s where %2$s) c) as total, '
                '(select length(coalesce(json_agg(page), ''[]'')::text) from '
                '(select * from %1$s where %2$s order by %3$s, id limit 25) page) as page', p_from, p_where, p_order);
$$;

insert into perf_q (who, name, sql) values
  ('admin',   'sales list',                         pg_temp.list('public.sale_list', 'true', 'completed_at desc nulls last')),
  ('admin',   'sales list, one store, 30 days',     pg_temp.list('public.sale_list', 'location_id = :loc and completed_at >= now() - interval ''30 days''', 'completed_at desc nulls last')),
  ('admin',   'sales list, search a number',        pg_temp.list('public.sale_list', 'search ilike ''%PS1-000123%''', 'completed_at desc nulls last')),
  ('admin',   'sales list, search a client name',   pg_temp.list('public.sale_list', 'search ilike ''%client1234 %''', 'completed_at desc nulls last')),
  ('admin',   'sales list, one client',             pg_temp.list('public.sale_list', 'client_id = :client', 'completed_at desc nulls last')),
  ('cashier', 'sales list (cashier, own store)',    pg_temp.list('public.sale_list', 'true', 'completed_at desc nulls last')),
  ('admin',   'sale detail',                        'select public.sale_detail(:sale)'),
  ('admin',   'sale history',                       'select public.record_history(''sales'', :sale)'),
  ('admin',   'products list',                      pg_temp.list('public.product_list', 'true', 'name asc nulls last')),
  ('admin',   'products list, search',              pg_temp.list('public.product_list', 'search ilike ''%perf product 12%''', 'name asc nulls last')),
  ('admin',   'clients list',                       pg_temp.list('public.clients', 'deleted_at is null', 'full_name asc nulls last')),
  ('admin',   'clients list, search a phone',       pg_temp.list('public.clients', 'deleted_at is null and search ilike ''%1004321%''', 'full_name asc nulls last')),
  ('admin',   'clients list, search a name',        pg_temp.list('public.clients', 'deleted_at is null and search ilike ''%client1234%''', 'full_name asc nulls last')),
  ('admin',   'stock levels, one store',            pg_temp.list('public.stock_level_list', 'location_id = :loc', 'label asc nulls last')),
  ('admin',   'stock levels, search',               pg_temp.list('public.stock_level_list', 'location_id = :loc and search ilike ''%perf product 12%''', 'label asc nulls last')),
  ('admin',   'stock movements',                    pg_temp.list('public.stock_movement_list', 'true', 'created_at desc nulls last')),
  ('admin',   'stock movements, one store',         pg_temp.list('public.stock_movement_list', 'location_id = :loc', 'created_at desc nulls last')),
  ('admin',   'reorder suggestions',                'select count(*) from public.reorder_suggestions(:loc)'),
  ('admin',   'purchase orders',                    pg_temp.list('public.purchase_order_list', 'true', 'created_at desc nulls last')),
  ('admin',   'commissions',                        pg_temp.list('public.commission_entry_list', 'true', 'earned_at desc nulls last')),
  ('admin',   'time entries',                       pg_temp.list('public.time_entry_list', 'true', 'clock_in desc nulls last')),
  ('admin',   'timesheet, one month',               'select count(*) from public.timesheet(current_date - 30, current_date)'),
  ('admin',   'till session report',                'select public.register_session_report(:session)'),
  ('admin',   'dashboard, all stores',              'select public.dashboard(null)'),
  ('admin',   'dashboard, one store',               'select public.dashboard(:loc)'),
  ('admin',   'expenses list',                      pg_temp.list('public.expense_list', 'true', 'spent_on desc nulls last')),
  ('admin',   'expenses list, one store, this month', pg_temp.list('public.expense_list', 'location_id = :loc and spent_on >= date_trunc(''month'', current_date)', 'spent_on desc nulls last')),
  ('admin',   'expenses list, unpaid by due date',  pg_temp.list('public.expense_list', 'status = ''unpaid''', 'due_on asc nulls last')),
  ('admin',   'expenses list, search a payee',      pg_temp.list('public.expense_list', 'search ilike ''%perf payee 12%''', 'spent_on desc nulls last')),
  ('admin',   'recurring expenses list',            pg_temp.list('public.recurring_expense_list', 'true', 'next_on asc nulls last')),
  ('admin',   'expense dashboard card, all stores', 'select public.expense_summary(null)'),
  ('admin',   'expense dashboard card, one store',  'select public.expense_summary(:loc)'),
  ('cashier', 'till: product grid',                 'select public.pos_products(''perf-measure-token'')'),
  ('cashier', 'till: search products',              'select public.pos_products(''perf-measure-token'', ''perf product 12'')'),
  ('cashier', 'till: scan a barcode',               'select public.pos_variants(''perf-measure-token'', null, ''2000000004321'')'),
  ('cashier', 'till: find a client',                pg_temp.list('public.clients', 'deleted_at is null and search ilike ''%7001234%''', 'last_visit_at desc nulls last'));

-- every report, last 30 days and last 365 days
insert into perf_q (who, name, sql)
select 'admin', 'report ' || k || ', ' || d || ' days',
       format('select public.run_report(%L, jsonb_build_object(''limit'', 100, ''filters'', jsonb_build_object(''from'', current_date - %s, ''to'', current_date)))', k, d)
  from jsonb_object_keys(private.report_permissions()) k cross join (values (30), (365)) x(d)
 order by k, d;

create temporary table perf_result (n int, who text, name text, median_ms numeric, max_ms numeric, error text) on commit drop;

-- one query: a warm-up run, then the timed runs. Stops after a run over 8 s: the app's requests
-- (role authenticated) are cancelled at 8 s, so that screen fails.
create function pg_temp.run_one(p_n int) returns void language plpgsql as $$
declare
  q record;
  ids record;
  v_sql text;
  v_claims text;
  v_runs int := current_setting('perf.runs')::int;
  v_times numeric[] := '{}';
  v_t timestamptz;
  v_ms numeric;
  v_error text;
begin
  select * into q from perf_q where n = p_n;
  select * into ids from perf_ids;
  v_sql := replace(replace(replace(replace(replace(replace(q.sql,
             ':loc', quote_literal(ids.loc)), ':sale', quote_literal(ids.sale)),
             ':client', quote_literal(ids.client)), ':product', quote_literal(ids.product)),
             ':session', quote_literal(ids.session)), ':staff', quote_literal(ids.admin));
  v_claims := json_build_object(
    'sub', gen_random_uuid(), 'role', 'authenticated',
    'app_permissions', (select permissions from public.roles where key = case when q.who = 'admin' then 'admin' else 'staff' end),
    'location_ids', case when q.who = 'admin' then ids.all_locs else array[ids.loc] end,
    'staff_id', case when q.who = 'admin' then ids.admin else ids.cashier end)::text;
  begin
    perform set_config('request.jwt.claims', v_claims, true);
    perform set_config('role', 'authenticated', true);
    for i in 0 .. v_runs loop
      v_t := clock_timestamp();
      execute v_sql;
      v_ms := round(extract(epoch from clock_timestamp() - v_t)::numeric * 1000, 1);
      if i > 0 or v_ms > 8000 then
        v_times := v_times || v_ms;
      end if;
      exit when v_ms > 8000;
    end loop;
    perform set_config('role', 'postgres', true);
  exception when others then
    perform set_config('role', 'postgres', true);
    v_error := sqlerrm;
  end;
  insert into perf_result
  select q.n, q.who, q.name,
         (select percentile_cont(0.5) within group (order by t) from unnest(v_times) t),
         (select max(t) from unnest(v_times) t), v_error;
end $$;

do $$
begin
  if (select admin from perf_ids) is null then
    raise exception 'No perf data here: run yarn perf:seed first.';
  end if;
end $$;

set statement_timeout = '10min';
select format('select pg_temp.run_one(%s)', n)
  from perf_q where current_setting('perf.only') = '' or name ilike '%' || current_setting('perf.only') || '%'
 order by n
\gexec

select name, who, median_ms, max_ms,
       case when error is not null then 'ERROR: ' || error
            when max_ms > 8000 then 'FAILS (over 8 s)'
            when median_ms > 1000 then 'SLOW' when median_ms > 300 then 'check' else '' end as flag
  from perf_result order by n;

rollback;
