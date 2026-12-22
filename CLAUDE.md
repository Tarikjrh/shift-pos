# Shift POS

Multi-tenant POS (web + Electron) on Supabase. **Read `docs/PLAN.md` first**: it is the spec, the phase checklist and the list of open decisions.

## Stack
React 19 + Vite + MUI 7 (Minimals v7 template). **JavaScript, not TypeScript** (decided). Supabase, **one project per tenant** (same migrations applied to all). Electron for Windows + macOS (planned). Package manager: yarn.

## Commands
- `yarn dev` — dev server on http://localhost:3030
- `yarn lint` / `yarn lint:fix`, `yarn fm:fix` (prettier), `yarn build`
- `yarn test`: Vitest unit tests (`src/**/*.test.js`) for pure logic: money, permissions, palette
- `yarn db:dev:status|push|test|query|functions`: dev database = the user's test Supabase project (from `.env`, never a client's). `yarn db:new <name>` for migrations. Docker (`db:start`…) is optional. See `supabase/README.md`
- `yarn perf:seed|measure|explain|clean`: performance tests on a throwaway project (`PERF_DB_URL`, or `--dev`); see `scripts/perf/README.md`
- `yarn tenants:status|migrate|deploy-functions`: version & health report of every tenant, migrate (real dry run on each tenant's data first; `--dry-run` alone changes nothing), deploy functions; see `scripts/tenants/README.md`. Release order and rollback: `scripts/tenants/RUNBOOK.md` (migrations must keep the running app working: expand, then contract)

## Where things go
- Data access: `src/api/*` (see `src/api/README.md`), used through TanStack Query. No `supabase` calls in components.
- Which Supabase project: `src/tenant` (env per Vercel project; device override for Electron).
- New tables: migration + `private.enable_standard_features('public.x', 'module')` + RLS with `private.has_permission(...)`. Add pgTAP tests in `supabase/tests/database`.
- **Never edit a migration that has been pushed** (dev project or tenants). Fix forward with a new migration.
- Functions in `private` get EXECUTE for PUBLIC (Postgres default), but anon can't use the schema. Revoke a new SECURITY DEFINER function in `private` from `public, authenticated` unless an RLS policy, view or non-definer function calls it as the user. New public functions: `revoke all ... from public, anon`, then grant `authenticated`.
- Security tests: `02_security.test.sql` holds every table / view / function to the rules (RLS, soft delete + audit, no anon access, read-only views, definer views filter themselves); `95_roles_security.test.sql` checks each role. Add new tables / RPCs to the role suite.
- Languages: en, ar (RTL), fr. Messaging (Twilio) is the last phase.
- Translations: `const { t } = useTranslate('<area>')`; the key is the English text (`t('Pay {{amount}}', { amount })`), with its Arabic and French in `src/locales/langs/{ar,fr}/<area>.json` (plurals: `t('{{count}} items', { count })` + `_one/_other`, Arabic `_zero/_one/_two/_few/_many/_other`). Strings in tables: `tKey('…')`, translated where shown with `t(value)`. Outside React: `// i18n-namespace: <area>` and pass `t` in (see `src/sections/pos/receipt-html.js` / `receipt-i18n.js`). `translations.test.js` fails until every key has its ar / fr text. Isolate amounts and codes inside Arabic text (`useCurrencies().format` already does; in HTML use `<bdi>`). Use logical CSS (`text-align: end`, `padding-inline-start`), never left/right for text. A DataGrid given its own `localeText` must spread `gridLocaleText()` first. New namespace: add it to `namespaces` in `src/locales/locales-config.js` and its JSON in en/ar/fr. Terms: `src/locales/GLOSSARY.md`; `yarn i18n:check [ns]`. Messages the database shows people (`message =` in functions) are translated in the app: after a migration that adds or changes one, run `yarn i18n:db` and add its ar / fr text in `messages.json` (`{{p1}}`… are the values it fills in, in order); show database errors through `getErrorMessage` / `translateDbMessage`, never `error.message`.
- Lists: `useServerTable` (`src/hooks`) + `applyListParams` (`src/api/list.js`). Never load a whole table to filter in the browser. Filters UI: `<ListFilters>` + `<ListFiltersResult>` (`src/components/list-filters`).
- History of a record: `<RecordHistory table id related>` or `<HistoryDialog>` (`src/components/record-history`), reads through `record_history()` (needs `audit.view`; each audit row follows the RLS of the table it came from, `private.can_see_audit_row`). Don't filter `audit_log` on `new_data->>…` from the app.
- Products are saved whole through `save_product(jsonb)` (options, variants, barcodes, prices, components, images in one transaction); CSV through `import_products` / `export_products`. Categories, brands, tax classes are plain table writes.
- Stock: only server functions post movements, through `private.post_stock_movement()` (it updates `stock_levels` and enforces the negative-stock rule). Inventory lists read the `stock_*_list` views. Screens default to the header's working location (`useWorkingLocation()`).
- Purchasing: orders/receipts/returns are RPCs (`save_purchase_order`, `receive_purchase_order`, …); receiving sets the variant cost (weighted average) through `private.apply_receipt_cost()`. Format other currencies with `useCurrencies().format(amount, code)`.
- Clients: plain table writes; the database normalizes phones (`private.normalize_phone`, mirrored in `src/utils/phone.js`), stamps consent who/when and owns the stats cache. Sales/refunds/voids update stats only through `private.apply_client_sale` / `apply_client_refund` / `reverse_client_sale`. Reuse `<ClientFormDialog quick onUseExisting>` (`src/sections/client`) to create clients from the till.
- Till: every POS RPC takes the device's till token (`getTillDevice().token`, added by `src/api/pos.js`). Cart totals on the till come from `src/pos/cart.js`, which must stay identical to `private.price_sale` (same test numbers in `src/pos/pos.test.js` and `75_pos.test.sql`); payments from `src/pos/payment.js` (mirrors `complete_sale`). Hardware only through `src/hardware`.
- Sales management: refunds / voids / edits are RPCs (`refund_sale`, `void_sale`, `edit_sale`; `src/api/sales.js`), each with a reason and an approvals map. Refund line amounts come from `src/pos/refund.js`, which must stay identical to `private.refund_share` (same numbers in `src/pos/refund.test.js` and `80_sales.test.sql`). Voided sales leave `session_cash()`; cash refunds count in it. `sale_items` / `sale_payments` change only inside `edit_sale` (seller, payment method).
- Staff time & payroll: shifts change only through `till_time_clock` (PIN at the till) / `save_time_entry` / `delete_time_entry`; payroll runs and adjustments through their RPCs (`src/api/payroll.js`). Commissions are written by triggers on `sale_items` / `refund_items` / `sales` into the `commission_entries` ledger: don't post them from RPCs. Pay math in `src/payroll` must stay identical to `private.split_overtime` / `commission_amount` / `commission_share` / `month_fraction` / `pay_line` / `split_pay` (same numbers in `src/payroll/payroll.test.js` and `85_staff_payroll.test.sql`). Time inside an approved or paid run is locked.
- Reports: each is `private.report_<key>(filters jsonb) returns jsonb` (rows), listed with its permissions in `private.report_permissions()` and in `src/sections/report/report-defs.js` (columns, filters, chart; a unit test keeps the two lists equal). The app only calls `run_report` / `report_csv` / `available_reports` / `dashboard` (`src/api/reports.js`). Sales reports start from `private.report_sale_lines(filters)`; filters go through `private.report_filters` (business-time-zone days, location access).
- Expenses: `expenses` change only through `save_expense` / `pay_expense` / `void_expense` / `set_expense_receipts` / `till_pay_expense` (`src/api/expenses.js`); categories and recurring expenses are plain table writes (archived, not deleted). Cash paid from a till is a `register_cash_movements` row with `expense_id`. Business-wide expenses (no location) are visible only to people at every location. Expense reports start from `private.report_expense_rows(filters)`; profit & loss is `private.report_profit_and_loss`.
- Actions that may need a manager: `useManagerApproval().ensure(permission, reason)` (`src/sections/till/manager-approval.jsx`); the RPC consumes the approval id.
- Desktop app: `electron/` (see `docs/ELECTRON.md`), `yarn electron:dev` / `electron:pack` / `electron:build:mac|win`. The page only sees `window.shiftpos` (preload); feature code uses `src/hardware`, which also holds the device hardware settings (`getSettings().paperWidth` for receipts). The main process imports `src/hardware/settings.js` and `src/tenant/tenant-address.js`: keep them import-free. React app packages go in `devDependencies` (only `electron-updater` and `serialport` ship in the app).
- Icons: only icons listed in `src/components/iconify/icon-sets.js` work offline (tills). Add new ones there.
- Content-Security-Policy: `electron/content-security-policy.js` is the one source (desktop app, and the web through `vercel.json`, kept equal by a unit test). No inline scripts, no eval; a new external host (CDN, API, monitoring) must be added there. Ship assets with the app rather than loading them from third-party hosts (flags: `country-flag-icons`).
- Performance: policies and views over tables that grow (sales, lines, movements, commissions, time, audit) check rows against the caller read once per query: `private.can_see_sale(…, (select private.caller()))`, `private.caller_can((select private.caller()), 'perm')`, `private.caller_at(…)`, or `(select private.has_permission('x'))` for row-independent checks. Never a bare `private.has_permission(...)` per row in a new view. Small non-definer SQL helpers stay without `set search_path` so Postgres can inline them (`98_performance.test.sql`). Lists sorted by a column need an index in that order. Time a change with `yarn perf:measure --try <migration>` (`scripts/perf/README.md`).
- Errors: unexpected ones are reported by `src/monitoring` (Sentry when the build has `VITE_SENTRY_DSN`, and the tenant's `app_errors` via `log_app_error`); global handlers, React root, query/mutation failures and the desktop main process are already wired. Call `captureError(error, { context })` only for errors caught and swallowed on purpose that still mean a bug. Expected answers (`22xxx`, `42501`, 4xx, lost connection) aren't reported (`shouldReport`). Never put names, phones or emails in `context`.
- The till token: `getTillDevice()` / `saveTillDevice()` (`src/tenant/till-device.js`); on the desktop it lives in the OS keychain (`window.shiftpos.secureStore`), never read localStorage for it directly.

## Gotchas learned the hard way
- **UPDATE/DELETE need a WHERE**, even in functions on single-row tables (`where singleton`): Supabase's API loads `safeupdate`. `01_api_safety.test.sql` scans for this.
- Database tests run on the dev project, which has real data: isolate fixtures (unique names/PINs, set other staff inactive inside the test transaction).
- Inside a `SECURITY DEFINER` function, permission checks still apply to the caller; use `private.begin_system_action()` only for trusted one-off system work.
- `product_variants.cost` is hidden with column privileges (only `products.view_cost` sees costs, via `variant_costs()`): never `select *` from `product_variants`, and grant SELECT on any column you add to it.
- Our own validation errors use SQLSTATE `22023` with a readable message; `getErrorMessage` shows it as is.
- Refusals that must be recorded (failed PINs, lockouts) are **returned**, not raised: raising rolls back the log row.
- Permission checks with `=` on ids that can be NULL: `not (a or x = y)` is NULL, which doesn't raise. Use `coalesce(x = y, false)`.
- Editing a row through the API needs the table's manage permission (`private.tg_stamp`); `*.delete` alone only soft-deletes / restores.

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
