-- Phase 9b: expenses (categories, any currency at the day's rate, unpaid -> paid -> void, receipts,
-- recurring expenses and their job, paying from a till's drawer).
begin;

create extension if not exists pgtap with schema extensions;

select plan(98);

create or replace function pg_temp.act_as(p_permissions text[], p_locations text[] default '{*}',
                                          p_staff uuid default 'c8800000-0000-0000-0000-0000000000aa')
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', 'c0000000-0000-0000-0000-000000000088', 'role', 'authenticated',
    'app_permissions', p_permissions, 'location_ids', p_locations, 'staff_id', p_staff
  )::text, true);
$$;

create or replace function pg_temp.perms(p_role text, p_extra text[] default '{}')
returns text[] language sql as $$
  select (select permissions from public.roles where key = p_role) || p_extra;
$$;

create or replace function pg_temp.exp(p_id uuid)
returns public.expenses language sql security definer as $$
  select * from public.expenses where id = p_id;
$$;

create or replace function pg_temp.cash(p_currency text)
returns numeric language sql security definer as $$
  select expected from private.session_cash(
    (select id from public.register_sessions where register_id = 'f8810000-0000-0000-0000-000000000001' and status = 'open'))
   where currency = p_currency;
$$;

create or replace function pg_temp.report()
returns jsonb language sql as $$
  select public.register_session_report(
    (select id from public.register_sessions where register_id = 'f8810000-0000-0000-0000-000000000001' and status = 'open'));
$$;

create or replace function pg_temp.move_of(p_expense uuid)
returns text[] language sql security definer as $$
  select array[m.amount::text, m.reason, m.note] from public.register_cash_movements m
   where m.expense_id = p_expense order by m.created_at limit 1;
$$;

create or replace function pg_temp.today() returns date language sql as $$ select private.local_date(now()) $$;

-- ---------------------------------------------------------------------------
-- Fixtures (as the system)
-- ---------------------------------------------------------------------------
update public.business set expense_till_limit = null where singleton;

insert into public.currencies (code, name, symbol, decimals, cash_rounding, is_base)
values ('ZZE', 'Test Expense Pound', 'EP', 2, 0.01, false);
insert into public.exchange_rates (currency_code, rate, effective_from, note) values
  ('ZZE', 4, now() - interval '10 days', 'test'),
  ('ZZE', 5, now() - interval '1 minute', 'test');

insert into public.locations (id, name, code, type) values
  ('f8800000-0000-0000-0000-000000000001', 'zz Exp Test Store A', 'ZEA', 'store'),
  ('f8800000-0000-0000-0000-000000000002', 'zz Exp Test Store B', 'ZEB', 'store');
insert into public.registers (id, location_id, name) values
  ('f8810000-0000-0000-0000-000000000001', 'f8800000-0000-0000-0000-000000000001', 'zz Exp Counter');
insert into private.register_tokens (register_id, token_hash) values
  ('f8810000-0000-0000-0000-000000000001', encode(extensions.digest('zz-exp-till-token', 'sha256'), 'hex'));

insert into public.staff (id, first_name, role_id) values
  ('c8800000-0000-0000-0000-0000000000aa', 'zz Exp Cashier', (select id from public.roles where key = 'staff')),
  ('c8800000-0000-0000-0000-0000000000bb', 'zz Exp Manager', (select id from public.roles where key = 'manager'));

insert into public.suppliers (id, name, currency) values
  ('58800000-0000-0000-0000-000000000001', 'zz Exp Generator Co', 'USD');

insert into public.expense_categories (id, name) values ('e8800000-0000-0000-0000-000000000001', 'zz Exp Test');

