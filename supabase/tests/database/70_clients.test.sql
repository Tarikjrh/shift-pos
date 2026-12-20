-- Phase 4: clients (phone normalization, consent, tags, notes, stats ledger + cache).
begin;

create extension if not exists pgtap with schema extensions;

select plan(74);

create or replace function pg_temp.act_as(p_permissions text[], p_staff uuid default 'c7000000-0000-0000-0000-0000000000aa')
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', 'c0000000-0000-0000-0000-000000000001', 'role', 'authenticated',
    'app_permissions', p_permissions, 'location_ids', array['*'], 'staff_id', p_staff
  )::text, true);
$$;

create or replace function pg_temp.client(p_id uuid)
returns public.clients language sql security definer as $$
  select * from public.clients where id = p_id;
$$;

create or replace function pg_temp.audit_count(p_id uuid)
returns bigint language sql security definer as $$
  select count(*) from public.audit_log where table_name = 'clients' and record_id = p_id;
$$;

-- ---------------------------------------------------------------------------
-- Phone normalization (same cases as src/sections/client/phone.test.js)
-- ---------------------------------------------------------------------------
select is(private.normalize_phone('03 123 456'), '+9613123456', 'mobile with trunk 0');
select is(private.normalize_phone('3123456'), '+9613123456', 'mobile without trunk 0');
select is(private.normalize_phone('70-123-456'), '+96170123456', '8-digit mobile with dashes');
select is(private.normalize_phone('81 123456'), '+96181123456', '81 mobile');
select is(private.normalize_phone('01 234 567'), '+9611234567', 'Beirut landline');
select is(private.normalize_phone('+961 3 123 456'), '+9613123456', '+961');
select is(private.normalize_phone('+961 03 123 456'), '+9613123456', '+961 with trunk 0');
select is(private.normalize_phone('00961 70 123 456'), '+96170123456', '00961');
select is(private.normalize_phone('96170123456'), '+96170123456', '961 without +');
select is(private.normalize_phone('+44 7700 900123'), '+447700900123', 'another country');
select is(private.normalize_phone('0033 6 12 34 56 78'), '+33612345678', '00 + another country');
select is(private.normalize_phone('12345'), null, 'too short');
select is(private.normalize_phone('70 123 4567'), null, 'too long for Lebanon');
select is(private.normalize_phone('call me'), null, 'not a number');
select is(private.normalize_phone('  '), null, 'blank');

-- ---------------------------------------------------------------------------
-- Fixtures (as the system)
-- ---------------------------------------------------------------------------
insert into public.client_tags (id, name, color) values
  ('c7100000-0000-0000-0000-000000000001', 'zz VIP', 'warning'),
  ('c7100000-0000-0000-0000-000000000002', 'zz Regular', 'info'),
  ('c7100000-0000-0000-0000-000000000003', 'zz Old tag', 'default');
update public.client_tags set deleted_at = now() where id = 'c7100000-0000-0000-0000-000000000003';

set local role authenticated;

-- ---------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------
select pg_temp.act_as('{clients.view}');
select throws_ok(
  $$ insert into public.clients (first_name) values ('zz Nope') $$,
  '42501', null, 'clients.view alone cannot create clients'
);

select pg_temp.act_as('{products.view}');
select is((select count(*) from public.client_tags where name like 'zz %'), 0::bigint,
  'no clients.view: tags are hidden');

-- the Staff role creates and edits clients
select pg_temp.act_as((select permissions from public.roles where key = 'staff'));

insert into public.clients (id, first_name, last_name, phone, email, sms_consent, tag_ids)
values ('c7000000-0000-0000-0000-000000000001', '  zz Mona ', ' Haddad ', '03 999 001', ' Mona@Example.COM ',
        true, array['c7100000-0000-0000-0000-000000000001'::uuid, 'c7100000-0000-0000-0000-000000000001'::uuid]);

