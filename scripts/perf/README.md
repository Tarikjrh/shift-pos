# Performance tests

A year of a busy shop in a throwaway database, then the app's heavy reads timed against it: lists
(page of 25 with its exact count, the way the app asks), searches, sale detail and history, the
dashboard, every report over 30 and 365 days, and the till's product grid, search and scan. Every
query runs as a signed-in user, so row security and permission checks are part of the time.

## Setup (once)

1. Create a new Supabase project for this alone. On the free plan use `--scale 0.5` (about 190 MB):
   a full scale needs about 400 MB plus room while loading, and a free project whose disk fills
   up turns read-only (see below).
   Pick the region the tenants use, so the numbers are realistic.
2. Put its **session pooler** connection string in `.env.local` (or `.env`):
   `PERF_DB_URL=postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres`
3. psql must be installed (`brew install libpq`).

The scripts refuse `SUPABASE_DB_URL` (the dev project) and every `TENANT_*_DB_URL` in
`.env.tenants`. The seed adds its own stores, staff, products and clients next to what is there,
and stops if they're already in.

## Commands

| Command                                             | What it does                                                                                                                                                                                                       |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `yarn perf:seed`                                    | Applies the migrations, then fills the database (`--scale 2` doubles clients and sales; `--dry-run` rolls back). Takes a few minutes                                                                               |
| `yarn perf:measure`                                 | Times every query (5 runs after a warm-up; `--runs 10`, `--only report`). Median and slowest, in ms; `check` above 300 ms, `SLOW` above 1 s                                                                        |
| `yarn perf:measure --try supabase/migrations/x.sql` | Same, with a candidate migration applied first inside the rolled-back transaction: time a fix before pushing it. The tables it changes stay locked until the run ends, so only while nobody else uses the database |
| `yarn perf:explain "select …"`                      | `EXPLAIN ANALYZE` of one query as the perf admin (all stores), rolled back; `--try` as above                                                                                                                       |
| `yarn perf:clean`                                   | Removes everything the seed added (stores PS1-PS3 and PW1 with their sales, the Perf staff, products, clients…)                                                                                                    |

Add `--dev` to any command to use the dev project (`SUPABASE_DB_URL`) instead of `PERF_DB_URL`, when the
dev project is a throwaway one.

Don't repeat `--dry-run` on a small project: rolled-back rows stay on disk until vacuumed. If the
project turns read-only (disk full), in psql: `set default_transaction_read_only = off;` then
`vacuum` and `reindex table` the big tables (sales, sale_items, stock_movements, commission_entries,
clients, audit_log).

After a new migration: push it (`supabase db push --db-url "$PERF_DB_URL"`, or `yarn db:dev:push` with
`--dev`), then `yarn perf:measure`. To start over: `yarn perf:clean`, then `yarn perf:seed`.

## What's in the data (scale 1)

4 locations (3 stores + a warehouse), 6 tills, 30 staff, 60 categories, 150 brands, 4,000 products
(~10,000 variants with barcodes), 20,000 clients, 60,000 sales over the last 365 days (~150,000
lines, payments, stock movements and commissions), a till session per till and day, ~7,500 shifts,
400 purchase orders, ~75,000 history rows. Names start with `Perf` / `Client` so they are easy to
spot. It's loaded with triggers off, then the caches the triggers keep (stock levels, client
stats, product search) are rebuilt.

The local Docker database (`yarn db:start`) works too for checking plans, with
`PERF_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres`; its timings are faster than
a hosted project's.