-- ---------------------------------------------------------------------------
-- Setup: permissions, roles, seeded categories, rates, next dates
-- ---------------------------------------------------------------------------
select is(
  (select array_agg(key order by sort) from public.permissions where module = 'expenses'),
  array['expenses.view', 'expenses.manage', 'expenses.edit_paid', 'expenses.void', 'expenses.till'],
  'the five expense permissions exist'
);
select ok(
  (select permissions @> '{expenses.view,expenses.manage,expenses.void,expenses.till}'
          and not permissions @> '{expenses.edit_paid}' from public.roles where key = 'manager'),
  'managers see, record, pay, void and pay from the till; editing paid expenses is extra'
);
select ok(
  (select not (permissions && '{expenses.view,expenses.manage,expenses.till}') from public.roles where key = 'staff'),
  'staff have no expense rights by default'
);
select is(
  (select array_agg(c.name order by c.sort) from public.expense_categories c
    where c.parent_id = 'e9000000-0000-4000-8000-000000000002' and c.deleted_at is null),
  array['Electricity', 'Generator', 'Water', 'Internet & phone'],
  'seeded categories: Utilities has its subcategories'
);
select is(private.rate_on('ZZE', pg_temp.today() - 5), 4.000000, 'the rate of an earlier day');
select is(private.rate_on('ZZE', pg_temp.today()), 5.000000, 'today''s rate');
select is(private.rate_on('USD', pg_temp.today() - 5), 1::numeric, 'the base currency is 1');
select is(private.recurring_next('2027-01-31', 1, 'month', 31), '2027-02-28'::date, 'monthly on the 31st: end of February');
select is(private.recurring_next('2027-02-28', 1, 'month', 31), '2027-03-31'::date, '… then back to the 31st');
select is(private.recurring_next('2027-01-15', 3, 'month', 15), '2027-04-15'::date, 'every 3 months');
select is(private.recurring_next('2027-01-15', 2, 'week', 15), '2027-01-29'::date, 'every 2 weeks');

set local role authenticated;

-- ---------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------
select pg_temp.act_as(pg_temp.perms('staff'));
select throws_ok($$ select public.save_expense('{}') $$, '42501', 'Missing permission: expenses.manage',
  'staff can''t record expenses');
select throws_ok($$ insert into public.expense_categories (name) values ('zz Exp Nope') $$, '42501', null,
  'staff can''t add categories');
select is(public.run_recurring_expenses(), 0, 'the job does nothing for people without expense rights');

-- Manager at store A
select pg_temp.act_as(pg_temp.perms('manager'), '{f8800000-0000-0000-0000-000000000001}',
                      'c8800000-0000-0000-0000-0000000000bb');

select throws_ok(
  $$ insert into public.expenses (number, category_id, payee, spent_on, due_on, currency, amount, exchange_rate, base_amount)
     values ('EXP-X', 'e8800000-0000-0000-0000-000000000001', 'x', current_date, current_date, 'USD', 1, 1, 1) $$,
  '42501', null, 'expenses are never written directly'
);

-- ---------------------------------------------------------------------------
-- Recording
-- ---------------------------------------------------------------------------
select set_config('test.e1', (public.save_expense(jsonb_build_object(
  'location_id', 'f8800000-0000-0000-0000-000000000001', 'category_id', 'e9000000-0000-4000-8000-000000000001',
  'payee', '  zz Landlord ', 'description', 'zz December rent', 'reference', 'INV-7',
  'amount', 1200.555, 'currency', 'usd')) ->> 'id'), true);

select ok((pg_temp.exp(current_setting('test.e1')::uuid)).number ~ '^EXP-\d{6}$', 'numbered EXP-000001…');
select is(
  (select array[status, payee, currency, amount::text, base_amount::text, exchange_rate::text, (due_on = spent_on)::text,
                (spent_on = pg_temp.today())::text, location_name, category_name, recorded_by_name]
     from public.expense_list where id = current_setting('test.e1')::uuid),
  array['unpaid', 'zz Landlord', 'USD', '1200.5600', '1200.5600', '1.000000', 'true', 'true', 'zz Exp Test Store A',
        'Rent', 'zz Exp Manager'],
  'an unpaid expense: cleaned up, rounded to cents, dated today and due today'
);
select is((select count(*)::int from public.audit_log where table_name = 'expenses'
            and record_id = current_setting('test.e1')::uuid), 1, 'the audit log has it');

-- in another currency, earlier: the rate of that day
select set_config('test.e2', (public.save_expense(jsonb_build_object(
  'location_id', 'f8800000-0000-0000-0000-000000000001', 'category_id', 'e9000000-0000-4000-8000-000000000004',
  'supplier_id', '58800000-0000-0000-0000-000000000001', 'amount', 100, 'currency', 'ZZE',
  'spent_on', pg_temp.today() - 5, 'due_on', pg_temp.today() - 1)) ->> 'id'), true);