select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).phone, '+9613999001', 'phone stored in E.164');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).full_name, 'zz Mona Haddad', 'names trimmed, full name set');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).email, 'mona@example.com', 'email trimmed and lowercased');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).tag_ids,
  array['c7100000-0000-0000-0000-000000000001'::uuid], 'duplicate tags dropped');
select ok((pg_temp.client('c7000000-0000-0000-0000-000000000001')).sms_consent_at is not null, 'SMS consent time stamped');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).sms_consent_by,
  'c7000000-0000-0000-0000-0000000000aa'::uuid, 'SMS consent given by the current staff member');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).whatsapp_consent_at, null, 'no WhatsApp consent, no stamp');
select ok((select search from public.clients where id = 'c7000000-0000-0000-0000-000000000001') like '%03999001%',
  'search covers the local phone format');
select is(
  (select count(*) from public.clients where search like '%' || '3999001' || '%' and first_name like 'zz %'),
  1::bigint, 'search finds the phone without the trunk 0');

select throws_ok(
  $$ insert into public.clients (first_name, sms_consent_at) values ('zz Forge', now() - interval '1 year') $$,
  '42501', null, 'consent stamps cannot be written by the app'
);
select throws_ok(
  $$ insert into public.clients (first_name, total_spent) values ('zz Rich', 1000) $$,
  '42501', null, 'stats cannot be written by the app'
);
select throws_ok(
  $$ update public.clients set visit_count = 9 where id = 'c7000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'stats cannot be updated by the app'
);

select throws_ok(
  $$ insert into public.clients (first_name, phone) values ('zz Twin', '+961 3 999 001') $$,
  '22023', 'zz Mona Haddad already has this phone number.', 'phone unique among live clients'
);
select throws_ok(
  $$ insert into public.clients (first_name, phone) values ('zz Bad', '12345') $$,
  '22023', null, 'unrecognized phone refused'
);
select throws_ok(
  $$ insert into public.clients (first_name, birth_day, birth_month) values ('zz Feb', 30, 2) $$,
  '22023', 'That birthday isn''t a real date.', 'impossible birthday refused'
);
select lives_ok(
  $$ insert into public.clients (id, first_name, phone, birth_day, birth_month)
     values ('c7000000-0000-0000-0000-000000000002', 'zz Leap', '70 999 002', 29, 2) $$,
  '29 February without a year is fine'
);
select throws_ok(
  $$ update public.clients set tag_ids = array['c7100000-0000-0000-0000-000000000003'::uuid]
      where id = 'c7000000-0000-0000-0000-000000000002' $$,
  '22023', null, 'a deleted tag cannot be assigned'
);

-- consent who/when follows changes only
select pg_temp.act_as((select permissions from public.roles where key = 'staff'), 'c7000000-0000-0000-0000-0000000000bb');
update public.clients set notes = 'zz likes oud', last_name = 'Haddad'
 where id = 'c7000000-0000-0000-0000-000000000001';
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).sms_consent_by,
  'c7000000-0000-0000-0000-0000000000aa'::uuid, 'unrelated edit keeps who gave consent');
update public.clients set sms_consent = false, whatsapp_consent = true
 where id = 'c7000000-0000-0000-0000-000000000001';
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).sms_consent_by,
  'c7000000-0000-0000-0000-0000000000bb'::uuid, 'withdrawing consent records who did it');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).whatsapp_consent_by,
  'c7000000-0000-0000-0000-0000000000bb'::uuid, 'WhatsApp consent records who gave it');

-- staff can't delete clients
select throws_ok(
  $$ update public.clients set deleted_at = now() where id = 'c7000000-0000-0000-0000-000000000002' $$,
  '42501', 'Missing permission: clients.delete', 'deleting needs clients.delete'
);

-- ---------------------------------------------------------------------------
-- Notes
-- ---------------------------------------------------------------------------
select pg_temp.act_as((select permissions from public.roles where key = 'staff'), 'c7000000-0000-0000-0000-0000000000aa');
insert into public.client_notes (id, client_id, body)
values ('c7200000-0000-0000-0000-000000000001', 'c7000000-0000-0000-0000-000000000001', '  zz Prefers mornings  ');
select is((select body from public.client_notes where id = 'c7200000-0000-0000-0000-000000000001'),
  'zz Prefers mornings', 'note trimmed');
