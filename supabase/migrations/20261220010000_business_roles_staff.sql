-- =============================================================================
-- Shift POS: phase 1 — permissions, roles, business, locations, staff
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Permission catalog (fixed keys, maintained by migrations)
-- -----------------------------------------------------------------------------

create table public.permissions (
  key text primary key check (key ~ '^[a-z_]+(\.[a-z_]+)+$'),
  module text not null,
  description text not null,
  sort integer not null default 0
);

comment on table public.permissions is
  'Every permission key the app knows. Roles hold a subset (or *). Changed only by migrations.';

alter table public.permissions enable row level security;

create policy permissions_select on public.permissions
  for select to authenticated using (true);

revoke insert, update, delete, truncate on public.permissions from anon, authenticated;

insert into public.permissions (key, module, description, sort) values
  ('dashboard.view',              'dashboard',   'See the dashboard',                                  10),

  ('pos.sell',                    'pos',         'Make sales at the till',                             100),
  ('pos.discount.apply',          'pos',         'Apply discounts within the role limit',              110),
  ('pos.discount.override_limit', 'pos',         'Apply discounts above the limit / approve them',     120),
  ('pos.price.override',          'pos',         'Change an item price at the till',                   130),
  ('pos.register.open_close',     'pos',         'Open and close register sessions',                   140),
  ('pos.cash_in_out',             'pos',         'Record cash in / cash out',                          150),

  ('sales.view_own',              'sales',       'See own sales',                                      200),
  ('sales.view_all',              'sales',       'See all sales',                                      210),
  ('sales.edit',                  'sales',       'Edit sales while the register session is open',      220),
  ('sales.edit_after_close',      'sales',       'Edit sales after the register session closed',       230),
  ('sales.refund',                'sales',       'Refund sales',                                       240),
  ('sales.void',                  'sales',       'Void sales',                                         250),

  ('clients.view',                'clients',     'See clients',                                        300),
  ('clients.manage',              'clients',     'Create and edit clients',                            310),
  ('clients.delete',              'clients',     'Delete and restore clients',                         320),

  ('products.view',               'products',    'See products and services',                          400),
  ('products.view_cost',          'products',    'See cost prices and margins',                        410),
  ('products.manage',             'products',    'Create and edit products and services',              420),
  ('products.delete',             'products',    'Delete and restore products and services',           430),

  ('stock.view',                  'stock',       'See stock levels and movements',                     500),
  ('stock.adjust',                'stock',       'Adjust stock manually',                              510),
  ('stock.transfer',              'stock',       'Transfer stock between locations',                   520),
  ('stock.count',                 'stock',       'Run stock counts',                                   530),

  ('purchasing.view',             'purchasing',  'See suppliers and purchase orders',                  600),
  ('purchasing.manage',           'purchasing',  'Create and edit suppliers and purchase orders',      610),
  ('purchasing.receive',          'purchasing',  'Receive purchased stock',                            620),
  ('purchasing.delete',           'purchasing',  'Delete and restore suppliers and purchase orders',   630),

  ('staff.view',                  'staff',       'See staff',                                          700),
  ('staff.manage',                'staff',       'Create and edit staff',                              710),
  ('staff.delete',                'staff',       'Delete and restore staff',                           720),
  ('roles.manage',                'staff',       'Create and edit roles and their permissions',        730),
  ('roles.delete',                'staff',       'Delete and restore roles',                           740),

  ('time.clock',                  'time',        'Clock in and out',                                   800),
  ('time.manage',                 'time',        'Edit time entries and timesheets',                   810),
  ('commissions.view_own',        'time',        'See own commissions',                                820),
  ('commissions.view_all',        'time',        'See everyone''s commissions',                        830),
  ('payroll.view',                'payroll',     'See payroll runs and payslips',                      840),
  ('payroll.run',                 'payroll',     'Create, approve and pay payroll runs',               850),

  ('reports.view',                'reports',     'See operational reports',                            900),
  ('reports.financial',           'reports',     'See financial reports (revenue, profit, tax)',       910),

  ('settings.manage',             'settings',    'Change business settings and branding',              1000),
  ('locations.manage',            'settings',    'Create and edit locations',                          1010),
  ('locations.delete',            'settings',    'Delete and restore locations',                       1020),
  ('currencies.manage',           'settings',    'Manage currencies',                                  1030),
  ('currencies.delete',           'settings',    'Delete and restore currencies',                      1040),
  ('rates.manage',                'settings',    'Set exchange rates',                                 1050),
  ('audit.view',                  'settings',    'See the change history of records',                  1060),

  ('messaging.send',              'messaging',   'Send messages to clients',                           1100),
  ('messaging.manage',            'messaging',   'Manage message templates and campaigns',             1110);