select is(
  (select array[payee, exchange_rate::text, base_amount::text, overdue::text] from public.expense_list
    where id = current_setting('test.e2')::uuid),
  array['zz Exp Generator Co', '4.000000', '25.0000', 'true'],
  'a supplier names the payee; 100 ZZE five days ago at 4 = 25 USD; due yesterday = overdue'
);

select is(
  (public.save_expense(jsonb_build_object(
    'location_id', 'f8800000-0000-0000-0000-000000000001', 'category_id', 'e9000000-0000-4000-8000-000000000007',
    'payee', 'zz Shop', 'amount', 90, 'currency', 'ZZE', 'exchange_rate', 4.5)) ->> 'status'),
  'unpaid', 'a rate can be given');
select is(
  (select base_amount from public.expense_list where payee = 'zz Shop'), 20.0000, '90 ZZE at 4.5 = 20 USD');

select throws_ok(
  $$ select public.save_expense('{"location_id": "f8800000-0000-0000-0000-000000000002", "category_id": "e9000000-0000-4000-8000-000000000001", "payee": "x", "amount": 1}') $$,
  '42501', 'You don''t have access to that location.', 'not at a store I don''t work at');
select throws_ok(
  $$ select public.save_expense('{"category_id": "e9000000-0000-4000-8000-000000000001", "payee": "x", "amount": 1}') $$,
  '42501', 'Only people who work at every location can record expenses for the whole business.',
  'business-wide expenses need every store');
select throws_ok(
  $$ select public.save_expense('{"location_id": "f8800000-0000-0000-0000-000000000001", "payee": "x", "amount": 1}') $$,
  '22023', 'Pick a category.', 'a category is needed');
select throws_ok(
  $$ select public.save_expense('{"location_id": "f8800000-0000-0000-0000-000000000001", "category_id": "e9000000-0000-4000-8000-000000000001", "amount": 1}') $$,
  '22023', 'Enter who was paid.', 'a payee is needed');
select throws_ok(
  $$ select public.save_expense('{"location_id": "f8800000-0000-0000-0000-000000000001", "category_id": "e9000000-0000-4000-8000-000000000001", "payee": "x", "amount": 0}') $$,
  '22023', 'The amount must be more than zero.', 'the amount is more than zero');
select throws_ok(
  $$ select public.save_expense('{"location_id": "f8800000-0000-0000-0000-000000000001", "category_id": "e9000000-0000-4000-8000-000000000001", "payee": "x", "amount": 1, "currency": "QQQ"}') $$,
  '22023', 'QQQ isn''t an active currency.', 'a known currency');
select throws_ok(
  $$ select public.save_expense(jsonb_build_object('location_id', 'f8800000-0000-0000-0000-000000000001',
       'category_id', 'e9000000-0000-4000-8000-000000000001', 'payee', 'x', 'amount', 1,
       'spent_on', current_date, 'due_on', current_date - 1)) $$,
  '22023', 'The due date can''t be before the expense date.', 'due on or after the date');

-- editing an unpaid one: the rate stays for the same currency and day
select lives_ok(
  format($$ select public.save_expense(jsonb_build_object('id', %L, 'location_id', 'f8800000-0000-0000-0000-000000000001',
       'category_id', 'e9000000-0000-4000-8000-000000000004', 'supplier_id', '58800000-0000-0000-0000-000000000001',
       'amount', 120, 'currency', 'ZZE', 'spent_on', %L, 'due_on', %L)) $$,
    current_setting('test.e2'), pg_temp.today() - 5, pg_temp.today() - 1),
  'an unpaid expense can be edited');
select is(
  (select array[amount, exchange_rate, base_amount] from public.expense_list where id = current_setting('test.e2')::uuid),
  array[120, 4, 30]::numeric[], 'the amount changed, the day''s rate stayed, the base followed');

-- ---------------------------------------------------------------------------
-- Paying
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ select public.pay_expense(%L, '{"method": "transfer", "currency": "USD"}') $$, current_setting('test.e2')),
  '22023', 'Enter the amount paid in USD.', 'paying in another currency needs the amount paid');
select throws_ok(
  format($$ select public.pay_expense(%L, jsonb_build_object('method', 'cash', 'paid_on', current_date + 3)) $$,
         current_setting('test.e1')),
  '22023', 'The payment date can''t be in the future.', 'not paid in the future');
select throws_ok(
  format($$ select public.pay_expense(%L, '{"method": "bitcoin"}') $$, current_setting('test.e1')),
  '22023', 'Pick how it was paid.', 'a known method');

