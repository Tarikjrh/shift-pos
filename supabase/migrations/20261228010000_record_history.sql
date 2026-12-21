-- =============================================================================
-- Phase 10: History tab through record_history()
--
-- Since 20261228000000_security_hardening, each audit row is checked against the rules of
-- the table it came from (private.can_see_audit_row), and RLS runs that check before any
-- filter it can't trust. The History tab used to filter related rows on
-- `new_data ->> column` (e.g. a product's variants by product_id), which Postgres may only
-- apply after the policy, so the check ran on every audit row of the related tables.
--
-- record_history() looks up the related records' ids first (in their own tables, as the
-- caller, so RLS applies there too) and then reads the audit log by (table_name, record_id)
-- through its index; the policy only sees the record's own rows.
-- =============================================================================

create or replace function public.record_history(
  p_table text,
  p_id uuid,
  p_related jsonb default '[]',
  p_offset integer default 0,
  p_limit integer default 25
)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_targets jsonb := '[]';
  v_rel jsonb;
  v_table text;
  v_column text;
  v_values uuid[];
  v_ids uuid[];
  v_result jsonb;
begin
  perform private.require_permission('audit.view');

  if p_table is null or p_id is null then
    raise exception using errcode = '22023', message = 'Which record?';
  end if;
  p_offset := greatest(coalesce(p_offset, 0), 0);
  p_limit := least(greatest(coalesce(p_limit, 25), 1), 100);

  v_targets := jsonb_build_array(jsonb_build_object('t', p_table, 'ids', jsonb_build_array(p_id)));

  for v_rel in select * from jsonb_array_elements(coalesce(p_related, '[]'))
  loop
    v_table := v_rel ->> 'table';
    v_column := v_rel ->> 'column';
    select coalesce(array_agg(x::uuid), '{}') into v_values
      from jsonb_array_elements_text(coalesce(v_rel -> 'values', '[]')) x
     where x ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
    continue when cardinality(v_values) = 0;

    -- only audited tables, by a uuid column they have
    if not exists (select 1 from pg_trigger t
                    where t.tgrelid = to_regclass(format('public.%I', v_table)) and t.tgname = 'tg_zz_audit')
       or not exists (select 1 from pg_attribute a
                       where a.attrelid = to_regclass(format('public.%I', v_table)) and a.attname = v_column
                         and a.atttypid = 'uuid'::regtype and not a.attisdropped) then
      raise exception using errcode = '22023', message = format('No history for %s.%s', v_table, v_column);
    end if;

    execute format('select coalesce(array_agg(t.id), ''{}'') from public.%I t where t.%I = any($1)', v_table, v_column)
       into v_ids
      using v_values;
    if cardinality(v_ids) > 0 then
      v_targets := v_targets || jsonb_build_array(jsonb_build_object('t', v_table, 'ids', to_jsonb(v_ids)));
    end if;
  end loop;

  with hits as (
    select a.id, a.created_at, a.table_name, a.record_id, a.action, a.changed_fields, a.old_data, a.new_data,
           a.actor_id, a.staff_id, a.actor_role, a.device_id, a.location_id, a.via
      from jsonb_array_elements(v_targets) t
      cross join lateral (
        select * from public.audit_log l
         where l.table_name = t ->> 't'
           and l.record_id = any (array(select jsonb_array_elements_text(t -> 'ids'))::uuid[])
      ) a
  )
  select jsonb_build_object(
    'total', (select count(*) from hits),
    'rows', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc, p.id desc)
                        from (select * from hits order by created_at desc, id desc
                               offset p_offset limit p_limit) p), '[]'))
    into v_result;

  return v_result;
end;
$$;

revoke all on function public.record_history(text, uuid, jsonb, integer, integer) from public, anon;
grant execute on function public.record_history(text, uuid, jsonb, integer, integer) to authenticated;