select is((select staff_id from public.client_notes where id = 'c7200000-0000-0000-0000-000000000001'),
  'c7000000-0000-0000-0000-0000000000aa'::uuid, 'note author is the current staff member');
select is((select is_mine from public.client_note_list where id = 'c7200000-0000-0000-0000-000000000001'),
  true, 'note list marks my notes');

select pg_temp.act_as((select permissions from public.roles where key = 'staff'), 'c7000000-0000-0000-0000-0000000000bb');
select throws_ok(
  $$ update public.client_notes set body = 'zz rewritten' where id = 'c7200000-0000-0000-0000-000000000001' $$,
  '42501', 'Only the person who wrote a note can edit it.', 'others cannot edit a note'
);
select lives_ok(
  $$ update public.client_notes set is_pinned = true where id = 'c7200000-0000-0000-0000-000000000001' $$,
  'others can pin a note'
);
select throws_ok(
  $$ update public.client_notes set deleted_at = now() where id = 'c7200000-0000-0000-0000-000000000001' $$,
  '42501', 'Missing permission: clients.delete', 'deleting a note needs clients.delete'
);

select pg_temp.act_as('{products.view}');
select is((select count(*) from public.client_note_list where client_id = 'c7000000-0000-0000-0000-000000000001'),
  0::bigint, 'note list hidden without clients.view');

-- ---------------------------------------------------------------------------
-- Stats ledger and cache
-- ---------------------------------------------------------------------------
reset role;

create temp table zz_before as
select pg_temp.audit_count(id) as audits, updated_at from public.clients
 where id = 'c7000000-0000-0000-0000-000000000001';

select private.apply_client_sale('c7000000-0000-0000-0000-000000000001', 'c7300000-0000-0000-0000-000000000001',
  100, '2026-01-10 10:00+02');
select private.apply_client_sale('c7000000-0000-0000-0000-000000000001', 'c7300000-0000-0000-0000-000000000002',
  50, '2026-03-05 18:00+02');

select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).visit_count, 2, 'two visits');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).total_spent, 150.0000, 'spent 150');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).avg_ticket, 75.0000, 'average ticket 75');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).first_visit_at, '2026-01-10 10:00+02'::timestamptz, 'first visit');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).last_visit_at, '2026-03-05 18:00+02'::timestamptz, 'last visit');
select is(pg_temp.audit_count('c7000000-0000-0000-0000-000000000001'), (select audits from zz_before),
  'stat updates are not audited');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).updated_at, (select updated_at from zz_before),
  'stat updates do not count as an edit');

select throws_ok(
  $$ select private.apply_client_sale('c7000000-0000-0000-0000-000000000001', 'c7300000-0000-0000-0000-000000000002', 50) $$,
  '22023', 'This sale is already counted for this client.', 'a sale counts once'
);

select private.apply_client_refund('c7000000-0000-0000-0000-000000000001', 'c7300000-0000-0000-0000-000000000001',
  'c7400000-0000-0000-0000-000000000001', 30, '2026-03-06 10:00+02');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).total_spent, 120.0000, 'refund lowers net spend');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).total_refunded, 30.0000, 'refund counted');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).visit_count, 2, 'a refund is not a visit');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).avg_ticket, 75.0000, 'average ticket is before refunds');
select throws_ok(
  $$ select private.apply_client_refund('c7000000-0000-0000-0000-000000000001', 'c7300000-0000-0000-0000-000000000001',
       'c7400000-0000-0000-0000-000000000002', 80) $$,
  '22023', null, 'cannot refund more than the sale'
);
select throws_ok(
  $$ select private.apply_client_refund('c7000000-0000-0000-0000-000000000001', 'c7300000-0000-0000-0000-000000000001',
       'c7400000-0000-0000-0000-000000000001', 5) $$,
  '22023', 'This refund is already counted.', 'a refund counts once'
);

