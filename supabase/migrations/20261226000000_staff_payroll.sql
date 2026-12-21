-- =============================================================================
-- Shift POS: phase 8 — staff, time & payroll (see PLAN.md §7, §8, §9)
--
-- Time clock: staff clock in / out and take breaks at a registered till with
-- their PIN (till_time_clock: no session needed; wrong PINs count toward the
-- same lockout as PIN sign-in and go to the sign-in log). Managers (time.manage)
-- add, correct and delete entries through RPCs, always with a reason (stamped on
-- the entry; the audit log keeps every version). Hours belong to the local day
-- the shift started. Overtime: minutes beyond the business's threshold per day or
-- per week (Monday to Sunday). Time inside an approved or paid payroll run is
-- locked.
--
-- Commissions: rules per product, category (the nearest one up the tree), staff
-- member (their default) or the business default, as a % of the line before tax
-- or a fixed amount per item. The commission_entries ledger (base currency,
-- append-only) is fed by triggers, so the till and sales RPCs stay as they are:
--   + a sale line (its seller, sale_items.staff_id)
--   - a refund line (its share by quantity; the last units take what's left)
--   - a void (whatever the sale's lines still carry)
--   -/+ a seller change (edit_sale): the old seller loses what the line still
--     carries, the new one gets the line's commission under their rule for the
--     quantity not refunded.
-- Existing sales: commissions start when this migration runs
-- (private.payroll_settings.commissions_from); earlier sales never earn any.
-- Rule changes apply to later sales; entries keep the rate they were made with.
--
-- Payroll: staff_pay (salary per month or hourly rate, overtime rate, how the net
-- is split across currencies), pay_adjustments (bonuses, deductions, advances:
-- recorded any time, picked up by the next run), payroll_runs (one per period,
-- periods never overlap) draft -> approved -> paid, locked once paid, with one
-- payroll_lines row per staff member: base pay, hours x rate, overtime,
-- commissions, bonuses, deductions, advances, gross, net and the net per pay
-- currency at the run's rates. A draft claims the unpaid commission entries and
-- adjustments up to its end date (so nothing is paid twice) and is recalculated
-- on demand and when approved. Pay math is mirrored in src/payroll (unit-tested
-- with the same numbers as 85_staff_payroll.test.sql).
-- =============================================================================

insert into public.permissions (key, module, description, sort) values
  ('payroll.delete', 'payroll', 'Delete and restore commission rules and pay setups', 860)
on conflict (key) do nothing;

-- -----------------------------------------------------------------------------
-- Settings
-- -----------------------------------------------------------------------------

alter table public.business
  add column overtime_period text not null default 'week' check (overtime_period in ('day', 'week')),
  add column overtime_after_hours numeric(6, 2) not null default 48
    check (overtime_after_hours > 0 and overtime_after_hours <= 168),
  add column overtime_multiplier numeric(4, 2) not null default 1.5
    check (overtime_multiplier >= 1 and overtime_multiplier <= 5);

comment on column public.business.overtime_after_hours is
  'Hours per day or week (overtime_period) after which time counts as overtime.';
comment on column public.business.overtime_multiplier is
  'Overtime rate of hourly staff without their own overtime rate: hourly rate x this.';

create table private.payroll_settings (
  singleton boolean primary key default true check (singleton),
  -- sales completed before this never earn commission
  commissions_from timestamptz not null
);

insert into private.payroll_settings (commissions_from) values (now());

create or replace function private.commissions_from()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select commissions_from from private.payroll_settings where singleton;
$$;

-- -----------------------------------------------------------------------------
-- Local days (the business's time zone)
-- -----------------------------------------------------------------------------

create or replace function private.business_timezone()
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce((select timezone from public.business where singleton), 'Asia/Beirut');
$$;

create or replace function private.local_date(p_at timestamptz)
returns date
language sql
stable
set search_path = ''
as $$
  select (p_at at time zone private.business_timezone())::date;
$$;

-- Midnight at the start of a local day.
create or replace function private.local_start(p_date date)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select p_date::timestamp at time zone private.business_timezone();
$$;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------

create table public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  number text not null,
  period_start date not null,
  period_end date not null,
  status text not null default 'draft' check (status in ('draft', 'approved', 'paid')),
  -- amounts below are in this currency (the base currency)
  currency text not null,
  -- units of each currency per 1 base unit, when last calculated
  rates jsonb not null default '{}'::jsonb,
  -- { period, after_hours, multiplier } when last calculated
  overtime_rule jsonb not null default '{}'::jsonb,
  staff_count integer not null default 0,
  gross_total numeric(20, 4) not null default 0,
  net_total numeric(20, 4) not null default 0,
  -- [{ currency, amount }]: the net per pay currency
  totals jsonb not null default '[]'::jsonb,
  calculated_at timestamptz,
  approved_at timestamptz,
  approved_by uuid,
  paid_at timestamptz,
  paid_by uuid,
  note text check (length(note) <= 500),
  check (period_end >= period_start),
  check (period_end - period_start <= 62)
);

comment on table public.payroll_runs is 'Payroll runs (PAY-000001): draft -> approved -> paid. Written only by the payroll RPCs.';

select private.enable_standard_features('public.payroll_runs', 'payroll');

create unique index payroll_runs_number_unique on public.payroll_runs (number);
create index payroll_runs_period_idx on public.payroll_runs (period_start desc) where deleted_at is null;

create table public.staff_pay (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id),
  pay_type text not null default 'none' check (pay_type in ('none', 'salary', 'hourly')),
  -- per month, base currency
  salary numeric(20, 4) check (salary >= 0),
  -- per hour, base currency
  hourly_rate numeric(20, 4) check (hourly_rate >= 0),
  -- per overtime hour, base currency. Null: hourly staff get hourly_rate x the business
  -- multiplier, salaried staff get no overtime pay
  overtime_rate numeric(20, 4) check (overtime_rate >= 0),
  -- how the net is paid: [{ currency, percent }] adding up to 100; empty = all in the base currency
  pay_split jsonb not null default '[]'::jsonb check (jsonb_typeof(pay_split) = 'array'),
  note text check (length(note) <= 300)
);

comment on table public.staff_pay is 'Pay setup per staff member (one live row each).';

select private.enable_standard_features('public.staff_pay', 'payroll');

create unique index staff_pay_staff_unique on public.staff_pay (staff_id) where deleted_at is null;

create table public.pay_adjustments (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id),
  kind text not null check (kind in ('bonus', 'deduction', 'advance')),
  -- the next run whose period ends on or after this day picks it up
  effective_on date not null,
  currency text not null,
  amount numeric(20, 4) not null check (amount > 0),
  rate numeric(20, 6) not null check (rate > 0),
  amount_base numeric(20, 4) not null check (amount_base >= 0),
  note text check (length(note) <= 200),
  payroll_run_id uuid references public.payroll_runs (id)
);

comment on table public.pay_adjustments is
  'Bonuses, deductions and advances (paid out earlier, taken off the next pay). Written only by RPCs.';

select private.enable_standard_features('public.pay_adjustments', 'payroll');

create index pay_adjustments_staff_idx on public.pay_adjustments (staff_id, effective_on desc) where deleted_at is null;
create index pay_adjustments_run_idx on public.pay_adjustments (payroll_run_id);

create table public.payroll_lines (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.payroll_runs (id),
  staff_id uuid not null references public.staff (id),
  -- snapshots of the pay setup
  pay_type text not null default 'none',
  salary numeric(20, 4),
  hourly_rate numeric(20, 4),
  overtime_rate numeric(20, 4),
  pay_split jsonb not null default '[]'::jsonb,
  month_fraction numeric(10, 6) not null default 0,
  regular_minutes numeric(20, 2) not null default 0,
  overtime_minutes numeric(20, 2) not null default 0,
  -- set by hand on a draft (e.g. someone who started mid-month); null = calculated
  base_pay_manual numeric(20, 4) check (base_pay_manual >= 0),
  base_pay numeric(20, 4) not null default 0,
  hours_pay numeric(20, 4) not null default 0,
  overtime_pay numeric(20, 4) not null default 0,
  commissions numeric(20, 4) not null default 0,
  bonuses numeric(20, 4) not null default 0,
  deductions numeric(20, 4) not null default 0,
  advances numeric(20, 4) not null default 0,
  gross numeric(20, 4) not null default 0,
  net numeric(20, 4) not null default 0,
  -- [{ currency, percent, amount_base, amount, rate }]
  amounts jsonb not null default '[]'::jsonb,
  note text check (length(note) <= 300)
);

select private.enable_standard_features('public.payroll_lines', 'payroll');

create unique index payroll_lines_staff_unique on public.payroll_lines (run_id, staff_id) where deleted_at is null;
create index payroll_lines_staff_idx on public.payroll_lines (staff_id);

create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id),
  location_id uuid not null references public.locations (id),
  register_id uuid references public.registers (id),
  clock_in timestamptz not null,
  clock_out timestamptz,
  -- [{ start, end }] in order; end null = on a break now (open entries only)
  breaks jsonb not null default '[]'::jsonb check (jsonb_typeof(breaks) = 'array'),
  source text not null default 'till' check (source in ('till', 'manager')),
  note text check (length(note) <= 300),
  -- the last manager correction (the audit log keeps every version)
  corrected_at timestamptz,
  corrected_by uuid,
  correction_reason text check (length(correction_reason) <= 200),
  check (clock_out is null or clock_out > clock_in)
);

comment on table public.time_entries is 'Clock-in / clock-out per shift. Written only by till_time_clock and the time RPCs.';

select private.enable_standard_features('public.time_entries', 'time');

create index time_entries_staff_idx on public.time_entries (staff_id, clock_in desc) where deleted_at is null;
create index time_entries_location_idx on public.time_entries (location_id, clock_in desc) where deleted_at is null;
create unique index time_entries_one_open on public.time_entries (staff_id)
  where clock_out is null and deleted_at is null;