select is(
  (public.pay_expense(current_setting('test.e1')::uuid, '{"method": "transfer", "reference": "TRX-1"}') ->> 'status'),
  'paid', 'paid by bank transfer');
select is(
  (select array[paid_method, paid_currency, paid_amount::text, paid_rate::text, paid_reference, (paid_on = pg_temp.today())::text,
                paid_by_name, (register_session_id is null)::text]
     from public.expense_list where id = current_setting('test.e1')::uuid),
  array['transfer', 'USD', '1200.5600', '1.000000', 'TRX-1', 'true', 'zz Exp Manager', 'true'],
  'the payment: method, the full amount in its currency, today, by me, not from a drawer'
);
select throws_ok(
  format($$ select public.pay_expense(%L, '{"method": "cash"}') $$, current_setting('test.e1')),
  '22023', format('%s is already paid.', (pg_temp.exp(current_setting('test.e1')::uuid)).number), 'paid once');

select is(
  (public.pay_expense(current_setting('test.e2')::uuid,
     '{"method": "cash", "currency": "USD", "amount": 24}') ->> 'status'), 'paid',
  'paid in another currency');
select is(
  (select array[paid_currency, paid_amount::text, base_amount::text] from public.expense_list
    where id = current_setting('test.e2')::uuid),
  array['USD', '24.0000', '30.0000'], 'the amount paid is kept; the expense''s base amount doesn''t change');

select throws_ok(
  format($$ select public.save_expense(jsonb_build_object('id', %L, 'location_id', 'f8800000-0000-0000-0000-000000000001',
       'category_id', 'e9000000-0000-4000-8000-000000000001', 'payee', 'zz Landlord', 'amount', 1300)) $$,
    current_setting('test.e1')),
  '42501', 'Missing permission: expenses.edit_paid', 'a paid expense is locked');

select pg_temp.act_as(pg_temp.perms('manager', '{expenses.edit_paid}'), '{f8800000-0000-0000-0000-000000000001}',
                      'c8800000-0000-0000-0000-0000000000bb');
select lives_ok(
  format($$ select public.save_expense(jsonb_build_object('id', %L, 'location_id', 'f8800000-0000-0000-0000-000000000001',
       'category_id', 'e9000000-0000-4000-8000-000000000001', 'payee', 'zz Landlord', 'description', 'zz rent (fixed)',
       'amount', 1200.56, 'spent_on', %L)) $$,
    current_setting('test.e1'), pg_temp.today()),
  'with expenses.edit_paid it can be corrected');
select is(
  (select array[status, description, paid_amount::text] from public.expense_list where id = current_setting('test.e1')::uuid),
  array['paid', 'zz rent (fixed)', '1200.5600'], 'still paid, payment untouched');
select ok(
  (select count(*) >= 3 from public.audit_log where table_name = 'expenses' and record_id = current_setting('test.e1')::uuid),
  'every change is in the audit log');

-- ---------------------------------------------------------------------------
-- Voiding
-- ---------------------------------------------------------------------------
select pg_temp.act_as('{expenses.view,expenses.manage}', '{f8800000-0000-0000-0000-000000000001}');
select throws_ok(
  format($$ select public.void_expense(%L, 'wrong') $$, current_setting('test.e1')),
  '42501', 'Missing permission: expenses.void', 'voiding needs expenses.void');

select pg_temp.act_as(pg_temp.perms('manager'), '{f8800000-0000-0000-0000-000000000001}',
                      'c8800000-0000-0000-0000-0000000000bb');
select throws_ok(
  format($$ select public.void_expense(%L, '  ') $$, current_setting('test.e1')),
  '22023', 'Give a reason.', 'a reason is needed');
select is(
  (public.void_expense(current_setting('test.e1')::uuid, 'zz entered twice') ->> 'cash_back'), null,
  'voided; paid by transfer, so no cash moves');
select is(
  (select array[status, void_reason, voided_by_name, paid_method] from public.expense_list
    where id = current_setting('test.e1')::uuid),
  array['void', 'zz entered twice', 'zz Exp Manager', 'transfer'], 'void with its reason; the payment stays visible');
