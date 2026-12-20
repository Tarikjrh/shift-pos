-- =============================================================================
-- Shift POS: phase 4 — clients (see PLAN.md §7 "Clients", §9 "Walk-in vs client")
--
-- * clients: name, phone (the till lookup: normalized to E.164, Lebanese by
--   default, unique among live clients), email, birthday (day + month, year
--   optional), preferred language, notes, marketing consent per channel
--   (SMS / WhatsApp / email; the database stamps who and when it last changed)
--   and tags (tag_ids, so tag changes show in the client's own history).
-- * client_tags: named, coloured tags. Deleting a tag hides it; clients keep
--   the id, so restoring the tag brings the assignments back.
-- * client_notes: timestamped notes written by staff (author-only edits).
--
-- Stats cached on the client row, in the base currency: total_spent (net of
-- voids and refunds), total_refunded, visit_count, avg_ticket (sales after
-- voids / visits, before refunds), first_visit_at, last_visit_at.
-- The source of truth is the append-only ledger private.client_activity, fed by
-- the sale functions (phase 5) through:
--   private.apply_client_sale(client, sale, amount_base, at)
--   private.reverse_client_sale(client, sale)                (void / sale moved to another client)
--   private.apply_client_refund(client, sale, refund, amount_base, at)
-- Each call recomputes that client's cache from the ledger. Stat-only updates
-- aren't audited and don't change updated_at/by. public.rebuild_client_stats()
-- (admin) recomputes every cache. Deleted clients keep getting ledger rows but
-- their cache is refreshed when they are restored.
--
-- Permissions: clients.view (see), clients.manage (create / edit / tag / notes),
-- clients.delete (delete and restore clients, tags and notes).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Phone numbers
--
-- Lebanese numbers by default: 03 123 456 / 3 123 456 (7 digits: mobile 3,
-- landlines 1, 4–9), 70 123 456 (8 digits: mobiles 7x, 8x), with or without
-- +961 / 00961 / 961 and a trunk 0. Other countries need + or 00.
-- Returns E.164 (+9613123456), or null when empty or not a phone number.
-- Mirrored in src/sections/client/phone.js (same test cases).
-- -----------------------------------------------------------------------------

create or replace function private.normalize_phone(p_input text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_text text := trim(coalesce(p_input, ''));
  v_digits text;
  v_international boolean;
  v_national text;
begin
  if v_text = '' or v_text ~ '[^0-9+()./ -]' or v_text ~ '.\+' then
    return null;
  end if;

  v_digits := regexp_replace(v_text, '[^0-9]', '', 'g');
  v_international := left(v_text, 1) = '+';
  if not v_international and left(v_digits, 2) = '00' then
    v_digits := substr(v_digits, 3);
    v_international := true;
  end if;

  if v_digits like '961%' and (v_international or length(v_digits) between 10 and 12) then
    v_national := substr(v_digits, 4);
  elsif v_international then
    -- another country: keep it as typed (E.164 is 8 to 15 digits, no leading 0)
    return case when v_digits ~ '^[1-9][0-9]{7,14}$' then '+' || v_digits end;
  else
    v_national := v_digits;
  end if;

  v_national := regexp_replace(v_national, '^0', '');  -- trunk prefix: 03 123 456, +961 03…
  if v_national ~ '^[1-9][0-9]{6}$' or v_national ~ '^[78][0-9]{7}$' then
    return '+961' || v_national;
  end if;
  return null;
end;
$$;

-- Lowercase text the client search runs on: names, email, phone in E.164 and
-- the national forms people type (3123456, 03123456).
create or replace function private.client_search_text(
  p_first_name text, p_last_name text, p_email text, p_phone text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(concat_ws(' ',
    p_first_name, p_last_name, p_email, p_phone,
    case when p_phone like '+961%' then substr(p_phone, 5) end,
    case when p_phone like '+961%' then '0' || substr(p_phone, 5) end));
$$;

grant execute on function private.normalize_phone(text) to authenticated;

-- -----------------------------------------------------------------------------
-- Tags
-- -----------------------------------------------------------------------------

create table public.client_tags (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 40),
  color text not null default 'default'
    check (color in ('default', 'primary', 'secondary', 'info', 'success', 'warning', 'error'))
);

select private.enable_standard_features('public.client_tags', 'clients');

create unique index client_tags_name_unique on public.client_tags (lower(name)) where deleted_at is null;

create or replace function private.tg_client_tags_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.name := trim(new.name);
  return new;
end;
$$;

create trigger tg_10_client_tags_guard
  before insert or update on public.client_tags
  for each row execute function private.tg_client_tags_guard();

create policy client_tags_select on public.client_tags
  for select to authenticated using (private.has_permission('clients.view'));
create policy client_tags_insert on public.client_tags
  for insert to authenticated with check (private.has_permission('clients.manage'));
create policy client_tags_update on public.client_tags
  for update to authenticated
  using (private.has_permission('clients.manage') or private.has_permission('clients.delete'))
  with check (private.has_permission('clients.manage') or private.has_permission('clients.delete'));

revoke all on public.client_tags from anon;

-- -----------------------------------------------------------------------------
-- Clients
-- -----------------------------------------------------------------------------

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  first_name text not null check (length(trim(first_name)) between 1 and 80),
  last_name text check (length(last_name) <= 80),
  -- E.164, set by the trigger from whatever was typed
  phone text check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  email text check (length(email) <= 200),
  birth_day smallint check (birth_day between 1 and 31),
  birth_month smallint check (birth_month between 1 and 12),
  birth_year smallint check (birth_year between 1900 and 2100),
  -- receipts and messages; null = the business's language
  language text check (language in ('en', 'ar', 'fr')),
  notes text check (length(notes) <= 2000),
  tag_ids uuid[] not null default '{}',

  -- marketing consent per channel; *_at / *_by (staff) = when it last changed
  sms_consent boolean not null default false,
  sms_consent_at timestamptz,
  sms_consent_by uuid,
  whatsapp_consent boolean not null default false,
  whatsapp_consent_at timestamptz,
  whatsapp_consent_by uuid,
  email_consent boolean not null default false,
  email_consent_at timestamptz,
  email_consent_by uuid,

  -- stats cache (base currency), kept from private.client_activity
  total_spent numeric(20, 4) not null default 0,
  total_refunded numeric(20, 4) not null default 0,
  visit_count integer not null default 0,
  avg_ticket numeric(20, 4),
  first_visit_at timestamptz,
  last_visit_at timestamptz,

  -- set by the trigger
  full_name text not null default '',
  search text not null default '',

  constraint clients_birthday_parts check (
    (birth_day is null) = (birth_month is null) and (birth_year is null or birth_day is not null)
  )
);

comment on column public.clients.total_spent is
  'Cache: net spend in the base currency (sales - voids - refunds). Rebuild with public.rebuild_client_stats().';

select private.enable_standard_features('public.clients', 'clients');
select private.set_audit_ignored_fields('public.clients',
  '{total_spent,total_refunded,visit_count,avg_ticket,first_visit_at,last_visit_at}');

create unique index clients_phone_unique on public.clients (phone)
  where deleted_at is null and phone is not null;
create index clients_search_trgm on public.clients using gin (search extensions.gin_trgm_ops)
  where deleted_at is null;
create index clients_tag_ids_idx on public.clients using gin (tag_ids) where deleted_at is null;
create index clients_full_name_idx on public.clients (lower(full_name)) where deleted_at is null;
create index clients_total_spent_idx on public.clients (total_spent) where deleted_at is null;
create index clients_visit_count_idx on public.clients (visit_count) where deleted_at is null;
create index clients_last_visit_idx on public.clients (last_visit_at) where deleted_at is null;
create index clients_birthday_idx on public.clients (birth_month, birth_day) where deleted_at is null;
create index clients_created_idx on public.clients (created_at) where deleted_at is null;

-- -----------------------------------------------------------------------------
-- Stats ledger (append-only)
-- -----------------------------------------------------------------------------

create table private.client_activity (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id),
  kind text not null check (kind in ('sale', 'sale_reversal', 'refund')),
  sale_id uuid not null,
  refund_id uuid,
  visits integer not null,          -- +1 sale, -1 reversal, 0 refund
  spent numeric(20, 4) not null,    -- base currency: + sale, - reversal, - refund
  refunded numeric(20, 4) not null, -- base currency: + refund
  occurred_at timestamptz not null, -- when the sale / refund happened
  recorded_at timestamptz not null default now(),
  staff_id uuid,
  check ((kind = 'refund') = (refund_id is not null))
);

