-- Phase 10: security rules over the whole schema. These hold for every table, view and
-- function, including the ones added later: a new object that breaks a rule fails here.
-- (Who may see what, role by role, is in 95_roles_security.test.sql.)
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

select is(
  (select array_agg(c.relname::text order by c.relname) from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity),
  null,
  'every public table has row level security on'
);

-- The non-negotiable: soft delete + audit trail. Only append-only ledgers and the lines of
-- immutable documents are exempt (they are never edited or deleted).
select is(
  (select array_agg(c.relname::text order by c.relname) from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      and c.relname not in ('audit_log', 'sign_ins', 'app_errors', 'permissions', 'stock_movements', 'commission_entries',
                            'register_cash_movements', 'sale_items', 'sale_payments', 'sale_change',
                            'sale_revisions', 'refund_items', 'refund_payments')
      and not (exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'deleted_at' and not a.attisdropped)
               and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'deleted_by' and not a.attisdropped)
               and exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'tg_zz_audit'))),
  null,
  'every table has deleted_at / deleted_by and the audit trigger (ledgers excepted)'
);

select is(
  (select array_agg(tablename || '.' || policyname order by tablename, policyname) from pg_policies
    where schemaname = 'public' and not (roles <@ array['authenticated', 'supabase_auth_admin']::name[])),
  null,
  'policies are only for signed-in users (and the auth hook), never anon or PUBLIC'
);

select is(
  (select array_agg(tablename || '.' || policyname order by tablename, policyname) from pg_policies
    where schemaname = 'public' and cmd in ('DELETE', 'ALL') and 'authenticated' = any(roles)),
  null,
  'no delete policies: nothing is hard-deleted'
);

select is(
  (select array_agg(c.relname::text order by c.relname) from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
      and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert')
           or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete')
           or has_table_privilege('anon', c.oid, 'truncate') or has_any_column_privilege('anon', c.oid, 'select'))),
  null,
  'anon (signed out) has no rights on any public table or view'
);

select is(
  (select array_agg(c.relname::text order by c.relname) from pg_sequence s join pg_class c on c.oid = s.seqrelid
    where c.relnamespace = 'public'::regnamespace
      and (has_sequence_privilege('anon', c.oid, 'usage') or has_sequence_privilege('anon', c.oid, 'select'))),
  null,
  'anon has no rights on sequences'
);

select is(
  (select array_agg(c.relname::text order by c.relname) from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
      and (has_table_privilege('authenticated', c.oid, 'delete') or has_table_privilege('authenticated', c.oid, 'truncate'))),
  null,
  'signed-in users can''t DELETE or TRUNCATE any table'
);

select is(
  (select array_agg(c.relname::text order by c.relname) from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
      and (has_table_privilege('authenticated', c.oid, 'insert') or has_table_privilege('authenticated', c.oid, 'update')
           or has_table_privilege('authenticated', c.oid, 'delete'))),
  null,
  'views are read-only for signed-in users'
);

-- Views that run as their owner skip the tables' RLS, so they must filter rows themselves.
select is(
  (select array_agg(c.relname::text order by c.relname) from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
      and has_table_privilege('authenticated', c.oid, 'select')
      and not coalesce(c.reloptions::text, '') ~ 'security_invoker=(true|on)'
      and pg_get_viewdef(c.oid) !~ 'private\.(has_permission|can_see_\w+|has_location_access)\('),
  null,
  'views that bypass RLS check permissions themselves'
);

-- Hidden columns (costs) stay hidden from the API
select ok(
  not has_column_privilege('authenticated', 'public.product_variants', 'cost', 'select')
  and not has_column_privilege('authenticated', 'public.sale_items', 'unit_cost', 'select')
  and not has_column_privilege('authenticated', 'public.supplier_variants', 'last_cost', 'select')
  and not has_any_column_privilege('authenticated', 'public.purchase_order_items', 'select')
  and not has_any_column_privilege('authenticated', 'public.purchase_receipt_items', 'select')
  and not has_any_column_privilege('authenticated', 'public.purchase_return_items', 'select'),
  'cost columns can''t be selected by signed-in users'
);

select ok(
  not has_any_column_privilege('authenticated', 'public.stock_movements', 'insert')
  and not has_any_column_privilege('authenticated', 'public.stock_levels', 'insert')
  and not has_any_column_privilege('authenticated', 'public.stock_levels', 'update')
  and not has_any_column_privilege('authenticated', 'public.sales', 'insert')
  and not has_any_column_privilege('authenticated', 'public.sales', 'update')
  and not has_any_column_privilege('authenticated', 'public.sale_payments', 'insert')
  and not has_any_column_privilege('authenticated', 'public.refunds', 'insert')
  and not has_any_column_privilege('authenticated', 'public.commission_entries', 'insert')
  and not has_any_column_privilege('authenticated', 'public.payroll_lines', 'update')
  and not has_any_column_privilege('authenticated', 'public.expenses', 'insert')
  and not has_any_column_privilege('authenticated', 'public.expenses', 'update')
  and not has_any_column_privilege('authenticated', 'public.audit_log', 'insert'),
  'money and stock tables are written only by server functions'
);

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

select is(
  (select array_agg(n.nspname || '.' || p.proname order by n.nspname, p.proname) from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prosecdef
      and not coalesce('search_path=""' = any(p.proconfig), false)),
  null,
  'every SECURITY DEFINER function pins search_path to empty'
);

select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')),
  array['get_public_branding', 'setup_status', 'till_info', 'till_time_clock'],
  'signed out, only branding, setup status, the till''s staff list and the time clock can be called'
);

select ok(
  not has_schema_privilege('anon', 'private', 'usage'),
  'anon can''t use the private schema'
);

-- A SECURITY DEFINER function in private runs as its owner; signed-in users get EXECUTE on
-- one only when code that runs as them (an RLS policy, a view, a non-definer function or
-- trigger) calls it. The rest are internals for other definer functions (PIN lookups, till
-- tokens, approvals, report builders...).
select is(
  (with caller_code as (
     select coalesce(qual, '') || ' ' || coalesce(with_check, '') as body from pg_policies
     union all select definition from pg_views where schemaname in ('public', 'private', 'storage')
     union all select p.prosrc from pg_proc p
      where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and not p.prosecdef
   )
   select array_agg(p.proname::text order by p.proname) from pg_proc p
    where p.pronamespace = 'private'::regnamespace and p.prosecdef
      and has_function_privilege('authenticated', p.oid, 'execute')
      and not exists (select 1 from caller_code c where c.body ~ ('private\.' || p.proname || '\M'))),
  null,
  'private SECURITY DEFINER internals are not executable by signed-in users'
);

select ok(
  not has_function_privilege('authenticated', 'public.custom_access_token_hook(jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.custom_access_token_hook(jsonb)', 'execute')
  and has_function_privilege('supabase_auth_admin', 'public.custom_access_token_hook(jsonb)', 'execute'),
  'only Supabase Auth runs the access token hook'
);

-- ---------------------------------------------------------------------------
-- Storage
-- ---------------------------------------------------------------------------

select is(
  (select array_agg(policyname::text order by policyname) from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and cmd <> 'SELECT'
      and not (roles = array['authenticated']::name[]
               and coalesce(qual, with_check, '') ~ 'private\.has_permission\(')),
  null,
  'uploads (branding, product pictures) need a signed-in user with a permission'
);

select * from finish();
rollback;