select throws_ok(
  format($$ select public.save_expense(jsonb_build_object('id', %L, 'location_id', 'f8800000-0000-0000-0000-000000000001',
       'category_id', 'e9000000-0000-4000-8000-000000000001', 'payee', 'x', 'amount', 1)) $$, current_setting('test.e1')),
  '22023', format('%s is void: it can''t change.', (pg_temp.exp(current_setting('test.e1')::uuid)).number),
  'a void expense can''t change');
select throws_ok(
  format($$ select public.void_expense(%L, 'again') $$, current_setting('test.e1')),
  '22023', format('%s is already void.', (pg_temp.exp(current_setting('test.e1')::uuid)).number), 'voided once');

-- ---------------------------------------------------------------------------
-- Receipts
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ select public.set_expense_receipts(%L, '[{"path": "elsewhere/a.jpg"}]') $$, current_setting('test.e2')),
  '22023', 'A receipt file isn''t in this expense''s folder.', 'receipts live in the expense''s folder');
select is(
  jsonb_array_length(public.set_expense_receipts(current_setting('test.e2')::uuid,
    jsonb_build_array(jsonb_build_object('path', current_setting('test.e2') || '/a1.jpg', 'name', 'bill.jpg',
                                         'type', 'image/jpeg', 'size', 1234))) -> 'receipts'),
  1, 'a receipt is attached (even once paid)');
select is(
  (select array[receipt_count::text, receipts -> 0 ->> 'name'] from public.expense_list where id = current_setting('test.e2')::uuid),
  array['1', 'bill.jpg'], 'the list shows it');
select throws_ok(
  format($$ select public.set_expense_receipts(%L, (select jsonb_agg(jsonb_build_object('path', %L || '/f' || g || '.jpg'))
                                                    from generate_series(1, 11) g)) $$,
         current_setting('test.e2'), current_setting('test.e2')),
  '22023', 'At most 10 receipts per expense.', 'at most 10 receipts');

-- ---------------------------------------------------------------------------
-- Who sees what
-- ---------------------------------------------------------------------------
reset role;
insert into public.expenses (id, number, location_id, category_id, payee, spent_on, due_on, currency, amount,
                             exchange_rate, base_amount)
values ('e8810000-0000-0000-0000-000000000001', 'ZZEXP-B', 'f8800000-0000-0000-0000-000000000002',
        'e9000000-0000-4000-8000-000000000001', 'zz B rent', current_date, current_date, 'USD', 10, 1, 10),
       ('e8810000-0000-0000-0000-000000000002', 'ZZEXP-HQ', null,
        'e9000000-0000-4000-8000-000000000001', 'zz HQ rent', current_date, current_date, 'USD', 10, 1, 10);
set local role authenticated;

select pg_temp.act_as(pg_temp.perms('manager'), '{f8800000-0000-0000-0000-000000000001}');
select is((select count(*)::int from public.expense_list where number in ('ZZEXP-B', 'ZZEXP-HQ')), 0,
  'a store manager sees neither other stores'' nor business-wide expenses');
select is((select count(*)::int from public.expenses where number in ('ZZEXP-B', 'ZZEXP-HQ')), 0,
  '… not through the table either');
select throws_ok($$ select public.void_expense('e8810000-0000-0000-0000-000000000002', 'x') $$,
  'P0002', 'That expense doesn''t exist.', '… nor act on them');
select pg_temp.act_as(pg_temp.perms('manager'), '{*}');
select is((select count(*)::int from public.expense_list where number in ('ZZEXP-B', 'ZZEXP-HQ')), 2,
  'someone at every store sees both');
select pg_temp.act_as(pg_temp.perms('staff'), '{*}');
select is((select count(*)::int from public.expense_list where number in ('ZZEXP-B', 'ZZEXP-HQ')), 0,
  'without expenses.view: nothing');

-- ---------------------------------------------------------------------------
-- Categories
-- ---------------------------------------------------------------------------
select pg_temp.act_as(pg_temp.perms('manager'), '{f8800000-0000-0000-0000-000000000001}');
insert into public.expense_categories (id, parent_id, name) values
  ('e8800000-0000-0000-0000-000000000002', 'e8800000-0000-0000-0000-000000000001', '  zz Exp Child ');
select is((select name from public.expense_categories where id = 'e8800000-0000-0000-0000-000000000002'),
  'zz Exp Child', 'managers add categories (names trimmed)');
