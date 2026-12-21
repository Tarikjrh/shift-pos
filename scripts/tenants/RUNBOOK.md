# Tenant operations runbook: releasing, and what to do when something goes wrong

Every tenant has its own Supabase project (database, auth, Edge Functions, storage) and its own
Vercel project, all from this repo. See `README.md` for the commands and adding a tenant.

## Releasing a database change

1. Dev first: `yarn db:dev:push && yarn db:dev:test` (all pgTAP tests pass on real dev data).
2. `yarn tenants:status`: every tenant healthy, on the same version, schema the same as dev.
   Fix any ✖ first (drift, a missing function, sign-ups on…).
3. `yarn tenants:migrate --dry-run`: each tenant's pending migrations run against its own data
   inside a transaction that is rolled back. Nothing changes; you learn which tenant would fail,
   in which migration, and why (e.g. a unique index over data that has duplicates).
4. One small tenant: `yarn tenants:migrate --only <slug>`, then open its site and a till.
5. Everyone: `yarn tenants:migrate` (dry run again per tenant, then the push; stops at the first
   failure, `--continue` to go on with the others).
6. Edge Functions, if they changed: `yarn tenants:deploy-functions`.
7. The app: redeploy the tenants' Vercel projects; publish the desktop app if it changed.
8. `yarn tenants:status` again.

The database goes first, the app second, so **migrations must keep the current app working**:
add new functions / columns / arguments; remove or rename old ones only in a later release, once
every site and every desktop till runs the app that no longer uses them ("expand, then
contract"). Desktop tills update themselves, but one that stayed off can run an old bundle for
days. (Phase 10 broke this rule once, before any tenant was live: `approve_with_pin` changed its
arguments in `20261228020000_pin_approvals`.)

## Rollback plan

The default is **fix forward**: a new migration that repairs or reverts the change. Never edit or
delete a migration file that any database has applied (the history would no longer match the
repo, and `yarn tenants:status` / `tenants:migrate` stop at such a tenant).

### A migration fails on a tenant during `tenants:migrate`

- The script stops there; tenants after it are untouched (`--continue` to do them anyway).
- The failing migration is not recorded in that tenant's history, so it stays pending. Run
  `yarn tenants:status --only <slug>`: if the schema fingerprint still matches the tenants on
  the previous version, nothing was half-applied.
- The dry run should have caught it, so the cause is usually data that changed in between. Fix
  the data on that tenant (a one-off, written down in the tenant's notes), or, if the migration
  itself is wrong and **no database has applied it yet**, fix the file. If some tenants have
  applied it, leave it and add a follow-up migration that also works for them.

### A migration applied, and something is wrong

1. **The app misbehaves, data is fine:** write the fixing migration and release it as above. If
   it can't wait and the problem is in the app, not the database, roll the site back in Vercel
   (Deployments > the previous one > Instant Rollback): safe only when the database change kept
   the old app working (see "expand, then contract").
2. **Some rows are wrong** (a bad update, a bad backfill): repair them with a migration. Every
   audited table keeps each row's old and new values in `audit_log` (`old_data` / `new_data`,
   with who and when), which is usually enough to put rows back without a restore.
3. **The damage is wide, or data is gone:** restore a backup (below). Last resort.

### Restoring a tenant's database

Both kinds of restore replace the **whole** database: everything after the restore point is
lost, including sales. Before restoring:

- Lock the tills (or ask the shop to stop selling) and note the time.
- Export what happened since the restore point that must be re-entered (Sales list, the sales
  and refunds reports as CSV, the till's Z reports).
- Supabase dashboard > Database > Backups: **daily backups** (paid plans, 7 days or more) restore
  the database as it was at that backup; **point-in-time recovery** (a paid add-on) restores to
  any second in its window. Both take the project offline while they run.
- After the restore: `yarn tenants:status --only <slug>` (the restored database may be on an older
  migration: `yarn tenants:migrate --only <slug>` brings it forward), then re-enter what was lost.

Decide per tenant whether point-in-time recovery is worth its cost; a daily backup can lose up to
a day of sales. Practise a restore once, on the demo tenant, before you need one.

### Edge Functions

Deploying replaces the function. To go back, deploy the previous code:
`git switch --detach <previous-commit>`, `yarn tenants:deploy-functions --only <slug>`, then switch
back. Functions are checked by `yarn tenants:status` (deployed and active).

### Drift: a tenant's schema differs from the others

`yarn tenants:status` compares a fingerprint of functions, tables, views, constraints, indexes,
triggers, policies and grants between dev and the tenants on the same migration version. A
difference means someone changed that database by hand (SQL editor, dashboard). Find what
changed (`supabase db diff --from <dev database URL> --to <tenant database URL> --schema
public,private -o drift.sql` writes the differences to a file to read; or compare the objects
named one by one), then either undo it by hand or fold it into
a migration that every tenant gets. Don't leave a tenant different: later migrations assume the
common schema.

Note: tenants on different Postgres major versions can show different fingerprints for the same
schema (the catalog prints definitions slightly differently). Keep tenants on the same version.

## Monitoring and logs: where to look

| What | Where |
|---|---|
| Unexpected app errors of a tenant (browser and desktop, signed-in users) | The tenant's **Settings > App errors** (people with `audit.view`); `yarn tenants:status` counts the last 24 h |
| The same, across every tenant, with alerts | **Sentry** (if the build has `VITE_SENTRY_DSN`): tagged `tenant`, `shell` (web / desktop), `source`, `role`; the "Reference" in Settings > App errors is the Sentry fingerprint |
| The desktop app's own process (printing, scanner, updates) | On the till: `~/Library/Application Support/Shift POS/logs/main.log` (macOS), `%APPDATA%\Shift POS\logs\main.log` (Windows); crashes also reach the two above |
| Database, API, auth and Edge Function logs | Supabase dashboard of the tenant's project > Logs (kept a few days, depending on the plan) |
| Who changed what | The History tab of a record (`audit_log`), Staff > Sign-ins |
| Releases and builds | Vercel > the tenant's project > Deployments |

Mistakes people make (a wrong PIN, a missing permission, a form not filled in) are not errors and
aren't reported. Error reports carry no names, emails or IP addresses: the staff id and role only,
pages without their query strings, and emails / phone-like numbers masked in what goes to Sentry
(the tenant's own log keeps the full message).

### Setting up Sentry (once, for every tenant)

1. Create a Sentry organization and one project of type **React** (e.g. `shift-pos`); EU data region
   if you prefer.
2. Project settings > Security & Privacy: keep **Data Scrubber** on, turn on **Prevent Storing of IP
   Addresses**.
3. Copy the project's **DSN** and set `VITE_SENTRY_DSN` (and `VITE_SENTRY_ENVIRONMENT=production`) on
   every tenant's Vercel project and wherever the desktop app is built, then redeploy / rebuild.
4. Alerts: e.g. "a new issue" and "an issue seen more than 20 times in an hour", to your email.
5. Check: open a tenant's site, then in Sentry the project's Issues stay empty until something breaks
   (to test, run `setTimeout(() => { throw new Error('test') })` in the browser console while signed in:
   it appears in Sentry and in Settings > App errors).

Stack traces from production builds are minified until source maps are uploaded at build time
(Sentry's Vite plugin with an auth token in the build environment): not set up yet.