create index client_activity_client_idx on private.client_activity (client_id);
create index client_activity_sale_idx on private.client_activity (sale_id);
create unique index client_activity_refund_unique on private.client_activity (refund_id)
  where refund_id is not null;

create trigger client_activity_immutable
  before update or delete on private.client_activity
  for each row execute function private.tg_immutable();

-- The stats of one client, computed from the ledger.
create or replace function private.client_stats(p_client_id uuid)
returns table (
  total_spent numeric, total_refunded numeric, visit_count integer, avg_ticket numeric,
  first_visit_at timestamptz, last_visit_at timestamptz
)
language sql
stable
set search_path = ''
as $$
  with per_sale as (
    select a.sale_id,
           sum(a.visits) as visits,
           sum(a.spent) filter (where a.kind <> 'refund') as sold,
           min(a.occurred_at) filter (where a.kind = 'sale') as at
      from private.client_activity a
     where a.client_id = p_client_id
     group by a.sale_id
  ), totals as (
    select coalesce(sum(a.spent), 0) as spent, coalesce(sum(a.refunded), 0) as refunded
      from private.client_activity a
     where a.client_id = p_client_id
  )
  select t.spent,
         t.refunded,
         coalesce((select sum(ps.visits) from per_sale ps), 0)::integer,
         (select round(sum(ps.sold) / nullif(sum(ps.visits), 0), 4) from per_sale ps where ps.visits > 0),
         (select min(ps.at) from per_sale ps where ps.visits > 0),
         (select max(ps.at) from per_sale ps where ps.visits > 0)
    from totals t;