select throws_ok(
  $$ update public.expense_categories set parent_id = 'e8800000-0000-0000-0000-000000000002'
      where id = 'e8800000-0000-0000-0000-000000000001' $$,
  '22023', 'A category can''t be inside itself or its subcategories.', 'no loops');
select throws_ok(
  $$ insert into public.expense_categories (name) values ('RENT') $$, '23505', null, 'names are unique per level');
update public.expense_categories set is_active = false where id = 'e8800000-0000-0000-0000-000000000002';
select throws_ok(
  $$ select public.save_expense('{"location_id": "f8800000-0000-0000-0000-000000000001", "category_id": "e8800000-0000-0000-0000-000000000002", "payee": "x", "amount": 1}') $$,
  '22023', 'zz Exp Child is inactive.', 'archived categories can''t take new expenses');
select pg_temp.act_as('{*}');
select throws_ok(
  $$ update public.expense_categories set deleted_at = now() where id = 'e9000000-0000-4000-8000-000000000004' $$,
  '22023', null, 'a category with expenses can''t be deleted (only archived)');

-- ---------------------------------------------------------------------------
-- Recurring expenses
-- ---------------------------------------------------------------------------
select pg_temp.act_as(pg_temp.perms('staff'), '{*}');
select throws_ok(
  $$ insert into public.recurring_expenses (name, category_id, payee, currency, amount, next_on)
     values ('zz Nope', 'e9000000-0000-4000-8000-000000000001', 'x', 'USD', 1, current_date) $$,
  '42501', null, 'staff can''t set up recurring expenses');

select pg_temp.act_as(pg_temp.perms('manager'), '{f8800000-0000-0000-0000-000000000001}');
select throws_ok(
  $$ insert into public.recurring_expenses (name, category_id, payee, currency, amount, next_on)
     values ('zz HQ', 'e9000000-0000-4000-8000-000000000001', 'x', 'USD', 1, current_date) $$,
  '42501', null, 'business-wide recurring expenses need every store');
select throws_ok(
  $$ insert into public.recurring_expenses (name, location_id, category_id, payee, currency, amount, next_on)
     values ('zz Old', 'f8800000-0000-0000-0000-000000000001', 'e9000000-0000-4000-8000-000000000001', 'x', 'USD', 1,
             current_date - 400) $$,
  '22023', 'The next date can''t be more than a year ago.', 'no next date long ago');
select throws_ok(
  $$ insert into public.recurring_expenses (name, location_id, category_id, payee, currency, amount, next_on, ends_on)
     values ('zz Ends', 'f8800000-0000-0000-0000-000000000001', 'e9000000-0000-4000-8000-000000000001', 'x', 'USD', 1,
             current_date, current_date - 1) $$,
  '22023', 'The end date must be on or after the next date.', 'the end is after the start');

insert into public.recurring_expenses (id, name, location_id, category_id, payee, currency, amount, every, unit,
                                       next_on, due_days, created_count)
values ('e8820000-0000-0000-0000-000000000001', 'zz Generator', 'f8800000-0000-0000-0000-000000000001',
        'e9000000-0000-4000-8000-000000000004', 'zz Generator Co', 'ZZE', 200, 1, 'week',
        pg_temp.today() - 10, 3, 99);
insert into public.recurring_expenses (id, name, location_id, category_id, payee, currency, amount, every, unit,
                                       next_on, ends_on)
values ('e8820000-0000-0000-0000-000000000002', 'zz Short', 'f8800000-0000-0000-0000-000000000001',
        'e9000000-0000-4000-8000-000000000008', 'zz Fixer', 'USD', 50, 1, 'week',
        pg_temp.today() - 10, pg_temp.today() - 5);
select is((select created_count from public.recurring_expenses where id = 'e8820000-0000-0000-0000-000000000001'), 0,
  'the job''s counters can''t be written');

select ok(public.run_recurring_expenses() >= 3, 'the job creates what is due');
select is(
  (select array_agg(array[(spent_on - pg_temp.today())::text, (due_on - spent_on)::text, status, exchange_rate::text]
                    order by spent_on)
     from public.expenses where recurring_id = 'e8820000-0000-0000-0000-000000000001'),
  array[array['-10', '3', 'unpaid', '4.000000'], array['-3', '3', 'unpaid', '4.000000']],
  'one unpaid expense per week since the next date, each due 3 days later at its day''s rate'
);
select is(
  (select array[(next_on - pg_temp.today())::text, created_count::text, (last_created_on = pg_temp.today())::text]
     from public.recurring_expense_list where id = 'e8820000-0000-0000-0000-000000000001'),
  array['4', '2', 'true'], 'the next date moved on');
