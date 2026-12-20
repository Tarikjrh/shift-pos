# Shift POS

Multi-tenant POS (web + Electron) on Supabase. **Read `docs/PLAN.md` first**: it is the spec, the phase checklist and the list of open decisions.

## Stack
React 19 + Vite + MUI 7 (Minimals v7 template). **JavaScript, not TypeScript** (decided). Supabase, **one project per tenant** (same migrations applied to all). Electron for Windows + macOS (planned). Package manager: yarn.

## Commands
- `yarn dev` — dev server on http://localhost:3030
- `yarn lint` / `yarn lint:fix`, `yarn fm:fix` (prettier), `yarn build`
- `yarn test`: Vitest unit tests (`src/**/*.test.js`) for pure logic: money, permissions, palette
- `yarn db:dev:status|push|test|query`: dev database = the user's test Supabase project (from `.env`, never a client's). `yarn db:new <name>` for migrations. Docker (`db:start`…) is optional. See `supabase/README.md`
- `yarn tenants:status|migrate|deploy-functions`: push schema to tenant projects; see `scripts/tenants/README.md`

## Where things go
- Data access: `src/api/*` (see `src/api/README.md`), used through TanStack Query. No `supabase` calls in components.
- Which Supabase project: `src/tenant` (env per Vercel project; device override for Electron).
- New tables: migration + `private.enable_standard_features('public.x', 'module')` + RLS with `private.has_permission(...)`. Add pgTAP tests in `supabase/tests/database`.
- **Never edit a migration that has been pushed** (dev project or tenants). Fix forward with a new migration.
- Functions in `private` don't get EXECUTE by default: grant to `authenticated` if RLS/triggers call them as the user.
- Languages: en, ar (RTL), fr. Messaging (Twilio) is the last phase.

## Non-negotiables (see PLAN.md §2)
- Every table: `deleted_at`/`deleted_by` + audit trigger. Never hard-delete. (No `org_id`: tenancy is per Supabase project.)
- Every money amount carries a currency (USD/LBP and others). Sales snapshot the exchange rate. Never add amounts across currencies without a rate. See PLAN.md §8.
- Sellable items are **variants** (a product without options has one default variant). Stock is per variant × location.
- Money and stock change only through Postgres RPC functions, never direct client writes.
- Permission keys (`can('sales.refund')`), not role names.
- Lists are server-side paginated/sorted/filtered, with state in the URL.
- Hardware goes through `src/hardware` (web + electron adapters).

## Template reference
Removed demo screens live in git commit `f3c4954`; use `git show f3c4954:<path>` to borrow patterns.
Imports use the `src/...` alias. Follow the template's `pages/` (route) → `sections/<domain>/view` (screen) split.
