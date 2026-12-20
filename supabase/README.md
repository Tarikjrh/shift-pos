# Database (Supabase)

Every tenant has its own Supabase project, and all of them run the **same migrations** from
`supabase/migrations`. See `scripts/tenants/README.md` for pushing them to tenant projects.

## Development database

We develop against a **dedicated test Supabase project** (never a client's). Put its settings in
`.env` (see `.env.example`), including `SUPABASE_DB_URL` (session pooler connection string).

| Command | What it does |
|---|---|
| `yarn db:dev:status` | Applied vs pending migrations on the test project |
| `yarn db:dev:push` | Apply pending migrations to the test project |
| `yarn db:dev:test` | Run the pgTAP tests in `supabase/tests` against it (each file rolls back) |
| `yarn db:new <name>` | Create a new migration file |

### Optional: fully local database (Docker)

Requires Docker Desktop running.

| Command | What it does |
|---|---|
| `yarn db:start` | Start local Supabase (prints the API URL + anon key for `.env.local`) |
| `yarn db:stop` | Stop it |
| `yarn db:reset` | Recreate the local database from migrations + `seed.sql` |
| `yarn db:test` | Run the pgTAP tests in `supabase/tests` |
| `yarn db:new <name>` | Create a new migration file |
| Studio | http://localhost:54323 |

## Conventions for every business table

```sql
create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  -- … columns …
);

-- adds created_at/by, updated_at/by, deleted_at/by + RLS + stamp/no-delete/audit triggers
select private.enable_standard_features('public.products', 'products');

-- RLS: permission keys, never role names
create policy products_select on public.products
  for select to authenticated using (private.has_permission('products.view'));
create policy products_insert on public.products
  for insert to authenticated with check (private.has_permission('products.manage'));
create policy products_update on public.products
  for update to authenticated
  using (private.has_permission('products.manage'))
  with check (private.has_permission('products.manage'));
-- no DELETE policy: soft delete is an UPDATE of deleted_at, checked against 'products.delete'

-- indexes for server-side lists usually exclude deleted rows
create index products_name_idx on public.products using gin (name extensions.gin_trgm_ops)
  where deleted_at is null;
```

What the foundation gives you:

- **Stamps** are set by the database. Clients can't fake `created_by`, `updated_at`, etc.
- **Soft delete:** `update … set deleted_at = now()`. The trigger stamps the server time and
  `deleted_by`, and requires `<module>.delete`. Setting `deleted_at = null` restores (same
  permission). A deleted row can't be edited until restored.
- **No hard deletes**, not even by admins. For rare maintenance:
  `set local app.allow_hard_delete = 'on';` in a privileged session (still audited).
- **Audit log:** every insert/update/soft delete/restore goes to `public.audit_log` with old/new
  values, changed fields, user, staff id, role, device (`x-device-id` header), location
  (`x-location-id` header) and IP. Updates that change nothing are skipped. Readable with
  `audit.view`; nobody can edit it.
- **Cache columns kept by triggers** (e.g. `stock_levels.on_hand`, later client stats):
  `select private.set_audit_ignored_fields('public.x', '{col_a,col_b}')` so updates that only
  touch them aren't logged (run it again after re-running `enable_standard_features`).
- **Ledgers** (`stock_movements`, like `audit_log` and `sign_ins`) are append-only instead:
  no soft delete, edits blocked by `private.tg_immutable()`, corrections are new rows.
- **Document numbers:** `private.next_document_number('TR', location_id)` → `TR-DT-000001`,
  sequential per kind and location.
- **Helpers** (in the non-exposed `private` schema):
  - `private.has_permission('sales.refund')`
  - `private.has_location_access(location_id)`
  - `private.current_staff_id()`
  - `private.is_privileged()`: service role or a direct DB session (migrations, SQL editor)

JWT claims they read (added by the access token hook in phase 1): `app_role`,
`app_permissions` (text array, `*` = all), `staff_id`, `location_ids` (text array, `*` = all).

## Gotcha: UPDATE/DELETE always need WHERE

Supabase loads the `safeupdate` extension for API requests, so an `UPDATE` or `DELETE`
without `WHERE` fails with "UPDATE requires a WHERE clause", even inside functions, while
working fine in migrations and tests. Always add a `WHERE` (on single-row tables:
`where singleton`). `tests/database/01_api_safety.test.sql` scans every function for this.

## Money & stock

Never let clients write money or stock tables directly. Expose a `SECURITY DEFINER` function
that checks permissions with `private.has_permission(...)` and does the whole operation in one
transaction (e.g. `complete_sale`). Inside such functions `is_privileged()` stays false for app
users, so permission checks still apply.