create table public.commission_rules (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('product', 'category', 'staff', 'default')),
  product_id uuid references public.products (id),
  category_id uuid references public.categories (id),
  staff_id uuid references public.staff (id),
  rate_type text not null check (rate_type in ('percent', 'fixed')),
  -- percent of the line before tax, or an amount per item (base currency)
  rate numeric(20, 4) not null check (rate >= 0),
  note text check (length(note) <= 200),
  check ((scope = 'product') = (product_id is not null)),
  check ((scope = 'category') = (category_id is not null)),
  check ((scope = 'staff') = (staff_id is not null)),
  check (rate_type <> 'percent' or rate <= 100)
);

comment on table public.commission_rules is
  'Commission per product > category (nearest up the tree) > staff default > business default.';

select private.enable_standard_features('public.commission_rules', 'payroll');

create unique index commission_rules_target_unique on public.commission_rules
  (scope, coalesce(product_id, category_id, staff_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where deleted_at is null;

create table public.commission_entries (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid,
  staff_id uuid not null references public.staff (id),
  kind text not null check (kind in ('sale', 'refund', 'void', 'reassign_out', 'reassign_in')),
  sale_id uuid not null references public.sales (id),
  sale_item_id uuid not null references public.sale_items (id),
  refund_id uuid references public.refunds (id),
  location_id uuid not null references public.locations (id),
  -- signed: negative for reversals
  quantity numeric(20, 4) not null,
  -- the line before tax for that quantity, signed
  base_amount numeric(20, 4) not null,
  -- the rule as it was
  rule_id uuid,
  rule_scope text,
  rate_type text,
  rate numeric(20, 4),
  amount numeric(20, 4) not null,
  currency text not null,
  earned_at timestamptz not null,
  -- the payroll run that pays it (set and cleared only by payroll calculation)
  payroll_run_id uuid references public.payroll_runs (id)
);

comment on table public.commission_entries is
  'Commission ledger (append-only, base currency): + sale lines, - refunds and voids, -/+ seller changes.';

create index commission_entries_staff_idx on public.commission_entries (staff_id, earned_at desc);
create index commission_entries_item_idx on public.commission_entries (sale_item_id);
create index commission_entries_sale_idx on public.commission_entries (sale_id);
create index commission_entries_unpaid_idx on public.commission_entries (earned_at) where payroll_run_id is null;
create index commission_entries_run_idx on public.commission_entries (payroll_run_id);

alter table public.commission_entries enable row level security;

-- -----------------------------------------------------------------------------
-- Guards
-- -----------------------------------------------------------------------------

-- The approved or paid run whose period holds a local day.
create or replace function private.locked_payroll_run(p_date date)
returns public.payroll_runs
language sql
stable
security definer
set search_path = ''
as $$
  select r.* from public.payroll_runs r
   where r.deleted_at is null and r.status in ('approved', 'paid')
     and p_date between r.period_start and r.period_end
   order by r.period_start
   limit 1;
$$;

create or replace function private.raise_if_time_locked(p_at timestamptz)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs;
begin
  if p_at is null then
    return;
  end if;
  v_run := private.locked_payroll_run(private.local_date(p_at));
  if v_run.id is not null then
    raise exception using errcode = '22023',
      message = case when v_run.status = 'paid'
        then format('This time is in payroll %s, which is paid: it can''t change.', v_run.number)
        else format('This time is in payroll %s (approved): reopen the run to change it.', v_run.number) end;
  end if;
end;
$$;

create or replace function private.tg_time_entries_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_privileged() then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    perform private.raise_if_time_locked(old.clock_in);
  end if;
  perform private.raise_if_time_locked(new.clock_in);
  return new;
end;
$$;

create trigger tg_10_time_entries_guard
  before insert or update on public.time_entries
  for each row execute function private.tg_time_entries_guard();

-- Runs: locked once paid. Lines: change only while their run is a draft.
create or replace function private.tg_payroll_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if private.is_privileged() then
    return new;
  end if;
  if tg_table_name = 'payroll_runs' then
    if old.status = 'paid' then
      raise exception using errcode = '22023', message = format('%s is paid: it can''t change.', old.number);
    end if;
  elsif tg_table_name = 'payroll_lines' then
    select status into v_status from public.payroll_runs where id = old.run_id;
    if v_status <> 'draft' then
      raise exception using errcode = '22023', message = 'Only a draft payroll run can change.';
    end if;
  elsif tg_table_name = 'pay_adjustments' and old.payroll_run_id is not null then
    select status into v_status from public.payroll_runs where id = old.payroll_run_id;
    if v_status <> 'draft' then
      raise exception using errcode = '22023',
        message = format('This is in payroll %s (%s): it can''t change.',
                         (select number from public.payroll_runs where id = old.payroll_run_id), v_status);
    end if;
  end if;
  return new;
end;
$$;

create trigger tg_10_payroll_guard before update on public.payroll_runs
  for each row execute function private.tg_payroll_guard();
create trigger tg_10_payroll_guard before update on public.payroll_lines
  for each row execute function private.tg_payroll_guard();
create trigger tg_10_payroll_guard before update on public.pay_adjustments
  for each row execute function private.tg_payroll_guard();

-- Pay setup: what each pay type needs, a split that adds up.
create or replace function private.tg_staff_pay_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_part jsonb;
  v_total numeric := 0;
  v_seen text[] := '{}';
  v_code text;
  v_percent numeric;
begin
  if new.pay_type = 'salary' and new.salary is null then
    raise exception using errcode = '22023', message = 'Enter the monthly salary.';
  end if;
  if new.pay_type = 'hourly' and new.hourly_rate is null then
    raise exception using errcode = '22023', message = 'Enter the hourly rate.';
  end if;
  for v_part in select * from jsonb_array_elements(new.pay_split) loop
    v_code := v_part ->> 'currency';
    v_percent := (v_part ->> 'percent')::numeric;
    if v_code is null or not exists (select 1 from public.currencies
                                      where code = v_code and deleted_at is null and is_active) then
      raise exception using errcode = '22023',
        message = format('%s isn''t an active currency.', coalesce(v_code, 'A pay currency'));
    end if;
    if v_code = any (v_seen) then
      raise exception using errcode = '22023', message = format('%s is listed twice in the pay split.', v_code);
    end if;
    if v_percent is null or v_percent <= 0 or v_percent > 100 then
      raise exception using errcode = '22023', message = 'Each part of the pay split is more than 0% and at most 100%.';
    end if;
    v_seen := v_seen || v_code;
    v_total := v_total + v_percent;
  end loop;
  if jsonb_array_length(new.pay_split) > 0 and v_total <> 100 then
    raise exception using errcode = '22023', message = format('The pay split adds up to %s%%, not 100%%.', v_total);
  end if;
  return new;
end;
$$;

create trigger tg_10_staff_pay_guard before insert or update on public.staff_pay
  for each row execute function private.tg_staff_pay_guard();

-- Commission rules: a readable message for a second rule on the same target.
create or replace function private.tg_commission_rules_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is null and exists (
    select 1 from public.commission_rules r
     where r.deleted_at is null and r.id <> new.id and r.scope = new.scope
       and r.product_id is not distinct from new.product_id
       and r.category_id is not distinct from new.category_id
       and r.staff_id is not distinct from new.staff_id) then
    raise exception using errcode = '23505', message = case new.scope
      when 'product' then 'This product already has a commission rule. Edit that one.'
      when 'category' then 'This category already has a commission rule. Edit that one.'
      when 'staff' then 'This person already has a default commission. Edit that one.'
      else 'There is already a business default commission. Edit that one.' end;
  end if;
  return new;
end;
$$;

create trigger tg_10_commission_rules_guard before insert or update on public.commission_rules
  for each row execute function private.tg_commission_rules_guard();

-- The ledger is append-only; payroll calculation may only (un)claim entries.
create or replace function private.tg_commission_entries_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and current_setting('shiftpos.payroll', true) = 'on'
     and (to_jsonb(new) - 'payroll_run_id') = (to_jsonb(old) - 'payroll_run_id') then
    return new;
  end if;
  raise exception using errcode = '42501', message = 'public.commission_entries is append-only';
end;
$$;

create trigger commission_entries_immutable before update or delete on public.commission_entries
  for each row execute function private.tg_commission_entries_guard();

-- -----------------------------------------------------------------------------
-- Who sees what
-- -----------------------------------------------------------------------------

create or replace function private.can_see_time(p_staff_id uuid, p_location_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select (private.has_permission('time.manage') and private.has_location_access(p_location_id))
      or (p_staff_id is not null and p_staff_id = private.current_staff_id());
$$;

create or replace function private.can_see_commission(p_staff_id uuid, p_location_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.has_permission('payroll.view') or private.has_permission('payroll.run')
      or (private.has_permission('commissions.view_all') and private.has_location_access(p_location_id))
      or (p_staff_id is not null and p_staff_id = private.current_staff_id()
          and (private.has_permission('commissions.view_own') or private.has_permission('commissions.view_all')));
$$;

create or replace function private.can_see_payroll()
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.has_permission('payroll.view') or private.has_permission('payroll.run');
$$;

grant execute on function private.can_see_time(uuid, uuid), private.can_see_commission(uuid, uuid),
  private.can_see_payroll() to authenticated;

create policy time_entries_select on public.time_entries
  for select to authenticated using (private.can_see_time(staff_id, location_id));

create policy commission_entries_select on public.commission_entries
  for select to authenticated using (private.can_see_commission(staff_id, location_id));

create policy commission_rules_select on public.commission_rules
  for select to authenticated
  using (private.can_see_payroll() or private.has_permission('commissions.view_all')
         or private.has_permission('commissions.view_own'));
create policy commission_rules_insert on public.commission_rules
  for insert to authenticated with check (private.has_permission('payroll.run'));
create policy commission_rules_update on public.commission_rules
  for update to authenticated
  using (private.has_permission('payroll.run') or private.has_permission('payroll.delete'))
  with check (private.has_permission('payroll.run') or private.has_permission('payroll.delete'));

create policy staff_pay_select on public.staff_pay
  for select to authenticated
  using (private.can_see_payroll() or (staff_id is not null and staff_id = private.current_staff_id()));
create policy staff_pay_insert on public.staff_pay
  for insert to authenticated with check (private.has_permission('payroll.run'));
create policy staff_pay_update on public.staff_pay
  for update to authenticated
  using (private.has_permission('payroll.run') or private.has_permission('payroll.delete'))
  with check (private.has_permission('payroll.run') or private.has_permission('payroll.delete'));

create policy pay_adjustments_select on public.pay_adjustments
  for select to authenticated
  using (private.can_see_payroll() or (staff_id is not null and staff_id = private.current_staff_id()));

create policy payroll_runs_select on public.payroll_runs
  for select to authenticated using (private.can_see_payroll());

create or replace function private.payroll_run_is_paid(p_run_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.payroll_runs where id = p_run_id and status = 'paid' and deleted_at is null);
$$;

revoke all on function private.payroll_run_is_paid(uuid) from public, anon;
grant execute on function private.payroll_run_is_paid(uuid) to authenticated;

-- staff see their own line (payslip) once the run is paid
create policy payroll_lines_select on public.payroll_lines
  for select to authenticated
  using (private.can_see_payroll()
         or (staff_id = private.current_staff_id() and private.payroll_run_is_paid(run_id)));

revoke all on public.time_entries, public.commission_entries, public.pay_adjustments, public.payroll_runs,
              public.payroll_lines, public.commission_rules, public.staff_pay
  from anon, authenticated;
grant select on public.time_entries, public.commission_entries, public.pay_adjustments, public.payroll_runs,
                public.payroll_lines
  to authenticated;
grant select, insert, update on public.commission_rules, public.staff_pay to authenticated;

-- =============================================================================
-- Time clock
-- =============================================================================

-- Minutes on break; a break still running counts until p_until.
create or replace function private.break_minutes(p_breaks jsonb, p_until timestamptz)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(extract(epoch from (coalesce(nullif(b ->> 'end', '')::timestamptz, p_until)
                                          - (b ->> 'start')::timestamptz)) / 60), 0)
    from jsonb_array_elements(coalesce(p_breaks, '[]'::jsonb)) b;
$$;

-- Whole minutes worked (an open entry counts until now).
create or replace function private.worked_minutes(p_in timestamptz, p_out timestamptz, p_breaks jsonb)
returns integer
language sql
stable
set search_path = ''
as $$
  select greatest(0, round(extract(epoch from (coalesce(p_out, now()) - p_in)) / 60
                           - private.break_minutes(p_breaks, coalesce(p_out, now()))))::integer;
$$;

-- Regular / overtime minutes from minutes per local day ([{date, minutes}]): per day, or per
-- week (Monday to Sunday), minutes beyond p_after_hours are overtime. Mirrored in
-- src/payroll/time.js (splitOvertime).
create or replace function private.split_overtime(p_days jsonb, p_period text, p_after_hours numeric)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  with d as (
    select (x ->> 'date')::date as day, (x ->> 'minutes')::numeric as minutes
      from jsonb_array_elements(coalesce(p_days, '[]'::jsonb)) x
  ), g as (
    select case when p_period = 'day' then day else date_trunc('week', day::timestamp)::date end as bucket,
           sum(minutes) as minutes
      from d group by 1
  )
  select jsonb_build_object(
    'regular', coalesce(sum(least(minutes, p_after_hours * 60)), 0),
    'overtime', coalesce(sum(greatest(minutes - p_after_hours * 60, 0)), 0))
    from g;
$$;

-- Checks an entry's times and breaks, and that it doesn't overlap the person's other entries.
create or replace function private.validate_time_entry(
  p_id uuid, p_staff_id uuid, p_in timestamptz, p_out timestamptz, p_breaks jsonb
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_break jsonb;
  v_start timestamptz;
  v_end timestamptz;
  v_prev_end timestamptz;
  v_i integer := 0;
  v_count integer;
  v_clash public.time_entries;
begin
  if p_in is null then
    raise exception using errcode = '22023', message = 'When did the shift start?';
  end if;
  if p_in > now() + interval '5 minutes' or p_out > now() + interval '5 minutes' then
    raise exception using errcode = '22023', message = 'Times can''t be in the future.';
  end if;
  if p_out is not null and p_out <= p_in then
    raise exception using errcode = '22023', message = 'Clock-out must be after clock-in.';
  end if;
  if coalesce(p_out, now()) - p_in > interval '24 hours' then
    raise exception using errcode = '22023',
      message = 'A shift can''t be longer than 24 hours: set the clock-out time.';
  end if;
  if jsonb_typeof(coalesce(p_breaks, '[]'::jsonb)) <> 'array' then
    raise exception using errcode = '22023', message = 'Breaks must be a list.';
  end if;

  v_count := jsonb_array_length(coalesce(p_breaks, '[]'::jsonb));
  for v_break in select x from jsonb_array_elements(coalesce(p_breaks, '[]'::jsonb)) x loop
    v_i := v_i + 1;
    v_start := nullif(v_break ->> 'start', '')::timestamptz;
    v_end := nullif(v_break ->> 'end', '')::timestamptz;
    if v_start is null then
      raise exception using errcode = '22023', message = 'Each break needs a start time.';
    end if;
    if v_end is null and (p_out is not null or v_i < v_count) then
      raise exception using errcode = '22023',
        message = 'Each break needs an end time (only the last break of an open shift can still be running).';
    end if;
    if v_start < p_in or (p_out is not null and v_end > p_out) or v_end <= v_start then
      raise exception using errcode = '22023', message = 'Breaks must be within the shift and end after they start.';
    end if;
    if v_prev_end is not null and v_start < v_prev_end then
      raise exception using errcode = '22023', message = 'Breaks can''t overlap: list them in order.';
    end if;
    v_prev_end := v_end;
  end loop;

  select e.* into v_clash
    from public.time_entries e
   where e.staff_id = p_staff_id and e.deleted_at is null and e.id is distinct from p_id
     and tstzrange(e.clock_in, coalesce(e.clock_out, 'infinity'::timestamptz))
         && tstzrange(p_in, coalesce(p_out, 'infinity'::timestamptz))
   order by e.clock_in
   limit 1;
  if v_clash.id is not null then
    raise exception using errcode = '22023',
      message = format('This overlaps another shift of theirs (from %s).',
                       to_char(v_clash.clock_in at time zone private.business_timezone(), 'DD Mon HH24:MI'));
  end if;
end;
$$;

-- Where someone stands on the clock: { status: out|in|break, entry }.
create or replace function private.time_status(p_staff_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object(
             'status', case when exists (select 1 from jsonb_array_elements(e.breaks) b
                                           where nullif(b ->> 'end', '') is null) then 'break' else 'in' end,
             'entry', jsonb_build_object(
               'id', e.id, 'clock_in', e.clock_in, 'breaks', e.breaks, 'location_id', e.location_id,
               'location_name', (select name from public.locations where id = e.location_id),
               'worked_minutes', private.worked_minutes(e.clock_in, null, e.breaks)))
      from public.time_entries e
     where e.staff_id = p_staff_id and e.clock_out is null and e.deleted_at is null
     limit 1), jsonb_build_object('status', 'out'))
  || jsonb_build_object('today_minutes', coalesce((
       select sum(private.worked_minutes(e.clock_in, e.clock_out, e.breaks))
         from public.time_entries e
        where e.staff_id = p_staff_id and e.deleted_at is null
          and private.local_date(e.clock_in) = private.local_date(now())), 0));
$$;

-- The time clock at a till (no session needed: the PIN says who it is).
-- p_action: null (just the status), in, out, break_start, break_end.
-- Refusals are returned, not raised, so failed PIN counters and the sign-in log are saved.
create or replace function public.till_time_clock(p_token text, p_staff_id uuid, p_pin text, p_action text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
  v_staff public.staff;
  v_role public.roles;
  v_pin private.staff_pins;
  v_entry public.time_entries;
  v_message text;
  v_now timestamptz := clock_timestamp();
  v_status jsonb;
begin
  v_register := private.register_from_token(p_token);
  if v_register.id is null then
    raise exception using errcode = '42501', message = 'This device is not a registered till.';
  end if;
  if p_action is not null and p_action not in ('in', 'out', 'break_start', 'break_end') then
    raise exception using errcode = '22023', message = 'Clock in, out, or start / end a break.';
  end if;

  select * into v_staff from public.staff where id = p_staff_id and deleted_at is null and status = 'active';
  select * into v_role from public.roles where id = v_staff.role_id;
  select * into v_pin from private.staff_pins where staff_id = p_staff_id for update;

  if v_staff.id is null or v_pin.staff_id is null then
    v_message := 'This person has no PIN yet.';
  elsif not (v_staff.all_locations or v_role.permissions @> '{*}'
             or v_register.location_id = any (v_staff.location_ids)) then
    v_message := 'You don''t work at this location.';
  elsif not (v_role.permissions @> '{time.clock}' or v_role.permissions @> '{*}') then
    v_message := 'Your role doesn''t use the time clock.';
  end if;
  if v_message is not null then
    insert into public.sign_ins (staff_id, user_id, method, outcome, register_id, location_id, detail)
    values (v_staff.id, v_staff.user_id, 'pin', 'not_allowed', v_register.id, v_register.location_id,
            'Time clock: ' || v_message);
    return jsonb_build_object('ok', false, 'message', v_message);
  end if;

  if v_pin.locked_until is not null and v_pin.locked_until > v_now then
    v_message := format('Too many wrong PINs. Try again in %s minute(s).',
                        ceil(extract(epoch from v_pin.locked_until - v_now) / 60)::int);
    insert into public.sign_ins (staff_id, user_id, method, outcome, register_id, location_id, detail)
    values (v_staff.id, v_staff.user_id, 'pin', 'locked_out', v_register.id, v_register.location_id,
            'Time clock: ' || v_message);
    return jsonb_build_object('ok', false, 'message', v_message);
  end if;

  if extensions.crypt(coalesce(p_pin, ''), v_pin.pin_hash) <> v_pin.pin_hash then
    update private.staff_pins
       set failed_attempts = failed_attempts + 1,
           locked_until = case when failed_attempts + 1 >= 5 then v_now + interval '5 minutes' end
     where staff_id = p_staff_id;
    insert into public.sign_ins (staff_id, user_id, method, outcome, register_id, location_id, detail)
    values (v_staff.id, v_staff.user_id, 'pin', 'wrong_pin', v_register.id, v_register.location_id,
            'Time clock' || case when v_pin.failed_attempts + 1 >= 5 then ': locked for 5 minutes' else '' end);
    return jsonb_build_object('ok', false, 'message', 'Wrong PIN.');
  end if;

  update private.staff_pins set failed_attempts = 0, locked_until = null
   where staff_id = p_staff_id and (failed_attempts > 0 or locked_until is not null);

  select * into v_entry from public.time_entries
   where staff_id = p_staff_id and clock_out is null and deleted_at is null
   for update;

  if p_action = 'in' then
    if v_entry.id is not null then
      v_message := format('You''re already clocked in (since %s).',
                          to_char(v_entry.clock_in at time zone private.business_timezone(), 'HH24:MI'));
    else
      perform private.raise_if_time_locked(v_now);
      insert into public.time_entries (staff_id, location_id, register_id, clock_in, source)
      values (p_staff_id, v_register.location_id, v_register.id, v_now, 'till');
    end if;
  elsif p_action is not null and v_entry.id is null then
    v_message := 'You''re not clocked in.';
  elsif p_action = 'out' then
    update public.time_entries
       set clock_out = v_now,
           breaks = coalesce((select jsonb_agg(case when nullif(b ->> 'end', '') is null
                                                    then b || jsonb_build_object('end', v_now) else b end
                                               order by o)
                                from jsonb_array_elements(breaks) with ordinality as x(b, o)), '[]'::jsonb)
     where id = v_entry.id;
  elsif p_action = 'break_start' then
    if exists (select 1 from jsonb_array_elements(v_entry.breaks) b where nullif(b ->> 'end', '') is null) then
      v_message := 'You''re already on a break.';
    else
      update public.time_entries
         set breaks = breaks || jsonb_build_array(jsonb_build_object('start', v_now, 'end', null))
       where id = v_entry.id;
    end if;
  elsif p_action = 'break_end' then
    if not exists (select 1 from jsonb_array_elements(v_entry.breaks) b where nullif(b ->> 'end', '') is null) then
      v_message := 'You''re not on a break.';
    else
      update public.time_entries
         set breaks = (select jsonb_agg(case when nullif(b ->> 'end', '') is null
                                             then b || jsonb_build_object('end', v_now) else b end
                                        order by o)
                         from jsonb_array_elements(breaks) with ordinality as x(b, o))
       where id = v_entry.id;
    end if;
  end if;

  v_status := private.time_status(p_staff_id);
  return jsonb_build_object(
    'ok', v_message is null,
    'message', v_message,
    'action', case when v_message is null then p_action end,
    'at', v_now,
    'staff', jsonb_build_object('id', v_staff.id, 'name', v_staff.display_name)
  ) || v_status;
end;
$$;

-- Managers: add or correct a shift. p_entry: { id?, staff_id, location_id, clock_in, clock_out,
-- breaks: [{start, end}], note }. Always with a reason. Returns the entry id.
create or replace function public.save_time_entry(p_entry jsonb, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p_entry ->> 'id', '')::uuid;
  v_old public.time_entries;
  v_staff uuid;
  v_location uuid;
  v_in timestamptz := nullif(p_entry ->> 'clock_in', '')::timestamptz;
  v_out timestamptz := nullif(p_entry ->> 'clock_out', '')::timestamptz;
  v_breaks jsonb := coalesce(p_entry -> 'breaks', '[]'::jsonb);
  v_note text := nullif(trim(p_entry ->> 'note'), '');
  v_reason text := nullif(trim(p_reason), '');
begin
  perform private.require_permission('time.manage');
  if v_reason is null then
    raise exception using errcode = '22023', message = 'Say why the time is added or changed.';
  end if;
  if length(v_reason) > 200 then
    raise exception using errcode = '22023', message = 'The reason is at most 200 characters.';
  end if;
  if jsonb_typeof(v_breaks) = 'null' then
    v_breaks := '[]'::jsonb;
  end if;

  if v_id is not null then
    select * into v_old from public.time_entries where id = v_id and deleted_at is null for update;
    if v_old.id is null or not private.has_location_access(v_old.location_id) then
      raise exception using errcode = 'P0002', message = 'That time entry doesn''t exist.';
    end if;
    v_staff := v_old.staff_id;
    v_location := coalesce(nullif(p_entry ->> 'location_id', '')::uuid, v_old.location_id);
  else
    v_staff := nullif(p_entry ->> 'staff_id', '')::uuid;
    v_location := nullif(p_entry ->> 'location_id', '')::uuid;
    if v_staff is null or not exists (select 1 from public.staff where id = v_staff and deleted_at is null) then
      raise exception using errcode = '22023', message = 'Pick who worked.';
    end if;
  end if;

  if v_location is null or not exists (select 1 from public.locations where id = v_location and deleted_at is null) then
    raise exception using errcode = '22023', message = 'Pick where they worked.';
  end if;
  if not private.has_location_access(v_location) then
    raise exception using errcode = '42501', message = 'You don''t work at that location.';
  end if;

  perform private.validate_time_entry(v_id, v_staff, v_in, v_out, v_breaks);

  if v_id is null then
    insert into public.time_entries (staff_id, location_id, clock_in, clock_out, breaks, source, note,
                                     corrected_at, corrected_by, correction_reason)
    values (v_staff, v_location, v_in, v_out, v_breaks, 'manager', v_note,
            now(), private.current_staff_id(), v_reason)
    returning id into v_id;
  else
    update public.time_entries
       set location_id = v_location, clock_in = v_in, clock_out = v_out, breaks = v_breaks, note = v_note,
           corrected_at = now(), corrected_by = private.current_staff_id(), correction_reason = v_reason
     where id = v_id;
  end if;

  return v_id;
end;
$$;

create or replace function public.delete_time_entry(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.time_entries;
  v_reason text := nullif(trim(p_reason), '');
begin
  perform private.require_permission('time.manage');
  select * into v_entry from public.time_entries where id = p_id and deleted_at is null for update;
  if v_entry.id is null or not private.has_location_access(v_entry.location_id) then
    raise exception using errcode = 'P0002', message = 'That time entry doesn''t exist.';
  end if;
  if v_reason is null then
    raise exception using errcode = '22023', message = 'Say why the time is deleted.';
  end if;
  if length(v_reason) > 200 then
    raise exception using errcode = '22023', message = 'The reason is at most 200 characters.';
  end if;
  perform private.raise_if_time_locked(v_entry.clock_in);

  update public.time_entries
     set corrected_at = now(), corrected_by = private.current_staff_id(), correction_reason = v_reason
   where id = p_id;
  -- soft delete (time entries have no delete permission of their own: time.manage decides)
  perform private.begin_system_action();
  update public.time_entries set deleted_at = now() where id = p_id;
  perform private.end_system_action();
end;
$$;

-- Shifts for the timesheet list (what the caller may see).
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
   and private.can_see_time(e.staff_id, e.location_id);

revoke all on public.time_entry_list from anon, authenticated;
grant select on public.time_entry_list to authenticated;

-- Hours per person and day for a period, with regular / overtime split (closed shifts only;
-- open ones are counted apart). Everyone at your locations with time.manage, else yourself.
create or replace function public.timesheet(
  p_from date, p_to date, p_location_id uuid default null, p_staff_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rule jsonb;
  v_staff jsonb;
begin
  if not (private.has_permission('time.manage') or private.has_permission('time.clock')) then
    raise exception using errcode = '42501', message = 'Missing permission: time.manage';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception using errcode = '22023', message = 'Pick a period.';
  end if;
  if p_to - p_from > 92 then
    raise exception using errcode = '22023', message = 'Pick at most 3 months.';
  end if;

  select jsonb_build_object('period', overtime_period, 'after_hours', overtime_after_hours,
                            'multiplier', overtime_multiplier)
    into v_rule from public.business where singleton;

  with e as (
    select t.staff_id, private.local_date(t.clock_in) as day, t.clock_out is not null as closed,
           private.worked_minutes(t.clock_in, t.clock_out, t.breaks) as minutes
      from public.time_entries t
     where t.deleted_at is null
       and t.clock_in >= private.local_start(p_from) and t.clock_in < private.local_start(p_to + 1)
       and (p_location_id is null or t.location_id = p_location_id)
       and (p_staff_id is null or t.staff_id = p_staff_id)
       and private.can_see_time(t.staff_id, t.location_id)
  ), d as (
    select staff_id, day, sum(minutes) filter (where closed) as minutes, count(*) filter (where not closed) as open
      from e group by staff_id, day
  ), s as (
    select staff_id,
           jsonb_agg(jsonb_build_object('date', day, 'minutes', coalesce(minutes, 0), 'open', open) order by day) as days,
           coalesce(sum(minutes), 0) as total,
           sum(open) as open,
           count(*) filter (where minutes > 0) as days_worked
      from d group by staff_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'staff_id', s.staff_id, 'name', st.display_name, 'color', st.color,
           'days', s.days, 'days_worked', s.days_worked, 'total_minutes', s.total, 'open_entries', s.open)
           || private.split_overtime(s.days, v_rule ->> 'period', (v_rule ->> 'after_hours')::numeric)
           order by st.display_name), '[]'::jsonb)
    into v_staff
    from s join public.staff st on st.id = s.staff_id;

  return jsonb_build_object('from', p_from, 'to', p_to, 'rule', v_rule, 'staff', v_staff);
end;
$$;

-- =============================================================================
-- Commissions
-- =============================================================================

-- The rule for a product sold by someone: product > category (nearest up) > staff > default.
create or replace function private.commission_rule(p_product_id uuid, p_staff_id uuid)
returns public.commission_rules
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rule public.commission_rules;
begin
  select * into v_rule from public.commission_rules
   where scope = 'product' and product_id = p_product_id and deleted_at is null;
  if v_rule.id is not null then
    return v_rule;
  end if;

  with recursive up as (
    select p.category_id as id, 0 as depth from public.products p where p.id = p_product_id
    union all
    select c.parent_id, up.depth + 1 from public.categories c join up on c.id = up.id
     where c.parent_id is not null and up.depth < 20
  )
  select r.* into v_rule
    from up join public.commission_rules r
      on r.scope = 'category' and r.category_id = up.id and r.deleted_at is null
   order by up.depth
   limit 1;
  if v_rule.id is not null then
    return v_rule;
  end if;

  select * into v_rule from public.commission_rules
   where scope = 'staff' and staff_id = p_staff_id and deleted_at is null;
  if v_rule.id is not null then
    return v_rule;
  end if;

  select * into v_rule from public.commission_rules where scope = 'default' and deleted_at is null;
  return v_rule;
end;
$$;

-- Commission on a line: % of the line before tax, or a fixed amount per item.
-- Mirrored in src/payroll/commission.js (lineCommission).
create or replace function private.commission_amount(
  p_rate_type text, p_rate numeric, p_quantity numeric, p_base numeric, p_decimals integer
)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case p_rate_type
           when 'percent' then round(p_base * p_rate / 100, p_decimals)
           when 'fixed' then round(p_rate * p_quantity, p_decimals)
           else 0
         end;
$$;

-- The share of p_carried for p_quantity of p_remaining units: the last units take the rest.
-- Mirrored in src/payroll/commission.js (commissionShare).
create or replace function private.commission_share(
  p_carried numeric, p_quantity numeric, p_remaining numeric, p_decimals integer
)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case
           when p_remaining <= 0 then 0
           when p_quantity >= p_remaining then p_carried
           else round(p_carried * p_quantity / p_remaining, p_decimals)
         end;
$$;

-- What a line still carries for a person (sum of their entries on it).
create or replace function private.line_commission(p_sale_item_id uuid, p_staff_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(amount), 0) from public.commission_entries
   where sale_item_id = p_sale_item_id and staff_id = p_staff_id;
$$;

-- + a sale line
create or replace function private.tg_commission_sale_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_rule public.commission_rules;
  v_amount numeric;
begin
  select * into v_sale from public.sales where id = new.sale_id;
  if new.staff_id is null or v_sale.completed_at is null or v_sale.completed_at < private.commissions_from() then
    return null;
  end if;
  v_rule := private.commission_rule(new.product_id, new.staff_id);
  if v_rule.id is null then
    return null;
  end if;
  v_amount := private.commission_amount(v_rule.rate_type, v_rule.rate, new.quantity,
                                        new.total - new.tax_amount, private.base_decimals());
  if v_amount = 0 then
    return null;
  end if;
  insert into public.commission_entries (
    created_by, staff_id, kind, sale_id, sale_item_id, location_id, quantity, base_amount,
    rule_id, rule_scope, rate_type, rate, amount, currency, earned_at
  ) values (
    auth.uid(), new.staff_id, 'sale', new.sale_id, new.id, v_sale.location_id, new.quantity,
    new.total - new.tax_amount, v_rule.id, v_rule.scope, v_rule.rate_type, v_rule.rate, v_amount,
    v_sale.currency, v_sale.completed_at
  );
  return null;
end;
$$;

create trigger tg_commission_sale_item
  after insert on public.sale_items
  for each row execute function private.tg_commission_sale_item();

-- - refund lines (per refund and line: a refund may hold several rows, inserted in one statement)
create or replace function private.tg_commission_refund_items()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_line public.sale_items;
  v_refund public.refunds;
  v_before numeric;
  v_carried numeric;
  v_amount numeric;
begin
  for v_row in
    select n.refund_id, n.sale_item_id, sum(n.quantity) as quantity, sum(n.amount - n.tax_amount) as base
      from new_rows n
     group by n.refund_id, n.sale_item_id
  loop
    select * into v_line from public.sale_items where id = v_row.sale_item_id;
    continue when v_line.staff_id is null;
    v_carried := private.line_commission(v_line.id, v_line.staff_id);
    continue when v_carried = 0;
    select coalesce(sum(ri.quantity), 0) into v_before from public.refund_items ri
     where ri.sale_item_id = v_line.id and ri.refund_id <> v_row.refund_id;
    v_amount := private.commission_share(v_carried, v_row.quantity, v_line.quantity - v_before,
                                         private.base_decimals());
    continue when v_amount = 0;
    select * into v_refund from public.refunds where id = v_row.refund_id;
    insert into public.commission_entries (
      created_by, staff_id, kind, sale_id, sale_item_id, refund_id, location_id, quantity, base_amount,
      amount, currency, earned_at
    ) values (
      auth.uid(), v_line.staff_id, 'refund', v_line.sale_id, v_line.id, v_refund.id,
      (select location_id from public.sales where id = v_line.sale_id), -v_row.quantity, -v_row.base,
      -v_amount, v_refund.currency, v_refund.created_at
    );
  end loop;
  return null;
end;
$$;

create trigger tg_commission_refund_items
  after insert on public.refund_items
  referencing new table as new_rows
  for each statement execute function private.tg_commission_refund_items();

-- - a void: everything the sale's lines still carry
create or replace function private.tg_commission_void()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.commission_entries (
    created_by, staff_id, kind, sale_id, sale_item_id, location_id, quantity, base_amount, amount, currency, earned_at
  )
  select auth.uid(), c.staff_id, 'void', new.id, c.sale_item_id, new.location_id, -sum(c.quantity),
         -sum(c.base_amount), -sum(c.amount), new.currency, coalesce(new.voided_at, now())
    from public.commission_entries c
   where c.sale_id = new.id
   group by c.staff_id, c.sale_item_id
  having sum(c.amount) <> 0;
  return null;
end;
$$;

create trigger tg_commission_void
  after update of status on public.sales
  for each row
  when (new.status = 'voided' and old.status is distinct from 'voided')
  execute function private.tg_commission_void();

-- -/+ a seller change on a line (edit_sale)
create or replace function private.tg_commission_reassign()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_dec integer := private.base_decimals();
  v_carried numeric;
  v_refunded numeric;
  v_base_refunded numeric;
  v_remaining numeric;
  v_rule public.commission_rules;
  v_full numeric;
  v_amount numeric;
begin
  select * into v_sale from public.sales where id = new.sale_id;
  if v_sale.completed_at is null or v_sale.completed_at < private.commissions_from()
     or v_sale.status = 'voided' then
    return null;
  end if;

  select coalesce(sum(quantity), 0), coalesce(sum(amount - tax_amount), 0)
    into v_refunded, v_base_refunded
    from public.refund_items where sale_item_id = new.id;
  v_remaining := new.quantity - v_refunded;

  if old.staff_id is not null then
    v_carried := private.line_commission(new.id, old.staff_id);
    if v_carried <> 0 then
      insert into public.commission_entries (
        created_by, staff_id, kind, sale_id, sale_item_id, location_id, quantity, base_amount, amount,
        currency, earned_at
      ) values (
        auth.uid(), old.staff_id, 'reassign_out', new.sale_id, new.id, v_sale.location_id, -v_remaining,
        -(new.total - new.tax_amount - v_base_refunded), -v_carried, v_sale.currency, now()
      );
    end if;
  end if;

  if new.staff_id is null or v_remaining <= 0 then
    return null;
  end if;
  v_rule := private.commission_rule(new.product_id, new.staff_id);
  if v_rule.id is null then
    return null;
  end if;
  v_full := private.commission_amount(v_rule.rate_type, v_rule.rate, new.quantity, new.total - new.tax_amount, v_dec);
  v_amount := private.commission_share(v_full, v_remaining, new.quantity, v_dec);
  if v_amount <> 0 then
    insert into public.commission_entries (
      created_by, staff_id, kind, sale_id, sale_item_id, location_id, quantity, base_amount,
      rule_id, rule_scope, rate_type, rate, amount, currency, earned_at
    ) values (
      auth.uid(), new.staff_id, 'reassign_in', new.sale_id, new.id, v_sale.location_id, v_remaining,
      new.total - new.tax_amount - v_base_refunded, v_rule.id, v_rule.scope, v_rule.rate_type, v_rule.rate,
      v_amount, v_sale.currency, now()
    );
  end if;
  return null;
end;
$$;

create trigger tg_commission_reassign
  after update of staff_id on public.sale_items
  for each row
  when (new.staff_id is distinct from old.staff_id)
  execute function private.tg_commission_reassign();

-- The ledger with names, for statements (what the caller may see).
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
 where private.can_see_commission(e.staff_id, e.location_id);

revoke all on public.commission_entry_list from anon, authenticated;
grant select on public.commission_entry_list to authenticated;

-- Totals per person for a period: earned (+), reversed (-), net, not yet paid by payroll.
create or replace function public.commission_summary(
  p_from timestamptz default null, p_to timestamptz default null, p_location_id uuid default null
)
returns table (
  staff_id uuid, staff_name text, lines bigint, sales numeric, earned numeric, reversed numeric,
  net numeric, unpaid numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.can_see_payroll() or private.has_permission('commissions.view_all')
          or private.has_permission('commissions.view_own')) then
    raise exception using errcode = '42501', message = 'Missing permission: commissions.view_own';
  end if;
  return query
  select e.staff_id, st.display_name,
         count(*) filter (where e.kind in ('sale', 'reassign_in')),
         coalesce(sum(e.base_amount), 0),
         coalesce(sum(e.amount) filter (where e.amount > 0), 0),
         coalesce(sum(e.amount) filter (where e.amount < 0), 0),
         coalesce(sum(e.amount), 0),
         coalesce(sum(e.amount) filter (where pr.id is null or pr.status <> 'paid'), 0)
    from public.commission_entries e
    join public.staff st on st.id = e.staff_id
    left join public.payroll_runs pr on pr.id = e.payroll_run_id and pr.deleted_at is null
   where (p_from is null or e.earned_at >= p_from)
     and (p_to is null or e.earned_at < p_to)
     and (p_location_id is null or e.location_id = p_location_id)
     and private.can_see_commission(e.staff_id, e.location_id)
   group by e.staff_id, st.display_name
   order by st.display_name;
end;
$$;

-- Rules with what they apply to, for the rules screen.
create or replace view public.commission_rule_list as
select r.id,
       r.scope,
       r.product_id,
       p.name as product_name,
       p.type as product_type,
       r.category_id,
       coalesce(ct.path, c.name) as category_name,
       r.staff_id,
       st.display_name as staff_name,
       r.rate_type,
       r.rate,
       r.note,
       r.updated_at,
       case r.scope when 'product' then 1 when 'category' then 2 when 'staff' then 3 else 4 end as scope_order,
       concat_ws(' ', p.name, coalesce(ct.path, c.name), st.display_name, r.note) as search
  from public.commission_rules r
  left join public.products p on p.id = r.product_id
  left join public.categories c on c.id = r.category_id
  left join public.category_tree ct on ct.id = r.category_id
  left join public.staff st on st.id = r.staff_id
 where r.deleted_at is null
   and (private.can_see_payroll() or private.has_permission('commissions.view_all')
        or private.has_permission('commissions.view_own'));

revoke all on public.commission_rule_list from anon, authenticated;
grant select on public.commission_rule_list to authenticated;

-- =============================================================================
-- Payroll
-- =============================================================================

-- How many months a period covers: per calendar month, its days in the period / its days.
-- 1-31 Dec = 1; 1-15 Dec = 15/31. Mirrored in src/payroll/pay.js (monthFraction).
create or replace function private.month_fraction(p_start date, p_end date)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select round(coalesce(sum(
           ((least(p_end, (m + interval '1 month')::date - 1) - greatest(p_start, m::date) + 1)::numeric)
           / extract(day from (m + interval '1 month' - interval '1 day'))::numeric), 0), 6)
    from generate_series(date_trunc('month', p_start::timestamp), date_trunc('month', p_end::timestamp),
                         interval '1 month') m;
$$;

-- One payroll line from its inputs (base currency). Mirrored in src/payroll/pay.js (payLine).
-- p: { pay_type, salary, hourly_rate, overtime_rate, multiplier, month_fraction, regular_minutes,
--      overtime_minutes, base_pay_manual, commissions, bonuses, deductions, advances, decimals }
create or replace function private.pay_line(p jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_dec integer := coalesce((p ->> 'decimals')::integer, 2);
  v_type text := coalesce(p ->> 'pay_type', 'none');
  v_hourly numeric := coalesce((p ->> 'hourly_rate')::numeric, 0);
  v_ot_rate numeric;
  v_base numeric;
  v_hours numeric := 0;
  v_ot numeric;
  v_comm numeric := round(coalesce((p ->> 'commissions')::numeric, 0), v_dec);
  v_bonus numeric := round(coalesce((p ->> 'bonuses')::numeric, 0), v_dec);
  v_ded numeric := round(coalesce((p ->> 'deductions')::numeric, 0), v_dec);
  v_adv numeric := round(coalesce((p ->> 'advances')::numeric, 0), v_dec);
  v_gross numeric;
begin
  v_base := coalesce(
    round((p ->> 'base_pay_manual')::numeric, v_dec),
    case when v_type = 'salary'
         then round(coalesce((p ->> 'salary')::numeric, 0) * coalesce((p ->> 'month_fraction')::numeric, 0), v_dec)
         else 0 end);
  if v_type = 'hourly' then
    v_hours := round(coalesce((p ->> 'regular_minutes')::numeric, 0) * v_hourly / 60, v_dec);
    v_ot_rate := coalesce((p ->> 'overtime_rate')::numeric,
                          round(v_hourly * coalesce((p ->> 'multiplier')::numeric, 1), 4));
  elsif v_type = 'salary' then
    v_ot_rate := coalesce((p ->> 'overtime_rate')::numeric, 0);
  else
    v_ot_rate := 0;
  end if;
  v_ot := round(coalesce((p ->> 'overtime_minutes')::numeric, 0) * v_ot_rate / 60, v_dec);
  v_gross := v_base + v_hours + v_ot + v_comm + v_bonus;
  return jsonb_build_object(
    'base_pay', v_base, 'hours_pay', v_hours, 'overtime_rate', v_ot_rate, 'overtime_pay', v_ot,
    'commissions', v_comm, 'bonuses', v_bonus, 'deductions', v_ded, 'advances', v_adv,
    'gross', v_gross, 'net', v_gross - v_ded - v_adv);
end;
$$;

-- The net per pay currency: each part's share in base (the last part takes the rest), then
-- converted at p_rates and rounded to the currency's decimals. Mirrored in src/payroll/pay.js
-- (splitPay). Returns [{ currency, percent, amount_base, amount, rate }].
create or replace function private.split_pay(p_net numeric, p_split jsonb, p_rates jsonb, p_decimals integer)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_parts jsonb := coalesce(nullif(p_split, '[]'::jsonb),
                            jsonb_build_array(jsonb_build_object('currency', private.base_currency(), 'percent', 100)));
  v_count integer := jsonb_array_length(v_parts);
  v_part jsonb;
  v_i integer := 0;
  v_left numeric := p_net;
  v_share numeric;
  v_rate numeric;
  v_cur_dec integer;
  v_result jsonb := '[]'::jsonb;
begin
  for v_part in select x from jsonb_array_elements(v_parts) x loop
    v_i := v_i + 1;
    v_share := case when v_i = v_count then v_left
                    else round(p_net * (v_part ->> 'percent')::numeric / 100, p_decimals) end;
    v_left := v_left - v_share;
    v_rate := nullif(p_rates ->> (v_part ->> 'currency'), '')::numeric;
    if v_rate is null then
      raise exception using errcode = '22023',
        message = format('%s has no exchange rate. Set it in Settings first.', v_part ->> 'currency');
    end if;
    select decimals into v_cur_dec from public.currencies where code = v_part ->> 'currency' and deleted_at is null;
    v_result := v_result || jsonb_build_object(
      'currency', v_part ->> 'currency', 'percent', (v_part ->> 'percent')::numeric,
      'amount_base', v_share, 'rate', v_rate, 'amount', round(v_share * v_rate, coalesce(v_cur_dec, 2)));
  end loop;
  return v_result;
end;
$$;

-- (Re)calculates a draft run: claims unpaid commissions and adjustments up to its end, then one
-- line per person with pay set up (active), or with commissions, adjustments or hours in it.
create or replace function private.calculate_payroll_run(p_run_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs;
  v_dec integer := private.base_decimals();
  v_rates jsonb := private.rates_snapshot();
  v_rule jsonb;
  v_fraction numeric;
  v_end timestamptz;
  v_person record;
  v_pay public.staff_pay;
  v_days jsonb;
  v_split jsonb;
  v_line public.payroll_lines;
  v_calc jsonb;
  v_amounts jsonb;
  v_comm numeric;
  v_bonus numeric;
  v_ded numeric;
  v_adv numeric;
  v_kept uuid[] := '{}';
begin
  select * into v_run from public.payroll_runs where id = p_run_id and deleted_at is null for update;
  if v_run.id is null then
    raise exception using errcode = 'P0002', message = 'That payroll run doesn''t exist.';
  end if;
  if v_run.status <> 'draft' then
    raise exception using errcode = '22023', message = 'Only a draft payroll run can be recalculated.';
  end if;

  select jsonb_build_object('period', overtime_period, 'after_hours', overtime_after_hours,
                            'multiplier', overtime_multiplier)
    into v_rule from public.business where singleton;
  v_fraction := private.month_fraction(v_run.period_start, v_run.period_end);
  v_end := private.local_start(v_run.period_end + 1);

  -- claims: nothing paid twice, nothing left behind
  perform set_config('shiftpos.payroll', 'on', true);
  update public.commission_entries set payroll_run_id = null
   where payroll_run_id = p_run_id and earned_at >= v_end;
  update public.commission_entries set payroll_run_id = p_run_id
   where payroll_run_id is null and earned_at < v_end;
  perform set_config('shiftpos.payroll', 'off', true);

  update public.pay_adjustments set payroll_run_id = null
   where payroll_run_id = p_run_id and deleted_at is null and effective_on > v_run.period_end;
  update public.pay_adjustments set payroll_run_id = p_run_id
   where payroll_run_id is null and deleted_at is null and effective_on <= v_run.period_end;

  for v_person in
    select s.id, s.display_name
      from public.staff s
     where s.deleted_at is null
       and ((s.status = 'active' and exists (select 1 from public.staff_pay sp
                                              where sp.staff_id = s.id and sp.deleted_at is null
                                                and sp.pay_type <> 'none'))
            or exists (select 1 from public.commission_entries c where c.payroll_run_id = p_run_id and c.staff_id = s.id)
            or exists (select 1 from public.pay_adjustments a
                        where a.payroll_run_id = p_run_id and a.staff_id = s.id and a.deleted_at is null)
            or exists (select 1 from public.time_entries t
                        where t.staff_id = s.id and t.deleted_at is null and t.clock_out is not null
                          and t.clock_in >= private.local_start(v_run.period_start) and t.clock_in < v_end))
     order by s.display_name
  loop
    v_pay := null;
    select * into v_pay from public.staff_pay where staff_id = v_person.id and deleted_at is null;

    select coalesce(jsonb_agg(jsonb_build_object('date', day, 'minutes', minutes) order by day), '[]'::jsonb)
      into v_days
      from (select private.local_date(t.clock_in) as day,
                   sum(private.worked_minutes(t.clock_in, t.clock_out, t.breaks)) as minutes
              from public.time_entries t
             where t.staff_id = v_person.id and t.deleted_at is null and t.clock_out is not null
               and t.clock_in >= private.local_start(v_run.period_start) and t.clock_in < v_end
             group by 1) d;
    v_split := private.split_overtime(v_days, v_rule ->> 'period', (v_rule ->> 'after_hours')::numeric);

    select coalesce(sum(amount), 0) into v_comm
      from public.commission_entries where payroll_run_id = p_run_id and staff_id = v_person.id;
    select coalesce(sum(amount_base) filter (where kind = 'bonus'), 0),
           coalesce(sum(amount_base) filter (where kind = 'deduction'), 0),
           coalesce(sum(amount_base) filter (where kind = 'advance'), 0)
      into v_bonus, v_ded, v_adv
      from public.pay_adjustments
     where payroll_run_id = p_run_id and staff_id = v_person.id and deleted_at is null;

    v_line := null;
    select * into v_line from public.payroll_lines
     where run_id = p_run_id and staff_id = v_person.id and deleted_at is null;

    v_calc := private.pay_line(jsonb_build_object(
      'pay_type', coalesce(v_pay.pay_type, 'none'), 'salary', v_pay.salary, 'hourly_rate', v_pay.hourly_rate,
      'overtime_rate', v_pay.overtime_rate, 'multiplier', v_rule -> 'multiplier', 'month_fraction', v_fraction,
      'regular_minutes', v_split -> 'regular', 'overtime_minutes', v_split -> 'overtime',
      'base_pay_manual', v_line.base_pay_manual, 'commissions', v_comm, 'bonuses', v_bonus,
      'deductions', v_ded, 'advances', v_adv, 'decimals', v_dec));
    v_amounts := private.split_pay((v_calc ->> 'net')::numeric, coalesce(v_pay.pay_split, '[]'::jsonb), v_rates, v_dec);

    if v_line.id is null then
      insert into public.payroll_lines (run_id, staff_id) values (p_run_id, v_person.id)
      returning * into v_line;
    end if;
    update public.payroll_lines
       set pay_type = coalesce(v_pay.pay_type, 'none'), salary = v_pay.salary, hourly_rate = v_pay.hourly_rate,
           overtime_rate = (v_calc ->> 'overtime_rate')::numeric, pay_split = coalesce(v_pay.pay_split, '[]'::jsonb),
           month_fraction = v_fraction,
           regular_minutes = (v_split ->> 'regular')::numeric, overtime_minutes = (v_split ->> 'overtime')::numeric,
           base_pay = (v_calc ->> 'base_pay')::numeric, hours_pay = (v_calc ->> 'hours_pay')::numeric,
           overtime_pay = (v_calc ->> 'overtime_pay')::numeric, commissions = (v_calc ->> 'commissions')::numeric,
           bonuses = (v_calc ->> 'bonuses')::numeric, deductions = (v_calc ->> 'deductions')::numeric,
           advances = (v_calc ->> 'advances')::numeric, gross = (v_calc ->> 'gross')::numeric,
           net = (v_calc ->> 'net')::numeric, amounts = v_amounts
     where id = v_line.id;
    v_kept := v_kept || v_line.id;
  end loop;

  -- people no longer in the run
  if exists (select 1 from public.payroll_lines
              where run_id = p_run_id and deleted_at is null and not (id = any (v_kept))) then
    perform private.begin_system_action();
    update public.payroll_lines set deleted_at = now()
     where run_id = p_run_id and deleted_at is null and not (id = any (v_kept));
    perform private.end_system_action();
  end if;

  update public.payroll_runs r
     set rates = v_rates, overtime_rule = v_rule, currency = private.base_currency(), calculated_at = now(),
         staff_count = (select count(*) from public.payroll_lines l where l.run_id = r.id and l.deleted_at is null),
         gross_total = (select coalesce(sum(gross), 0) from public.payroll_lines l
                         where l.run_id = r.id and l.deleted_at is null),
         net_total = (select coalesce(sum(net), 0) from public.payroll_lines l
                       where l.run_id = r.id and l.deleted_at is null),
         totals = (select coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'amount', amount)
                                            order by currency), '[]'::jsonb)
                     from (select a ->> 'currency' as currency, sum((a ->> 'amount')::numeric) as amount
                             from public.payroll_lines l, jsonb_array_elements(l.amounts) a
                            where l.run_id = r.id and l.deleted_at is null
                            group by 1) t)
   where r.id = p_run_id;
end;
$$;

create or replace function private.payroll_run_for_change(p_run_id uuid)
returns public.payroll_runs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs;
begin
  perform private.require_permission('payroll.run');
  perform pg_advisory_xact_lock(hashtextextended('shiftpos.payroll', 0));
  select * into v_run from public.payroll_runs where id = p_run_id and deleted_at is null for update;
  if v_run.id is null then
    raise exception using errcode = 'P0002', message = 'That payroll run doesn''t exist.';
  end if;
  return v_run;
end;
$$;

create or replace function private.recalculate_draft_runs()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  for v_id in select id from public.payroll_runs where status = 'draft' and deleted_at is null order by period_start loop
    perform private.calculate_payroll_run(v_id);
  end loop;
end;
$$;

-- A new draft run for a period (periods never overlap). Returns its id.
create or replace function public.create_payroll_run(p_period_start date, p_period_end date, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clash public.payroll_runs;
  v_id uuid;
  v_seq integer;
begin
  perform private.require_permission('payroll.run');
  if p_period_start is null or p_period_end is null or p_period_end < p_period_start then
    raise exception using errcode = '22023', message = 'Pick the period the run pays.';
  end if;
  if p_period_end - p_period_start > 62 then
    raise exception using errcode = '22023', message = 'A payroll run covers at most 2 months.';
  end if;
  if length(p_note) > 500 then
    raise exception using errcode = '22023', message = 'A note is at most 500 characters.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('shiftpos.payroll', 0));

  select * into v_clash from public.payroll_runs
   where deleted_at is null and period_start <= p_period_end and period_end >= p_period_start
   order by period_start limit 1;
  if v_clash.id is not null then
    raise exception using errcode = '22023',
      message = format('This period overlaps %s (%s to %s).', v_clash.number,
                       to_char(v_clash.period_start, 'DD Mon YYYY'), to_char(v_clash.period_end, 'DD Mon YYYY'));
  end if;

  select count(*) + 1 into v_seq from public.payroll_runs;
  insert into public.payroll_runs (number, period_start, period_end, currency, note)
  values (format('PAY-%s', lpad(v_seq::text, 6, '0')), p_period_start, p_period_end, private.base_currency(),
          nullif(trim(p_note), ''))
  returning id into v_id;

  perform private.calculate_payroll_run(v_id);
  return v_id;
end;
$$;

create or replace function public.recalculate_payroll_run(p_run_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.payroll_run_for_change(p_run_id);
  perform private.calculate_payroll_run(p_run_id);
end;
$$;

-- On a draft: { base_pay: number | null (calculated again), note }.
create or replace function public.update_payroll_line(p_line_id uuid, p_changes jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line public.payroll_lines;
  v_run public.payroll_runs;
  v_base numeric;
  v_note text;
begin
  select * into v_line from public.payroll_lines where id = p_line_id and deleted_at is null;
  if v_line.id is null then
    raise exception using errcode = 'P0002', message = 'That payroll line doesn''t exist.';
  end if;
  v_run := private.payroll_run_for_change(v_line.run_id);
  if v_run.status <> 'draft' then
    raise exception using errcode = '22023', message = 'Only a draft payroll run can change. Reopen it first.';
  end if;

  v_base := v_line.base_pay_manual;
  if p_changes ? 'base_pay' then
    v_base := nullif(p_changes ->> 'base_pay', '')::numeric;
    if v_base < 0 then
      raise exception using errcode = '22023', message = 'Base pay can''t be negative.';
    end if;
  end if;
  v_note := v_line.note;
  if p_changes ? 'note' then
    v_note := nullif(trim(p_changes ->> 'note'), '');
    if length(v_note) > 300 then
      raise exception using errcode = '22023', message = 'A note is at most 300 characters.';
    end if;
  end if;

  update public.payroll_lines set base_pay_manual = v_base, note = v_note where id = v_line.id;
  perform private.calculate_payroll_run(v_run.id);
end;
$$;

create or replace function public.approve_payroll_run(p_run_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs := private.payroll_run_for_change(p_run_id);
  v_names text;
begin
  if v_run.status <> 'draft' then
    raise exception using errcode = '22023', message = 'Only a draft payroll run can be approved.';
  end if;

  select string_agg(distinct s.display_name, ', ') into v_names
    from public.time_entries t join public.staff s on s.id = t.staff_id
   where t.deleted_at is null and t.clock_out is null
     and t.clock_in >= private.local_start(v_run.period_start)
     and t.clock_in < private.local_start(v_run.period_end + 1);
  if v_names is not null then
    raise exception using errcode = '22023',
      message = format('Still clocked in during this period: %s. Clock them out (Staff > Time) first.', v_names);
  end if;

  perform private.calculate_payroll_run(v_run.id);

  select string_agg(s.display_name, ', ' order by s.display_name) into v_names
    from public.payroll_lines l join public.staff s on s.id = l.staff_id
   where l.run_id = v_run.id and l.deleted_at is null and l.net < 0;
  if v_names is not null then
    raise exception using errcode = '22023',
      message = format('Net pay is negative for %s: move an advance or deduction to a later date first.', v_names);
  end if;
  if not exists (select 1 from public.payroll_lines where run_id = v_run.id and deleted_at is null) then
    raise exception using errcode = '22023', message = 'Nobody is paid in this run.';
  end if;

  update public.payroll_runs
     set status = 'approved', approved_at = now(), approved_by = private.current_staff_id()
   where id = v_run.id;
end;
$$;

create or replace function public.reopen_payroll_run(p_run_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs := private.payroll_run_for_change(p_run_id);
begin
  if v_run.status <> 'approved' then
    raise exception using errcode = '22023', message = 'Only an approved (not yet paid) run can be reopened.';
  end if;
  update public.payroll_runs set status = 'draft', approved_at = null, approved_by = null where id = v_run.id;
end;
$$;

create or replace function public.mark_payroll_run_paid(p_run_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs := private.payroll_run_for_change(p_run_id);
begin
  if v_run.status <> 'approved' then
    raise exception using errcode = '22023', message = 'Approve the run before marking it paid.';
  end if;
  update public.payroll_runs set status = 'paid', paid_at = now(), paid_by = private.current_staff_id()
   where id = v_run.id;
end;
$$;

-- Deletes a draft: its commissions and adjustments go back to waiting for a run.
create or replace function public.delete_payroll_run(p_run_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs := private.payroll_run_for_change(p_run_id);
begin
  if v_run.status <> 'draft' then
    raise exception using errcode = '22023', message = 'Only a draft payroll run can be deleted. Reopen it first.';
  end if;
  perform set_config('shiftpos.payroll', 'on', true);
  update public.commission_entries set payroll_run_id = null where payroll_run_id = v_run.id;
  perform set_config('shiftpos.payroll', 'off', true);
  update public.pay_adjustments set payroll_run_id = null where payroll_run_id = v_run.id;

  perform private.begin_system_action();
  update public.payroll_lines set deleted_at = now() where run_id = v_run.id and deleted_at is null;
  update public.payroll_runs set deleted_at = now() where id = v_run.id;
  perform private.end_system_action();
end;
$$;

-- A bonus, deduction or advance. p: { id?, staff_id, kind, effective_on, currency, amount, note }.
-- Converted to the base currency at today's rate (kept when amount and currency don't change).
create or replace function public.save_pay_adjustment(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_old public.pay_adjustments;
  v_staff uuid := nullif(p ->> 'staff_id', '')::uuid;
  v_kind text := p ->> 'kind';
  v_on date := nullif(p ->> 'effective_on', '')::date;
  v_currency text := coalesce(nullif(p ->> 'currency', ''), private.base_currency());
  v_cur public.currencies;
  v_amount numeric;
  v_rate numeric;
  v_note text := nullif(trim(p ->> 'note'), '');
begin
  perform private.require_permission('payroll.run');
  perform pg_advisory_xact_lock(hashtextextended('shiftpos.payroll', 0));

  if v_id is not null then
    select * into v_old from public.pay_adjustments where id = v_id and deleted_at is null for update;
    if v_old.id is null then
      raise exception using errcode = 'P0002', message = 'That pay adjustment doesn''t exist.';
    end if;
    v_staff := v_old.staff_id;
  elsif v_staff is null or not exists (select 1 from public.staff where id = v_staff and deleted_at is null) then
    raise exception using errcode = '22023', message = 'Pick who it is for.';
  end if;
  if v_kind is null or v_kind not in ('bonus', 'deduction', 'advance') then
    raise exception using errcode = '22023', message = 'Pick a bonus, a deduction or an advance.';
  end if;
  if v_on is null then
    raise exception using errcode = '22023', message = 'Pick the date.';
  end if;
  if length(v_note) > 200 then
    raise exception using errcode = '22023', message = 'A note is at most 200 characters.';
  end if;

  select * into v_cur from public.currencies where code = v_currency and deleted_at is null and is_active;
  if v_cur.id is null then
    raise exception using errcode = '22023', message = format('%s isn''t an active currency.', v_currency);
  end if;
  v_amount := round((p ->> 'amount')::numeric, v_cur.decimals);
  if v_amount is null or v_amount <= 0 then
    raise exception using errcode = '22023', message = 'The amount must be more than 0.';
  end if;
  if v_old.id is not null and v_old.currency = v_currency and v_old.amount = v_amount then
    v_rate := v_old.rate;
  else
    v_rate := private.require_rate(v_currency);
  end if;

  if v_old.id is null then
    insert into public.pay_adjustments (staff_id, kind, effective_on, currency, amount, rate, amount_base, note)
    values (v_staff, v_kind, v_on, v_currency, v_amount, v_rate, round(v_amount / v_rate, private.base_decimals()), v_note)
    returning id into v_id;
  else
    update public.pay_adjustments
       set kind = v_kind, effective_on = v_on, currency = v_currency, amount = v_amount, rate = v_rate,
           amount_base = round(v_amount / v_rate, private.base_decimals()), note = v_note
     where id = v_id;
  end if;

  perform private.recalculate_draft_runs();
  return v_id;
end;
$$;

create or replace function public.delete_pay_adjustment(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.pay_adjustments;
  v_status text;
begin
  perform private.require_permission('payroll.run');
  perform pg_advisory_xact_lock(hashtextextended('shiftpos.payroll', 0));
  select * into v_old from public.pay_adjustments where id = p_id and deleted_at is null for update;
  if v_old.id is null then
    raise exception using errcode = 'P0002', message = 'That pay adjustment doesn''t exist.';
  end if;
  select status into v_status from public.payroll_runs where id = v_old.payroll_run_id;
  if v_status in ('approved', 'paid') then
    raise exception using errcode = '22023',
      message = format('This is in payroll %s (%s): it can''t change.',
                       (select number from public.payroll_runs where id = v_old.payroll_run_id), v_status);
  end if;

  perform private.begin_system_action();
  update public.pay_adjustments set deleted_at = now(), payroll_run_id = null where id = p_id;
  perform private.end_system_action();

  perform private.recalculate_draft_runs();
end;
$$;

-- Adjustments with names and the run that pays them.
create or replace view public.pay_adjustment_list as
select a.id,
       a.staff_id,
       st.display_name as staff_name,
       a.kind,
       a.effective_on,
       a.currency,
       a.amount,
       a.rate,
       a.amount_base,
       a.note,
       a.payroll_run_id,
       pr.number as payroll_number,
       pr.status as payroll_status,
       a.created_at,
       concat_ws(' ', st.display_name, a.note, pr.number) as search
  from public.pay_adjustments a
  join public.staff st on st.id = a.staff_id
  left join public.payroll_runs pr on pr.id = a.payroll_run_id
 where a.deleted_at is null
   and (private.can_see_payroll() or a.staff_id = private.current_staff_id());

revoke all on public.pay_adjustment_list from anon, authenticated;
grant select on public.pay_adjustment_list to authenticated;

-- Everything the run screen and payslips show.
create or replace function public.payroll_run_detail(p_run_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs;
begin
  select * into v_run from public.payroll_runs where id = p_run_id and deleted_at is null;
  if v_run.id is null then
    raise exception using errcode = 'P0002', message = 'That payroll run doesn''t exist.';
  end if;
  if not private.can_see_payroll() then
    raise exception using errcode = '42501', message = 'Missing permission: payroll.view';
  end if;

  return jsonb_build_object(
    'run', to_jsonb(v_run) || jsonb_build_object(
      'approved_by_name', (select display_name from public.staff where id = v_run.approved_by),
      'paid_by_name', (select display_name from public.staff where id = v_run.paid_by)),
    'lines', coalesce((
      select jsonb_agg(to_jsonb(l) || jsonb_build_object(
               'staff_name', s.display_name,
               'staff_status', s.status,
               'adjustments', coalesce((
                 select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'effective_on', a.effective_on,
                                                     'currency', a.currency, 'amount', a.amount,
                                                     'amount_base', a.amount_base, 'note', a.note)
                                  order by a.effective_on, a.created_at)
                   from public.pay_adjustments a
                  where a.payroll_run_id = v_run.id and a.staff_id = l.staff_id and a.deleted_at is null), '[]'::jsonb),
               'commission_lines', (select count(*) from public.commission_entries c
                                     where c.payroll_run_id = v_run.id and c.staff_id = l.staff_id))
             order by s.display_name)
        from public.payroll_lines l join public.staff s on s.id = l.staff_id
       where l.run_id = v_run.id and l.deleted_at is null), '[]'::jsonb),
    'warnings', jsonb_build_object(
      'open_shifts', coalesce((
        select jsonb_agg(jsonb_build_object('staff_name', s.display_name, 'clock_in', t.clock_in) order by t.clock_in)
          from public.time_entries t join public.staff s on s.id = t.staff_id
         where t.deleted_at is null and t.clock_out is null
           and t.clock_in >= private.local_start(v_run.period_start)
           and t.clock_in < private.local_start(v_run.period_end + 1)), '[]'::jsonb),
      'no_pay_setup', coalesce((
        select jsonb_agg(s.display_name order by s.display_name)
          from public.payroll_lines l join public.staff s on s.id = l.staff_id
         where l.run_id = v_run.id and l.deleted_at is null and l.pay_type = 'none'
           and (l.regular_minutes + l.overtime_minutes) > 0), '[]'::jsonb)),
    'business', (select jsonb_build_object('name', b.name, 'legal_name', b.legal_name, 'address', b.address,
                                           'phone', b.phone, 'tax_number', b.tax_number, 'logo_path', b.logo_path)
                   from public.business b where singleton),
    'currencies', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'symbol', c.symbol,
                                                                'decimals', c.decimals) order by c.code)
                              from public.currencies c where c.deleted_at is null), '[]'::jsonb)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Function privileges
-- -----------------------------------------------------------------------------

revoke all on function
  private.commissions_from(),
  private.local_start(date),
  private.raise_if_time_locked(timestamptz),
  private.tg_time_entries_guard(),
  private.tg_payroll_guard(),
  private.tg_staff_pay_guard(),
  private.tg_commission_rules_guard(),
  private.tg_commission_entries_guard(),
  private.validate_time_entry(uuid, uuid, timestamptz, timestamptz, jsonb),
  private.time_status(uuid),
  private.commission_rule(uuid, uuid),
  private.line_commission(uuid, uuid),
  private.tg_commission_sale_item(),
  private.tg_commission_refund_items(),
  private.tg_commission_void(),
  private.tg_commission_reassign(),
  private.split_pay(numeric, jsonb, jsonb, integer),
  private.calculate_payroll_run(uuid),
  private.payroll_run_for_change(uuid),
  private.recalculate_draft_runs()
from public, anon, authenticated;

-- used inside the list views (functions in a view run as the caller)
grant execute on function
  private.business_timezone(),
  private.local_date(timestamptz),
  private.locked_payroll_run(date),
  private.break_minutes(jsonb, timestamptz),
  private.worked_minutes(timestamptz, timestamptz, jsonb)
to authenticated;
revoke all on function
  private.business_timezone(),
  private.local_date(timestamptz),
  private.locked_payroll_run(date),
  private.break_minutes(jsonb, timestamptz),
  private.worked_minutes(timestamptz, timestamptz, jsonb)
from public, anon;

-- pure math, mirrored in the app
grant execute on function
  private.split_overtime(jsonb, text, numeric),
  private.commission_amount(text, numeric, numeric, numeric, integer),
  private.commission_share(numeric, numeric, numeric, integer),
  private.month_fraction(date, date),
  private.pay_line(jsonb)
to authenticated;

revoke all on function public.till_time_clock(text, uuid, text, text) from public;
grant execute on function public.till_time_clock(text, uuid, text, text) to anon, authenticated;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.save_time_entry(jsonb, text)',
    'public.delete_time_entry(uuid, text)',
    'public.timesheet(date, date, uuid, uuid)',
    'public.commission_summary(timestamptz, timestamptz, uuid)',
    'public.create_payroll_run(date, date, text)',
    'public.recalculate_payroll_run(uuid)',
    'public.update_payroll_line(uuid, jsonb)',
    'public.approve_payroll_run(uuid)',
    'public.reopen_payroll_run(uuid)',
    'public.mark_payroll_run_paid(uuid)',
    'public.delete_payroll_run(uuid)',
    'public.save_pay_adjustment(jsonb)',
    'public.delete_pay_adjustment(uuid)',
    'public.payroll_run_detail(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