select is(
  (select array[count(*)::text, bool_and(e.payee = 'zz Fixer')::text,
                (select finished::text from public.recurring_expense_list where id = 'e8820000-0000-0000-0000-000000000002')]
     from public.expenses e where e.recurring_id = 'e8820000-0000-0000-0000-000000000002'),
  array['1', 'true', 'true'], 'it stops at the end date');
select is(public.run_recurring_expenses(), 0, 'running again creates nothing');
select is(
  (select count(*)::int from public.expense_list where recurring_id = 'e8820000-0000-0000-0000-000000000001'
      and recurring_name = 'zz Generator'),
  2, 'the expenses name their recurring expense');

-- ---------------------------------------------------------------------------
-- Paying from the till's drawer
-- ---------------------------------------------------------------------------
select pg_temp.act_as(pg_temp.perms('staff', '{expenses.till}'));
select throws_ok(
  $$ select public.till_pay_expense('zz-exp-till-token', '{"category_id": "e9000000-0000-4000-8000-000000000007", "payee": "x", "amount": 5}') $$,
  '22023', 'Open the till first.', 'the till must be open');
select is(
  public.open_register_session('zz-exp-till-token', '[{"currency":"USD","amount":100},{"currency":"ZZE","amount":1000}]')
    -> 'session' ->> 'status', 'open', 'the till opens with 100 USD and 1000 ZZE');

select set_config('test.t1', public.till_pay_expense('zz-exp-till-token',
  '{"category_id": "e9000000-0000-4000-8000-000000000007", "payee": "zz Cleaning shop", "description": "zz soap", "amount": 30}')
  -> 'expense' ->> 'id', true);
select is(
  (select array[status, location_id::text, paid_method, paid_currency, paid_amount::text, (register_session_id is not null)::text,
                spent_on::text]
     from pg_temp.exp(current_setting('test.t1')::uuid)),
  array['paid', 'f8800000-0000-0000-0000-000000000001', 'cash', 'USD', '30.0000', 'true', pg_temp.today()::text],
  'a new expense, recorded at the till''s store today and paid in cash from the drawer'
);
select is(pg_temp.cash('USD'), 70::numeric, 'the drawer expects 30 USD less');
select is(
  pg_temp.move_of(current_setting('test.t1')::uuid),
  array['-30.0000', format('Expense %s', (pg_temp.exp(current_setting('test.t1')::uuid)).number), 'zz Cleaning shop'],
  'a cash-out row linked to the expense');
select is(pg_temp.report() -> 'expenses', '[{"count": 1, "amount": 30.0000, "currency": "USD"}]'::jsonb,
  'the X report counts expenses paid from the drawer');
select is(pg_temp.report() -> 'cash_moves' -> 0 ->> 'expense_number',
  (pg_temp.exp(current_setting('test.t1')::uuid)).number, 'the cash move names the expense');

select throws_ok(
  $$ select public.till_pay_expense('zz-exp-till-token', '{"category_id": "e9000000-0000-4000-8000-000000000007", "payee": "x", "amount": 500}') $$,
  '22023', 'There should only be 70 USD in the drawer.', 'not more than the drawer holds');
select is(public.till_unpaid_expenses('zz-exp-till-token'), '[]'::jsonb, 'cashiers without expenses.view see no unpaid list');
select throws_ok(
  format($$ select public.till_pay_expense('zz-exp-till-token', jsonb_build_object('id', %L)) $$, current_setting('test.e2')),
  'P0002', 'That expense doesn''t exist.', 'cashiers without expenses.view only pay new expenses');

reset role;
update public.business set expense_till_limit = 20 where singleton;
insert into private.pin_approvals (id, register_id, approver_staff_id, requested_by, permission) values
  ('a8800000-0000-0000-0000-000000000001', 'f8810000-0000-0000-0000-000000000001',
   'c8800000-0000-0000-0000-0000000000bb', 'c0000000-0000-0000-0000-000000000088', 'expenses.manage');
set local role authenticated;

