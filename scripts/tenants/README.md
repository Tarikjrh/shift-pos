# Tenant operations

Each tenant (business) has its **own Supabase project** and its **own Vercel project**, all built
from this repo. These scripts keep every tenant database on the same schema.

## Files (both git-ignored)

- `scripts/tenants/tenants.json`: the list of tenants (copy `tenants.example.json`).
- `.env.tenants` (repo root): secrets, never committed:

  ```sh
  SUPABASE_ACCESS_TOKEN=sbp_...            # account token: deploying functions, and the status report
  TENANT_DEMO_DB_URL=postgresql://postgres.<ref>:<db-password>@aws-0-<region>.pooler.supabase.com:5432/postgres
  ```

  The variable name is `TENANT_<SLUG>_DB_URL` (or set `dbUrlEnv` on the tenant). Use the
  **session pooler** connection string from the project's Connect dialog.

## Commands

| Command | What it does |
|---|---|
| `yarn tenants:status` | Version and health report: migration level (pending, or unknown to this repo), schema fingerprint compared with dev / the other tenants (drift), the business, the site's `/tenant.json` points at the right project, public sign-ups off, only `public` exposed by the API, signed-out users can't read tables, Edge Functions deployed, auth hook / JWT expiry / SMTP / backups & PITR (when the token may read them). Read-only; exits 1 if a check fails. `--json` for scripts |
| `yarn tenants:migrate --dry-run` | Runs each tenant's pending migrations against its real data inside a transaction that is rolled back: what would run and whether it works. Changes nothing |
| `yarn tenants:migrate` | Per tenant: the same dry run, then the real push; stops at the first failure |
| `yarn tenants:migrate --list` | Only list pending migrations (Supabase's own `db push --dry-run`) |
| `yarn tenants:deploy-functions` | Deploy all Edge Functions to all tenants |

Add `--only <slug>` to target one tenant (`--only dev`: the dev project from `.env`), `--continue` to keep
going after a failure. `tenants:status` includes the dev project as the reference (`--no-dev` to leave it out);
`tenants:migrate --dev` also migrates it, first.

The release order and the rollback plan are in [RUNBOOK.md](RUNBOOK.md). In short: dev first
(`yarn db:dev:push && yarn db:dev:test`), `tenants:status`, `tenants:migrate --dry-run`, one tenant (`--only`),
then everyone, then the app.

### What the access token must be allowed to read

`tenants:status` reads Edge Functions, auth settings and backups through the Supabase Management API with
`SUPABASE_ACCESS_TOKEN`. A fine-grained token needs the scopes it names when it can't read something
(`auth_config_read`, `backups_read`); without them those lines show `?` instead of failing. Everything else is
checked through the database and the tenant's public endpoints (`/tenant.json`, `/auth/v1/settings`).

## Adding a new tenant

1. **Supabase:** create a project (region close to the business, e.g. Frankfurt for Lebanon) and
   save the database password.
2. Add the tenant to `tenants.json` and its `TENANT_<SLUG>_DB_URL` to `.env.tenants`.
3. `yarn tenants:migrate --only <slug>` and `yarn tenants:deploy-functions --only <slug>`.
4. **Vercel:** new project from this repo, with env vars `VITE_TENANT_NAME`,
   `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (from the Supabase project's API settings),
   plus the tenant's domain.
5. First admin: the business owner signs up on the tenant's site and completes the first-run setup (their
   name, the business, the first store); they become Admin. Then, in the Supabase dashboard:
   - Authentication > Sign In / Providers: turn **off** "Allow new users to sign up".
   - Authentication > Hooks: enable **Customize Access Token** with `public.custom_access_token_hook`.
   - Authentication > Emails: set up custom SMTP so staff invites arrive.
   - Database > Backups: decide on point-in-time recovery.
6. `yarn tenants:status --only <slug>`: everything ✔ (until the owner has signed up, open sign-ups show as ⚠).

Creating the Supabase/Vercel projects through their APIs can be automated later.