-- void the March sale: back to one visit
select private.reverse_client_sale('c7000000-0000-0000-0000-000000000001', 'c7300000-0000-0000-0000-000000000002');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).visit_count, 1, 'voided sale removes the visit');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).total_spent, 70.0000, 'and its amount');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).last_visit_at, '2026-01-10 10:00+02'::timestamptz,
  'last visit falls back to the earlier sale');
select throws_ok(
  $$ select private.reverse_client_sale('c7000000-0000-0000-0000-000000000001', 'c7300000-0000-0000-0000-000000000002') $$,
  '22023', null, 'a sale is reversed once'
);

-- the ledger is append-only and private
select throws_ok(
  $$ update private.client_activity set spent = 0 where client_id = 'c7000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'ledger rows cannot change'
);

-- rebuild fixes a broken cache; only admins may run it
select set_config('shiftpos.client_stats', 'on', true);
update public.clients set total_spent = 999, visit_count = 9 where id = 'c7000000-0000-0000-0000-000000000001';
select set_config('shiftpos.client_stats', 'off', true);

set local role authenticated;
select pg_temp.act_as((select permissions from public.roles where key = 'manager'));
select throws_ok($$ select public.rebuild_client_stats() $$, '42501', null, 'managers cannot rebuild stats');
select pg_temp.act_as('{*}');
select is(public.rebuild_client_stats('c7000000-0000-0000-0000-000000000001'), 1, 'rebuild fixes one client');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).total_spent, 70.0000, 'spent rebuilt from the ledger');
select is((pg_temp.client('c7000000-0000-0000-0000-000000000001')).visit_count, 1, 'visits rebuilt from the ledger');

-- private hooks are not callable from the app
select throws_ok(
  $$ select private.apply_client_sale('c7000000-0000-0000-0000-000000000002', gen_random_uuid(), 10) $$,
  '42501', null, 'the app cannot post client sales'
);

-- ---------------------------------------------------------------------------
-- Deleted clients: phone freed, stats caught up on restore
-- ---------------------------------------------------------------------------
select pg_temp.act_as((select permissions from public.roles where key = 'manager'));
update public.clients set deleted_at = now() where id = 'c7000000-0000-0000-0000-000000000002';
select lives_ok(
  $$ insert into public.clients (id, first_name, phone)
     values ('c7000000-0000-0000-0000-000000000003', 'zz Newcomer', '70999002') $$,
  'a deleted client''s phone can be reused'
);
select throws_ok(
  $$ update public.clients set deleted_at = null where id = 'c7000000-0000-0000-0000-000000000002' $$,
  '22023', 'zz Newcomer already has this phone number.', 'restoring is refused when the phone was taken meanwhile'
);

reset role;
select throws_ok(
  $$ select private.apply_client_sale('c7000000-0000-0000-0000-000000000002', gen_random_uuid(), 10) $$,
  '22023', null, 'no new sales on a deleted client'
);
-- a sale counted before deletion, refunded while deleted
select private.apply_client_sale('c7000000-0000-0000-0000-000000000003', 'c7300000-0000-0000-0000-000000000009', 40);
update public.clients set phone = null where id = 'c7000000-0000-0000-0000-000000000003';
update public.clients set deleted_at = now() where id = 'c7000000-0000-0000-0000-000000000003';
select private.apply_client_refund('c7000000-0000-0000-0000-000000000003', 'c7300000-0000-0000-0000-000000000009',
  'c7400000-0000-0000-0000-000000000009', 15);
select is((pg_temp.client('c7000000-0000-0000-0000-000000000003')).total_refunded, 0.0000,
  'a deleted client''s cache waits');

set local role authenticated;
select pg_temp.act_as((select permissions from public.roles where key = 'manager'));
update public.clients set deleted_at = null where id = 'c7000000-0000-0000-0000-000000000003';
select is((pg_temp.client('c7000000-0000-0000-0000-000000000003')).total_refunded, 15.0000,
  'restoring catches the stats up');

select * from finish();
rollback;
