-- =============================================================================
-- Shift POS: phase 9b — expenses (see PLAN.md §7 "Expenses", §12)
--
-- expense_categories: a tree (Rent, Utilities > Electricity…), seeded, plain
-- table writes with expenses.manage. Categories are archived (is_active), not
-- deleted, while expenses use them.
--
-- expenses (EXP-000001): a date, a store or none (the whole business), a
-- category, who was paid (free text, or a supplier), description, reference,
-- an amount in any currency with the rate of that day -> the base amount.
-- unpaid (due date) -> paid (date, method, currency, amount and rate actually
-- paid; from a till's drawer or not) or void (reason). Written only by the RPCs
-- save_expense / pay_expense / void_expense / till_pay_expense /
-- set_expense_receipts; every change is in the audit log. Paid expenses change
-- only with expenses.edit_paid; their payment never changes.
--
-- Paying from a till (till_pay_expense) takes the cash out of the open
-- session's drawer as a register_cash_movements row linked to the expense, so
-- the drawer count and the Z report stay right. It needs expenses.till up to
-- business.expense_till_limit (base currency; empty = no limit), or
-- expenses.manage; otherwise a manager's approval for expenses.manage.
--
-- Who sees an expense: expenses.view at its store; business-wide expenses (no
-- store) only people who work at every store.
--
-- recurring_expenses: rent, generator, internet… every N weeks or months from
-- a next date until an end date. private.run_recurring_expenses() creates the
-- unpaid expenses that are due (catching up missed days, never twice per
-- date); pg_cron runs it every hour and the Expenses screen runs it too
-- (public.run_recurring_expenses()).
--
-- Receipts: pictures / PDFs in the private storage bucket expense-receipts,
-- at <expense id>/<file>, readable by whoever sees the expense.
--
-- Not expenses (nothing is counted twice in profit & loss): stock bought on
-- purchase orders (inventory, then COGS) and payroll (paid runs).
-- =============================================================================

insert into public.permissions (key, module, description, sort) values
  ('expenses.view',      'expenses', 'See expenses',                                       950),
  ('expenses.manage',    'expenses', 'Record, edit and pay expenses; categories and recurring expenses', 951),
  ('expenses.edit_paid', 'expenses', 'Edit expenses after they are paid',                  952),
  ('expenses.void',      'expenses', 'Void expenses',                                      953),
  ('expenses.till',      'expenses', 'Pay expenses in cash from the till',                 954)
on conflict (key) do nothing;

update public.roles
   set permissions = array(select distinct unnest(
         permissions || '{expenses.view,expenses.manage,expenses.void,expenses.till}'::text[]))
 where key = 'manager';

alter table public.business
  add column expense_till_limit numeric(20, 4) check (expense_till_limit >= 0);

comment on column public.business.expense_till_limit is
  'The most (base currency) someone with expenses.till may pay out of a till for one expense without a manager. Null: no limit.';

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------

-- Units of the currency per 1 base unit on a local day: the last rate set before the
-- day ended (the first rate ever set when the day is older than every rate).
create or replace function private.rate_on(p_currency text, p_date date)
returns numeric
language sql
stable
set search_path = ''
as $$
  select case
           when c.is_base then 1::numeric
           else coalesce(
             (select er.rate from public.exchange_rates er
               where er.currency_code = c.code and er.deleted_at is null
                 and er.effective_from < private.local_start(p_date + 1)
               order by er.effective_from desc, er.created_at desc
               limit 1),
             (select er.rate from public.exchange_rates er
               where er.currency_code = c.code and er.deleted_at is null
               order by er.effective_from, er.created_at
               limit 1))
         end
    from public.currencies c
   where c.code = p_currency and c.deleted_at is null and c.is_active;
$$;

-- Business-wide document numbers (EXP-000001), gapless.
create table private.document_counters (
  kind text primary key check (kind ~ '^[A-Z]{1,5}$'),
  last_value bigint not null default 0
);

create or replace function private.next_counter(p_kind text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_value bigint;
begin
  insert into private.document_counters as c (kind, last_value)
  values (p_kind, 1)
  on conflict (kind) do update set last_value = c.last_value + 1
  returning c.last_value into v_value;
  return format('%s-%s', p_kind, lpad(v_value::text, 6, '0'));
end;
$$;

revoke all on function private.next_counter(text) from public, anon, authenticated;

-- Same rule as the expenses policy, against private.caller() (once per query).
create or replace function private.can_see_expense(p_location_id uuid, p_caller jsonb)
returns boolean
language plpgsql
immutable
as $$
begin
  return private.caller_can(p_caller, 'expenses.view') and private.caller_at(p_caller, p_location_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Categories
-- -----------------------------------------------------------------------------

create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.expense_categories (id),
  name text not null check (length(trim(name)) between 1 and 80),
  color text check (color ~ '^#[0-9a-fA-F]{6}$'),
  sort integer not null default 0,
  is_active boolean not null default true
);

select private.enable_standard_features('public.expense_categories', 'expenses');

create unique index expense_categories_name_unique
  on public.expense_categories (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  where deleted_at is null;
create index expense_categories_parent_idx on public.expense_categories (parent_id) where deleted_at is null;

create policy expense_categories_select on public.expense_categories
  for select to authenticated
  using ((select private.has_permission('expenses.view')) or (select private.has_permission('expenses.manage'))
         or (select private.has_permission('expenses.till')));
create policy expense_categories_insert on public.expense_categories
  for insert to authenticated with check (private.has_permission('expenses.manage'));
create policy expense_categories_update on public.expense_categories
  for update to authenticated
  using (private.has_permission('expenses.manage'))
  with check (private.has_permission('expenses.manage'));

revoke all on public.expense_categories from anon, authenticated;
grant select, insert, update on public.expense_categories to authenticated;

-- -----------------------------------------------------------------------------
-- Recurring expenses
-- -----------------------------------------------------------------------------

create table public.recurring_expenses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  -- null: the whole business
  location_id uuid references public.locations (id),
  category_id uuid not null references public.expense_categories (id),
  payee text not null check (length(trim(payee)) between 1 and 120),
  supplier_id uuid references public.suppliers (id),
  description text check (length(description) <= 500),
  currency text not null,
  amount numeric(20, 4) not null check (amount > 0),
  every integer not null default 1 check (every between 1 and 52),
  unit text not null default 'month' check (unit in ('week', 'month')),
  -- the date of the next expense to create
  next_on date not null,
  -- monthly: the day of the month it falls on (31 = the last day in shorter months)
  anchor_day smallint not null default 1 check (anchor_day between 1 and 31),
  -- the last date an expense may be created for (null: no end)
  ends_on date,
  -- the expense is due this many days after its date
  due_days integer not null default 0 check (due_days between 0 and 365),
  is_active boolean not null default true,
  -- written by the job
  last_created_on date,
  created_count integer not null default 0
);

select private.enable_standard_features('public.recurring_expenses', 'expenses');

create index recurring_expenses_due_idx on public.recurring_expenses (next_on)
  where deleted_at is null and is_active;

create policy recurring_expenses_select on public.recurring_expenses
  for select to authenticated
  using (private.can_see_expense(location_id, (select private.caller())));
create policy recurring_expenses_insert on public.recurring_expenses
  for insert to authenticated
  with check (private.has_permission('expenses.manage') and private.has_location_access(location_id));
create policy recurring_expenses_update on public.recurring_expenses
  for update to authenticated
  using (private.has_permission('expenses.manage') and private.has_location_access(location_id))
  with check (private.has_permission('expenses.manage') and private.has_location_access(location_id));

revoke all on public.recurring_expenses from anon, authenticated;
grant select, insert, update on public.recurring_expenses to authenticated;

-- -----------------------------------------------------------------------------
-- Expenses
-- -----------------------------------------------------------------------------

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  number text not null,
  status text not null default 'unpaid' check (status in ('unpaid', 'paid', 'void')),
  -- null: the whole business
  location_id uuid references public.locations (id),
  category_id uuid not null references public.expense_categories (id),
  payee text not null check (length(trim(payee)) between 1 and 120),
  supplier_id uuid references public.suppliers (id),
  description text check (length(description) <= 500),
  reference text check (length(reference) <= 80),
  note text check (length(note) <= 1000),
  spent_on date not null,
  due_on date not null,
  currency text not null,
  amount numeric(20, 4) not null check (amount > 0),
  -- units of the currency per 1 base unit, on spent_on
  exchange_rate numeric(20, 6) not null check (exchange_rate > 0),
  base_amount numeric(20, 4) not null,
  recorded_by uuid references public.staff (id),
  recurring_id uuid references public.recurring_expenses (id),
  -- [{ path, name, type, size }] in the expense-receipts bucket
  receipts jsonb not null default '[]' check (jsonb_typeof(receipts) = 'array'),
  -- payment (status paid; kept on a voided expense that had been paid)
  paid_on date,
  paid_at timestamptz,
  paid_by uuid references public.staff (id),
  paid_method text check (paid_method in ('cash', 'card', 'transfer', 'cheque', 'other')),
  paid_currency text,
  paid_amount numeric(20, 4) check (paid_amount > 0),
  paid_rate numeric(20, 6) check (paid_rate > 0),
  paid_reference text check (length(paid_reference) <= 80),
  -- paid in cash from a till's drawer
  register_session_id uuid references public.register_sessions (id),
  paid_approved_by uuid references public.staff (id),
  -- void
  voided_at timestamptz,
  voided_by uuid references public.staff (id),
  void_reason text check (length(void_reason) <= 200),
  constraint expenses_paid_complete check (
    (status = 'unpaid' and paid_on is null)
    or (status = 'paid' and paid_on is not null and paid_method is not null and paid_currency is not null
        and paid_amount is not null and paid_rate is not null)
    or status = 'void'),
  constraint expenses_void_complete check (status <> 'void' or (voided_at is not null and void_reason is not null))
);

comment on table public.expenses is
  'Expenses (EXP-000001): unpaid -> paid | void. Written only by the expense RPCs.';

select private.enable_standard_features('public.expenses', 'expenses');

create unique index expenses_number_unique on public.expenses (number);
create unique index expenses_recurring_date_unique on public.expenses (recurring_id, spent_on)
  where recurring_id is not null;
create index expenses_spent_idx on public.expenses (spent_on desc, id) where deleted_at is null;
create index expenses_location_spent_idx on public.expenses (location_id, spent_on desc) where deleted_at is null;
create index expenses_due_idx on public.expenses (due_on, id) where deleted_at is null and status = 'unpaid';
create index expenses_created_idx on public.expenses (created_at desc, id) where deleted_at is null;
create index expenses_category_idx on public.expenses (category_id) where deleted_at is null;
create index expenses_session_idx on public.expenses (register_session_id) where register_session_id is not null;

create policy expenses_select on public.expenses
  for select to authenticated
  using (private.can_see_expense(location_id, (select private.caller())));

revoke all on public.expenses from anon, authenticated;
grant select on public.expenses to authenticated;

-- Cash taken out of a drawer to pay an expense (or put back when it is voided)
alter table public.register_cash_movements add column expense_id uuid references public.expenses (id);
create index register_cash_movements_expense_idx on public.register_cash_movements (expense_id)
  where expense_id is not null;

-- -----------------------------------------------------------------------------
-- Guards
-- -----------------------------------------------------------------------------

create or replace function private.tg_expense_categories_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  new.name := trim(new.name);

  if new.parent_id is not null
     and (tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id) then
    if not exists (select 1 from public.expense_categories where id = new.parent_id and deleted_at is null) then
      raise exception using errcode = '22023', message = 'The parent category doesn''t exist.';
    end if;
    if tg_op = 'UPDATE' and exists (
      with recursive up as (
        select c.id, c.parent_id from public.expense_categories c where c.id = new.parent_id
        union
        select c.id, c.parent_id from public.expense_categories c join up on c.id = up.parent_id
      )
      select 1 from up where up.id = new.id
    ) then
      raise exception using errcode = '22023', message = 'A category can''t be inside itself or its subcategories.';
    end if;
  end if;

  if tg_op = 'UPDATE' and old.deleted_at is null and new.deleted_at is not null then
    if exists (select 1 from public.expense_categories where parent_id = new.id and deleted_at is null) then
      raise exception using errcode = '22023',
        message = 'This category has subcategories. Move or delete them first.';
    end if;
    select count(*) into v_count from public.expenses where category_id = new.id and deleted_at is null;
    if v_count > 0 then
      raise exception using errcode = '22023',
        message = format('%s expense(s) are in this category. Archive it instead.', v_count);
    end if;
  end if;

  return new;
end;
$$;

create trigger tg_10_expense_categories_guard
  before insert or update on public.expense_categories
  for each row execute function private.tg_expense_categories_guard();

create or replace function private.tg_recurring_expenses_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_today date := private.local_date(now());
  v_user boolean := current_user = 'authenticated';
begin
  if v_user and not private.has_permission('expenses.manage') then
    raise exception using errcode = '42501', message = format('Missing permission: %s', 'expenses.manage');
  end if;

  new.name := trim(new.name);
  new.payee := trim(new.payee);
  new.description := nullif(trim(new.description), '');
  new.currency := upper(trim(new.currency));

  if v_user then
    -- written only by the job
    if tg_op = 'INSERT' then
      new.last_created_on := null;
      new.created_count := 0;
    else
      new.last_created_on := old.last_created_on;
      new.created_count := old.created_count;
    end if;
  end if;

  if tg_op = 'INSERT' or new.currency is distinct from old.currency then
    if not exists (select 1 from public.currencies where code = new.currency and deleted_at is null and is_active) then
      raise exception using errcode = '22023', message = format('%s isn''t an active currency.', new.currency);
    end if;
  end if;
  if tg_op = 'INSERT' or new.category_id is distinct from old.category_id then
    if not exists (select 1 from public.expense_categories
                    where id = new.category_id and deleted_at is null and is_active) then
      raise exception using errcode = '22023', message = 'Pick an active category.';
    end if;
  end if;
  if new.supplier_id is not null and (tg_op = 'INSERT' or new.supplier_id is distinct from old.supplier_id) then
    if not exists (select 1 from public.suppliers where id = new.supplier_id and deleted_at is null) then
      raise exception using errcode = '22023', message = 'That supplier doesn''t exist.';
    end if;
  end if;
  if new.location_id is not null and (tg_op = 'INSERT' or new.location_id is distinct from old.location_id) then
    if not exists (select 1 from public.locations where id = new.location_id and deleted_at is null and is_active) then
      raise exception using errcode = '22023', message = 'That location doesn''t exist or is inactive.';
    end if;
  end if;
  if new.unit = 'month' and new.every > 24 then
    raise exception using errcode = '22023', message = 'Repeat at most every 24 months.';
  end if;

  if v_user and (tg_op = 'INSERT' or new.next_on is distinct from old.next_on) then
    if new.next_on < v_today - 366 then
      raise exception using errcode = '22023', message = 'The next date can''t be more than a year ago.';
    end if;
    if new.next_on > v_today + 3660 then
      raise exception using errcode = '22023', message = 'The next date is too far away.';
    end if;
    new.anchor_day := extract(day from new.next_on)::smallint;
  end if;
  if v_user and new.ends_on is not null and new.ends_on < new.next_on
     and (tg_op = 'INSERT' or new.ends_on is distinct from old.ends_on or new.next_on is distinct from old.next_on) then
    raise exception using errcode = '22023', message = 'The end date must be on or after the next date.';
  end if;

  return new;
end;
$$;

create trigger tg_10_recurring_expenses_guard
  before insert or update on public.recurring_expenses
  for each row execute function private.tg_recurring_expenses_guard();

-- -----------------------------------------------------------------------------
-- Seed categories
-- -----------------------------------------------------------------------------

insert into public.expense_categories (id, parent_id, name, sort) values
  ('e9000000-0000-4000-8000-000000000001', null, 'Rent', 10),
  ('e9000000-0000-4000-8000-000000000002', null, 'Utilities', 20),
  ('e9000000-0000-4000-8000-000000000003', 'e9000000-0000-4000-8000-000000000002', 'Electricity', 21),
  ('e9000000-0000-4000-8000-000000000004', 'e9000000-0000-4000-8000-000000000002', 'Generator', 22),
  ('e9000000-0000-4000-8000-000000000005', 'e9000000-0000-4000-8000-000000000002', 'Water', 23),
  ('e9000000-0000-4000-8000-000000000006', 'e9000000-0000-4000-8000-000000000002', 'Internet & phone', 24),
  ('e9000000-0000-4000-8000-000000000007', null, 'Supplies', 30),
  ('e9000000-0000-4000-8000-000000000008', null, 'Maintenance', 40),
  ('e9000000-0000-4000-8000-000000000009', null, 'Marketing', 50),
  ('e9000000-0000-4000-8000-00000000000a', null, 'Fees', 60),
  ('e9000000-0000-4000-8000-00000000000b', 'e9000000-0000-4000-8000-00000000000a', 'Bank fees', 61),
  ('e9000000-0000-4000-8000-00000000000c', 'e9000000-0000-4000-8000-00000000000a', 'Government fees', 62),
  ('e9000000-0000-4000-8000-00000000000d', null, 'Transport', 70),
  ('e9000000-0000-4000-8000-00000000000e', null, 'Other', 99)
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Writing expenses
-- -----------------------------------------------------------------------------

-- Raises unless the caller may see the expense; returns it locked.
create or replace function private.lock_expense(p_id uuid)
returns public.expenses
language plpgsql
set search_path = ''
as $$
declare
  v_expense public.expenses;
begin
  select * into v_expense from public.expenses where id = p_id and deleted_at is null for update;
  if v_expense.id is null
     or not (private.has_permission('expenses.view') or private.has_permission('expenses.manage')
             or private.has_permission('expenses.void'))
     or not private.has_location_access(v_expense.location_id) then
    raise exception using errcode = 'P0002', message = 'That expense doesn''t exist.';
  end if;
  return v_expense;
end;
$$;

-- The store of an expense: null (the whole business) needs access to every store.
create or replace function private.assert_expense_location(p_location_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_location_id is null then
    if not private.has_location_access(null) then
      raise exception using errcode = '42501',
        message = 'Only people who work at every location can record expenses for the whole business.';
    end if;
    return;
  end if;
  if not exists (select 1 from public.locations where id = p_location_id and deleted_at is null and is_active) then
    raise exception using errcode = '22023', message = 'That location doesn''t exist or is inactive.';
  end if;
  if not private.has_location_access(p_location_id) then
    raise exception using errcode = '42501', message = 'You don''t have access to that location.';
  end if;
end;
$$;

-- Fields of an expense from the RPC payload, checked. p_old: the expense being edited (or null).
-- Returns the row to write (number, status and payment untouched).
create or replace function private.expense_fields(p_expense jsonb, p_old public.expenses)
returns public.expenses
language plpgsql
set search_path = ''
as $$
declare
  v public.expenses;
  v_category public.expense_categories;
  v_supplier public.suppliers;
  v_decimals integer;
  v_rate numeric;
begin
  if p_old.id is not null then
    v := p_old;
  end if;

  v.location_id := nullif(p_expense ->> 'location_id', '')::uuid;
  if p_old.id is null or v.location_id is distinct from p_old.location_id then
    if p_old.register_session_id is not null then
      raise exception using errcode = '22023', message = 'This expense was paid from a till: its location can''t change.';
    end if;
    perform private.assert_expense_location(v.location_id);
  end if;

  select * into v_category from public.expense_categories
   where id = nullif(p_expense ->> 'category_id', '')::uuid and deleted_at is null;
  if v_category.id is null then
    raise exception using errcode = '22023', message = 'Pick a category.';
  end if;
  if not v_category.is_active and v_category.id is distinct from p_old.category_id then
    raise exception using errcode = '22023', message = format('%s is inactive.', v_category.name);
  end if;
  v.category_id := v_category.id;

  v.supplier_id := nullif(p_expense ->> 'supplier_id', '')::uuid;
  if v.supplier_id is not null then
    select * into v_supplier from public.suppliers where id = v.supplier_id and deleted_at is null;
    if v_supplier.id is null then
      raise exception using errcode = '22023', message = 'That supplier doesn''t exist.';
    end if;
  end if;
  v.payee := coalesce(nullif(trim(p_expense ->> 'payee'), ''), v_supplier.name);
  if v.payee is null then
    raise exception using errcode = '22023', message = 'Enter who was paid.';
  end if;
  if length(v.payee) > 120 then
    raise exception using errcode = '22023', message = 'The payee is at most 120 characters.';
  end if;

  v.description := nullif(trim(p_expense ->> 'description'), '');
  v.reference := nullif(trim(p_expense ->> 'reference'), '');
  v.note := nullif(trim(p_expense ->> 'note'), '');
  if length(v.description) > 500 then
    raise exception using errcode = '22023', message = 'The description is at most 500 characters.';
  end if;
  if length(v.reference) > 80 then
    raise exception using errcode = '22023', message = 'The reference is at most 80 characters.';
  end if;
  if length(v.note) > 1000 then
    raise exception using errcode = '22023', message = 'The note is at most 1000 characters.';
  end if;

  v.spent_on := coalesce(nullif(p_expense ->> 'spent_on', '')::date, private.local_date(now()));
  if v.spent_on > private.local_date(now()) + 366 then
    raise exception using errcode = '22023', message = 'The date is too far away.';
  end if;
  v.due_on := coalesce(nullif(p_expense ->> 'due_on', '')::date, v.spent_on);
  if v.due_on < v.spent_on then
    raise exception using errcode = '22023', message = 'The due date can''t be before the expense date.';
  end if;

  v.currency := upper(coalesce(nullif(trim(p_expense ->> 'currency'), ''), private.base_currency()));
  v.amount := private.jsonb_quantity(p_expense, 'amount');
  if v.amount is null then
    raise exception using errcode = '22023', message = 'Enter an amount.';
  end if;
  if v.amount <= 0 then
    raise exception using errcode = '22023', message = 'The amount must be more than zero.';
  end if;

  select decimals into v_decimals from public.currencies
   where code = v.currency and deleted_at is null and (is_active or v.currency = p_old.currency);
  if v_decimals is null then
    raise exception using errcode = '22023', message = format('%s isn''t an active currency.', v.currency);
  end if;
  v.amount := round(v.amount, v_decimals);
  if v.amount <= 0 then
    raise exception using errcode = '22023', message = 'The amount must be more than zero.';
  end if;

  -- the rate: as given, else the same as before (same currency and day), else the day's rate
  v_rate := private.jsonb_quantity(p_expense, 'exchange_rate');
  if v.currency = private.base_currency() then
    v_rate := 1;
  elsif v_rate is not null and v_rate <= 0 then
    raise exception using errcode = '22023', message = 'The exchange rate must be more than zero.';
  elsif v_rate is null and p_old.id is not null and p_old.currency = v.currency and p_old.spent_on = v.spent_on then
    v_rate := p_old.exchange_rate;
  elsif v_rate is null then
    v_rate := private.rate_on(v.currency, v.spent_on);
    if v_rate is null then
      raise exception using errcode = '22023',
        message = format('%s has no exchange rate. Set it in Settings first.', v.currency);
    end if;
  end if;
  v.exchange_rate := v_rate;
  v.base_amount := round(v.amount / v_rate, private.base_decimals());

  return v;
end;
$$;

-- Marks an unpaid expense paid. p_payment: { paid_on?, method, currency?, amount?, reference? }.
-- Paying in another currency than the expense's needs the amount actually paid.
create or replace function private.pay_expense_row(
  p_id uuid, p_payment jsonb, p_session_id uuid default null, p_approver uuid default null
)
returns public.expenses
language plpgsql
set search_path = ''
as $$
declare
  v public.expenses;
  v_method text := coalesce(nullif(p_payment ->> 'method', ''), 'cash');
  v_paid_on date := coalesce(nullif(p_payment ->> 'paid_on', '')::date, private.local_date(now()));
  v_currency text;
  v_amount numeric;
  v_rate numeric;
  v_decimals integer;
  v_reference text := nullif(trim(p_payment ->> 'reference'), '');
begin
  select * into v from public.expenses where id = p_id for update;
  if v.status = 'paid' then
    raise exception using errcode = '22023', message = format('%s is already paid.', v.number);
  end if;
  if v.status = 'void' then
    raise exception using errcode = '22023', message = format('%s is void.', v.number);
  end if;
  if v_method not in ('cash', 'card', 'transfer', 'cheque', 'other') then
    raise exception using errcode = '22023', message = 'Pick how it was paid.';
  end if;
  if v_paid_on > private.local_date(now()) then
    raise exception using errcode = '22023', message = 'The payment date can''t be in the future.';
  end if;
  if length(v_reference) > 80 then
    raise exception using errcode = '22023', message = 'The reference is at most 80 characters.';
  end if;

  v_currency := upper(coalesce(nullif(trim(p_payment ->> 'currency'), ''), v.currency));
  select decimals into v_decimals from public.currencies where code = v_currency and deleted_at is null and is_active;
  if v_decimals is null then
    raise exception using errcode = '22023', message = format('%s isn''t an active currency.', v_currency);
  end if;
  v_amount := private.jsonb_quantity(p_payment, 'amount');
  if v_amount is null and v_currency = v.currency then
    v_amount := v.amount;
  end if;
  if v_amount is null then
    raise exception using errcode = '22023', message = format('Enter the amount paid in %s.', v_currency);
  end if;
  v_amount := round(v_amount, v_decimals);
  if v_amount <= 0 then
    raise exception using errcode = '22023', message = 'The amount must be more than zero.';
  end if;
  v_rate := case when v_currency = v.currency and v_paid_on = v.spent_on then v.exchange_rate
                 else private.rate_on(v_currency, v_paid_on) end;
  if v_rate is null then
    raise exception using errcode = '22023',
      message = format('%s has no exchange rate. Set it in Settings first.', v_currency);
  end if;

  update public.expenses
     set status = 'paid', paid_on = v_paid_on, paid_at = now(), paid_by = private.current_staff_id(),
         paid_method = v_method, paid_currency = v_currency, paid_amount = v_amount, paid_rate = v_rate,
         paid_reference = v_reference, register_session_id = p_session_id, paid_approved_by = p_approver
   where id = p_id
  returning * into v;
  return v;
end;
$$;

revoke all on function private.lock_expense(uuid), private.assert_expense_location(uuid),
  private.expense_fields(jsonb, public.expenses), private.pay_expense_row(uuid, jsonb, uuid, uuid)
  from public, anon, authenticated;

-- p_expense: { id?, location_id?, category_id, payee? | supplier_id?, description?, reference?, note?,
--   spent_on?, due_on?, currency?, amount, exchange_rate?, paid?: { paid_on?, method, currency?, amount?, reference? } }
-- New expenses and unpaid ones: expenses.manage. Paid ones: expenses.edit_paid too (their payment stays).
-- Returns { id, number, status }.
create or replace function public.save_expense(p_expense jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p_expense ->> 'id', '')::uuid;
  v_old public.expenses;
  v public.expenses;
begin
  perform private.require_permission('expenses.manage');

  if v_id is not null then
    v_old := private.lock_expense(v_id);
    if v_old.status = 'void' then
      raise exception using errcode = '22023', message = format('%s is void: it can''t change.', v_old.number);
    end if;
    if v_old.status = 'paid' and not private.has_permission('expenses.edit_paid') then
      raise exception using errcode = '42501', message = format('Missing permission: %s', 'expenses.edit_paid');
    end if;
  end if;

  v := private.expense_fields(p_expense, v_old);

  if v_old.id is null then
    insert into public.expenses (
      number, location_id, category_id, payee, supplier_id, description, reference, note, spent_on, due_on,
      currency, amount, exchange_rate, base_amount, recorded_by
    ) values (
      private.next_counter('EXP'), v.location_id, v.category_id, v.payee, v.supplier_id, v.description,
      v.reference, v.note, v.spent_on, v.due_on, v.currency, v.amount, v.exchange_rate, v.base_amount,
      private.current_staff_id()
    )
    returning * into v;

    if jsonb_typeof(p_expense -> 'paid') = 'object' then
      v := private.pay_expense_row(v.id, p_expense -> 'paid');
    end if;
  else
    update public.expenses
       set location_id = v.location_id, category_id = v.category_id, payee = v.payee, supplier_id = v.supplier_id,
           description = v.description, reference = v.reference, note = v.note, spent_on = v.spent_on,
           due_on = v.due_on, currency = v.currency, amount = v.amount, exchange_rate = v.exchange_rate,
           base_amount = v.base_amount
     where id = v_old.id
    returning * into v;
  end if;

  return jsonb_build_object('id', v.id, 'number', v.number, 'status', v.status);
end;
$$;

revoke all on function public.save_expense(jsonb) from public, anon;
grant execute on function public.save_expense(jsonb) to authenticated;

-- From the back office (not from a drawer; for that, the till's till_pay_expense).
create or replace function public.pay_expense(p_id uuid, p_payment jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.expenses;
begin
  perform private.require_permission('expenses.manage');
  perform private.lock_expense(p_id);
  v := private.pay_expense_row(p_id, coalesce(p_payment, '{}'::jsonb));
  return jsonb_build_object('id', v.id, 'number', v.number, 'status', v.status);
end;
$$;

revoke all on function public.pay_expense(uuid, jsonb) from public, anon;
grant execute on function public.pay_expense(uuid, jsonb) to authenticated;

-- Voids an expense (unpaid or paid). Cash paid from a till whose session is still open goes
-- back into that drawer; once the session is closed the drawer is not touched.
-- Returns { id, number, status, cash_back: { currency, amount } | null }.
create or replace function public.void_expense(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.expenses;
  v_back jsonb;
begin
  perform private.require_permission('expenses.void');
  v := private.lock_expense(p_id);
  if v.status = 'void' then
    raise exception using errcode = '22023', message = format('%s is already void.', v.number);
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception using errcode = '22023', message = 'Give a reason.';
  end if;
  if length(trim(p_reason)) > 200 then
    raise exception using errcode = '22023', message = 'The reason is at most 200 characters.';
  end if;

  if v.status = 'paid' and v.register_session_id is not null
     and exists (select 1 from public.register_sessions where id = v.register_session_id and status = 'open') then
    insert into public.register_cash_movements (created_by, staff_id, session_id, currency, amount, reason, note, expense_id)
    values (auth.uid(), private.current_staff_id(), v.register_session_id, v.paid_currency, v.paid_amount,
            format('Void %s', v.number), trim(p_reason), v.id);
    v_back := jsonb_build_object('currency', v.paid_currency, 'amount', v.paid_amount);
  end if;

  update public.expenses
     set status = 'void', voided_at = now(), voided_by = private.current_staff_id(), void_reason = trim(p_reason)
   where id = v.id
  returning * into v;

  return jsonb_build_object('id', v.id, 'number', v.number, 'status', v.status, 'cash_back', v_back);
end;
$$;

revoke all on function public.void_expense(uuid, text) from public, anon;
grant execute on function public.void_expense(uuid, text) to authenticated;

-- Replaces the list of receipt files (uploaded first to expense-receipts/<expense id>/...).
-- p_receipts: [{ path, name, type?, size? }], at most 10.
create or replace function public.set_expense_receipts(p_id uuid, p_receipts jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.expenses;
  v_item jsonb;
  v_clean jsonb := '[]';
begin
  perform private.require_permission('expenses.manage');
  v := private.lock_expense(p_id);
  if jsonb_typeof(p_receipts) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'The receipts must be a list.';
  end if;
  if jsonb_array_length(p_receipts) > 10 then
    raise exception using errcode = '22023', message = 'At most 10 receipts per expense.';
  end if;
  for v_item in select value from jsonb_array_elements(p_receipts) loop
    if coalesce(v_item ->> 'path', '') !~ ('^' || v.id::text || '/[A-Za-z0-9._-]{1,120}$') then
      raise exception using errcode = '22023', message = 'A receipt file isn''t in this expense''s folder.';
    end if;
    v_clean := v_clean || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'path', v_item ->> 'path',
      'name', left(coalesce(nullif(trim(v_item ->> 'name'), ''), split_part(v_item ->> 'path', '/', 2)), 160),
      'type', left(v_item ->> 'type', 80),
      'size', case when jsonb_typeof(v_item -> 'size') = 'number' then (v_item ->> 'size')::bigint end)));
  end loop;

  update public.expenses set receipts = v_clean where id = v.id;
  return jsonb_build_object('id', v.id, 'receipts', v_clean);
end;
$$;

revoke all on function public.set_expense_receipts(uuid, jsonb) from public, anon;
grant execute on function public.set_expense_receipts(uuid, jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- Paying from the till's drawer
-- -----------------------------------------------------------------------------

-- p_expense: an unpaid expense to pay { id, currency?, amount? } (currency / amount: the cash
-- given, when it is another currency than the expense's), or a new one
-- { category_id, payee, description?, reference?, note?, currency, amount } recorded at the
-- till's store today. p_approvals: { "expenses.manage": approval id } when the caller may not
-- pay it alone. Returns { expense: { id, number, status }, report: the session report }.
create or replace function public.till_pay_expense(p_token text, p_expense jsonb, p_approvals jsonb default '{}')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
  v_session public.register_sessions;
  v public.expenses;
  v_new public.expenses;
  v_currency text;
  v_amount numeric;
  v_rate numeric;
  v_base numeric;
  v_limit numeric;
  v_expected numeric;
  v_approver uuid;
  v_decimals integer;
begin
  v_register := private.till_register(p_token);
  perform pg_advisory_xact_lock(hashtextextended(v_register.id::text, 7));
  v_session := private.open_session(v_register.id);
  if v_session.id is null then
    raise exception using errcode = '22023', message = 'Open the till first.';
  end if;

  -- what leaves the drawer
  if nullif(p_expense ->> 'id', '') is not null then
    v := private.lock_expense((p_expense ->> 'id')::uuid);
    if v.status <> 'unpaid' then
      raise exception using errcode = '22023', message = format('%s isn''t waiting to be paid.', v.number);
    end if;
    if v.location_id is not null and v.location_id <> v_register.location_id then
      raise exception using errcode = '22023', message = 'This expense belongs to another location.';
    end if;
    v_currency := upper(coalesce(nullif(trim(p_expense ->> 'currency'), ''), v.currency));
    v_amount := private.jsonb_quantity(p_expense, 'amount');
    if v_amount is null and v_currency = v.currency then
      v_amount := v.amount;
    end if;
  else
    v_new := private.expense_fields(
      (p_expense - 'id' - 'spent_on' - 'due_on' - 'exchange_rate' - 'supplier_id')
        || jsonb_build_object('location_id', v_register.location_id), null);
    v_currency := v_new.currency;
    v_amount := v_new.amount;
  end if;

  select decimals into v_decimals from public.currencies where code = v_currency and deleted_at is null and is_active;
  if v_decimals is null then
    raise exception using errcode = '22023', message = format('%s isn''t an active currency.', v_currency);
  end if;
  if v_amount is null then
    raise exception using errcode = '22023', message = format('Enter the amount paid in %s.', v_currency);
  end if;
  v_amount := round(v_amount, v_decimals);
  if v_amount <= 0 then
    raise exception using errcode = '22023', message = 'The amount must be more than zero.';
  end if;

  -- who may: expenses.manage, or expenses.till within the limit; otherwise a manager approves
  v_rate := private.current_rate(v_currency);
  if v_rate is null then
    raise exception using errcode = '22023',
      message = format('%s has no exchange rate. Set it in Settings first.', v_currency);
  end if;
  v_base := round(v_amount / v_rate, private.base_decimals());
  select expense_till_limit into v_limit from public.business where singleton;
  if not (private.has_permission('expenses.manage')
          or (private.has_permission('expenses.till') and (v_limit is null or v_base <= v_limit))) then
    if coalesce(p_approvals ->> 'expenses.manage', '') = '' then
      if not private.has_permission('expenses.till') then
        raise exception using errcode = '42501', message = format('Missing permission: %s', 'expenses.till');
      end if;
      raise exception using errcode = '42501',
        message = format('Above %s %s a manager must approve.', trim_scale(v_limit), private.base_currency());
    end if;
    v_approver := private.consume_approval((p_approvals ->> 'expenses.manage')::uuid, 'expenses.manage');
  end if;

  select expected into v_expected from private.session_cash(v_session.id) where currency = v_currency;
  if coalesce(v_expected, 0) < v_amount then
    raise exception using errcode = '22023',
      message = format('There should only be %s %s in the drawer.', trim_scale(coalesce(v_expected, 0)), v_currency);
  end if;

  if v.id is null then
    insert into public.expenses (
      number, location_id, category_id, payee, supplier_id, description, reference, note, spent_on, due_on,
      currency, amount, exchange_rate, base_amount, recorded_by
    ) values (
      private.next_counter('EXP'), v_new.location_id, v_new.category_id, v_new.payee, null, v_new.description,
      v_new.reference, v_new.note, v_new.spent_on, v_new.due_on, v_new.currency, v_new.amount,
      v_new.exchange_rate, v_new.base_amount, private.current_staff_id()
    )
    returning * into v;
  end if;

  v := private.pay_expense_row(v.id,
         jsonb_build_object('method', 'cash', 'currency', v_currency, 'amount', v_amount), v_session.id, v_approver);

  insert into public.register_cash_movements (created_by, staff_id, session_id, currency, amount, reason, note, expense_id)
  values (auth.uid(), private.current_staff_id(), v_session.id, v_currency, -v_amount,
          format('Expense %s', v.number), left(v.payee, 500), v.id);

  return jsonb_build_object(
    'expense', jsonb_build_object('id', v.id, 'number', v.number, 'status', v.status),
    'report', private.session_report(v_session.id));
end;
$$;

revoke all on function public.till_pay_expense(text, jsonb, jsonb) from public, anon;
grant execute on function public.till_pay_expense(text, jsonb, jsonb) to authenticated;

-- Unpaid expenses the till may pay: its store's and the business's, for people who see expenses.
create or replace function public.till_unpaid_expenses(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_register public.registers := private.till_register(p_token);
begin
  if not private.has_permission('expenses.view') then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', e.id, 'number', e.number, 'payee', e.payee, 'description', e.description,
             'category_name', c.name, 'spent_on', e.spent_on, 'due_on', e.due_on,
             'currency', e.currency, 'amount', e.amount, 'location_id', e.location_id)
           order by e.due_on, e.number)
      from public.expenses e
      join public.expense_categories c on c.id = e.category_id
     where e.deleted_at is null and e.status = 'unpaid'
       and (e.location_id = v_register.location_id
            or (e.location_id is null and private.has_location_access(null)))
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.till_unpaid_expenses(text) from public, anon;
grant execute on function public.till_unpaid_expenses(text) to authenticated;

-- The X/Z report: cash moves now name the expense they paid.
create or replace function private.session_report(p_session_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'session', jsonb_build_object(
      'id', s.id, 'number', s.number, 'status', s.status,
      'register_id', s.register_id, 'register_name', r.name,
      'location_id', s.location_id, 'location_name', l.name,
      'opened_at', s.opened_at, 'opened_by_name', so.display_name, 'opening_note', s.opening_note,
      'closed_at', s.closed_at, 'closed_by_name', sc.display_name, 'closing_note', s.closing_note
    ),
    'base_currency', private.base_currency(),
    'sales', (
      select jsonb_build_object(
        'count', count(*),
        'items', coalesce(sum(x.item_count), 0),
        'subtotal', coalesce(sum(x.subtotal), 0),
        'discounts', coalesce(sum(x.discount_total), 0),
        'tax', coalesce(sum(x.tax_total), 0),
        'total', coalesce(sum(x.total), 0),
        'rounding', coalesce(sum(x.rounding), 0)
      )
        from public.sales x
       where x.session_id = s.id and x.status in ('completed', 'refunded', 'partially_refunded')
    ),
    'voids', (
      select jsonb_build_object('count', count(*), 'total', coalesce(sum(x.total), 0))
        from public.sales x
       where x.session_id = s.id and x.status = 'voided'
    ),
    'refunds', (
      select jsonb_build_object('count', count(*), 'total', coalesce(sum(f.total), 0),
                                'rounding', coalesce(sum(f.rounding), 0))
        from public.refunds f
       where f.session_id = s.id
    ),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('method', p.method, 'currency', p.currency,
                                          'amount', p.amount, 'amount_base', p.amount_base, 'count', p.n)
                       order by p.method, p.currency)
        from (select sp.method, sp.currency, sum(sp.amount) as amount, sum(sp.amount_base) as amount_base,
                     count(*) as n
                from public.sale_payments sp
                join public.sales x on x.id = sp.sale_id
               where sp.session_id = s.id and x.status <> 'voided'
               group by sp.method, sp.currency) p
    ), '[]'::jsonb),
    'refund_payments', coalesce((
      select jsonb_agg(jsonb_build_object('method', p.method, 'currency', p.currency,
                                          'amount', p.amount, 'amount_base', p.amount_base, 'count', p.n)
                       order by p.method, p.currency)
        from (select rp.method, rp.currency, sum(rp.amount) as amount, sum(rp.amount_base) as amount_base,
                     count(*) as n
                from public.refund_payments rp
               where rp.session_id = s.id
               group by rp.method, rp.currency) p
    ), '[]'::jsonb),
    'change', coalesce((
      select jsonb_agg(jsonb_build_object('currency', c.currency, 'amount', c.amount, 'amount_base', c.amount_base))
        from (select ch.currency, sum(ch.amount) as amount, sum(ch.amount_base) as amount_base
                from public.sale_change ch
                join public.sales x on x.id = ch.sale_id
               where ch.session_id = s.id and x.status <> 'voided'
               group by ch.currency) c
    ), '[]'::jsonb),
    'cash', coalesce((
      select jsonb_agg(jsonb_build_object(
               'currency', k.currency, 'opening_float', k.opening_float, 'cash_sales', k.cash_sales,
               'change_given', k.change_given, 'cash_refunds', k.cash_refunds,
               'cash_in', k.cash_in, 'cash_out', k.cash_out,
               'expected', coalesce(rc.expected, k.expected), 'counted', rc.counted, 'difference', rc.difference))
        from private.session_cash(s.id) k
        left join public.register_session_currencies rc on rc.session_id = s.id and rc.currency = k.currency
    ), '[]'::jsonb),
    'cash_moves', coalesce((
      select jsonb_agg(jsonb_build_object('at', m.created_at, 'currency', m.currency, 'amount', m.amount,
                                          'reason', m.reason, 'note', m.note, 'staff_name', st.display_name,
                                          'expense_id', m.expense_id, 'expense_number', e.number)
                       order by m.created_at)
        from public.register_cash_movements m
        left join public.staff st on st.id = m.staff_id
        left join public.expenses e on e.id = m.expense_id
       where m.session_id = s.id
    ), '[]'::jsonb),
    -- cash paid out for expenses per currency (less cash put back by voids)
    'expenses', coalesce((
      select jsonb_agg(jsonb_build_object('currency', x.currency, 'amount', x.amount, 'count', x.n)
                       order by x.currency)
        from (select m.currency, -sum(m.amount) as amount,
                     count(distinct m.expense_id) filter (where m.amount < 0) as n
                from public.register_cash_movements m
               where m.session_id = s.id and m.expense_id is not null
               group by m.currency) x
    ), '[]'::jsonb)
  )
    from public.register_sessions s
    join public.registers r on r.id = s.register_id
    join public.locations l on l.id = s.location_id
    left join public.staff so on so.id = s.opened_by
    left join public.staff sc on sc.id = s.closed_by
   where s.id = p_session_id;
$$;

-- -----------------------------------------------------------------------------
-- Recurring expenses: the job
-- -----------------------------------------------------------------------------

-- The date after p_on: every N weeks, or N months on the anchor day (the month's last day when shorter).
create or replace function private.recurring_next(p_on date, p_every integer, p_unit text, p_anchor integer)
returns date
language sql
immutable
set search_path = ''
as $$
  select case
           when p_unit = 'week' then p_on + 7 * p_every
           else m.first_day
                + least(p_anchor, extract(day from (m.first_day + interval '1 month' - interval '1 day'))::integer) - 1
         end
    from (select (date_trunc('month', p_on::timestamp) + make_interval(months => p_every))::date as first_day) m;
$$;

-- Creates the unpaid expenses of every active recurring expense that are due (next_on up to
-- today, at most 60 per recurring expense per run), never twice for the same date. Safe to run
-- any time; returns how many it created.
create or replace function private.run_recurring_expenses()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_today date := private.local_date(now());
  v_rec public.recurring_expenses;
  v_on date;
  v_rate numeric;
  v_count integer := 0;
  v_made integer;
  v_steps integer;
  v_id uuid;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('shiftpos.recurring_expenses', 0)) then
    return 0;
  end if;

  for v_rec in
    select r.* from public.recurring_expenses r
     where r.deleted_at is null and r.is_active and r.next_on <= v_today
       and (r.ends_on is null or r.next_on <= r.ends_on)
     order by r.next_on
     for update skip locked
  loop
    v_on := v_rec.next_on;
    v_made := 0;
    v_steps := 0;
    while v_on <= v_today and (v_rec.ends_on is null or v_on <= v_rec.ends_on) and v_steps < 60 loop
      v_rate := private.rate_on(v_rec.currency, v_on);
      exit when v_rate is null;  -- the currency is inactive or has no rate: try again tomorrow
      v_id := null;
      insert into public.expenses (
        number, location_id, category_id, payee, supplier_id, description, spent_on, due_on,
        currency, amount, exchange_rate, base_amount, recurring_id
      )
      select private.next_counter('EXP'), v_rec.location_id, v_rec.category_id, v_rec.payee, v_rec.supplier_id,
             coalesce(v_rec.description, v_rec.name), v_on, v_on + v_rec.due_days,
             v_rec.currency, v_rec.amount, v_rate, round(v_rec.amount / v_rate, private.base_decimals()), v_rec.id
       where not exists (select 1 from public.expenses e where e.recurring_id = v_rec.id and e.spent_on = v_on)
      returning id into v_id;
      if v_id is not null then
        v_made := v_made + 1;
      end if;
      v_on := private.recurring_next(v_on, v_rec.every, v_rec.unit, v_rec.anchor_day);
      v_steps := v_steps + 1;
    end loop;

    if v_on <> v_rec.next_on then
      update public.recurring_expenses
         set next_on = v_on,
             last_created_on = case when v_made > 0 then v_today else last_created_on end,
             created_count = created_count + v_made
       where id = v_rec.id;
      v_count := v_count + v_made;
    end if;
  end loop;

  return v_count;
end;
$$;

revoke all on function private.run_recurring_expenses() from public, anon, authenticated;

-- The Expenses screen runs the job too (a tenant without pg_cron never falls behind).
create or replace function public.run_recurring_expenses()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (private.has_permission('expenses.view') or private.has_permission('expenses.manage')) then
    return 0;
  end if;
  return private.run_recurring_expenses();
end;
$$;

revoke all on function public.run_recurring_expenses() from public, anon;
grant execute on function public.run_recurring_expenses() to authenticated;

-- -----------------------------------------------------------------------------
-- Lists
-- -----------------------------------------------------------------------------

create view public.expense_list as
select e.id,
       e.number,
       e.status,
       (e.status = 'unpaid' and e.due_on < private.local_date(now())) as overdue,
       e.spent_on,
       e.due_on,
       e.location_id,
       l.name as location_name,
       e.category_id,
       c.name as category_name,
       c.parent_id as category_parent_id,
       e.payee,
       e.supplier_id,
       e.description,
       e.reference,
       e.note,
       e.currency,
       e.amount,
       e.exchange_rate,
       e.base_amount,
       e.paid_on,
       e.paid_at,
       e.paid_method,
       e.paid_currency,
       e.paid_amount,
       e.paid_rate,
       e.paid_reference,
       sp.display_name as paid_by_name,
       e.register_session_id,
       rs.number as session_number,
       rg.name as register_name,
       sa.display_name as paid_approved_by_name,
       e.voided_at,
       sv.display_name as voided_by_name,
       e.void_reason,
       e.receipts,
       jsonb_array_length(e.receipts) as receipt_count,
       e.recurring_id,
       re.name as recurring_name,
       e.recorded_by,
       sr.display_name as recorded_by_name,
       e.created_at,
       e.updated_at,
       concat_ws(' ', e.number, e.payee, e.description, e.reference, e.note) as search
  from public.expenses e
  join public.expense_categories c on c.id = e.category_id
  left join public.locations l on l.id = e.location_id
  left join public.staff sr on sr.id = e.recorded_by
  left join public.staff sp on sp.id = e.paid_by
  left join public.staff sa on sa.id = e.paid_approved_by
  left join public.staff sv on sv.id = e.voided_by
  left join public.register_sessions rs on rs.id = e.register_session_id
  left join public.registers rg on rg.id = rs.register_id
  left join public.recurring_expenses re on re.id = e.recurring_id
 where e.deleted_at is null
   and private.can_see_expense(e.location_id, (select private.caller()));

create view public.recurring_expense_list as
select r.id,
       r.name,
       r.location_id,
       l.name as location_name,
       r.category_id,
       c.name as category_name,
       r.payee,
       r.supplier_id,
       r.description,
       r.currency,
       r.amount,
       r.every,
       r.unit,
       r.next_on,
       r.anchor_day,
       r.ends_on,
       r.due_days,
       r.is_active,
       (r.ends_on is not null and r.next_on > r.ends_on) as finished,
       r.last_created_on,
       r.created_count,
       r.created_at,
       concat_ws(' ', r.name, r.payee, r.description) as search
  from public.recurring_expenses r
  join public.expense_categories c on c.id = r.category_id
  left join public.locations l on l.id = r.location_id
 where r.deleted_at is null
   and private.can_see_expense(r.location_id, (select private.caller()));

revoke all on public.expense_list, public.recurring_expense_list from anon, authenticated;
grant select on public.expense_list, public.recurring_expense_list to authenticated;

-- -----------------------------------------------------------------------------
-- Storage: receipt pictures (private; readable by whoever sees the expense)
-- -----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('expense-receipts', 'expense-receipts', false, 10485760,
        array['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy expense_receipts_read on storage.objects
  for select to authenticated
  using (bucket_id = 'expense-receipts'
         and exists (select 1 from public.expenses e where e.id::text = (storage.foldername(name))[1]));

create policy expense_receipts_upload on storage.objects
  for insert to authenticated
  with check (bucket_id = 'expense-receipts' and private.has_permission('expenses.manage')
              and exists (select 1 from public.expenses e where e.id::text = (storage.foldername(name))[1]));

-- -----------------------------------------------------------------------------
-- pg_cron: run the recurring expenses every hour (each tenant's business day)
-- -----------------------------------------------------------------------------

create extension if not exists pg_cron with schema pg_catalog;

select cron.schedule('shiftpos-recurring-expenses', '7 * * * *', 'select private.run_recurring_expenses()');
