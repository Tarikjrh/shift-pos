-- Rules every database function must follow to work through the Supabase API.
begin;

create extension if not exists pgtap with schema extensions;

select plan(2);

-- Supabase loads `safeupdate` for API requests: UPDATE/DELETE without WHERE fail
-- there ("UPDATE requires a WHERE clause"), even though they work in tests and
-- migrations. Scan our functions' bodies for such statements.
select is(
  (select array_agg(distinct p.proname::text order by p.proname::text)
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     cross join lateral regexp_split_to_table(p.prosrc, ';') as stmt
    where n.nspname in ('public', 'private')
      and stmt ~* '\mupdate\s+[a-z_.]+\s+set\M'
      and stmt !~* '\mwhere\M'),
  null,
  'no function runs UPDATE without WHERE'
);

select is(
  (select array_agg(distinct p.proname::text order by p.proname::text)
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     cross join lateral regexp_split_to_table(p.prosrc, ';') as stmt
    where n.nspname in ('public', 'private')
      and stmt ~* '\mdelete\s+from\M'
      and stmt !~* '\mwhere\M'),
  null,
  'no function runs DELETE without WHERE'
);

select * from finish();
rollback;
