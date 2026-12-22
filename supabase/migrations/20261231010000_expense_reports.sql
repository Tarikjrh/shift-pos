-- =============================================================================
-- Shift POS: phase 9b — expense reports, profit & loss, the dashboard's expenses
--
-- Reports (private.report_<key>, through run_report / report_csv like the others):
--   expenses_by_category, expenses_by_period (day / week / month), expenses_by_location,
--   expenses_by_payee: expenses dated in the period (unpaid ones too, void ones never),
--     base currency at each expense's rate.
--   unpaid_expenses: everything still unpaid, overdue first.
--   profit_and_loss: per location, net sales (before tax) - COGS = gross profit
--     - expenses - payroll = net profit. Business-wide expenses and payroll (paid runs,
--     gross pay, on the day they were paid) are a line of their own ("Whole business").
-- Filters: the usual (period, location, currency) and expense_category_id (with its
-- subcategories). They need reports.view or reports.financial, and expenses.view (or
-- reports.financial); profit & loss needs reports.financial. Rows follow the caller's
-- locations; business-wide expenses only for people who work at every location.
--
-- public.expense_summary(location): the dashboard card (this month, last month, unpaid,
-- overdue, the top categories this month), for people with expenses.view.
-- =============================================================================

create or replace function private.report_permissions()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    -- sales
    'sales_by_period',         '[["reports.view","reports.financial"]]'::jsonb,
    'sales_by_hour',           '[["reports.view","reports.financial"]]'::jsonb,
    'sales_by_location',       '[["reports.view","reports.financial"]]'::jsonb,
    'sales_by_register',       '[["reports.view","reports.financial"]]'::jsonb,
    'sales_by_staff',          '[["reports.view","reports.financial"]]'::jsonb,
    'sales_by_product',        '[["reports.view","reports.financial"]]'::jsonb,
    'sales_by_variant',        '[["reports.view","reports.financial"]]'::jsonb,
    'sales_by_category',       '[["reports.view","reports.financial"]]'::jsonb,
    'sales_by_payment_method', '[["reports.view","reports.financial"]]'::jsonb,
    'discounts',               '[["reports.view","reports.financial"]]'::jsonb,
    'voids',                   '[["reports.view","reports.financial"]]'::jsonb,
    'refunds',                 '[["reports.view","reports.financial"]]'::jsonb,
    -- currency
    'tenders',                 '[["reports.view","reports.financial"]]'::jsonb,
    'rate_history',            '[["reports.view","reports.financial"]]'::jsonb,
    'rounding',                '[["reports.view","reports.financial"]]'::jsonb,
    -- profit (costs)
    'profit_by_period',        '[["reports.financial"]]'::jsonb,
    'profit_by_product',       '[["reports.financial"]]'::jsonb,
    'profit_by_category',      '[["reports.financial"]]'::jsonb,
    -- inventory
    'stock_value',             '[["reports.view","reports.financial"],["products.view_cost","reports.financial"]]'::jsonb,
    'low_stock',               '[["reports.view","reports.financial"]]'::jsonb,
    'dead_stock',              '[["reports.view","reports.financial"]]'::jsonb,
    'transfer_variance',       '[["reports.view","reports.financial"]]'::jsonb,
    'count_variance',          '[["reports.view","reports.financial"]]'::jsonb,
    -- purchasing
    'open_purchase_orders',    '[["reports.view","reports.financial"]]'::jsonb,
    'received_vs_ordered',     '[["reports.view","reports.financial"]]'::jsonb,
    'supplier_spend',          '[["reports.view","reports.financial"],["products.view_cost","purchasing.manage","reports.financial"]]'::jsonb,
    -- clients
    'top_clients',             '[["reports.view","reports.financial"]]'::jsonb,
    'new_vs_returning',        '[["reports.view","reports.financial"]]'::jsonb,
    'lapsed_clients',          '[["reports.view","reports.financial"]]'::jsonb,
    -- staff
    'commissions',             '[["reports.view","reports.financial"],["commissions.view_all","payroll.view","payroll.run","reports.financial"]]'::jsonb,
    'hours',                   '[["reports.view","reports.financial"]]'::jsonb,
    'payroll_summary',         '[["reports.view","reports.financial"],["payroll.view","payroll.run","reports.financial"]]'::jsonb,
    -- cash
    'register_sessions',       '[["reports.view","reports.financial"]]'::jsonb,
    'cash_over_short',         '[["reports.view","reports.financial"]]'::jsonb,
    -- tax
    'tax_collected',           '[["reports.financial"]]'::jsonb,
    -- expenses (phase 9b)
    'expenses_by_category',    '[["reports.view","reports.financial"],["expenses.view","reports.financial"]]'::jsonb,
    'expenses_by_period',      '[["reports.view","reports.financial"],["expenses.view","reports.financial"]]'::jsonb,
    'expenses_by_location',    '[["reports.view","reports.financial"],["expenses.view","reports.financial"]]'::jsonb,
    'expenses_by_payee',       '[["reports.view","reports.financial"],["expenses.view","reports.financial"]]'::jsonb,
    'unpaid_expenses',         '[["reports.view","reports.financial"],["expenses.view","reports.financial"]]'::jsonb,
    'profit_and_loss',         '[["reports.financial"]]'::jsonb
  );
