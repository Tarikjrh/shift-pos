-- Staff access: PINs, tills, PIN login checks, manager approvals, roles in use.
begin;

create extension if not exists pgtap with schema extensions;

select plan(44);

create or replace function pg_temp.act_as(p_uid uuid, p_permissions text[], p_locations text[] default '{}')
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', p_uid, 'role', 'authenticated',
    'app_permissions', p_permissions, 'location_ids', p_locations
  )::text, true);
$$;

-- ---------------------------------------------------------------------------
-- Fixtures (as the system)
-- ---------------------------------------------------------------------------
-- Isolate from real data on the dev project: other staff can't clash (e.g. same PIN).
update public.staff set status = 'inactive' where status = 'active';

insert into auth.users (id, email) values
  ('e0000000-0000-0000-0000-000000000001', 'boss@test.local'),
  ('e0000000-0000-0000-0000-000000000002', 'mona@test.local'),
  ('e0000000-0000-0000-0000-000000000003', 'cyril@test.local'),
  ('e0000000-0000-0000-0000-000000000004', 'wally@test.local');

insert into public.locations (id, name, code, type) values
  ('f0000000-0000-0000-0000-000000000001', 'Test Downtown', 'TDT', 'store'),
  ('f0000000-0000-0000-0000-000000000002', 'Test Depot', 'TDP', 'warehouse');

insert into public.staff (id, user_id, first_name, role_id, all_locations, location_ids) values
  ('a1000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'Boss',
   (select id from public.roles where key = 'admin'), true, '{}'),
  ('a1000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000002', 'Mona',
   (select id from public.roles where key = 'manager'), false, '{f0000000-0000-0000-0000-000000000001}'),
  ('a1000000-0000-0000-0000-000000000003', 'e0000000-0000-0000-0000-000000000003', 'Cyril',
   (select id from public.roles where key = 'staff'), false, '{f0000000-0000-0000-0000-000000000001}'),
  ('a1000000-0000-0000-0000-000000000004', 'e0000000-0000-0000-0000-000000000004', 'Wally',
   (select id from public.roles where key = 'warehouse'), false, '{f0000000-0000-0000-0000-000000000002}');

-- ---------------------------------------------------------------------------
-- Registering a till
-- ---------------------------------------------------------------------------
set local role authenticated;

select pg_temp.act_as('e0000000-0000-0000-0000-000000000003',
  (select permissions from public.roles where key = 'staff'), '{f0000000-0000-0000-0000-000000000001}');
select throws_ok(
  $$ select public.register_device('f0000000-0000-0000-0000-000000000001', 'Front') $$,
  '42501', null, 'registering a till needs registers.manage'
);

select pg_temp.act_as('e0000000-0000-0000-0000-000000000002',
  (select permissions from public.roles where key = 'manager'), '{f0000000-0000-0000-0000-000000000001}');
select throws_ok(
  $$ select public.register_device('f0000000-0000-0000-0000-000000000002', 'Depot') $$,
  '42501', 'You don''t have access to that location.', 'only at your own locations'
);
select set_config('test.token',
  public.register_device('f0000000-0000-0000-0000-000000000001', 'Test front counter') ->> 'token', true);
select ok(length(current_setting('test.token')) = 64, 'a manager registers a till and gets a token once');

-- ---------------------------------------------------------------------------
-- PINs
-- ---------------------------------------------------------------------------
select pg_temp.act_as('e0000000-0000-0000-0000-000000000001', '{*}', '{*}');

select lives_ok($$ select public.set_staff_pin('a1000000-0000-0000-0000-000000000003', '2580') $$, 'admin sets a PIN');
select lives_ok($$ select public.set_staff_pin('a1000000-0000-0000-0000-000000000002', '1357') $$, 'admin sets the manager PIN');
select lives_ok(
  $$ select public.set_staff_pin('a1000000-0000-0000-0000-000000000004', '2580') $$,
  'two people may have the same PIN (approvals pick the person first, so nothing tells a PIN is taken)'
);
select throws_ok(
  $$ select public.set_staff_pin('a1000000-0000-0000-0000-000000000004', '1111') $$,
  '22023', 'That PIN is too easy to guess. Pick another.', 'trivial PINs are refused'
);
select throws_ok(
  $$ select public.set_staff_pin('a1000000-0000-0000-0000-000000000004', '12a4') $$,
  '22023', 'A PIN is 4 to 6 digits.', 'PINs are 4-6 digits'
);
select lives_ok($$ select public.set_staff_pin('a1000000-0000-0000-0000-000000000004', '864209') $$, 'six digits work');

select pg_temp.act_as('e0000000-0000-0000-0000-000000000003',
  (select permissions from public.roles where key = 'staff'), '{f0000000-0000-0000-0000-000000000001}');