-- -----------------------------------------------------------------------------
-- Roles
-- -----------------------------------------------------------------------------

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  key text unique check (key ~ '^[a-z][a-z0-9_]*$'),
  name text not null,
  description text,
  is_system boolean not null default false,
  permissions text[] not null default '{}',
  -- the largest discount this role may give without approval (percent)
  max_discount_percent numeric(5, 2) not null default 0
    check (max_discount_percent between 0 and 100)
);

comment on column public.roles.key is 'Stable identifier for system roles (admin, manager, ...). Null for custom roles.';
comment on column public.roles.permissions is 'Permission keys from public.permissions, or {*} for everything.';

select private.enable_standard_features('public.roles', 'roles');

create unique index roles_name_unique on public.roles (lower(name)) where deleted_at is null;

-- Validate permission keys and protect system roles.
create or replace function private.tg_roles_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_unknown text[];
begin
  select array_agg(p)
    into v_unknown
    from unnest(new.permissions) as p
   where p <> '*'
     and not exists (select 1 from public.permissions where key = p);

  if v_unknown is not null then
    raise exception using errcode = '22023',
      message = format('Unknown permission(s): %s', array_to_string(v_unknown, ', '));
  end if;

  if tg_op = 'UPDATE' and old.is_system and not private.is_privileged() then
    if new.key is distinct from old.key or new.is_system is distinct from old.is_system then
      raise exception using errcode = '42501', message = 'System roles cannot be renamed or converted.';
    end if;
    if old.deleted_at is null and new.deleted_at is not null then
      raise exception using errcode = '42501', message = 'System roles cannot be deleted.';
    end if;
    if old.key = 'admin' and new.permissions is distinct from old.permissions then
      raise exception using errcode = '42501', message = 'The Admin role always has every permission.';
    end if;
  end if;

  if tg_op = 'INSERT' and new.is_system and not private.is_privileged() then
    raise exception using errcode = '42501', message = 'Only the system can create system roles.';
  end if;

  -- Nobody can grant permissions they don't have themselves.
  if not private.is_privileged()
     and not private.has_permission('*')
     and (tg_op = 'INSERT' or new.permissions is distinct from old.permissions)
     and exists (
       select 1 from unnest(new.permissions) as p
        where not private.has_permission(p)
     ) then
    raise exception using errcode = '42501',
      message = 'You cannot give a role permissions you do not have.';
  end if;

  return new;
end;
$$;

create trigger tg_10_roles_guard
  before insert or update on public.roles
  for each row execute function private.tg_roles_guard();

create policy roles_select on public.roles
  for select to authenticated using (true);
create policy roles_insert on public.roles
  for insert to authenticated with check (private.has_permission('roles.manage'));
create policy roles_update on public.roles
  for update to authenticated
  using (private.has_permission('roles.manage') or private.has_permission('roles.delete'))
  with check (private.has_permission('roles.manage') or private.has_permission('roles.delete'));

insert into public.roles (key, name, description, is_system, max_discount_percent, permissions) values
  ('admin', 'Admin', 'Full access to everything', true, 100, '{*}'),
  ('manager', 'Manager', 'Runs a store: sales, stock, clients, staff schedules', true, 50, '{
    dashboard.view,
    pos.sell, pos.discount.apply, pos.discount.override_limit, pos.price.override,
    pos.register.open_close, pos.cash_in_out,
    sales.view_own, sales.view_all, sales.edit, sales.refund, sales.void,
    clients.view, clients.manage, clients.delete,
    products.view, products.view_cost, products.manage, products.delete,
    stock.view, stock.adjust, stock.transfer, stock.count,
    purchasing.view, purchasing.manage, purchasing.receive,
    staff.view, time.clock, time.manage, commissions.view_own, commissions.view_all,
    reports.view, rates.manage, audit.view, messaging.send
  }'),
  ('staff', 'Staff', 'Sells at the till', true, 10, '{
    dashboard.view,
    pos.sell, pos.discount.apply, pos.register.open_close,
    sales.view_own,
    clients.view, clients.manage,
    products.view, stock.view,
    time.clock, commissions.view_own
  }'),
  ('warehouse', 'Warehouse', 'Receives, moves and counts stock', true, 0, '{
    dashboard.view,
    products.view, stock.view, stock.adjust, stock.transfer, stock.count,
    purchasing.view, purchasing.receive,
    time.clock
  }'),
  ('client', 'Client', 'A customer login (reserved for a future client portal)', true, 0, '{}');

