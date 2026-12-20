# Shift POS

Multi-tenant POS (web + Electron) on Supabase. **Read `docs/PLAN.md` first**: it is the spec, the phase checklist and the list of open decisions.

## Stack
React 19 + Vite + MUI 7 (Minimals v7 template, JavaScript), Supabase, Electron (planned). Package manager: yarn.

## Commands
- `yarn dev` — dev server on http://localhost:3030
- `yarn lint` / `yarn lint:fix`, `yarn fm:fix` (prettier), `yarn build`

## Non-negotiables (see PLAN.md §2)
- Every table: `org_id`, `deleted_at`/`deleted_by`, audit trigger. Never hard-delete.
- Money and stock change only through Postgres RPC functions, never direct client writes.
- Permission keys (`can('sales.refund')`), not role names.
- Lists are server-side paginated/sorted/filtered, with state in the URL.
- Hardware goes through `src/hardware` (web + electron adapters).

## Template reference
Removed demo screens live in git commit `f3c4954`; use `git show f3c4954:<path>` to borrow patterns.
Imports use the `src/...` alias. Follow the template's `pages/` (route) → `sections/<domain>/view` (screen) split.