select lives_ok($$ select public.set_staff_pin('a1000000-0000-0000-0000-000000000003', '2468') $$, 'staff can change their own PIN');
select throws_ok(
  $$ select public.set_staff_pin('a1000000-0000-0000-0000-000000000002', '9753') $$,
  '42501', 'You can only set your own PIN.', 'but not someone else''s'
);

reset role;
select set_config('request.jwt.claims', '', true);

select ok(
  (select pin_hash not like '%2468%' and pin_hash like '$2a$%' from private.staff_pins
    where staff_id = 'a1000000-0000-0000-0000-000000000003'),
  'PINs are stored as bcrypt hashes'
);
select ok(
  (select pin_set_at is not null from public.staff where id = 'a1000000-0000-0000-0000-000000000003'),
  'the staff row records when the PIN was set'
);
select ok(
  exists (select 1 from public.audit_log where table_name = 'staff'
           and record_id = 'a1000000-0000-0000-0000-000000000003' and changed_fields = '{pin_set_at}'),
  'PIN changes are in the audit log (without the PIN)'
);

-- ---------------------------------------------------------------------------
-- The till, before anyone signs in
-- ---------------------------------------------------------------------------
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select is(public.till_info(current_setting('test.token')) -> 'location' ->> 'code', 'TDT', 'the till knows its location');
select ok(
  (select array_agg(e ->> 'name' order by e ->> 'name')
     from jsonb_array_elements(public.till_info(current_setting('test.token')) -> 'staff') e)
  @> array['Cyril', 'Mona'],
  'it lists staff who work there with a PIN'
);
select ok(
  not (select array_agg(e ->> 'name')
         from jsonb_array_elements(public.till_info(current_setting('test.token')) -> 'staff') e)
  @> array['Wally'],
  'but not staff from other locations'
);
select throws_ok(
  $$ select public.till_info('not-a-token') $$,
  '42501', 'This device is not a registered till.', 'unknown devices get nothing'
);
select throws_ok(
  $$ select public.verify_staff_pin(current_setting('test.token'), 'a1000000-0000-0000-0000-000000000003', '2468') $$,
  '42501', null, 'anon cannot verify PINs directly'
);

-- ---------------------------------------------------------------------------
-- PIN login check (as the Edge Function: service role)
-- ---------------------------------------------------------------------------
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

select is(
  public.verify_staff_pin(current_setting('test.token'), 'a1000000-0000-0000-0000-000000000003', '2468') ->> 'userId',
  'e0000000-0000-0000-0000-000000000003',
  'the right PIN returns the login to sign in as'
);
select is(
  public.verify_staff_pin(current_setting('test.token'), 'a1000000-0000-0000-0000-000000000003', '0000') ->> 'ok',
  'false', 'a wrong PIN fails'
);
select is(
  public.verify_staff_pin(current_setting('test.token'), 'a1000000-0000-0000-0000-000000000004', '864209') ->> 'message',
  'You don''t work at this location.', 'staff can only sign in where they work'
);
select public.verify_staff_pin(current_setting('test.token'), 'a1000000-0000-0000-0000-000000000003', '0000')
  from generate_series(1, 4);
select ok(
  public.verify_staff_pin(current_setting('test.token'), 'a1000000-0000-0000-0000-000000000003', '2468') ->> 'message'
    like 'Too many wrong PINs%',
  'five wrong PINs lock the person out, even with the right PIN'
);
reset role;
select ok(
  (select locked_until > now() + interval '4 minutes' from private.staff_pins
    where staff_id = 'a1000000-0000-0000-0000-000000000003'),
  'for 5 minutes'
);

-- ---------------------------------------------------------------------------
-- Manager approval at the till (cashier is signed in)
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('e0000000-0000-0000-0000-000000000003',
  (select permissions from public.roles where key = 'staff'), '{f0000000-0000-0000-0000-000000000001}');

select is(
  public.approval_staff(current_setting('test.token'), 'sales.refund'),
  '[{"id": "a1000000-0000-0000-0000-000000000002", "name": "Mona", "role": "Manager", "color": null}]'::jsonb,
  'the picker lists who can approve at this store (with a PIN), not the cashier'
);
select is(
  public.approve_with_pin(current_setting('test.token'), 'a1000000-0000-0000-0000-000000000003', '2468', 'sales.refund') ->> 'message',
  'That person can''t approve this here.', 'someone without the permission cannot approve (the cashier themselves)'
);
select is(
  public.approve_with_pin(current_setting('test.token'), 'a1000000-0000-0000-0000-000000000004', '864209', 'sales.refund') ->> 'ok',
  'false', 'nor someone from another location without the permission'
);
select is(
  public.approve_with_pin(current_setting('test.token'), 'a1000000-0000-0000-0000-000000000002', '0000', 'sales.refund') ->> 'message',
  'Wrong PIN.', 'a wrong manager PIN is refused'
);
select set_config('test.approval',
  public.approve_with_pin(current_setting('test.token'), 'a1000000-0000-0000-0000-000000000002', '1357', 'sales.refund') ->> 'approvalId', true);