$$;

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------

create index if not exists expenses_unpaid_location_idx on public.expenses (location_id, due_on)
  where deleted_at is null and status = 'unpaid';
create index if not exists payroll_runs_paid_idx on public.payroll_runs (paid_at) where status = 'paid';

-- "Utilities › Generator"
create or replace function private.expense_category_path(p_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  with recursive up as (
    select c.id, c.parent_id, c.name, 0 as depth from public.expense_categories c where c.id = p_id
    union all
    select c.id, c.parent_id, c.name, up.depth + 1
      from public.expense_categories c join up on c.id = up.parent_id
     where up.depth < 20
  )
  select string_agg(name, ' › ' order by depth desc) from up;
$$;

-- The category of the filter and its subcategories (null: no category filter).
create or replace function private.report_expense_category_ids(p jsonb)
returns uuid[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v_id uuid;
  v_ids uuid[];
begin
  begin
    v_id := nullif(p ->> 'expense_category_id', '')::uuid;
  exception when others then
    raise exception using errcode = '22023', message = 'A report filter isn''t valid.';
  end;
  if v_id is null then
    return null;
  end if;
  with recursive t as (
    select c.id from public.expense_categories c where c.id = v_id
    union
    select c.id from public.expense_categories c join t on c.parent_id = t.id
  )
  select coalesce(array_agg(t.id), array[v_id]) into v_ids from t;
  return v_ids;
end;
$$;

-- Expenses (not void) dated in the period that the caller's locations cover.
create or replace function private.report_expense_rows(p jsonb)
returns table (
  expense_id uuid, number text, status text, spent_on date, due_on date, location_id uuid,
  category_id uuid, payee text, supplier_id uuid, currency text, amount numeric, base_amount numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, e.number, e.status, e.spent_on, e.due_on, e.location_id, e.category_id, e.payee, e.supplier_id,
         e.currency, e.amount, e.base_amount
    from private.report_filters(p) f
    cross join (select private.report_expense_category_ids(p) as ids) c
    join public.expenses e on e.spent_on between f.date_from and f.date_to
   where e.deleted_at is null
     and e.status <> 'void'
     and private.has_location_access(e.location_id)
     and (f.location_id is null or e.location_id = f.location_id)
     and (c.ids is null or e.category_id = any (c.ids))
     and (f.currency is null or e.currency = f.currency);
$$;

revoke all on function private.report_expense_rows(jsonb) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Reports
-- -----------------------------------------------------------------------------

create or replace function private.report_expenses_by_category(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with x as (select * from private.report_expense_rows(p)),
  tot as (select sum(x.base_amount) as total from x),
  rows as (
    select x.category_id::text as key,
           private.expense_category_path(x.category_id) as label,
           count(*) as expenses,
           sum(x.base_amount) as amount,
           coalesce(sum(x.base_amount) filter (where x.status = 'unpaid'), 0) as unpaid,
           round(sum(x.base_amount) * 100 / nullif(min(tot.total), 0), 1) as share
      from x cross join tot
     group by x.category_id
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.amount desc, rows.label), '[]'::jsonb) from rows;
$$;

create or replace function private.report_expenses_by_period(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  x as (select * from private.report_expense_rows(p)),
  a as (
    select private.report_bucket(x.spent_on, f.grp)::text as key,
           count(*) as expenses,
           sum(x.base_amount) as amount,
           coalesce(sum(x.base_amount) filter (where x.status = 'unpaid'), 0) as unpaid
      from x cross join f
     group by 1
  ),
  rows as (
    select b::text as key, b::text as label,
           coalesce(a.expenses, 0) as expenses, coalesce(a.amount, 0) as amount, coalesce(a.unpaid, 0) as unpaid
      from f, private.report_buckets(f.date_from, f.date_to, f.grp) b
      left join a on a.key = b::text
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.key), '[]'::jsonb) from rows;
$$;

create or replace function private.report_expenses_by_location(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with x as (select * from private.report_expense_rows(p)),
  tot as (select sum(x.base_amount) as total from x),
  rows as (
    select coalesce(x.location_id::text, 'business') as key,
           x.location_id,
           (select l.name from public.locations l where l.id = x.location_id) as label,
           count(*) as expenses,
           sum(x.base_amount) as amount,
           coalesce(sum(x.base_amount) filter (where x.status = 'unpaid'), 0) as unpaid,
           round(sum(x.base_amount) * 100 / nullif(min(tot.total), 0), 1) as share
      from x cross join tot
     group by x.location_id
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.amount desc, rows.label nulls last), '[]'::jsonb) from rows;
$$;

create or replace function private.report_expenses_by_payee(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with x as (select * from private.report_expense_rows(p)),
  rows as (
    select lower(x.payee) as key,
           min(x.payee) as label,
           (select s.name from public.suppliers s where s.id = min(x.supplier_id::text)::uuid) as supplier,
           count(*) as expenses,
           sum(x.base_amount) as amount,
           coalesce(sum(x.base_amount) filter (where x.status = 'unpaid'), 0) as unpaid,
           max(x.spent_on) as last_on
      from x
     group by lower(x.payee)
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.amount desc, rows.label), '[]'::jsonb) from rows;
$$;

-- Everything unpaid now (the period doesn't apply), overdue first.
create or replace function private.report_unpaid_expenses(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  c as (select private.report_expense_category_ids(p) as ids),
  today as (select private.local_date(now()) as d),
  rows as (
    select e.id as key,
           e.id as expense_id,
           e.number,
           case when e.due_on < today.d then 'overdue' else 'unpaid' end as status,
           e.spent_on,
           e.due_on,
           greatest(today.d - e.due_on, 0) as days_overdue,
           e.payee,
           private.expense_category_path(e.category_id) as category,
           (select l.name from public.locations l where l.id = e.location_id) as location,
           e.currency,
           e.amount,
           e.base_amount
      from public.expenses e cross join f cross join c cross join today
     where e.deleted_at is null
       and e.status = 'unpaid'
       and private.has_location_access(e.location_id)
       and (f.location_id is null or e.location_id = f.location_id)
       and (c.ids is null or e.category_id = any (c.ids))
       and (f.currency is null or e.currency = f.currency)
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.due_on, rows.number), '[]'::jsonb) from rows;
$$;

-- Profit & loss per location; business-wide expenses and payroll on a line of their own.
create or replace function private.report_profit_and_loss(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select * from private.report_filters(p)),
  s as (
    select l.location_id,
           sum((l.total - l.tax) - (l.refunded - l.refunded_tax)) as net_sales,
           sum(round(l.unit_cost * (l.quantity - l.restocked_qty), f.decimals)) as cogs
      from private.report_sale_lines(p) l cross join f
     group by l.location_id
  ),
  e as (
    select x.location_id, sum(x.base_amount) as expenses
      from private.report_expense_rows(p) x
     group by x.location_id
  ),
  business as (
    select f.location_id is null and private.has_location_access(null) as shown from f
  ),
  pay as (
    select coalesce(sum(pr.gross_total), 0) as payroll
      from public.payroll_runs pr cross join f
     where pr.status = 'paid' and pr.deleted_at is null
       and pr.paid_at >= f.start_at and pr.paid_at < f.end_at
  ),
  keys as (
    select s.location_id from s
    union select e.location_id from e
    union select null::uuid from business where business.shown
  ),
  rows as (
    select coalesce(k.location_id::text, 'business') as key,
           k.location_id,
           (select lo.name from public.locations lo where lo.id = k.location_id) as label,
           coalesce(s.net_sales, 0) as net_sales,
           coalesce(s.cogs, 0) as cogs,
           coalesce(s.net_sales, 0) - coalesce(s.cogs, 0) as gross_profit,
           coalesce(e.expenses, 0) as expenses,
           case when k.location_id is null and (select shown from business) then (select payroll from pay) else 0 end
             as payroll
      from keys k
      left join s on s.location_id is not distinct from k.location_id
      left join e on e.location_id is not distinct from k.location_id
  ),
  out as (
    select rows.*,
           rows.gross_profit - rows.expenses - rows.payroll as net_profit,
           round((rows.gross_profit - rows.expenses - rows.payroll) * 100 / nullif(rows.net_sales, 0), 1)
             as net_margin_pct
      from rows
  )
  select coalesce(jsonb_agg(to_jsonb(out) order by out.location_id is null, out.label), '[]'::jsonb) from out;
$$;

revoke all on function
  private.report_expenses_by_category(jsonb), private.report_expenses_by_period(jsonb),
  private.report_expenses_by_location(jsonb), private.report_expenses_by_payee(jsonb),
  private.report_unpaid_expenses(jsonb), private.report_profit_and_loss(jsonb)
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- The dashboard card
-- -----------------------------------------------------------------------------

-- { currency, this_month, last_month, unpaid: { count, amount }, overdue: { count, amount },
--   top_categories: [{ category, amount }] } in the base currency. p_location_id null: every
-- location the caller works at (and the whole business for people at every location).
create or replace function public.expense_summary(p_location_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := private.local_date(now());
  v_month date := date_trunc('month', v_today)::date;
begin
  if not private.has_permission('expenses.view') then
    raise exception using errcode = '42501', message = format('Missing permission: %s', 'expenses.view');
  end if;
  if p_location_id is not null and not private.has_location_access(p_location_id) then
    raise exception using errcode = '42501', message = 'You don''t work at that location.';
  end if;

  return (
    with x as (
      select e.* from public.expenses e
       where e.deleted_at is null and e.status <> 'void'
         and private.has_location_access(e.location_id)
         and (p_location_id is null or e.location_id = p_location_id)
    )
    select jsonb_build_object(
      'currency', private.base_currency(),
      'this_month', (select coalesce(sum(base_amount), 0) from x where spent_on >= v_month),
      'last_month', (select coalesce(sum(base_amount), 0) from x
                      where spent_on >= (v_month - interval '1 month')::date and spent_on < v_month),
      'unpaid', (select jsonb_build_object('count', count(*), 'amount', coalesce(sum(base_amount), 0))
                   from x where status = 'unpaid'),
      'overdue', (select jsonb_build_object('count', count(*), 'amount', coalesce(sum(base_amount), 0))
                    from x where status = 'unpaid' and due_on < v_today),
      'top_categories', coalesce((
        select jsonb_agg(jsonb_build_object('category', t.category, 'amount', t.amount) order by t.amount desc)
          from (select private.expense_category_path(x.category_id) as category, sum(x.base_amount) as amount
                  from x where x.spent_on >= v_month
                 group by x.category_id
                 order by 2 desc
                 limit 5) t), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function public.expense_summary(uuid) from public, anon;
grant execute on function public.expense_summary(uuid) to authenticated;