select throws_ok(
  $$ select public.till_pay_expense('zz-exp-till-token', '{"category_id": "e9000000-0000-4000-8000-000000000007", "payee": "x", "amount": 25}') $$,
  '42501', 'Above 20 USD a manager must approve.', 'above the limit a manager approves');
select set_config('test.t2', public.till_pay_expense('zz-exp-till-token',
  '{"category_id": "e9000000-0000-4000-8000-000000000007", "payee": "zz Plumber", "amount": 25}',
  '{"expenses.manage": "a8800000-0000-0000-0000-000000000001"}') -> 'expense' ->> 'id', true);
select is((pg_temp.exp(current_setting('test.t2')::uuid)).paid_approved_by, 'c8800000-0000-0000-0000-0000000000bb'::uuid,
  'with the approval it goes through, and the approver is kept');
select is(pg_temp.cash('USD'), 45::numeric, 'the drawer expects 45 USD');
select throws_ok(
  $$ select public.till_pay_expense('zz-exp-till-token', '{"category_id": "e9000000-0000-4000-8000-000000000007", "payee": "x", "amount": 25}',
       '{"expenses.manage": "a8800000-0000-0000-0000-000000000001"}') $$,
  '42501', 'The approval expired or was already used. Ask again.', 'an approval is used once');
select lives_ok(
  $$ select public.till_pay_expense('zz-exp-till-token', '{"category_id": "e9000000-0000-4000-8000-000000000007", "payee": "zz Bread", "amount": 5}') $$,
  'within the limit no approval is needed');
select is(pg_temp.cash('USD'), 40::numeric, '40 USD left');

select pg_temp.act_as(pg_temp.perms('staff'));
select throws_ok(
  $$ select public.till_pay_expense('zz-exp-till-token', '{"category_id": "e9000000-0000-4000-8000-000000000007", "payee": "x", "amount": 5}') $$,
  '42501', 'Missing permission: expenses.till', 'without expenses.till a manager approves');

-- a manager at the till pays an unpaid expense of the store, in its currency
select pg_temp.act_as(pg_temp.perms('manager'), '{f8800000-0000-0000-0000-000000000001}',
                      'c8800000-0000-0000-0000-0000000000bb');
select set_config('test.e3', (public.save_expense(jsonb_build_object(
  'location_id', 'f8800000-0000-0000-0000-000000000001', 'category_id', 'e9000000-0000-4000-8000-000000000005',
  'payee', 'zz Water Co', 'amount', 150, 'currency', 'ZZE')) ->> 'id'), true);
select ok(
  public.till_unpaid_expenses('zz-exp-till-token') @> jsonb_build_array(jsonb_build_object('id', current_setting('test.e3'))),
  'managers see the store''s unpaid expenses at the till');
select is(
  (public.till_pay_expense('zz-exp-till-token', jsonb_build_object('id', current_setting('test.e3')))
     -> 'expense' ->> 'status'), 'paid', 'and pay one from the drawer (above the limit: managers may)');
select is(pg_temp.cash('ZZE'), 850::numeric, 'the drawer expects 150 ZZE less');
select throws_ok(
  format($$ select public.till_pay_expense('zz-exp-till-token', jsonb_build_object('id', %L)) $$, current_setting('test.e3')),
  '22023', format('%s isn''t waiting to be paid.', (pg_temp.exp(current_setting('test.e3')::uuid)).number), 'paid once');

-- voiding a drawer payment while the till is open puts the cash back
select is(
  public.void_expense(current_setting('test.e3')::uuid, 'zz wrong bill') -> 'cash_back',
  '{"amount": 150.0000, "currency": "ZZE"}'::jsonb, 'the cash goes back into the drawer');
select is(pg_temp.cash('ZZE'), 1000::numeric, 'the drawer expects it again');
select is(pg_temp.report() -> 'expenses',
  '[{"count": 3, "amount": 60.0000, "currency": "USD"}, {"count": 1, "amount": 0.0000, "currency": "ZZE"}]'::jsonb,
  'the report: 60 USD out for 3 expenses, ZZE back to nothing');

select is(
  (select sum((c ->> 'difference')::numeric) from jsonb_array_elements(
     public.close_register_session('zz-exp-till-token', '[{"currency":"USD","counted":40},{"currency":"ZZE","counted":1000}]')
       -> 'cash') c), 0::numeric, 'the drawer closes even');

select * from finish();
rollback;