$$;

-- -----------------------------------------------------------------------------
-- Client trigger: normalize, validate, stamp consent, guard the stats cache
-- -----------------------------------------------------------------------------

create or replace function private.client_phone_owner(p_phone text, p_exclude uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select full_name from public.clients
   where phone = p_phone and deleted_at is null and id is distinct from p_exclude
   limit 1;
$$;

create or replace function private.tg_clients_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stats_refresh boolean := coalesce(current_setting('shiftpos.client_stats', true), '') = 'on';
  v_staff uuid := private.current_staff_id();
  v_typed_phone text := nullif(trim(new.phone), '');
  v_owner text;
  v_last_day integer;
  v_restoring boolean := tg_op = 'UPDATE' and old.deleted_at is not null and new.deleted_at is null;
  r record;
begin
  -- the stats cache changes only through private.refresh_client_stats() (or a restore, below)
  if tg_op = 'INSERT' then
    if not v_stats_refresh then
      new.total_spent := 0;
      new.total_refunded := 0;
      new.visit_count := 0;
      new.avg_ticket := null;
      new.first_visit_at := null;
      new.last_visit_at := null;
    end if;
  elsif not v_stats_refresh
    and (new.total_spent, new.total_refunded, new.visit_count, new.avg_ticket,
         new.first_visit_at, new.last_visit_at)
        is distinct from
        (old.total_spent, old.total_refunded, old.visit_count, old.avg_ticket,
         old.first_visit_at, old.last_visit_at)
  then
    raise exception using errcode = '42501', message = 'Client stats are kept by sales and refunds.';
  end if;

  if v_stats_refresh and tg_op = 'UPDATE' then
    -- a stats refresh isn't an edit
    new.updated_at := old.updated_at;
    new.updated_by := old.updated_by;
  end if;

  new.first_name := trim(new.first_name);
  new.last_name := nullif(trim(new.last_name), '');
  new.email := nullif(lower(trim(new.email)), '');
  new.notes := nullif(trim(new.notes), '');
  new.full_name := concat_ws(' ', new.first_name, new.last_name);

  new.phone := private.normalize_phone(v_typed_phone);
  if v_typed_phone is not null and new.phone is null then
    raise exception using errcode = '22023',
      message = format('"%s" isn''t a phone number we recognize. Use a Lebanese number (03 123 456, 70 123 456) or start with + and the country code.', v_typed_phone);
  end if;

  if new.phone is not null and new.deleted_at is null
     and (tg_op = 'INSERT' or new.phone is distinct from old.phone or v_restoring) then
    v_owner := private.client_phone_owner(new.phone, new.id);
    if v_owner is not null then
      raise exception using errcode = '22023',
        message = format('%s already has this phone number.', v_owner);
    end if;
  end if;

  if new.birth_day is not null then
    v_last_day := extract(day from (make_date(coalesce(new.birth_year, 2000), new.birth_month, 1)
                                    + interval '1 month - 1 day'));
    if new.birth_day > v_last_day then
      raise exception using errcode = '22023', message = 'That birthday isn''t a real date.';
    end if;
  end if;

  -- tags: no duplicates; newly added ones must exist and not be deleted
  new.tag_ids := coalesce((select array_agg(distinct t) from unnest(new.tag_ids) t where t is not null), '{}');
  if exists (
    select 1 from unnest(new.tag_ids) t
     where (tg_op = 'INSERT' or not t = any (old.tag_ids))
       and not exists (select 1 from public.client_tags ct where ct.id = t and ct.deleted_at is null)
  ) then
    raise exception using errcode = '22023', message = 'One of these tags doesn''t exist (or was deleted).';
  end if;

  -- consent: who/when is stamped here, never taken from the app
  if tg_op = 'INSERT' then
    new.sms_consent_at := case when new.sms_consent then now() end;
    new.sms_consent_by := case when new.sms_consent then v_staff end;
    new.whatsapp_consent_at := case when new.whatsapp_consent then now() end;
    new.whatsapp_consent_by := case when new.whatsapp_consent then v_staff end;
    new.email_consent_at := case when new.email_consent then now() end;
    new.email_consent_by := case when new.email_consent then v_staff end;
  else
    if new.sms_consent is distinct from old.sms_consent then
      new.sms_consent_at := now();
      new.sms_consent_by := v_staff;
    else
      new.sms_consent_at := old.sms_consent_at;
      new.sms_consent_by := old.sms_consent_by;
    end if;
    if new.whatsapp_consent is distinct from old.whatsapp_consent then
      new.whatsapp_consent_at := now();
      new.whatsapp_consent_by := v_staff;
    else
      new.whatsapp_consent_at := old.whatsapp_consent_at;
      new.whatsapp_consent_by := old.whatsapp_consent_by;
    end if;
    if new.email_consent is distinct from old.email_consent then
      new.email_consent_at := now();
      new.email_consent_by := v_staff;
    else
      new.email_consent_at := old.email_consent_at;
      new.email_consent_by := old.email_consent_by;
    end if;
  end if;

  -- a restored client catches up on what happened while it was deleted
  if v_restoring then
    select * into r from private.client_stats(new.id);
    new.total_spent := r.total_spent;
    new.total_refunded := r.total_refunded;
    new.visit_count := r.visit_count;
    new.avg_ticket := r.avg_ticket;
    new.first_visit_at := r.first_visit_at;
    new.last_visit_at := r.last_visit_at;
  end if;

  new.search := private.client_search_text(new.first_name, new.last_name, new.email, new.phone);
  return new;
end;
$$;

create trigger tg_10_clients_guard
  before insert or update on public.clients
  for each row execute function private.tg_clients_guard();

create policy clients_select on public.clients
  for select to authenticated using (private.has_permission('clients.view'));
create policy clients_insert on public.clients
  for insert to authenticated with check (private.has_permission('clients.manage'));
create policy clients_update on public.clients
  for update to authenticated
  using (private.has_permission('clients.manage') or private.has_permission('clients.delete'))
  with check (private.has_permission('clients.manage') or private.has_permission('clients.delete'));

-- The app writes only the fields people edit; stamps, consent who/when and stats are the database's.
revoke all on public.clients from anon;
revoke insert, update on public.clients from authenticated;
grant insert (
  id, first_name, last_name, phone, email, birth_day, birth_month, birth_year, language, notes,
  tag_ids, sms_consent, whatsapp_consent, email_consent
) on public.clients to authenticated;
grant update (
  first_name, last_name, phone, email, birth_day, birth_month, birth_year, language, notes,
  tag_ids, sms_consent, whatsapp_consent, email_consent, deleted_at
) on public.clients to authenticated;

-- -----------------------------------------------------------------------------
-- Stats: refresh, sale / void / refund hooks (for phase 5), rebuild
-- -----------------------------------------------------------------------------

-- Recomputes one client's cache from the ledger (skipped while the client is deleted).
create or replace function private.refresh_client_stats(p_client_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('shiftpos.client_stats', 'on', true);

  update public.clients c
     set (total_spent, total_refunded, visit_count, avg_ticket, first_visit_at, last_visit_at) =
         (select s.total_spent, s.total_refunded, s.visit_count, s.avg_ticket, s.first_visit_at, s.last_visit_at
            from private.client_stats(c.id) s)
   where c.id = p_client_id
     and c.deleted_at is null;

  perform set_config('shiftpos.client_stats', 'off', true);
end;
$$;

create or replace function private.assert_client(p_client_id uuid, p_live boolean)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_deleted timestamptz;
begin
  select deleted_at into v_deleted from public.clients where id = p_client_id;
  if not found then
    raise exception using errcode = '22023', message = 'That client doesn''t exist.';
  end if;
  if p_live and v_deleted is not null then
    raise exception using errcode = '22023', message = 'This client was deleted. Restore them first or pick another client.';
  end if;
end;
$$;

-- A completed sale attached to a client: one visit, amount in the base currency.
create or replace function private.apply_client_sale(
  p_client_id uuid, p_sale_id uuid, p_amount_base numeric, p_occurred_at timestamptz default now()
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_client(p_client_id, true);
  if p_sale_id is null or p_amount_base is null or p_amount_base < 0 then
    raise exception using errcode = '22023', message = 'A client sale needs a sale id and an amount of 0 or more.';
  end if;
  if coalesce((select sum(visits) from private.client_activity
                where client_id = p_client_id and sale_id = p_sale_id), 0) > 0 then
    raise exception using errcode = '22023', message = 'This sale is already counted for this client.';
  end if;

  insert into private.client_activity (client_id, kind, sale_id, visits, spent, refunded, occurred_at, staff_id)
  values (p_client_id, 'sale', p_sale_id, 1, p_amount_base, 0, coalesce(p_occurred_at, now()),
          private.current_staff_id());

  perform private.refresh_client_stats(p_client_id);
end;
$$;

-- Takes a sale back off a client (voided, or moved to another client). Its refunds stay.
create or replace function private.reverse_client_sale(p_client_id uuid, p_sale_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_visits integer;
  v_sold numeric;
begin
  perform private.assert_client(p_client_id, false);
  select coalesce(sum(visits), 0), coalesce(sum(spent), 0)
    into v_visits, v_sold
    from private.client_activity
   where client_id = p_client_id and sale_id = p_sale_id and kind <> 'refund';
  if v_visits <= 0 then
    raise exception using errcode = '22023', message = 'This sale isn''t counted for this client.';
  end if;

  insert into private.client_activity (client_id, kind, sale_id, visits, spent, refunded, occurred_at, staff_id)
  values (p_client_id, 'sale_reversal', p_sale_id, -v_visits, -v_sold, 0, now(), private.current_staff_id());

  perform private.refresh_client_stats(p_client_id);
end;
$$;

-- A refund on a client's sale, in the base currency (works for deleted clients too).
create or replace function private.apply_client_refund(
  p_client_id uuid, p_sale_id uuid, p_refund_id uuid, p_amount_base numeric,
  p_occurred_at timestamptz default now()
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sold numeric;
  v_refunded numeric;
begin
  perform private.assert_client(p_client_id, false);
  if p_refund_id is null or p_amount_base is null or p_amount_base <= 0 then
    raise exception using errcode = '22023', message = 'A client refund needs a refund id and an amount above 0.';
  end if;
  if exists (select 1 from private.client_activity where refund_id = p_refund_id) then
    raise exception using errcode = '22023', message = 'This refund is already counted.';
  end if;

  select coalesce(sum(spent) filter (where kind <> 'refund'), 0),
         coalesce(sum(refunded), 0)
    into v_sold, v_refunded
    from private.client_activity
   where client_id = p_client_id and sale_id = p_sale_id;
  if v_refunded + p_amount_base > v_sold then
    raise exception using errcode = '22023',
      message = 'This refund is more than what is left of the sale on this client.';
  end if;

  insert into private.client_activity
    (client_id, kind, sale_id, refund_id, visits, spent, refunded, occurred_at, staff_id)
  values (p_client_id, 'refund', p_sale_id, p_refund_id, 0, -p_amount_base, p_amount_base,
          coalesce(p_occurred_at, now()), private.current_staff_id());

  perform private.refresh_client_stats(p_client_id);
end;
$$;

-- Recomputes every live client's cache (or one) from the ledger. Returns how many were wrong.
create or replace function public.rebuild_client_stats(p_client_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fixed integer;
begin
  if not (private.is_privileged() or private.has_permission('*')) then
    raise exception using errcode = '42501', message = 'Only an admin can rebuild client stats.';
  end if;

  perform set_config('shiftpos.client_stats', 'on', true);

  update public.clients c
     set (total_spent, total_refunded, visit_count, avg_ticket, first_visit_at, last_visit_at) =
         (s.total_spent, s.total_refunded, s.visit_count, s.avg_ticket, s.first_visit_at, s.last_visit_at)
    from public.clients c2
    cross join lateral private.client_stats(c2.id) s
   where c.id = c2.id
     and c.deleted_at is null
     and (p_client_id is null or c.id = p_client_id)
     and (c.total_spent, c.total_refunded, c.visit_count, c.avg_ticket, c.first_visit_at, c.last_visit_at)
         is distinct from
         (s.total_spent, s.total_refunded, s.visit_count, s.avg_ticket, s.first_visit_at, s.last_visit_at);
  get diagnostics v_fixed = row_count;

  perform set_config('shiftpos.client_stats', 'off', true);
  return v_fixed;
end;
$$;

revoke all on function
  private.client_phone_owner(text, uuid),
  private.client_stats(uuid),
  private.refresh_client_stats(uuid),
  private.assert_client(uuid, boolean),
  private.apply_client_sale(uuid, uuid, numeric, timestamptz),
  private.reverse_client_sale(uuid, uuid),
  private.apply_client_refund(uuid, uuid, uuid, numeric, timestamptz)
from public, anon, authenticated;

revoke all on function public.rebuild_client_stats(uuid) from public, anon;
grant execute on function public.rebuild_client_stats(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Notes
-- -----------------------------------------------------------------------------

create table public.client_notes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id),
  body text not null check (length(trim(body)) between 1 and 2000),
  is_pinned boolean not null default false,
  -- who wrote it (staff id), set by the trigger
  staff_id uuid
);

select private.enable_standard_features('public.client_notes', 'clients');

create index client_notes_client_idx on public.client_notes (client_id, created_at desc)
  where deleted_at is null;

create or replace function private.tg_client_notes_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.body := trim(new.body);
  if tg_op = 'INSERT' then
    new.staff_id := private.current_staff_id();
    return new;
  end if;

  new.client_id := old.client_id;
  new.staff_id := old.staff_id;
  if new.body is distinct from old.body
     and not (private.is_privileged() or old.staff_id = private.current_staff_id()) then
    raise exception using errcode = '42501', message = 'Only the person who wrote a note can edit it.';
  end if;
  return new;
end;
$$;

create trigger tg_10_client_notes_guard
  before insert or update on public.client_notes
  for each row execute function private.tg_client_notes_guard();

create policy client_notes_select on public.client_notes
  for select to authenticated using (private.has_permission('clients.view'));
create policy client_notes_insert on public.client_notes
  for insert to authenticated with check (private.has_permission('clients.manage'));
create policy client_notes_update on public.client_notes
  for update to authenticated
  using (private.has_permission('clients.manage') or private.has_permission('clients.delete'))
  with check (private.has_permission('clients.manage') or private.has_permission('clients.delete'));

revoke all on public.client_notes from anon;
revoke insert, update on public.client_notes from authenticated;
grant insert (id, client_id, body, is_pinned) on public.client_notes to authenticated;
grant update (body, is_pinned, deleted_at) on public.client_notes to authenticated;

-- Notes with their author's name (staff names are hidden from people without staff.view).
create view public.client_note_list
with (security_barrier)
as
select n.id, n.client_id, n.body, n.is_pinned, n.staff_id,
       coalesce(s.display_name, 'Someone') as staff_name,
       n.staff_id is not distinct from private.current_staff_id() as is_mine,
       n.created_at, n.updated_at, n.deleted_at
  from public.client_notes n
  left join public.staff s on s.id = n.staff_id
 where private.has_permission('clients.view');

revoke all on public.client_note_list from anon, authenticated;
grant select on public.client_note_list to authenticated;
