-- One read-only query for `yarn tenants:status`: migration level, a fingerprint of the schema
-- (per kind of object, so drift can be located) and a few facts about the business.
-- Objects in public and private (+ storage policies); extension-owned objects are left out.
with fns as (
  select p.oid, n.nspname, p.oid::regprocedure::text as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private') and p.prokind in ('f', 'p')
     and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
),
rels as (
  select c.oid, n.nspname, c.relname, c.relkind, c.relacl, c.reloptions
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'private') and c.relkind in ('r', 'p', 'v', 'm', 'S')
     and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
),
parts as (
  select 'functions' as kind,
         md5(coalesce(string_agg(pg_get_functiondef(f.oid), E'\n' order by f.sig), '')) as hash
    from fns f
  union all
  select 'tables',
         md5(coalesce(string_agg(format('%s.%s.%s %s %s %s', r.nspname, r.relname, a.attname,
                                        format_type(a.atttypid, a.atttypmod), a.attnotnull,
                                        pg_get_expr(ad.adbin, ad.adrelid)),
                                 E'\n' order by r.nspname, r.relname, a.attnum), ''))
    from rels r
    join pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
    left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
   where r.relkind in ('r', 'p')
  union all
  select 'views',
         md5(coalesce(string_agg(format('%s.%s %s %s', r.nspname, r.relname, r.reloptions, pg_get_viewdef(r.oid)),
                                 E'\n' order by r.nspname, r.relname), ''))
    from rels r where r.relkind in ('v', 'm')
  union all
  select 'constraints',
         md5(coalesce(string_agg(format('%s %s %s', c.conrelid::regclass, c.conname, pg_get_constraintdef(c.oid)),
                                 E'\n' order by c.conrelid::regclass::text, c.conname), ''))
    from pg_constraint c join rels r on r.oid = c.conrelid
  union all
  select 'indexes',
         md5(coalesce(string_agg(indexdef, E'\n' order by schemaname, tablename, indexname), ''))
    from pg_indexes where schemaname in ('public', 'private')
  union all
  select 'triggers',
         md5(coalesce(string_agg(pg_get_triggerdef(t.oid), E'\n' order by t.tgrelid::regclass::text, t.tgname), ''))
    from pg_trigger t join rels r on r.oid = t.tgrelid
   where not t.tgisinternal
  union all
  select 'policies',
         md5(coalesce(string_agg(format('%s.%s %s %s %s %s %s', schemaname, tablename, policyname, cmd, roles,
                                        qual, with_check),
                                 E'\n' order by schemaname, tablename, policyname), ''))
    from pg_policies where schemaname in ('public', 'private', 'storage')
  union all
  select 'grants',
         md5(coalesce((select string_agg(format('%s.%s %s', nspname, relname, relacl), E'\n' order by nspname, relname)
                         from rels), '')
             || coalesce((select string_agg(format('%s %s', f.sig, p.proacl), E'\n' order by f.sig)
                            from fns f join pg_proc p on p.oid = f.oid), '')
             || coalesce((select string_agg(format('%s %s', nspname, nspacl), E'\n' order by nspname)
                            from pg_namespace where nspname in ('public', 'private')), ''))
)
select json_build_object(
  'versions', (select coalesce(json_agg(version order by version), '[]') from supabase_migrations.schema_migrations),
  'schema', (select json_object_agg(kind, left(hash, 10)) from parts),
  'postgres', current_setting('server_version'),
  'db_size', pg_size_pretty(pg_database_size(current_database())),
  'business', (select name from public.business where singleton),
  'set_up', (select exists (select 1 from public.staff s join public.roles r on r.id = s.role_id
                             where r.key = 'admin' and s.status = 'active' and s.deleted_at is null)),
  'active_staff', (select count(*) from public.staff where status = 'active' and deleted_at is null),
  'last_sale', (select max(completed_at) from public.sales where status <> 'held')
) as report