-- -----------------------------------------------------------------------------
-- Business (exactly one row per tenant database)
-- -----------------------------------------------------------------------------

create table public.business (
  id uuid primary key default gen_random_uuid(),
  singleton boolean not null default true unique check (singleton),
  name text not null,
  legal_name text,
  phone text,
  email text,
  address text,
  tax_number text,
  logo_path text,
  branding jsonb not null default '{}'::jsonb,
  base_currency text not null default 'USD',
  default_language text not null default 'en' check (default_language in ('en', 'ar', 'fr')),
  receipt_language text not null default 'en' check (receipt_language in ('en', 'ar', 'fr')),
  timezone text not null default 'Asia/Beirut',
  -- tax (optional)
  tax_enabled boolean not null default false,
  prices_include_tax boolean not null default true,
  -- stock
  allow_negative_stock boolean not null default false,
  -- sales editing (see PLAN.md §9)
  allow_sale_edit_after_close boolean not null default false,
  require_discount_reason boolean not null default false
);

comment on column public.business.branding is
  '{ primary: "#hex", secondary: "#hex", defaultMode: "light"|"dark", font: string }';

select private.enable_standard_features('public.business', 'business');

create or replace function private.tg_business_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.deleted_at is not null then
    raise exception using errcode = '42501', message = 'The business record cannot be deleted.';
  end if;
  if new.branding ? 'primary' and (new.branding ->> 'primary') !~* '^#[0-9a-f]{6}$' then
    raise exception using errcode = '22023', message = 'branding.primary must be a #RRGGBB color.';
  end if;
  if new.branding ? 'secondary' and (new.branding ->> 'secondary') !~* '^#[0-9a-f]{6}$' then
    raise exception using errcode = '22023', message = 'branding.secondary must be a #RRGGBB color.';
  end if;
  return new;
end;
$$;

create trigger tg_10_business_guard
  before insert or update on public.business
  for each row execute function private.tg_business_guard();

create policy business_select on public.business
  for select to authenticated using (true);
create policy business_update on public.business
  for update to authenticated
  using (private.has_permission('settings.manage'))
  with check (private.has_permission('settings.manage'));

insert into public.business (name) values ('My Business');

-- Branding for the sign-in page (before anyone is logged in).
create or replace function public.get_public_branding()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'name', b.name,
    'logoPath', b.logo_path,
    'branding', b.branding,
    'defaultLanguage', b.default_language
  )
  from public.business b
  limit 1;
$$;

revoke all on function public.get_public_branding() from public;
grant execute on function public.get_public_branding() to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Locations (stores and warehouses)
-- -----------------------------------------------------------------------------

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null check (code ~ '^[A-Z0-9]{1,6}$'),
  type text not null default 'store' check (type in ('store', 'warehouse')),
  phone text,
  address text,
  is_active boolean not null default true,
  receipt_header text,
  receipt_footer text,
  -- null = use the business setting
  allow_negative_stock boolean
);

comment on column public.locations.code is 'Short uppercase code used in document numbers, e.g. DT-000123.';

select private.enable_standard_features('public.locations', 'locations');

create unique index locations_code_unique on public.locations (code) where deleted_at is null;
create unique index locations_name_unique on public.locations (lower(name)) where deleted_at is null;

create policy locations_select on public.locations
  for select to authenticated
  using (private.has_location_access(id) or private.has_permission('locations.manage'));
create policy locations_insert on public.locations
  for insert to authenticated with check (private.has_permission('locations.manage'));
create policy locations_update on public.locations
  for update to authenticated
  using (private.has_permission('locations.manage') or private.has_permission('locations.delete'))
  with check (private.has_permission('locations.manage') or private.has_permission('locations.delete'));

-- -----------------------------------------------------------------------------
-- Staff
-- -----------------------------------------------------------------------------

create table public.staff (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users (id),
  first_name text not null,
  last_name text not null default '',
  display_name text generated always as (trim(first_name || ' ' || last_name)) stored,
  email text,
  phone text,
  role_id uuid not null references public.roles (id),
  status text not null default 'active' check (status in ('active', 'inactive')),
  all_locations boolean not null default false,
  location_ids uuid[] not null default '{}',
  default_location_id uuid references public.locations (id),
  language text check (language in ('en', 'ar', 'fr')),
  color text check (color ~* '^#[0-9a-f]{6}$'),
  notes text
);

