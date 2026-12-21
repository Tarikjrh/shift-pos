-- =============================================================================
-- Phase 10: app errors, kept in each tenant's own database
--
-- The app reports unexpected errors (crashes, failed requests that aren't the user's doing)
-- to Sentry, when the build has a DSN, and here, when someone is signed in. Here they stay
-- with the tenant: the owner sees them in Settings > App errors (audit.view), and
-- `yarn tenants:status` counts the last day's.
--
-- app_errors is a log (like sign_ins): written only by log_app_error(), never edited by
-- users, not soft-deleted. The same error from the same person within an hour adds to the
-- row's `occurrences` instead of a new row, and a person can add at most 30 rows a minute,
-- so a loop in the app can't fill the table.
-- =============================================================================

create table public.app_errors (
  id uuid primary key default gen_random_uuid(),
  fingerprint text not null check (length(fingerprint) between 1 and 64),
  source text not null check (source in ('web', 'desktop', 'desktop-main')),
  kind text check (length(kind) <= 100),
  message text not null check (length(message) <= 1000),
  stack text check (length(stack) <= 8000),
  route text check (length(route) <= 300),
  release text check (length(release) <= 50),
  user_agent text check (length(user_agent) <= 300),
  context jsonb not null default '{}' check (pg_column_size(context) <= 4096),
  user_id uuid,
  staff_id uuid references public.staff (id),
  device_id text check (length(device_id) <= 100),
  location_id uuid references public.locations (id),
  occurrences integer not null default 1,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

comment on table public.app_errors is
  'Unexpected app errors reported by signed-in users (log). Written only by log_app_error().';

create index app_errors_recent_idx on public.app_errors (last_seen_at desc);
create index app_errors_repeat_idx on public.app_errors (user_id, fingerprint, last_seen_at desc);

alter table public.app_errors enable row level security;

create policy app_errors_select on public.app_errors
  for select to authenticated
  using (private.has_permission('audit.view'));

revoke all on public.app_errors from anon, authenticated;
grant select on public.app_errors to authenticated;

-- -----------------------------------------------------------------------------

-- p: { fingerprint, source, kind, message, stack, route, release, user_agent, context }
-- Returns { ok, id, occurrences } or { ok: false, reason } (never raises for bad input: a
-- broken error report must not cause another error report).
create or replace function public.log_app_error(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_fingerprint text := left(nullif(trim(p ->> 'fingerprint'), ''), 64);
  v_message text := left(nullif(trim(p ->> 'message'), ''), 1000);
  v_source text := p ->> 'source';
  v_context jsonb := case when jsonb_typeof(p -> 'context') = 'object' then p -> 'context' else '{}' end;
  v_location uuid;
  v_row public.app_errors;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  if v_fingerprint is null or v_message is null or v_source not in ('web', 'desktop', 'desktop-main') then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if pg_column_size(v_context) > 4096 then
    v_context := jsonb_build_object('truncated', true);
  end if;

  -- the same error from the same person within an hour: count it
  update public.app_errors
     set occurrences = occurrences + 1,
         last_seen_at = now(),
         route = coalesce(left(p ->> 'route', 300), route),
         context = v_context
   where id = (select e.id from public.app_errors e
                where e.user_id = v_uid and e.fingerprint = v_fingerprint
                  and e.last_seen_at > now() - interval '1 hour'
                order by e.last_seen_at desc
                limit 1)
  returning * into v_row;
  if found then
    return jsonb_build_object('ok', true, 'id', v_row.id, 'occurrences', v_row.occurrences);
  end if;

  if (select count(*) from public.app_errors e
       where e.user_id = v_uid and e.first_seen_at > now() - interval '1 minute') >= 30 then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;

  begin
    v_location := nullif(private.request_header('x-location-id'), '')::uuid;
  exception when others then
    v_location := null;
  end;
  if v_location is not null and not exists (select 1 from public.locations where id = v_location) then
    v_location := null;
  end if;

  insert into public.app_errors (fingerprint, source, kind, message, stack, route, release, user_agent,
                                 context, user_id, staff_id, device_id, location_id)
  values (v_fingerprint, v_source, left(p ->> 'kind', 100), v_message, left(p ->> 'stack', 8000),
          left(p ->> 'route', 300), left(p ->> 'release', 50), left(p ->> 'user_agent', 300), v_context,
          v_uid, private.current_staff_id(), left(private.request_header('x-device-id'), 100), v_location)
  returning * into v_row;

  return jsonb_build_object('ok', true, 'id', v_row.id, 'occurrences', v_row.occurrences);
end;
$$;

revoke all on function public.log_app_error(jsonb) from public, anon;
grant execute on function public.log_app_error(jsonb) to authenticated;

-- -----------------------------------------------------------------------------

-- The Settings > App errors list: errors with the person's and store's names.
create view public.app_error_list
with (security_barrier)
as
select e.id, e.fingerprint, e.source, e.kind, e.message, e.stack, e.route, e.release, e.user_agent,
       e.context, e.staff_id, s.display_name as staff_name, e.device_id, e.location_id,
       l.name as location_name, e.occurrences, e.first_seen_at, e.last_seen_at,
       concat_ws(' ', e.message, e.kind, e.route, s.display_name) as search
  from public.app_errors e
  left join public.staff s on s.id = e.staff_id
  left join public.locations l on l.id = e.location_id
 where private.has_permission('audit.view');

revoke all on public.app_error_list from anon, authenticated;
grant select on public.app_error_list to authenticated;