select ok(current_setting('test.approval') <> '', 'the manager''s PIN approves a refund');
select throws_ok(
  $$ select public.approve_with_pin('bad-token', 'a1000000-0000-0000-0000-000000000002', '1357', 'sales.refund') $$,
  '42501', 'Approvals only work on a registered till.', 'approvals need a registered till'
);

-- guessing: five wrong PINs lock the manager (as for sign-in) and the till's approvals
select public.approve_with_pin(current_setting('test.token'), 'a1000000-0000-0000-0000-000000000002', '0000', 'sales.void')
  from generate_series(1, 5);
select is(
  public.approve_with_pin(current_setting('test.token'), 'a1000000-0000-0000-0000-000000000002', '1357', 'sales.void') ->> 'ok',
  'false', 'after five wrong PINs even the right one is refused'
);

reset role;
select ok(
  (select locked_until > now() from private.staff_pins where staff_id = 'a1000000-0000-0000-0000-000000000002')
  and (select approvals_locked_until > now() from private.register_tokens
        where token_hash = encode(extensions.digest(current_setting('test.token'), 'sha256'), 'hex')),
  'the manager and the till''s approvals are locked for a while'
);
select is(
  (select count(*)::int from public.sign_ins where staff_id = 'a1000000-0000-0000-0000-000000000002'
      and outcome = 'wrong_pin' and detail like 'Manager approval%'),
  6, 'wrong approval PINs are in the sign-in log'
);
-- consume as the cashier's session (private function, called by future RPCs)
select set_config('request.jwt.claims', json_build_object(
  'sub', 'e0000000-0000-0000-0000-000000000003', 'role', 'authenticated')::text, true);
select is(
  private.consume_approval(current_setting('test.approval')::uuid, 'sales.refund'),
  'a1000000-0000-0000-0000-000000000002'::uuid,
  'using the approval names the manager who approved'
);
select throws_ok(
  format($$ select private.consume_approval(%L::uuid, 'sales.refund') $$, current_setting('test.approval')),
  '42501', null, 'an approval works only once'
);

select set_config('request.jwt.claims', json_build_object(
  'sub', 'e0000000-0000-0000-0000-000000000003', 'role', 'authenticated')::text, true);
insert into private.pin_approvals (register_id, approver_staff_id, requested_by, permission)
select id, 'a1000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000003', 'sales.void'
  from public.registers where name = 'Test front counter';
select throws_ok(
  $$ select private.consume_approval((select id from private.pin_approvals where permission = 'sales.void'), 'sales.refund') $$,
  '42501', null, 'an approval only covers what it was given for'
);
select set_config('request.jwt.claims', json_build_object(
  'sub', 'e0000000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
select throws_ok(
  $$ select private.consume_approval((select id from private.pin_approvals where permission = 'sales.void'), 'sales.void') $$,
  '42501', null, 'and only for the person who asked'
);
update private.pin_approvals set expires_at = now() - interval '1 second' where permission = 'sales.void';
select set_config('request.jwt.claims', json_build_object(
  'sub', 'e0000000-0000-0000-0000-000000000003', 'role', 'authenticated')::text, true);
select throws_ok(
  $$ select private.consume_approval((select id from private.pin_approvals where permission = 'sales.void'), 'sales.void') $$,
  '42501', null, 'approvals expire'
);

-- ---------------------------------------------------------------------------
-- Tills list and roles in use
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('e0000000-0000-0000-0000-000000000002',
  (select permissions from public.roles where key = 'manager'), '{f0000000-0000-0000-0000-000000000001}');
select ok(
  (select last_seen_at is not null from public.list_registers() where name = 'Test front counter'),
  'the tills list shows when a till was last used'
);
select is(
  (select count(*)::int from public.list_registers() where name = 'Test front counter'),
  1,
  'managers see the tills at their locations'
);

select pg_temp.act_as('e0000000-0000-0000-0000-000000000001', '{*}', '{*}');
insert into public.roles (name, permissions) values ('Depot crew', '{stock.view}');
update public.staff set role_id = (select id from public.roles where name = 'Depot crew')
 where id = 'a1000000-0000-0000-0000-000000000004';
select throws_ok(
  $$ update public.roles set deleted_at = now() where name = 'Depot crew' $$,
  '23503', null, 'a role still assigned to staff cannot be deleted'
);
select ok(
  (select count(*) = 1 from public.audit_log where table_name = 'registers' and action = 'insert'
     and record_id = (select id from public.registers where name = 'Test front counter')),
  'registering the till itself is audited'
);
select is(
  (select count(*)::int from public.audit_log where table_name = 'registers' and action = 'update'
     and record_id = (select id from public.registers where name = 'Test front counter')),
  0,
  'till activity (last seen, failed approvals) does not flood the audit log'
);
select is(
  (select permissions @> '{registers.manage}' from public.roles where key = 'manager'),
  true,
  'managers can manage tills by default'
);

select * from finish();
rollback;
