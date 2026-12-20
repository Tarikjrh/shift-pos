# Tenant operations

Each tenant (business) has its **own Supabase project** and its **own Vercel project**, all built
from this repo. These scripts keep every tenant database on the same schema.

## Files (both git-ignored)

- `scripts/tenants/tenants.json`: the list of tenants (copy `tenants.example.json`).
- `.env.tenants` (repo root): secrets, never committed:

  ```sh
  SUPABASE_ACCESS_TOKEN=sbp_...            # account token, for deploying functions
  TENANT_DEMO_DB_URL=postgresql://postgres.<ref>:<db-password>@aws-0-<region>.pooler.supabase.com:5432/postgres
  ```

  The variable name is `TENANT_<SLUG>_DB_URL` (or set `dbUrlEnv` on the tenant). Use the
  **session pooler** connection string from the project's Connect dialog.

## Commands

| Command | What it does |
|---|---|
| `yarn tenants:status` | Applied migrations per tenant |
| `yarn tenants:migrate --dry-run` | Show pending migrations per tenant |
| `yarn tenants:migrate` | Apply pending migrations, tenant by tenant, stopping at the first failure |
| `yarn tenants:deploy-functions` | Deploy all Edge Functions to all tenants |

Add `--only <slug>` to target one tenant, `--continue` to keep going after a failure.

**Always** run new migrations on the dev project first (`yarn db:dev:push && yarn db:dev:test`), then on one tenant
(`--only`), then on everyone.

## Adding a new tenant

1. **Supabase:** create a project (region close to the business, e.g. Frankfurt for Lebanon) and
   save the database password.
2. Add the tenant to `tenants.json` and its `TENANT_<SLUG>_DB_URL` to `.env.tenants`.
3. `yarn tenants:migrate --only <slug>` and `yarn tenants:deploy-functions --only <slug>`.
4. **Vercel:** new project from this repo, with env vars `VITE_TENANT_NAME`,
   `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (from the Supabase project's API settings),
   plus the tenant's domain.
5. Create the first admin user. (Phase 1 adds a script/function for this.)

Creating the Supabase/Vercel projects through their APIs can be automated later.