comment on column public.staff.user_id is 'The login. Null until the staff member is invited/activated.';
comment on column public.staff.location_ids is 'Locations this person may work in (ignored when all_locations).';

select private.enable_standard_features('public.staff', 'staff');

create index staff_role_idx on public.staff (role_id) where deleted_at is null;
create index staff_name_idx on public.staff using gin (display_name extensions.gin_trgm_ops)
  where deleted_at is null;
create unique index staff_email_unique on public.staff (lower(email))
  where deleted_at is null and email is not null;

-- PINs never live in an exposed table.
create table private.staff_pins (
  staff_id uuid primary key references public.staff (id),
  pin_hash text not null,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

create or replace function private.tg_staff_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_role_permissions text[];
  v_bad_location uuid;
begin
  -- every listed location must exist
  select l into v_bad_location
    from unnest(new.location_ids) as l
   where not exists (select 1 from public.locations where id = l);
  if v_bad_location is not null then
    raise exception using errcode = '23503', message = format('Unknown location %s', v_bad_location);
  end if;

  if private.is_privileged() or private.has_permission('*') then
    return new;
  end if;

  if tg_op = 'UPDATE' and new.user_id is not null and new.user_id = auth.uid()
     and (new.role_id is distinct from old.role_id
          or new.all_locations is distinct from old.all_locations
          or new.location_ids is distinct from old.location_ids
          or new.status is distinct from old.status) then
    raise exception using errcode = '42501', message = 'You cannot change your own role, locations or status.';
  end if;

  if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then
    raise exception using errcode = '42501', message = 'Logins are linked by the invite process only.';
  end if;

  if tg_op = 'INSERT' or new.role_id is distinct from old.role_id then
    select permissions into v_role_permissions from public.roles where id = new.role_id;
    if exists (select 1 from unnest(v_role_permissions) as p where not private.has_permission(p)) then
      raise exception using errcode = '42501',
        message = 'You cannot give someone a role with permissions you do not have.';
    end if;
  end if;

  if new.all_locations and (tg_op = 'INSERT' or not old.all_locations) then
    raise exception using errcode = '42501', message = 'Only admins can give access to all locations.';
  end if;

  return new;
end;
$$;

create trigger tg_10_staff_guard
  before insert or update on public.staff
  for each row execute function private.tg_staff_guard();

create policy staff_select on public.staff
  for select to authenticated
  using (private.has_permission('staff.view') or user_id = auth.uid());
create policy staff_insert on public.staff
  for insert to authenticated with check (private.has_permission('staff.manage'));
create policy staff_update on public.staff
  for update to authenticated
  using (private.has_permission('staff.manage') or private.has_permission('staff.delete'))
  with check (private.has_permission('staff.manage') or private.has_permission('staff.delete'));

-- -----------------------------------------------------------------------------
-- Custom access token hook: puts role, permissions and locations in the JWT.
-- Enable it in the dashboard: Authentication > Hooks > Customize Access Token
-- (and in config.jsonc for local Docker). Takes effect on the next token refresh.
-- -----------------------------------------------------------------------------

create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_claims jsonb := coalesce(event -> 'claims', '{}'::jsonb);
  v_staff record;
begin
  select s.id, s.all_locations, s.location_ids, r.key as role_key, r.permissions
    into v_staff
    from public.staff s
    join public.roles r on r.id = s.role_id and r.deleted_at is null
   where s.user_id = (event ->> 'user_id')::uuid
     and s.deleted_at is null
     and s.status = 'active';

  if not found then
    -- Signed in but not an active staff member: no permissions at all.
    v_claims := v_claims
      || jsonb_build_object('app_role', null, 'app_permissions', '[]'::jsonb,
                            'staff_id', null, 'location_ids', '[]'::jsonb);
  else
    v_claims := v_claims || jsonb_build_object(
      'app_role', v_staff.role_key,
      'app_permissions', to_jsonb(v_staff.permissions),
      'staff_id', v_staff.id,
      'location_ids', case
        when v_staff.all_locations or v_staff.permissions @> '{*}' then '["*"]'::jsonb
        else to_jsonb(v_staff.location_ids::text[])
      end
    );
  end if;

  return jsonb_set(event, '{claims}', v_claims);
end;
$$;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook(jsonb) from public, anon, authenticated;

grant select on public.staff, public.roles to supabase_auth_admin;
create policy staff_auth_hook on public.staff for select to supabase_auth_admin using (true);
create policy roles_auth_hook on public.roles for select to supabase_auth_admin using (true);
