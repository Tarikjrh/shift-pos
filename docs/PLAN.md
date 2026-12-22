# Shift POS — Product & Build Plan

> Living document. Update it as decisions are made. Items marked **❓** are still open (see §18).
> Last updated: 2026-12-22 · **Status: Phases 0–9b done (foundation, setup, catalog, inventory & purchasing, clients, the till, the desktop app, sales management, staff time & payroll, reports & dashboard, expenses); Phase 10 (hardening & launch) in progress: RLS & permission suite, tenant ops, app hardening and error monitoring done; translation pass: every screen in Arabic and French, waiting for a native speaker's review; performance pass done (lists, dashboard and history under 0.3 s on a year of a busy shop).**

## Status: what's built so far

| Area | State |
|---|---|
| **Foundation** | Soft delete everywhere, hard deletes blocked, append-only audit log, permission helpers, RLS conventions, first-run setup |
| **Tenancy & ops** | One Supabase project per tenant; per-tenant Vercel env; `/tenant.json`; scripts to migrate (with a real dry run on each tenant's data first), deploy functions and report every tenant's version and health (schema drift, sign-ups, exposed schemas, functions, auth / backups settings); release order and rollback plan in `scripts/tenants/RUNBOOK.md` |
| **Roles & permissions** | 50+ permission keys, 5 system roles + custom roles, editable in Settings; anti-escalation rules enforced in the database |
| **Staff** | Server-side staff list, add/edit, roles & locations, PINs, email invites or PIN-only logins, sign-in log |
| **Tills** | Register a device to a store, "Who's working?" screen with PIN sign-in, lock/switch user, lockouts, manager PIN approvals |
| **Settings** | Business & rules, branding (color + logo), currencies & LBP rate history, roles, tills, locations |
| **Catalog** | Products & services with up to 3 options → variants (SKU, several barcodes, price, cost hidden without `products.view_cost`), categories (tree), brands, tax classes, per-location prices, service components (stock a service uses), pictures, History tab, CSV import (checked preview, all or nothing) and export |
| **Inventory** | Stock ledger (`stock_movements`) + on-hand cache per variant × location (rebuildable), manual adjustments with reasons, transfers between any two locations (draft → sent → received, discrepancies, cancel), stock counts (full/partial, blind, scan to count, post corrections), reorder points + low-stock list, negative-stock rule enforced, movement history per item, header location switcher (working location) |
| **Lists** | Server-side lists with a reusable filter toolbar + filter chips; reusable History view for any record |
| **Money** | USD base, LBP with 5,000 cash rounding, mixed-currency balance/change helpers (unit-tested) |
| **Languages** | English, Arabic (RTL, Lebanese month names, Western digits), French. Every screen is translated (about 2,400 texts in 14 namespaces; Arabic and French machine-drafted with `src/locales/GLOSSARY.md`, waiting for a native speaker's review: `yarn i18n:review > review.csv`); receipts print in the client's language, else the business's receipt language. The database's messages are translated in the app (`yarn i18n:db`). Each person's language applies at sign-in. Still English: PDFs |
| **Purchasing** | Suppliers (currency, terms) and their items (supplier SKU, pack size, last cost, preferred supplier), purchase orders in any currency (rate fixed when placed), partial receiving (weighted-average cost, receivers needn't see prices), close/cancel, returns to suppliers, reorder suggestions → draft orders per supplier |
| **Clients** | Clients with phones normalized for Lebanon (unique, searchable in any format), email, birthday (year optional), language, important notes, marketing consent per channel (who/when recorded by the database), tags, timestamped staff notes; cached stats (spent, refunded, visits, average ticket, first/last visit) recomputed from a ledger the sale functions will feed; list filtered/sorted on tags, consent, birthday month and stats; profile with stats, notes and History; add/edit dialog with a quick mode for the till |
| **Till** | Full-screen sale screen on registered tills (`/pos`, where PIN sign-in lands): product tiles by category, search, barcode scan, variant picker, cart with line/cart discounts (% or amount), price changes, seller per line, client or walk-in (quick create), hold/resume. Payment by method and currency with the amount due and change in any currency (or a mix), cash rounding recorded on the sale, manager approvals for discounts above the limit and price changes, safe retry. Receipts and X/Z reports (browser print, 80/58 mm). Register sessions: float per currency, cash in/out, blind close with counts, over/short per currency. Idle lock |
| **Sales** | Sales list (server-side; filters in the URL: store, period, status, paid by, paid in, seller, client, till session) and sale detail (lines with sellers and what was refunded, payments and change per currency, rates snapshot, rounding, refunds, revisions, History). Refunds by line (restock per line, money back by method and currency at the sale's rates, cash from an open till's drawer, refund slip), voids (while the till session is open, refused once refunded), edits kept as revisions (client, note, seller per line, payment method while the session is open; after close only with the setting + `sales.edit_after_close`), manager PIN approvals for all three. Receipt reprints (marked COPY, with refunds or VOIDED); Z report with refunds, cash refunds and voids |
| **Staff, time & payroll** | Pay setup per person (monthly salary or hourly, overtime rate, net split across currencies) and a default commission. Time clock on the till's lock screen with a PIN (clock in/out, breaks), timesheets with overtime per day or week, shifts added / corrected / deleted by managers with a reason (audited). Commission rules (product > category > staff default > business default; % before tax or fixed per item) and a commission ledger fed by sales, refunds, voids and seller edits; statements per person (PDF). Payroll runs per period (draft → approved → paid, locked once paid): base pay, hours, overtime, commissions, bonuses, deductions, advances, net per pay currency; payslip PDFs, CSV export |
| **Reports & dashboard** | 41 reports (sales, currency, profit, inventory, purchasing, clients, staff, cash, tax, expenses & profit and loss) run in Postgres: filters in the URL (period, day/week/month, location, staff, category, currency, days), chart, server-side sorted and paged grid with totals, CSV of the whole filtered result built by the server, PDF. Base currency except tenders and cash drawers (per currency). Profit and tax need `reports.financial`; costs only for people who see them. Dashboard: today's sales vs yesterday, last 14 days, today by hour, top sellers, live tills, exchange rates, low stock, expenses this month |
| **Expenses** | Expenses (`EXP-000001`) per store or for the whole business, in any currency at the rate of their date (base amount kept), unpaid with a due date → paid (method, date, the currency and amount actually paid) or void with a reason; receipt pictures / PDFs (private storage); History. Category tree (seeded: Rent, Utilities › Electricity / Generator / Water / Internet & phone, Supplies…; archived, not deleted). Recurring expenses (every N weeks or months, end date) create unpaid expenses on their day (pg_cron hourly + when the list opens). Paying from a till's drawer: a new expense or an unpaid bill, cash out of the open session, named on the X/Z report; `expenses.till` up to a business limit, else a manager's PIN. Reports by category / period / location / payee, unpaid & overdue, profit & loss |
| **Desktop app** | Electron for Windows + macOS loading the bundled app (`app://shiftpos`, sandboxed, `window.shiftpos` bridge only). First launch: type the business's web address → its `/tenant.json` is checked and kept on the device. Silent printing to a named printer, or raw ESC/POS (receipt rendered as a 203 dpi image + cut) to a USB/network thermal printer; cash drawer pulse through the printer; serial barcode scanners (plus keyboard scanners). Per-device hardware settings and a test page (Settings > Hardware). Till token encrypted with the OS keychain; Content-Security-Policy on the app and on receipts. Installers: NSIS + DMG, signing/notarization and auto-update wired to env vars (docs/ELECTRON.md) |
| **Security** | Schema-wide security tests (RLS everywhere, nothing for signed-out users but branding / setup status / the till's lock screen, definer internals closed, read-only views, hidden costs) and a role-by-role suite (Admin, Manager, Staff at two stores, Warehouse, Client, a signed-in stranger, custom roles). History (audit log) follows the rules of the table each row came from |
| **Monitoring** | Unexpected errors (browser, desktop app and its main process) go to Sentry when configured and to each tenant's own App errors list (Settings, `audit.view`), without personal data; mistakes people make aren't reported; `yarn tenants:status` counts the last day's |
| **Tests** | 1,162 database tests (pgTAP, on the dev project), 314 unit tests (Vitest); performance timings with `yarn perf:measure` |

**Dev setup:** the app talks to a dedicated test Supabase project (`.env`); `yarn db:dev:push|test|query|functions`. Docker is only needed for the database test runner. See `supabase/README.md` and `scripts/tenants/README.md`.

---

## 1. What we're building

**Shift POS** is an all-in-one point-of-sale system sold to many businesses. Each business (a "tenant") gets its own branding, staff, locations, catalog, stock, clients, payroll, expenses and reports. It runs:

- **In the browser** (back office + POS), and
- **As an Electron desktop app for Windows and macOS** (same UI). Electron adds silent receipt printing, cash-drawer kick and serial-mode barcode scanners.

**Stack:** React 19 + Vite + MUI 7 (Minimals design system), **JavaScript** · Supabase (Postgres, Auth, RLS, Edge Functions, Storage) · Electron.

**Main market:** Lebanon. Prices and payments in **USD and Lebanese pounds (LBP)**, often both on the same sale. Built to support other currencies too.

### Decisions so far

| # | Decision |
|---|---|
| Tenancy | **One Supabase project per tenant** (§4) |
| "Client" | A **customer** who shops in the store. The Client role is their login (§5) |
| Lists | **Server-side** pagination, sorting, search and filters on every data grid (§14) |
| Auth | Email login for owners/managers + **PIN login** for staff on registered tills (§5) |
| Variants | **Yes**: size/color/etc., each with its own stock, barcode and price (§7) |
| Purchasing | **Yes in v1**: suppliers, purchase orders, receiving (§7) |
| Offline | **Not for now**. The till needs internet. |
| Desktop OS | **Windows and macOS** |
| Currencies | Multi-currency, mainly **USD + LBP**, mixed payments, exchange rate history (§8) |
| Language | Stay in **JavaScript** |
| Exchange rate | **One rate**, set in **Settings** by permitted users; every change kept in history (§8) |
| Prices | **Everything is priced in USD** (the base currency) |
| LBP cash rounding | Configurable per business, default **5,000 LBP** |
| Tax / VAT | **Optional**: off by default; when on, rates + inclusive/exclusive prices are configurable (§9) |
| Languages | **English, Arabic (RTL), French**, for the UI and receipts |
| Messaging | **Twilio** (SMS + WhatsApp), built **last**, after launch hardening (§13, Phase 11) |
| Web hosting | **One Vercel project per tenant**, each with its own Supabase env vars (§4) |
| Client portal | **Not for now**. The Client role is seeded but no portal is built (§16) |
| Later, not v1 | Gift cards, store credit, loyalty, appointments, layaway/deposits, selling on credit, client portal (§16) |
| Out of scope | Billing tenants for their subscriptions |
| Error monitoring | **Sentry** (alerts, grouping; one project, tagged by tenant) **and** an error table in each tenant's project (Phase 10) |
| Translations | Arabic and French **machine-drafted**, then reviewed by a native speaker (Phase 10) |
| Performance tests | On a **throwaway Supabase project** with a large fake tenant (`yarn perf:*`). The first run used the dev project, which the owner declared throwaway (`--dev`); `yarn perf:clean` removes the data (Phase 10) |

---

## 2. Core principles (apply to every feature)

| Principle | What it means in practice |
|---|---|
| **Isolation by project** | Each tenant has its own Supabase project (own database, auth, storage). Tenants never share a database. RLS controls *who inside a tenant* sees what (roles, permissions, locations). |
| **Nothing is deleted** | Every table has `deleted_at timestamptz` + `deleted_by uuid`. No `DELETE` policy exists; a trigger blocks hard deletes. "Delete" in the UI = soft delete. Default queries filter `deleted_at is null`. |
| **Full audit trail** | One generic trigger writes every INSERT/UPDATE/soft-DELETE to `audit_log` (table, row id, action, old/new JSON, changed fields, actor, device, location, timestamp). A "History" tab on every record reads from it. |
| **Money & stock change only through server functions** | Completing a sale, refunding, adjusting stock, receiving purchases and running payroll are Postgres functions (RPC) that run in one transaction. The client never writes stock levels, totals or commissions directly. |
| **Ledgers, not counters** | Stock = sum of `stock_movements`. Commissions = rows in `commission_entries`. Cached totals (stock level, client spend) are kept in sync by triggers but can always be rebuilt from the ledger. |
| **Snapshots on documents** | A sale stores the price, name, tax, discount, commission rate **and exchange rate** as they were at the time of sale. Later edits to the catalog or rates never change history. |
| **Money is currency-tagged** | Every money amount has a currency (`amount` + `currency`). The database never adds amounts in different currencies without an explicit rate. |
| **Server-side lists** | Every list paginates, sorts, searches and filters on the server. Filter state lives in the URL (shareable, survives refresh). |
| **Permissions, not role names** | Code checks `can('sales.refund')`, never `role === 'manager'`. Roles are named bundles of permissions, editable per tenant. |
| **Same app, two shells** | Hardware features go through one `hardware` interface with a web adapter and an Electron adapter. Feature code never checks "am I in Electron?". |

---

## 3. Architecture

```
┌─────────────────────────── React app (src/) ───────────────────────────┐
│  pages / sections (UI)  →  hooks (TanStack Query)  →  src/api/*        │
│  src/tenant/   resolves which Supabase project to talk to              │
│  src/hardware/ ── web adapter (window.print, keyboard-wedge, WebSerial)│
│                └─ electron adapter (window.shiftpos bridge)            │
└───────────────────────────────────┼────────────────────────────────────┘
                                    │ supabase-js (REST/RPC/Realtime)
┌───────────────────────────────────▼────────────────────────────────────┐
│ Supabase project, one per tenant (same schema everywhere)              │
│  Postgres: tables + RLS + triggers (audit, soft delete, stock, stats)  │
│            RPC: complete_sale, refund_sale, adjust_stock, receive_po…  │
│  Auth: owner/manager email login + staff PIN sessions at tills         │
│  Edge Functions: pin-login, staff-login (later: messaging, webhooks)   │
│  Storage: logos, product images, receipts/payslips PDFs                │
└────────────────────────────────────────────────────────────────────────┘
┌──────────── Electron (electron/) ────────────┐
│ main: printers (silent/ESC-POS), drawer kick, │
│       serialport scanner, auto-update         │
│ preload: contextBridge → window.shiftpos      │
└───────────────────────────────────────────────┘
```

### Code layout (as built; additions to the template)

```
src/
  api/            # data access, one file per domain (business, staff, roles, currencies,
                  #   locations, staff-access, sign-ins, setup, catalog, products…) + client/errors/list helpers
  hooks/          # useServerTable (server-side lists, state in the URL), useBaseCurrency
  tenant/         # which Supabase project (env / device), till device token, request headers
  money/          # currency rounding, conversion, mixed-payment balance, formatting
  auth/           # Supabase session, permissions from JWT claims, guards (Auth/Setup/Permission)
  theme/branding/ # one brand color -> palette, business branding loaded before sign-in
  components/pin-pad/   # shared touch + keyboard PIN keypad
  components/list-filters/    # filter toolbar + filter chips for server-side lists
  components/record-history/  # History tab / dialog (audit log viewer)
  hooks/use-working-location  # the device's working location (header switcher, x-location-id)
  utils/csv.js    # CSV parse / write (BOM, quoting, formula-safe)
  utils/phone.js  # client phone normalization / display (mirrors private.normalize_phone)
  sections/       # screens: settings, staff, till (lock screen, manager approval), setup,
                  #   catalog (categories, brands), product (list, editor, CSV, history),
                  #   inventory (stock, movements, adjustments, transfers, counts),
                  #   purchasing, client (list, profile, form/quick create, tags, notes)
  pages/, routes/ # route pages and route config (template convention)
  hardware/       # printReceipt / openDrawer / onScan: web adapter (print dialog, keyboard-wedge
                  #   scanner), the desktop adapter (window.shiftpos), device hardware settings
  pos/            # cart pricing, payment settlement, refund amounts, mirroring the database (unit-tested)
  payroll/        # overtime split, commission amounts, pay lines, currency split, mirroring the database (unit-tested)
  sections/report/  # report catalogue (titles, filters, columns, charts), report list + report screen, CSV / PDF
  sections/overview/ # the dashboard (/dashboard) widgets
  sections/pos/   # the till sale screen, payment, receipts / refund slips / Z report HTML, register dialogs
  sections/sale/  # sales list, sale detail, refund / void / edit dialogs, reprints
  sections/payroll/ # Staff tabs Time, Commissions (+ rules), Payroll (runs, adjustments), pay dialog, payslip /
                  #   statement PDFs; sections/till/till-time-clock.jsx (clock in / out on the lock screen)
supabase/
  migrations/     # versioned SQL; the same migrations go to every tenant project
  functions/      # Edge Functions: pin-login, staff-login (+ _shared helpers)
  tests/database/ # pgTAP tests (run on the dev project)
  seed.sql        # local-only sample data (defaults every tenant needs live in migrations)
scripts/
  dev-db.mjs      # dev project: status, push, test, query, deploy functions
  tenants/        # all tenants: status, migrate, deploy functions + new-tenant checklist
electron/         # desktop shell: main, preload (window.shiftpos), printing / ESC-POS / drawer,
                  #   serial scanner, settings file, tenant fetch, updater. See docs/ELECTRON.md
electron-builder.config.cjs   # NSIS + DMG installers, signing/notarization/update from env vars
```

---

## 4. Tenancy: one Supabase project per tenant

**What this gives us:** full data isolation, per-tenant backups and restores, one tenant's load can't slow another, and a tenant can be moved or handed over on its own. No `org_id` column is needed on tables.

**What it costs and how we handle it:**

| Concern | Plan |
|---|---|
| Hosting cost | Each project has its own compute cost on Supabase's paid plans. Factor it into your pricing per tenant. |
| Keeping schemas in sync | One `supabase/migrations` folder is the single source. `scripts/tenants/migrate-all` applies pending migrations to every tenant project in turn, stops on the first failure and reports which tenants are on which version. Supabase's own migration history table in each database shows which version a tenant is on. |
| Edge Functions | `scripts/tenants/deploy-functions` deploys the same functions to every project. |
| Which project does the app talk to? | **Web:** one **Vercel project per tenant**, all built from this repo, each with its own `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` env vars (and its own domain). The build also publishes `/tenant.json` (name + public URL + anon key). **Electron:** on first launch you type the tenant's web address; the app reads its `/tenant.json` and stores the config on the device. |
| Creating a tenant | Create the Supabase project + Vercel project, add the tenant to `tenants.json`, then `scripts/tenants` pushes migrations, deploys functions and creates the first admin (see `scripts/tenants/README.md`). Full automation through the Supabase/Vercel APIs can come later. |
| Secrets | Only the **public anon key** is shipped to browsers. Database passwords and service-role keys live only in your local `.env.tenants` (git-ignored) and in each project's Edge Function secrets. |
| Platform admin | No in-app super-admin across tenants. Tenant management is done by the scripts above (and the Supabase dashboard). |

Each tenant database has a single `business` row (name, logo, settings) instead of an `orgs` table.

---

## 5. Users, roles & authentication

### Roles & permissions
- Default roles seeded in every tenant: **Admin, Manager, Staff, Warehouse, Client**. A tenant admin can edit them or add their own.
- `permissions` are fixed keys, grouped by module, e.g.
  `pos.sell`, `pos.discount.apply`, `pos.discount.override_limit`, `pos.price.override`, `sales.view_all`, `sales.edit`, `sales.edit_after_close`, `sales.refund`, `sales.void`, `rates.manage`, `stock.adjust`, `stock.transfer`, `stock.count`, `purchasing.manage`, `purchasing.receive`, `products.manage`, `clients.manage`, `staff.manage`, `payroll.run`, `reports.view`, `reports.financial`, `settings.manage`, `audit.view`, `messaging.send`.
- Staff can be limited to specific locations (`staff.location_ids`, or "all locations" which only admins can grant). The Warehouse role gets stock, transfers, counts and receiving, but no POS.
- Permissions go into the JWT through a Supabase **Custom Access Token Hook**, so RLS can check `has_permission('sales.refund')` cheaply. The UI uses the same keys (`can()` hook, nav items declare a `permission`).

### The Client role (customers)
- A **client** is a customer who shops in the store. For now clients are records the staff create at the till; they **don't log in**.
- The **Client role** is seeded (with no permissions) so a customer login can be added later without changing the role model. No portal is built for now (§16).

### Staff authentication (as built)
1. **First run:** on a new tenant, the first person to sign up completes setup (their name, the business name, the first store) and becomes **Admin**. After that, sign-up is closed in the app; turn off public sign-ups in Supabase Auth settings.
2. **Owners/managers (back office, web):** email + password. Normal Supabase Auth.
3. **Staff logins**, created from the Staff page by the `staff-login` Edge Function:
   - **Invite by email:** they get an email to set a password (and can also use a PIN at tills).
   - **PIN sign-in only:** no email needed; the login uses an internal address they never see.
4. **Tills:** a manager registers a device to a store (Settings → Tills). The device keeps a secret token (only its hash is stored).
5. **Staff at the till:** "Who's working?" → tap your name → **4–6 digit PIN** → signed in. The `pin-login` Edge Function checks the device, the PIN and that the person works at that store, then returns a **real session for that person** (never a shared till account), so permissions and history always show who did what. **Lock** in the header switches user.
   - PINs are per person (two people may share one: every PIN check picks the person first), trivial PINs are refused, stored as bcrypt hashes in the private schema.
   - **5 wrong PINs lock that person for 5 minutes.**
   - Everyone can set their own PIN (account menu); managers set PINs for staff.
6. **Manager approval:** `useManagerApproval().ensure(permission, reason)` passes straight through if the person has the permission; otherwise the manager taps their name (`approval_staff`: who at this store has the permission and a PIN) and enters their PIN (`approve_with_pin`), which returns an approval that is **single-use, tied to the person who asked and the permission, and expires in 2 minutes**. Actions (refunds, discounts…) consume it and record the approver. Wrong approval PINs count against that manager (5 lock them for 5 minutes, shared with PIN sign-in) and the till (5 in a row lock its approvals for 5 minutes), and go to the sign-in log.
7. **Sign-in log** (Staff → Sign-ins): every PIN attempt (success, wrong PIN, locked out, not allowed here) with till and store, plus email/password sign-ins. Append-only.
8. Later: auto-lock after X minutes idle; staff badge/barcode login.

---

## 6. Branding & theming (per tenant)

The template already supports changing the palette at runtime (`src/theme/with-settings`). We extend it:

- `business.branding = { primary: '#hex', secondary: '#hex', logo_url, logo_dark_url, default_mode, font, radius }`.
- A `generatePalette(hex)` helper builds the full MUI scale (lighter/light/main/dark/darker + contrastText) from **one** chosen color. The admin just picks a color.
- Branding is publicly readable (anon), so the **sign-in page already shows the tenant's logo and colors**. Cached in localStorage to avoid a color flash.
- **Branding settings page** with a live preview, color pickers, the existing presets as quick picks, and logo upload. The receipt template uses the logo too.
- Individual users keep personal display preferences only (light/dark, nav layout, font size) through the existing settings drawer, without the color picker.

---

## 7. Domain model (first cut)

Every table below also has: `id uuid`, `created_at/by`, `updated_at/by`, `deleted_at/by`. Money columns are `numeric(20,4)`, always paired with a currency code.

**Business & people** (built)
- `business` (single row: name, contact, tax number, logo, branding, base currency, languages, timezone, tax on/off + inclusive prices, negative-stock rule, sale-edit-after-close rule, discount-reason rule)
- `locations` (store | warehouse, short code for document numbers, address, receipt header/footer, negative-stock override)
- `permissions` (fixed catalog of permission keys, changed only by migrations)
- `roles` (name, permissions as a text array or `{*}`, max discount % without approval, system flag)
- `staff` (login, name, email, phone, role, status, all locations or a list of location ids, default location, language, till color, `pin_set_at`). Pay lives in `staff_pay` (phase 8), readable only with payroll permissions (and by the person).
- `registers` (tills: location, name, active). Private: `register_tokens` (token hash, last seen, approval lockout)
- Private: `staff_pins` (bcrypt hash, failed attempts, lockout), `pin_approvals` (single-use manager approvals)
- `sign_ins` (append-only: who, login, method, result, till, location)

**Currencies** (see §8)
- `currencies` (code, name, symbol, decimals, cash rounding step, active)
- `exchange_rates` (history: currency, rate against the base currency, effective_from, set_by, note)

**Catalog**
- `categories` (tree), `brands`
- `tax_classes` (name, rate %, one default; used only when the business turns tax on)
- `products` (type: `product` | `service`; name, description, category, brand, tax class, track_stock (always off for services), active). Commission rules: `commission_rules` (phase 8).
- `product_options` + `product_option_values` (up to 3 options, e.g. Size: S/M/L, Color: Black/White)
- `product_variants`: **the sellable item**. SKU, option values, title ("M / Red"), **cost** (column hidden from the API; read with `variant_costs()` and `products.view_cost`), **sale price** (base currency), active. A product without options has exactly one default variant, so all code works with variants only.
- `variant_barcodes` (several barcodes per variant, unique among live rows)
- `variant_location_prices` (optional price override per location; only at locations you work at)
- `variant_components` (what a service or bundle variant **consumes from stock**, e.g. "Hair coloring" uses 1 × dye tube variant; one level, stocked products only)
- `product_images` (public `product-images` bucket; first = main picture)
- Saved as a whole by `save_product(jsonb)`; CSV through `import_products(payloads, dry_run)` / `export_products(filters)`; list read model `product_list` (search over name, SKUs, variant titles and barcodes), `category_tree` (paths, depth, product counts)

**Inventory** (built)
- `stock_movements`: the ledger, **append-only** (like `audit_log`): adjustment, transfer_out/in, count_correction, sale, refund, service_consumption, purchase_receipt, purchase_return; signed qty, `on_hand_after`, unit cost (snapshot of the variant cost unless given) + currency (base), reason, reference document, staff. Written only by server functions through `private.post_stock_movement()`.
- `stock_levels` (variant × location → on_hand, reorder_point, reorder_qty, last_movement_at). `on_hand` is a cache kept by the movement trigger (changes only while a movement posts; cache-only updates aren't audited), rebuildable with `rebuild_stock_levels()` (admin). `reserved` / `incoming` come with sales holds / purchasing if needed.
- `stock_adjustments` (number, location, reason, note; its lines are the movements) via `adjust_stock(location, reason, items[{variant_id, quantity | set_to}], note)` (`stock.adjust`)
- `stock_transfers` + items: `save_stock_transfer` (draft) → `send_stock_transfer` (out of "from") → `receive_stock_transfer` (what arrived goes into "to" at the sent cost; shortages stay as discrepancies, a note is required) or `cancel_stock_transfer` (a sent one puts the stock back). Sender needs access to "from"; any active location can be the destination (`transfer_destinations()`); only "to" receives (`stock.transfer`).
- `stock_counts` + items: `start_stock_count` (full = every stocked variant, partial = a category or scanned items; blind hides expected from people without `stock.adjust`), `save_stock_count`, `post_stock_count` (counted − on hand at posting → count_correction; full counts zero what wasn't found), `cancel_stock_count` (`stock.count`)
- Document numbers per kind and location: `ADJ-`, `TR-`, `CNT-<code>-000001` (`private.next_document_number`, reused for sales later)
- Read models (filter by `stock.view` + location access themselves, costs only with `products.view_cost`): `stock_level_list` (every stocked variant × location, status ok/low/out/negative), `stock_movement_list`, `stock_adjustment_list`, `stock_transfer_list`, `stock_transfer_item_list`, `stock_count_list`, `stock_count_item_list`; `search_stock_variants(q, location)` for pickers (exact barcode/SKU first)

**Purchasing** (built)
- `suppliers` (contact, currency they invoice in, payment terms, notes, active); plain table writes (`purchasing.manage`), soft delete (`purchasing.delete`) refused while orders are open
- `supplier_variants` (supplier SKU, pack size, preferred supplier: one per variant; `last_cost` + currency set by receiving, column hidden: read through `supplier_variant_list`). Linked automatically when an order is placed or received.
- `purchase_orders` + items: `save_purchase_order` (draft, any active currency with a rate) → `order_purchase_order` (placed; today's rate fixed on the order) → `receive_purchase_order` (partial receipts) → partially received / received; `close_purchase_order` (nothing more expected), `cancel_purchase_order` (draft, or placed with nothing received; reason required once placed)
- `purchase_receipts` + items (`RCV-`): receiving posts `purchase_receipt` movements at the cost converted at the order's rate, updates the variant cost to the **weighted average** over stock on hand (all locations) and the supplier's last cost. Changing a cost while receiving needs `purchasing.manage`; receivers with only `purchasing.receive` don't see prices.
- `purchase_returns` + items (`RTN-`): `create_purchase_return` posts `purchase_return` movements (negative-stock rule applies) at the supplier's last price (same currency) or the item cost; optional link to the order. Returns don't change the average cost.
- `reorder_suggestions(location)`: variants whose on hand + still on order (drafts included) is at or under the reorder point; quantity = reorder quantity (else enough to get back above the point) rounded up to the supplier's packs; supplier = preferred, else last received from. `create_reorder_purchase_orders` → one draft per supplier priced at the last cost.
- Costs in all purchasing views are visible with `products.view_cost` or `purchasing.manage`

**Clients** (built)
- `clients` (first/last name, phone, email, birthday as day + month + optional year, preferred language (null = the business's), important notes, `tag_ids`, marketing consent per channel `sms|whatsapp|email_consent` with `*_consent_at/_by` (staff) stamped by the database). Phone: typed any way (03 123 456, 70-123-456, +961…, 00961…; other countries need + or 00), stored as E.164 by `private.normalize_phone()` (mirrored in `src/utils/phone.js`), unique among live clients with a readable error naming the owner. `search` (lowercase names, email, phone in E.164 and local forms) has a trigram index. Plain table writes (`clients.manage`); column grants keep stamps, consent who/when and stats out of the app's reach. Deleting/restoring needs `clients.delete`.
- Cached stats on the client row, base currency, not audited and not counted as an edit: `total_spent` (net: sales − voids − refunds), `total_refunded`, `visit_count`, `avg_ticket` (sales after voids ÷ visits, before refunds), `first_visit_at`, `last_visit_at`. Source of truth: the append-only `private.client_activity` ledger. Phase 5/7 feed it with `private.apply_client_sale(client, sale, amount_base, at)`, `private.reverse_client_sale(client, sale)` (void / sale moved to another client) and `private.apply_client_refund(client, sale, refund, amount_base, at)`; each recomputes that client's cache. `rebuild_client_stats(client?)` (admin). A deleted client's cache catches up when restored.
- `client_tags` (name, color; deleting hides the tag, clients keep the id), `client_notes` (body, pinned, author staff id; only the author edits the text; deleting needs `clients.delete`), read with authors through `client_note_list`

**Sales** (built in phases 5 and 7)
- Every till function takes the device's till token (`private.till_register`): sales and cash belong to a registered till, its store and its open session.
- `register_sessions` (`Z-<code>-000001`, one open per till) + `register_session_currencies` (float per currency; expected, counted and difference set at close) + `register_cash_movements` (append-only cash in/out with a reason). `open_register_session`, `register_cash_move` (`pos.cash_in_out`, can't take out more than expected), `close_register_session` (every currency with cash must be counted), `register_session_report` (X while open, Z once closed). Expected cash per currency = float + cash payments − change ± cash in/out.
- `sales` (id generated by the till: **completing the same id again returns the first sale**; number per location `HAMR-000123`; location, register, session, cashier, client **or walk-in**; status `held` | `cancelled` | `completed` | `voided` | `refunded` | `partially_refunded`; base currency; **rates snapshot** of every active currency; item count, subtotal, discount total, one cart discount (% or amount, reason, approver), tax on/inclusive flags, tax total, total, paid, change, **rounding** = paid − change − total; note). Held sales keep the cart as JSON (`held_cart`) and touch neither stock nor money.
- `sale_items` (immutable: variant + snapshots of name/title/SKU, qty, list price and charged price (+ approver when changed), line discount % or amount, share of the cart discount, tax rate/amount, net and total, **unit cost** (services: their components), hidden like product costs; seller `staff_id` for commission)
- `sale_payments` (cash | card | transfer | other; currency, amount, rate used, amount in base, reference) and `sale_change` (per currency): immutable
- `complete_sale(token, sale)`: prices the cart again (`private.price_sale`, mirrored by `src/pos/cart.js`: location price, line discount, cart discount shared in proportion with the last line taking the rounding, tax per line included or added), refuses a total that differs from the till's `expected_total`, needs `pos.discount.apply` / role limit or `pos.discount.override_limit` / `pos.price.override` (or a manager approval id), a reason when the business requires one, payments within the cash-rounding tolerance (half a cent, or the largest cash step of the cash currencies used), change only from cash; posts `sale` movements (services: `service_consumption` of their components; the negative-stock rule applies), updates client stats, numbers the sale.
- `hold_sale`, `held_sales`, `discard_held_sale`; `pos_context` (till, store, business rules, my discount limit, open session); `pos_products` (tiles), `pos_variants` (a product's variants, or a scanned barcode / SKU), `pos_cart_variants` (today's data for a resumed cart); `sale_receipt` (everything a receipt prints)
- Reading: `sales` and its lines/payments/change are visible with `sales.view_all` (at your locations), your own with `sales.view_own` or `pos.sell`, and held carts to anyone selling at that store
- `refunds` (`RF-<code>-000001`, id from the caller so a retry returns the first refund) + `refund_items` (sale line, quantity, its share of the line total and tax: the last units take what's left, so a line refunded in pieces adds up exactly; mirrored in `src/pos/refund.js`; restock flag) + `refund_payments` (method, currency, amount, the sale's rate, base amount, reference; cash belongs to the refunding till's open session). `refund_sale(refund, token?)`: `sales.refund` or a manager approval, a reason, lines no more than what's left, money back within the cash-rounding tolerance (the gap is the refund's `rounding`), no more cash than the drawer holds; restocked products post `refund` movements at the sale's unit cost to the refunding till's store (the sale's store from the back office); services are never restocked; client stats through `private.apply_client_refund`; the sale becomes `partially_refunded` / `refunded` with `refunded_total`.
- `void_sale(sale, reason, approvals)`: `sales.void` or an approval, only while the sale's till session is open and only with no refunds (refund instead). Posts `sale_void` movements reversing every stock movement of the sale (components of services too), `private.reverse_client_sale`; the sale's cash payments and change leave `session_cash()` (and the X/Z report, which lists voids apart); returns the cash to hand back per currency.
- `sale_revisions` (append-only: number, reason, changes `[{field, from, to}]`, approver). `edit_sale(sale, changes, reason, approvals)` changes the client (refused once refunded; stats move with `reverse_client_sale` / `apply_client_sale`), the note, a line's seller, a payment's method / reference (only while its session is open). `sales.edit` while the session is open; after it closed, `business.allow_sale_edit_after_close` and `sales.edit_after_close`. `sale_items` / `sale_payments` stay immutable except those columns inside `edit_sale`.
- Reading: `sale_list` (view: completed / voided / refunded sales the caller may see, with sellers, payment methods and currencies for filtering), `sale_detail(id)` (everything the sale screen shows + `rules`: refundable, voidable, which edit permission applies), `sale_staff_options(location)`, `sale_receipt` (now with refunds and the void, for reprints)
- Commissions (phase 8): triggers on `sale_items`, `refund_items` and `sales` write `commission_entries`; the sales RPCs didn't change.

**Staff & payroll** (built in phase 8)
- `time_entries` (staff, location, till, clock in/out, breaks `[{start, end}]` on the entry, source till | manager, note, last correction who/when/why; every version in `audit_log`). `till_time_clock(token, staff, pin, action)` runs without a session (anon): the PIN says who it is; wrong PINs share the PIN sign-in lockout and go to `sign_ins` (detail "Time clock"); refusals are returned, not raised. Needs `time.clock` in the person's role and work at the till's store. Managers: `save_time_entry(entry, reason)`, `delete_time_entry(id, reason)` (`time.manage`, location access): no overlaps, breaks inside the shift, at most 24 h, nothing in the future. Hours belong to the local day (business time zone) the shift started. Time in an approved or paid run is locked (trigger). Reading: `time_entry_list` (time.manage at your locations, else your own), `timesheet(from, to, location?, staff?)` (minutes per day, regular / overtime).
- Overtime: `business.overtime_period` (day | week, Monday–Sunday), `overtime_after_hours` (default 48), `overtime_multiplier` (default 1.5). `private.split_overtime` == `splitOvertime` in `src/payroll`.
- `commission_rules` (scope product | category | staff | default, % of the line before tax or fixed per item; one live rule per target; plain table writes with `payroll.run`, deleting needs `payroll.delete`). Resolution: product > nearest category up the tree > the seller's default > business default (`private.commission_rule`).
- `commission_entries` (append-only ledger, base currency; staff, kind sale | refund | void | reassign_out | reassign_in, sale, line, refund, signed quantity and base, the rule as it was, amount, earned_at, `payroll_run_id`). Written by triggers: + a sale line (its seller), − refund lines (share by quantity of what the line still carries, the last units take the rest: `private.commission_share` == `commissionShare`), − a void (what the lines still carry), −/+ a seller change (old seller loses what the line carries, the new one gets the line's commission under their rule for the units not refunded). **Commissions start when the phase 8 migration ran** (`private.payroll_settings.commissions_from`); earlier sales never earn any (no rules existed, so a backfill would have found nothing). Rule changes apply to later sales. Reading: `commission_entry_list`, `commission_summary(from, to, location)` (earned, taken back, net, not paid yet), `commission_rule_list`.
- `staff_pay` (pay type none | salary (per month) | hourly, overtime rate (null: hourly × multiplier; salaried: none), `pay_split` `[{currency, percent}]` (empty = all in base), note); plain table writes with `payroll.run`.
- `pay_adjustments` (bonus | deduction | advance, date, amount in any currency at today's rate → base; `save_pay_adjustment`, `delete_pay_adjustment`): picked up by the first run whose period ends on or after the date; locked once that run is approved.
- `payroll_runs` (`PAY-000001`, period ≤ 2 months, never overlapping, draft → approved → paid, rates and overtime rule as last calculated, totals per pay currency) + `payroll_lines` (per person: pay setup snapshot, regular / overtime minutes, base pay (salary × share of each month: `private.month_fraction`; or set by hand), hours pay, overtime pay, commissions, bonuses, deductions, advances, gross, net, `amounts` per currency). `create_payroll_run`, `recalculate_payroll_run`, `update_payroll_line` (base pay by hand, note), `approve_payroll_run` (recalculates; refuses open shifts in the period and negative nets), `reopen_payroll_run`, `mark_payroll_run_paid`, `delete_payroll_run` (drafts; releases claims). A draft **claims** unpaid commission entries and adjustments up to its end, so nothing is paid twice. Lines: everyone on a salary, and anyone with closed shifts, commissions or adjustments in the period. Pay math `private.pay_line` / `private.split_pay` == `payLine` / `splitPay`. `payroll_run_detail(id)` feeds the run screen and payslips; staff can read their own line once the run is paid.

**Expenses (phase 9b)**
- `expense_categories` (tree like product categories: Rent, Utilities, Supplies, Maintenance, Marketing, Fees…; seeded with a few, editable; plain table writes with `expenses.manage`).
- `expenses` (`EXP-000001`; date, location or none for the whole business, category, payee (free text, or a supplier), description, reference / invoice number, amount **in any currency + the rate on the day → base amount**, status `unpaid` (with a due date) → `paid` (date, method: cash, card, bank transfer, cheque, other; paid from a till's drawer or not) or `void` (reason), receipt pictures (storage), recorded by). Money moves only through RPCs: `save_expense`, `pay_expense`, `void_expense` (never deleted; edits audited, locked once paid unless `expenses.edit_paid`).
- Paid in cash from a till: writes a `register_cash_movements` row (−, reason "Expense EXP-…") in the open session and currency, so the drawer count and Z report stay right. Needs `expenses.till`, or a manager approval above a limit (`useManagerApproval`).
- `recurring_expenses` (rent, generator subscription, internet…: category, payee, amount + currency, every N months / weeks, next date, end date): a daily job creates the `unpaid` expense on its day; someone confirms and pays it.
- Not expenses, so nothing is counted twice: stock bought on purchase orders (it is inventory; its cost reaches profit as COGS when sold) and payroll (paid runs feed profit & loss from `payroll_runs` directly). Supplier bills / payables stay out of v1.
- **As built (`20261231000000_expenses`, `20261231010000_expense_reports`):** `expense_categories` (tree; plain writes with `expenses.manage`; archived with `is_active`, since there is no `expenses.delete`), `expenses` (written only by `save_expense`, `pay_expense`, `void_expense`, `set_expense_receipts`, `till_pay_expense`; read through `expense_list`). The rate is the one given, else the last rate set before the expense's day ended; editing keeps the rate for the same currency and day. A payment records `paid_currency` / `paid_amount` / `paid_rate` (another currency than the expense's is allowed: the amount actually paid); profit & loss uses the expense's base amount. Paid expenses change only with `expenses.edit_paid`, and never their payment. Voiding an expense paid from a till whose session is still open puts the cash back in that drawer (a + cash move); once the session is closed, the drawer isn't touched. Visibility: `expenses.view` at the expense's store; business-wide ones (no store) only for people at every location (`private.can_see_expense`). Receipts: bucket `expense-receipts` (private, 10 MB, pictures and PDF), `<expense id>/<file>`, readable by whoever sees the expense (signed links). `recurring_expenses` (plain writes; `next_on`, `anchor_day` for monthly dates past the 28th, `due_days`) and `private.run_recurring_expenses()`: catches up missed dates (60 at most per run), never twice for the same date (unique `(recurring_id, spent_on)`), at the rate of each date; pg_cron job `shiftpos-recurring-expenses` hourly, and `public.run_recurring_expenses()` when the Expenses list opens. Till: `till_pay_expense(token, expense, approvals)` — `expenses.manage`, or `expenses.till` with the base amount up to `business.expense_till_limit` (null: no limit); otherwise a manager approval for `expenses.manage`; `register_cash_movements.expense_id` links the cash out (reason "Expense EXP-…"), and the session report lists cash moves with their expense number and an `expenses` total per currency. `till_unpaid_expenses(token)` for people with `expenses.view`. Dashboard: `expense_summary(location)`.

**Messaging**
- `message_templates`, `segments` (saved rules: tags + stats, e.g. "spent > $500 and no visit in 60 days")
- `campaigns` (segment, channel, template, schedule), `messages` (per recipient, status, provider id, cost), `opt_outs`

**System**
- `audit_log` (built), `sign_ins` (built); later: `numbering_sequences` (receipt/refund/transfer/PO numbers per location), `attachments`

---

## 8. Multi-currency (USD + LBP and others)

### Concepts
- **Base currency:** the currency the business keeps its books in. Set once per tenant (USD for most Lebanese businesses). All reports, client stats, commissions and profit are calculated in it.
- **Enabled currencies:** e.g. USD and LBP. Each has its own decimals and **cash rounding** (USD to 0.01; LBP to a step such as 1,000 or 5,000, configurable).
- **Exchange rate:** how many units of a currency equal 1 base unit (e.g. `1 USD = 89,500 LBP`). Stored as **history** in `exchange_rates`. Each change records who set it, when, and an optional note.

### Exchange rate management
- **One rate per currency**, set in **Settings → Currencies** (permission `rates.manage`). The same page shows the full history and who changed it.
- The current rate is visible in the POS header. Changing it takes effect immediately for new sales and shows a notice on open tills.
- Optional daily reminder: "the LBP rate hasn't been updated today".

### Prices
- **Everything is priced in the base currency (USD).** Variants have no price-currency column.
- At the till the cart is shown in USD and LBP. LBP amounts use the LBP cash-rounding step (configurable, default 5,000).

### Paying in both currencies
Example: total **$23.50** at 89,500 LBP/USD.
1. The customer pays **$20 cash** → remaining $3.50 = **313,250 LBP** → rounded to **315,000 LBP** (5,000 step).
2. The customer hands over **400,000 LBP** → overpaid by $0.97 (86,750 LBP) → change **$0.97**, or **85,000 LBP** after LBP cash rounding. The cashier chooses which currency to give the change in, or a mix. (These exact numbers are unit-tested in `src/money/money.test.js`.)

How it's stored:
- Each `payments` row keeps its own currency, amount, the rate used, and the base equivalent.
- `sale_change` records the change given per currency.
- The rate is snapshotted on the sale, so the receipt and reports show exactly what happened, even after the rate changes.
- Rounding differences go to a visible "rounding" amount on the sale, so the books always balance.
- The receipt shows the total in both currencies, the rate used, and each tender and change by currency.

### Cash drawer per currency
- A register session opens with a float **per currency** and closes with a count **per currency**.
- Expected cash per currency = float + cash payments in that currency − change given in that currency ± cash in/out.
- The Z-report shows over/short per currency plus the base-currency total.

### Elsewhere
- **Refunds:** money goes back in any currency at the **sale's rates** (its snapshot; a currency added since uses today's rate). As built there is no option to refund at today's rate instead (§18).
- **Purchasing:** POs in the supplier's currency with a rate snapshot. Variant cost is kept in base currency for margin reports.
- **Payroll:** pay is worked out in the base currency; each staff member's net is paid in one currency or split by percent across several, converted at the rates when the run was last calculated (approval recalculates). Advances can be recorded in any currency (base amount at that day's rate).
- **Reports:** in base currency by default, with a breakdown by tender currency where it matters (cash, payments, Z-reports).

---

## 9. Key business rules

- **Discounts:** per line or whole cart, as **%** or **fixed amount** (fixed amounts in the sale's display currency, stored with base equivalent). A maximum discount % per role; beyond it needs manager PIN approval. Discount reasons optional or required (setting).
- **Hold / park orders:** a sale saved with status `held` that doesn't touch stock. Resume from any register at the same location. Optional auto-expiry.
- **Negative stock:** setting `allow_negative_stock` (for the business, overridable per location). When allowed: warn and continue. When not allowed: block the line. Low-stock warning at the reorder point.
- **Services:** not stocked themselves, but consume their `product_components` from the selling location when sold.
- **Walk-in vs client:** sales default to walk-in. Attach a client at the till by phone/name search, or quick-create one. Client stats update only for attached sales.
- **Commission:** each line can be assigned to a staff member (default = the cashier, or a "seller" picked for the whole sale). The rate resolves in order: product rule → category rule (nearest up the tree) → staff default → business default, on the line after discounts and before tax (or fixed per item). Stored with its rule in the commission ledger at sale time. Refunds and voids reverse it automatically; a seller edit moves it.
- **Editing sales:** controlled by settings + permissions:
  - `held` sales: freely editable.
  - `completed`, register session still open: `sales.edit`.
  - After the session closes: `sales.edit_after_close`, or disabled entirely by setting.
  - Every edit creates a revision plus compensating stock/commission movements. Never silent.
  - As built (phase 7): edits change the client, note, seller per line and a payment's method; items, quantities and prices change through a refund (and a new sale), so no stock moves on an edit.
- **Refunds:** full or partial by line, restock toggle, refund method and currency, reason, permission-gated with optional manager approval.
- **Void/cancel:** only before the register session closes. Reverses everything. Reason required.
- **Numbering:** sequential per location (e.g. `DT-000123`), generated on the server.
- **Tax (optional):** `tax_enabled` is off by default. When on: tax classes with rates (e.g. VAT 11%), a business-wide choice of **tax-inclusive or tax-exclusive** prices, per-product tax class, and tax shown on receipts and in reports.
- **Languages:** the UI is available in English, Arabic (right-to-left) and French; each user picks theirs. Receipts print in the business's receipt language (or the client's preferred language).

---

## 10. POS terminal (the till screen)

- Full-screen, touch-friendly, works with keyboard + scanner. Separate from the back-office layout.
- Header: location, register, cashier, **current exchange rate**, session status.
- Product grid (categories, favorites) + search + **scan to add** (scanning a variant barcode adds that exact variant; picking a product with options opens a variant picker).
- Cart: qty, line discount, assign staff, notes, price override (permission). Totals shown in **USD and LBP**.
- Client picker / walk-in, with the client's quick stats shown.
- Pay: split tender **across methods and currencies**, change calculator per currency, open drawer, print/WhatsApp receipt.
- Park/hold and resume orders, quick staff switch (PIN), lock screen.
- Register session open/close with cash count per currency and Z-report.
- Requires internet (no offline mode for now). Shows a clear "connection lost, sale not saved" state and retries safely without creating duplicate sales (idempotency key per sale).

---

## 11. Electron app & hardware (Windows + macOS)

| Capability | Electron | Browser fallback |
|---|---|---|
| Receipt printing | Silent print to a named printer (`webContents.print({silent, deviceName})`) or raw ESC/POS to thermal printers | Print dialog (`window.print`) with an 80 mm/58 mm receipt layout |
| Cash drawer | ESC/POS "kick" pulse through the receipt printer (most drawers plug into the printer), or a serial/USB drawer | Not available |
| Barcode scanner | Serial mode via `serialport` (COM on Windows, `/dev/tty.*` on macOS, USB-CDC) **and** keyboard-wedge mode | Keyboard-wedge mode (fast-keystroke detection); optional Web Serial API in Chrome/Edge |
| Label printing | Later: barcode labels for variants | Later |
| Customer display | Later: second window facing the customer | — |

- `src/hardware/index.js` exposes `printReceipt()`, `openDrawer()`, `onScan()`, `listPrinters()`, `getSettings()` / `saveSettings()`, `listSerialPorts()`, `scannerStatus()`, `appInfo()`. It picks the Electron adapter when `window.shiftpos` exists.
- As built (phase 6): raw ESC/POS prints the receipt HTML as a raster image (so Arabic and logos match the driver output) and goes to a network printer (TCP 9100) or the named printer (CUPS `lp -o raw`, Windows spooler RAW). Settings live in `<userData>/hardware.json` (desktop) or localStorage (browser: paper width only). Details and build/sign/update steps: `docs/ELECTRON.md`.
- Electron loads the **bundled** app (not a remote URL), with `contextIsolation: true` and a minimal preload bridge.
- Tenant setup on first launch: enter the tenant code → stores Supabase URL + anon key → manager signs in → register the device.
- Per-register hardware settings (printer, paper width, scanner port/baud, drawer pin) are stored on the device (not synced to `registers` yet, see §18).
- Packaging: `electron-builder` → Windows installer (NSIS) + macOS DMG (signed and notarized: needs an Apple Developer account). Auto-update via `electron-updater`. A Windows code-signing certificate is recommended so SmartScreen doesn't warn.

---

## 12. Reports

All built as Postgres functions/views with date range, location, staff, category and currency filters, and CSV/PDF export. Amounts are in base currency unless the report is about tenders.

- **Sales:** by day/week/month, location, register, staff, product/variant, category, payment method, hour of day; discounts given; voids; refunds
- **Currency:** payments received per currency, change given per currency, rate history, rounding totals
- **Profit:** revenue, cost (COGS), gross margin by product/category
- **Inventory:** stock on hand & value per location, low stock, movement history, dead stock, transfer and count variance
- **Purchasing:** open POs, received vs ordered, spend by supplier, supplier price history
- **Clients:** top clients, new vs returning, lapsed clients, visit frequency
- **Staff:** sales per staff, commissions, hours worked, payroll summary
- **Cash:** register sessions, Z-reports, cash over/short per currency
- **Tax:** tax collected by rate/period
- **Expenses (phase 9b, built):** expenses by category / month / location / payee, unpaid and overdue, and **profit & loss**: net sales − COGS = gross profit − expenses − payroll (paid runs, by period) = net profit, per location where it can be split (business-wide expenses and payroll shown as their own line)
- **Dashboard:** today's sales, live register status, current rate, low-stock alerts, top sellers

**As built (phase 9):** each report is `private.report_<key>(filters jsonb)`; the app calls `run_report(key, {filters, sort, desc, offset, limit, totals})` (sorting, paging and totals on the server), `report_csv(key, {filters, sort, desc, columns})` (the whole filtered result as CSV, BOM + CRLF, formulas defused), `available_reports()` and `dashboard(location)`. Who may run what is `private.report_permissions()` (mirrored by `src/sections/report/report-defs.js`, checked by a unit test). Filters: `from`/`to` (days in the business time zone, default the last 30 days, at most three years), `location_id` (must be one you work at; none = all yours), `staff_id`, `category_id` (with subcategories), `currency`, `group` (day/week/month), `days`. Sales reports read completed sales by completion day (voids out; net = total − refunded, refunds against the sale's day); the refunds, voids, tax-refunded and tender reports use the day the refund / void happened. Not built as reports (the screens already cover them): movement history (Inventory → Movements), supplier price history, Z-reports (sale screens and the till).

---

## 13. Messaging (WhatsApp + SMS via Twilio)

- Build a **segment** from tags + stats (spent, visits, last visit, birthday month, location) → preview the recipient count → pick a **template** → send now or schedule.
- **Automations** later: birthday message, "we miss you" after N days, receipt by WhatsApp.
- Sending runs through an Edge Function + a queue table; Twilio status callbacks update each message's delivery status. Twilio credentials are stored as Edge Function secrets in each tenant project.
- Consent: per-client opt-in per channel, automatic opt-out handling ("STOP").
- WhatsApp marketing messages must use **approved templates** (submitted through Twilio to Meta). Free-form text is only allowed within 24 h of the client messaging the business.
- Templates support English, Arabic and French, picked by the client's preferred language.

---

## 14. Lists: the server-side data grid pattern (built once, reused everywhere)

Applies to clients, products/variants, sales, stock, suppliers, POs, staff, audit log and every other list.

- `useServerTable({ resource, columns, defaultSort })`: syncs page/pageSize/sort/search/filters with URL search params and builds the Supabase query (`.range()`, `.order()`, `.ilike()`/full-text, filters, `count: 'exact'`).
- MUI DataGrid with `paginationMode`, `sortingMode` and `filterMode` set to `"server"`.
- Complex lists (e.g. clients filtered by stats, stock across locations) read from Postgres views or RPCs, so filtering stays on the server.
- Postgres indexes on every filterable/sortable column; `pg_trgm` for fuzzy name/phone/SKU search.
- Reusable filter toolbar + "filters result" chips (the template has these components).
- Export CSV of the *filtered* result, generated on the server.

---

## 15. Build phases

Each phase ends with something usable and demoable. Check items off as we go.

### Phase 0: Foundation
- [x] Strip the template (demo apps, mock data, 4 unused auth providers, ~40 unused packages)
- [x] Supabase-only auth wiring, clean routes (`/auth/*`, `/dashboard`, `/error/*`)
- [x] Decide language: JavaScript
- [x] Languages: English, Arabic (Lebanese month names, Western digits, RTL), French
- [x] Supabase CLI local dev (`supabase/` folder, migrations, seed, `yarn db:*` scripts)
- [x] Tenant config (`src/tenant`): env vars per Vercel project for web, `/tenant.json` emitted at build, device-stored override for Electron, "not connected" screen
- [x] Tenant scripts: `tenants:status`, `tenants:migrate`, `tenants:deploy-functions` + new-tenant checklist (`scripts/tenants/README.md`)
- [x] TanStack Query + `src/api` layer (`unwrap`, `ApiError`, soft delete/restore, record history) + error/toast conventions; cache cleared on sign-out
- [x] Base migration: soft-delete + audit triggers, block-delete trigger, `has_permission()` helper, RLS conventions (`supabase/README.md`)
- [x] Database tests for the foundation (pgTAP), run against the dev Supabase project

### Phase 1: Business setup, auth, roles, branding, currencies
- [x] `business`, `locations`, `staff`, `roles`, `permissions` + seed defaults (incl. Client role), with anti-escalation guards
- [x] Custom access token hook (role, permissions, staff id, locations in JWT). **Must be enabled per project:** Authentication → Hooks → Customize Access Token → `public.custom_access_token_hook`
- [x] First-run setup: the first sign-up becomes Admin, names the business and first store (then turn off public sign-ups in Supabase Auth settings)
- [x] Register devices as tills; till sign-in screen; PIN rules and lockouts; manager PIN approvals (database)
- [x] Edge Functions written: `staff-login` (invite / PIN-only login), `pin-login`
- [x] Deploy the Edge Functions and test PIN sign-in end-to-end (cashier session verified: role, permissions, location, UI and database enforcement)
- [x] Sign-in log: every PIN attempt (with till and location) and email sign-ins, append-only; Staff → Sign-ins tab (audit.view)
- [x] "Set my till PIN" in the account menu; shared PIN pad; manager-approval dialog + `useManagerApproval().ensure(permission, reason)` (Tills → "Test a manager PIN")
- [x] `usePermissions()` / `can()`, `<PermissionGuard>`, nav filtered by permission
- [x] Branding engine (`generatePalette`, brand colors from the DB before sign-in, cached)
- [x] Branding settings page (color presets/picker, live preview), logo upload (public `branding` bucket)
- [x] Uploaded logo shown everywhere the app shows its logo (header, sign-in, till, setup); receipts come with the POS (phase 5)
- [x] Currencies & exchange rates in the DB (USD base, LBP 5,000 rounding, rate history) + `src/money` helpers (unit-tested)
- [x] Settings → Currencies page: set the rate (with % change warning), history, cash rounding, active currencies
- [x] Settings area (permission-filtered tabs): business & rules, branding, currencies & rates, locations
- [x] Settings → Roles & permissions; Settings → Tills; Staff page (server-side list, add/edit, PINs, logins)

### Phase 2: Catalog
- [x] `useServerTable` (built in phase 1 for Staff)
- [x] Reusable filter toolbar / filter chips (`src/components/list-filters`, used by Staff, Sign-ins, Brands, Products)
- [x] Categories (tree), brands, products & services, **options & variants**, barcodes, pictures, cost/sale price (base currency), tax classes (Settings → Taxes)
- [x] Per-location price override, service components
- [x] Record **History** tab (`src/components/record-history`; products, categories, brands, tax classes)
- [x] CSV import/export of products and variants (export follows the list filters; import previews, then saves all or nothing)

### Phase 3: Inventory, locations & purchasing
- [x] Stock levels per variant × location, movement ledger, manual adjustments with reasons (Inventory → Stock, Movements, Adjustments)
- [x] Transfers store ⇄ warehouse ⇄ store (draft → sent → received, discrepancies, cancel)
- [x] Stock counts (stocktake) with variance posting (full/partial, blind, scan to count)
- [x] Negative-stock setting + warnings (enforced on every movement that takes stock out), low-stock list at the reorder point
- [x] Location switcher in the header (reuse `workspaces-popover`): the device's working location
- [x] Suppliers, purchase orders (multi-currency), receiving (partial), purchase returns, reorder suggestions (Purchasing → Orders, Suppliers, Reorder, Returns)

### Phase 4: Clients
- [x] Clients CRUD, tags, notes, consent flags (Clients → list, profile, Tags; add/edit dialog with a quick mode for the till)
- [x] Stats triggers (spent, visits, last visit…), server-side filter/sort on them (ledger + hooks for phase 5, rebuild for admins)
- [x] Client profile: stats, notes, History tab; purchase history is a placeholder until sales exist (phase 5)

### Phase 5: POS terminal
- [x] Register sessions (open/close, float and count **per currency**, cash in/out, X/Z report)
- [x] Till UI: grid/search/scan, variant picker, cart, line & cart discounts (%/$), staff assignment, client/walk-in, USD/LBP totals
- [x] `complete_sale` RPC (stock, client stats, numbering, rate snapshot, audit, all in one transaction, idempotent). Commission amounts wait for commission rules (phase 8); each line records its seller
- [x] **Mixed-currency payments** and change per currency, rounding, hold/park & resume
- [x] Receipt template (browser print), quick PIN switch (Lock → PIN → back to the till), idle lock (5 minutes)
- [x] `src/hardware` interface with the web adapter (keyboard-wedge scanner, print dialog) and the desktop bridge's shape

### Phase 6: Electron (Windows + macOS)
- [x] Electron shell + preload bridge, dev & build scripts, tenant setup screen
- [x] Silent printing / ESC-POS receipts, drawer kick, serial barcode scanner (built and tested without real hardware, see §18)
- [x] Per-register hardware settings, hardware test page
- [x] Installers (NSIS + DMG), signing/notarization, auto-update (config + docs; signing needs the certificates, see docs/ELECTRON.md)

### Phase 7: Sales management
- [x] Sales list (server-side) + sale detail (payments and change per currency)
- [x] Refunds (full/partial, restock, method + currency), voids
- [x] Rule-based sale editing with revisions
- [x] Reprint receipts (marked COPY) and refund slips; the WhatsApp receipt moves to phase 11 (messaging)

### Phase 8: Staff, time & payroll
- [x] Staff profiles, pay setup (pay currency or split), commission rules (Staff › Team › Pay & commission; Staff › Commissions › Rules)
- [x] Time clock at the POS (lock screen, PIN), timesheets, manager corrections with a reason (Staff › Time)
- [x] Commission ledger & statements (from the phase 8 migration on; PDF per person)
- [x] Payroll runs (draft → approve → paid), payslip PDFs, CSV export (Staff › Payroll; bonuses, deductions & advances)

### Phase 9: Reports & dashboard
- [x] Report functions + report pages (§12), CSV/PDF export (Reports in the nav; 35 reports)
- [x] Real dashboard widgets (today vs yesterday, 14 days, by hour, top sellers, tills, rates, low stock)

### Phase 9b: Expenses
Built before the rest of phase 10, so the translation and performance passes cover it.
- [x] Database: expense categories, expenses (any currency, rate snapshot, unpaid → paid → void, receipt pictures), recurring expenses + daily job, permissions `expenses.view` / `expenses.manage` / `expenses.edit_paid` / `expenses.void` / `expenses.till`, RLS by location, pgTAP + role-suite tests (§7) (`20261231000000_expenses`, `88_expenses.test.sql`)
- [x] Screens: Expenses in the nav (server-side list: period, location, category, status, payee, currency; add/edit/pay/void dialogs, receipt upload, History), categories, recurring expenses (Administration › Expenses)
- [x] Till: pay an expense from the drawer (cash out linked to the expense, shown on the Z report) (till menu › Pay an expense; limit in Settings › Business)
- [x] Reports: expenses by category / month / location / payee, unpaid & overdue, profit & loss; dashboard card (expenses this month) (`20261231010000_expense_reports`, `89_expense_reports.test.sql`)

### Phase 10: Hardening & launch
Order agreed: (1) RLS & permission suite, (2) tenant ops, (3) app hardening (CSP, keychain), (4) error monitoring & logging, (5) performance, (6) translation pass in pieces, (7) onboarding, docs, demo tenant. Ops the owner does in Supabase / Vercel / Apple / Windows are listed in §18 (phase 10).
- [x] Translation pass: every screen in Arabic and French (machine-drafted; a native speaker's review is the owner's step: `yarn i18n:review`). Then the leftovers: the database's messages (`yarn i18n:db`, 322), each person's language at sign-in, payment methods in reports, pay and refund texts. Left: Arabic PDFs
- [x] RLS & permission test suite (each role sees only what it should): `02_security.test.sql` (rules over the whole schema) + `95_roles_security.test.sql` (role by role); fixes in `20261228000000_security_hardening` and `20261228010000_record_history`
- [x] Multi-tenant ops: migrate-all dry run, version report, rollback plan (`yarn tenants:migrate --dry-run`, `yarn tenants:status`, `scripts/tenants/RUNBOOK.md`)
- [x] App hardening (from the phase 6 limits): Content-Security-Policy for the web (`vercel.json`, with security headers) and the desktop app (one source, `electron/content-security-policy.js`), the till token in the OS keychain on the desktop, receipts print without scripts
- [x] Performance: large seed data (`yarn perf:seed`), timings of ~100 reads (`yarn perf:measure`), fixes in `20261230000000_performance` (permission checks once per query, list indexes, report plans and paging), then `20261230010000_dead_stock_dates` and `20261230020000_sale_search`
- [x] Error monitoring and logging: Sentry (when the build has `VITE_SENTRY_DSN`) + each tenant's `app_errors` (Settings > App errors), desktop main-process log; where to look in `scripts/tenants/RUNBOOK.md`
- [ ] Backups/PITR per project: restore steps in the runbook and the report's backup line are done; turning on backups / PITR per tenant is the owner's decision in Supabase
- [ ] Onboarding wizard for new tenants, docs, demo tenant

### Phase 11: Messaging (last)
- [ ] Twilio integration (SMS + WhatsApp via Edge Function + status callbacks), templates, consent/opt-out
- [ ] Segments builder, campaigns, scheduling, delivery log
- [ ] Automations (birthday, win-back, receipt by WhatsApp)

---

## 16. Later (not v1), but designed for now

These are not built in v1, but the v1 schema leaves room for them so they slot in without rework:

| Feature | What v1 does to prepare |
|---|---|
| **Gift cards** | `payments.method` is an extensible list; numbering sequences exist; gift cards become a document with a balance ledger + a payment method. |
| **Store credit** | Refunds already record a "refund method"; store credit becomes a method that writes to a `client_balance_entries` ledger. |
| **Loyalty points** | Client stats triggers already run on sale/refund; points become another ledger fed by the same triggers. |
| **Appointments / booking** | Services already exist as products with staff assignment and commission; appointments become a calendar referencing service + staff + client, converted to a sale at checkout. |
| **Layaway / deposits** | The `held` sale status + multiple partial `payments` rows already support it; add a `layaway` status and payment schedule. |
| **Selling on credit (client debt)** | Payments are separate from sales, so a sale can be completed with an unpaid balance that goes to the client balance ledger. |
| **Client portal** | The Client role is seeded; adding a login means linking `clients` to `auth.users` and adding "own rows only" RLS policies. |
| **Offline till** | Sale completion is a single idempotent RPC with client-generated IDs, which is what an offline queue needs later. |

---

## 17. Template notes

- The original Minimals template is preserved in git commit `f3c4954`. To reuse a removed screen as a design reference:
  `git show f3c4954:src/sections/user/view/user-list-view.jsx`
  Useful references: `sections/user` (list + filters + table), `sections/order` (order details), `sections/invoice` (document + PDF), `sections/product` (forms, upload), `sections/overview/e-commerce` (dashboard widgets), `sections/account` (settings tabs).
- Kept: theme system, layouts (dashboard, auth-split, auth-centered, simple), all generic components (table, data-grid, hook-form, upload, chart, label, dialogs, popovers, date pickers, phone input…), i18n (en/ar/fr, RTL), Supabase auth views.
- Kept packages planned for later: `@react-pdf/renderer` (receipts/payslips/reports), `apexcharts` (reports), `mui-one-time-password-input` (PIN entry).

---

## 18. Open questions ❓

None right now. New questions go here as they come up.

**Known limits to revisit (phase 10, translations):**
- Arabic and French are machine-drafted (Lebanese-friendly Modern Standard Arabic: حسم for discount, الباقي for change, زبون عابر for walk-in, رصيد الافتتاح for the float): a native speaker should review them (`yarn i18n:review > review.csv`, corrections go into `src/locales/langs/{ar,fr}/*.json`).
- Every screen is translated (the till and receipts first, then the back office area by area: sales, clients, catalog, inventory, purchasing, staff & payroll, reports & dashboard, settings & setup, navigation, sign-in, shared components). The database's messages (errors it raises, refusals it returns) are translated in the app: `yarn i18n:db` collects them from the migrations into `src/locales/db-messages.js` (a unit test fails when it's stale), `translateDbMessage()` matches and translates them with the values kept. Still English: PDFs (reports, payslips, statements; react-pdf can't shape Arabic, see below), the language names (each in its own language, on purpose), the permission descriptions and role names (stored in the database), a value the database puts inside a message when it is itself a word (a payroll run's status in "This is in payroll PR-3 (approved)").
- Each person's language (Staff > Language) applies at each sign-in through the access token (`app_language`); the language menu changes it until the next sign-in. A device where nobody picked a language starts in the business's default language. Not checked in the browser (needs a fresh sign-in); the hook and the claim are tested.
- Report and payroll PDFs are English with Roboto; the report PDF stays English whatever the app's language. Tested: react-pdf 4.3 mis-shapes Arabic even with an Arabic font (Noto Sans Arabic, as WOFF or TTF), and mixing two fonts garbles the text. Arabic PDFs need another route (HTML printed by the browser / Electron's printToPDF): an open decision.
- Reviewer notes from the drafts: French past participles in toasts are masculine ("{{name}} ajouté") whatever the person; client tag colors are the theme's names (Primary, Success…) translated literally; a few Arabic words are worth a second look (list in the hand-over note). A store name typed in Arabic suggests no store code (codes are Latin letters and digits).
- Checked in the browser (dev server, admin): every main back-office screen in Arabic (right to left, titles, filters, tables, pagination; only data, codes and the database's permission texts stay Latin), a sale's detail in French, the product editor in Arabic. Found and fixed: the tables' pagination stayed English (a grid's own `localeText` replaced the theme's: `gridLocaleText()`), namespaces used outside React weren't loaded on every screen. Two "Should have a queue" React errors in `app_errors` came from hot reload in open dev servers while files were edited, not from the code.
- Checked in the browser (dev server, admin, a temporary till "zz Phase 10 i18n test" at hamra, removed afterwards; one empty session Z-HAMR-000006 opened and closed on it): the sale screen in Arabic (right to left: header, catalog, cart, payment dialog, clear-cart confirm, till menu, close till) and French (open-till card), the lock screen in Arabic; receipts rendered from a real sale in Arabic and French and an Arabic Z report (no printing). Found and fixed on the way: the layout didn't turn right to left unless the language menu was used, amounts and "1 USD = …" were reordered in Arabic, minus signs ended up after amounts on receipts, the clock used the browser's locale, an untranslated "2 options" label. **Not checked in the browser:** PIN sign-in and the time clock past the PIN (PINs aren't typed), the manager approval dialog in Arabic, held sales, cash in / out, a real print / thermal printer in Arabic, Electron.

**Known limits to revisit (phase 10, error monitoring):**
- Sentry needs an account and its DSN set where the app is built (Vercel per tenant, the desktop build): until then errors only reach each tenant's App errors list. Steps in `scripts/tenants/RUNBOOK.md`. Source maps aren't uploaded, so Sentry's stack traces from production builds are minified.
- Errors before sign-in (sign-in page, till lock screen) go to Sentry only: the tenant log takes signed-in users' errors (anyone with the public key could otherwise write to it).
- `app_errors` is a log: never deleted. The same error from the same person within an hour is one row; 30 new rows a minute per person at most.
- Failed IPC calls on the desktop (a printer offline) are only in the till's `main.log`, not reported.
- Sentry's session tracking (release health) is on: it sends a session start per page load (no personal data).
- Checked: in a browser (dev server with a DSN pointing at a stand-in Sentry endpoint on this Mac, signed in as admin): an uncaught error, a timer error and an unhandled rejection reached both Sentry (tags, staff id only, no IP, URLs without queries, a phone number masked, one event per error, the repeat held back) and `app_errors` (person, device, page, version); Settings > App errors list and details; the test rows were deleted afterwards. Desktop shell: an uncaught error in the main process went to `main.log` and reached the page. `tenants:status` shows the line. **Not checked:** a real Sentry project, React render errors and failed queries end to end (unit-tested filters only), the packaged app, Windows.

**Known limits to revisit (phase 10, app hardening):**
- The policy still allows inline styles (`'unsafe-inline'` in style-src: MUI / emotion inject them) and WebAssembly (`'wasm-unsafe-eval'`: the PDF engine). Scripts: only the app's own. Network: `*.supabase.co` (a tenant on a custom Supabase domain must be added) and the Iconify API (icons outside the offline set). Sentry's ingest hosts (`*.sentry.io`) were added in the error monitoring chunk.
- The signed-in session (Supabase's refresh token) is still in localStorage, on the web and the desktop app. Moving it to the keychain on the desktop is possible with the same secure store (Supabase accepts a custom storage).
- macOS: with unsigned builds, the keychain may ask "Shift POS wants to use your confidential information" after an update changes the app's signature; signed builds (Developer ID) keep access. Not tried with a packaged, installed app.
- Checked: in a browser on a production build served with the Vercel headers (`yarn start`), signed in as admin: dashboard (charts), products (Supabase pictures), clients (form validation), sales, inventory, purchasing, staff, payroll, settings, the language menu (flags), a report with its chart, PDF and CSV, with no policy violations after the fixes. In the desktop shell (unpackaged, built app from app://, scratch profile): the policy on the page, an injected inline script refused, the keychain store (encrypted file, survives a restart, other keys refused), a localStorage token moved on start, a receipt printed to PDF with its script not run and both a data: and a Supabase image shown. The packaged app contains the new files (`electron:pack`). **Not checked:** the packaged app running, Windows (DPAPI), receipt printing from a browser till under the policy, the headers on a real Vercel deployment, Electron with a signed-in tenant.

**Known limits to revisit (phase 10, tenant ops):**
- The dry run applies pending migrations inside one transaction (a DO block) and rolls back: migrations that can't run in a transaction (`create index concurrently`, `vacuum`) would fail it. None do today.
- The report reads auth settings (hook, JWT expiry, SMTP) and backups only if the access token has `auth_config_read` / `backups_read`; the current token doesn't, so those lines show `?`. Sign-ups, exposed schemas and anon access are checked through public endpoints instead.
- The schema fingerprint compares databases on the same migration version and Postgres major version; it says which kinds of objects differ, not which object (use `supabase db diff`, RUNBOOK.md).
- The first admin is still the owner signing up on the site (sign-ups on until then, the report flags it). An invite script needs a service-role key, which the current token can't read: left for the onboarding chunk.
- The scripts pass the database URL (with its password) to the Supabase CLI as an argument, so it shows in the computer's process list while a command runs (as `db:dev:*` always did). Fine on your own Mac; don't run them on a shared machine.
- The Supabase CLI's connection through the session pooler sometimes stalls; read queries time out after 90 s and retry once.
- Found by the report: **the dev project has public sign-ups on**. Fine for dev; never on a tenant.
- Checked: dry run on the dev project (a valid scratch migration applied and rolled back, a failing one named with its error, a real `tenants:migrate` refused to push after a failed dry run, nothing left behind); `tenants:status` with dev and three test tenants pointing at the dev project (same schema as dev, a site pointing at another project, an unknown project ref, a missing database URL), the fingerprint changing when a function, an index and a grant were added in a rolled-back transaction. **Not checked:** a real tenant project, the push of a pending migration through `tenants:migrate` (only the dry run and the refusal), the auth / backup lines (token scopes), a backup restore.

**Known limits to revisit (phase 10, security):**
- ~~Manager PINs could be learned by a cashier~~ (PINs had to be unique, so setting your own PIN told you which PINs were taken, and approvals found the manager by PIN alone): fixed, approvals pick the manager first and PINs are no longer unique (`20261228020000_pin_approvals`). Checked in the browser: the picker and PIN pad (list stubbed in the page, since only the admin has an approval PIN on dev) and the empty-list message; approving with a real PIN is database-tested only.
- Found and fixed by the suite: History (audit log) showed salaries and payslips to managers, hidden costs to people without cost rights and rows from every store; `set_staff_pin` let any signed-in user set the PIN of staff without a login; a delete-only right (custom roles) allowed editing any column; signed-out users kept table rights (RLS returned nothing, but one wrong policy would have leaked); signed-in users could run internal definer functions in `private` (not reachable through the API, which serves only `public`).
- Someone signed in who isn't staff (sign-ups left open, or a removed person until their token expires) reads the business row, currencies and rates, role names, permissions and tax classes. Keep public sign-ups off on every tenant.
- Role, store or status changes reach a person's permissions at their next token refresh (up to the JWT expiry, 1 hour by default). Shorten the JWT expiry in Supabase Auth settings if that's too long.
- `staff.view` (the staff list) and `registers.manage` (tills) aren't limited to the person's stores.
- History rows of a table carrying hidden costs (variants, purchase lines, supplier items) are hidden whole from people without the cost right, not shown with the cost removed. History follows today's access: losing access to a record hides its history too.
- The API must expose only `public` (and `graphql_public`): `private` holds internals. Checked on the dev project; the tenant ops report (next chunk) should check every tenant.
- RLS policies call the permission helpers per row. Since the performance pass these are inlined and cheap; the policies and views on the big tables check rows against `(select private.caller())`, read once per query.
- Checked in the browser (admin, localhost): the sign-in page's branding signed out (cache cleared, fetched again), a product's History (variants, values, barcode, store price, picture) and a sale's History with its refund, after the change. Through the API with the public key: tables and views refused, branding / setup status / till lookup still answer. **Not checked in the browser:** non-admin logins (covered role by role in `95_roles_security.test.sql`), the till lock screen and PIN screens, Electron.

**Ops for the owner (phase 10), outside the code:**
- Supabase, per tenant: a plan with daily backups; decide on point-in-time recovery; custom SMTP for staff invite emails; the access token hook on; public sign-ups off; API exposed schemas left as `public, graphql_public`.
- Vercel, per tenant: project, domain, env vars (plus the Sentry DSN once monitoring is built).
- Desktop app: Apple Developer ID + notarization credentials, a Windows code-signing certificate, where update files are hosted, app icon art.
- A real Windows till with printer, cash drawer and scanner to test on.
- A native speaker to review the Arabic and French text.
- Supabase + Vercel projects for the demo tenant. (Performance tests ran on the dev project, declared throwaway; its perf data stays until `yarn perf:clean --dev`.)

**Phase 10, performance (`yarn perf:*`, `scripts/perf/README.md`):**
- Data: 3 stores and a warehouse, 4,000 products (~10,000 variants), 10,000 clients, 30,000 sales over a year (~75,000 lines), 110,000 stock movements, 75,000 commissions, a till session per till and day, ~3,800 shifts, history rows. Half the planned scale: the dev project is on the free plan, whose disk filled once during dry runs (the database turned read-only; fixed with vacuum and reindex, nothing lost). Times are medians of 3 runs after a warm-up, on the Supabase free plan (eu-west-1), measured from inside the database (no network).
- Before → after: sales list 21 s → 0.42 s (it failed: the app's requests stop at 8 s); a cashier's sales list 14 s → 0.4 s; sale history 26 s → 2 ms; commissions 31 s → 0.3 s; stock movements 26 s → 0.26 s; time entries 4.8 s → 0.08 s; dashboard 6 s → 0.1 s; products / clients lists 2 s → 0.25-0.3 s; finding a client at the till 2 s → 0.26 s; sales reports over 30 days ~3 s → 0.04-0.4 s, over 365 days ~3.5-5 s → 0.4-1.8 s. Already fast before: sale detail, till grid, search and barcode scan, stock levels, purchase orders, till session report.
- Cause: every row ran the permission helpers as full function calls (their `set search_path` stops inlining) that each re-read the JWT; the history lookup scanned the whole audit log; reports couldn't use the date index (the filter function was assumed to return 1,000 rows).
- Dead stock lists every unsold stock line (31,000 here). It looked into the movements for each line: 1.7-3.5 s warm, up to 12 s on a cold disk. `stock_levels` now keeps `first_movement_at` and `last_sold_at` (movement trigger, `rebuild_stock_levels`; `20261230010000_dead_stock_dates`): 1.0-1.8 s, first run included.
- The sales list search (number, client name / phone / email, seller, note) built its text for every sale: 0.5 s here. It now reads `private.sale_search`, kept by triggers and trigram-indexed (`20261230020000_sale_search`): 0.01 s.
- Left: lists count every row they match (exact count): fine at this size, `count=estimated` is the lever for much bigger tables.
- New rule (CLAUDE.md): policies and views over big tables check rows against `(select private.caller())`; small non-definer SQL helpers stay without `set search_path` so they inline (`98_performance.test.sql` keeps both).

**Known limits to revisit (phase 9b, expenses):**
- Profit & loss is on an accrual basis: expenses count on their date whether paid or not (void ones never); payroll counts paid runs at gross pay on the day they were paid, on the "Whole business" line (not split per store); COGS and net sales come from the sale lines as in the profit reports. Over 365 days it takes ~1.1 s on the perf data (like profit by period, 1.6 s), bound by the sale lines.
- Supplier bills and payables stay out of v1: an expense can name a supplier, but nothing links it to purchase orders or tracks a supplier balance. No exchange gain / loss when an expense is paid in another currency or on another day: the base amount stays the one of the expense's date.
- Categories and recurring expenses can't be deleted by managers (no `expenses.delete`): they are archived / stopped. Expenses are never deleted, only voided. Receipt files removed from an expense stay in storage.
- The recurring job runs hourly (UTC) and works with the business's local date, so a recurring expense appears within the first hour of its day; a currency without a rate holds it back until one is set. A tenant project without pg_cron still catches up whenever someone opens Expenses.
- Seeded category names are translated in the app with `t(name)` (the `expenses` namespace) until someone renames them; reports and CSV / PDF exports carry the stored (English) names.
- Checked in the browser (admin, dev server, this browser registered as till "zz Expenses test till" at hamra, removed afterwards; session Z-HAMR-000008 opened and closed on it): an LBP generator bill (≈ $50.28 at the day's rate), a receipt picture uploaded and shown, paid by bank transfer in USD ($50), History; a monthly recurring internet bill created by the job when the list opened (next date moved a month); that bill paid from the till's drawer (USD expected 100 − 40 = 60, closed even, the Z report's cash move named EXP-000002); expenses by category, profit & loss (the "Whole business" line), the dashboard card; the list, a detail, the add dialog, a report, recurring and categories in Arabic; both test expenses voided and the recurring one stopped. Found and fixed: History showed staff ids and raw values; "Void" (the action) and "Voided" (the status) shared a key, which in Arabic also read like "Cancel". **Not checked in the browser:** a manager PIN approval above the limit (database-tested), a cashier login without expense rights, French screens (translations checked by the unit test), the X/Z report printout (print blocked in the browser pane; HTML unit-tested), Electron.
- Fixed in passing (not expenses): dayjs's Arabic locale (`ar-iq`) showed times between 12:00 and 12:59 as "ص" (morning) everywhere in the app, and November with a stray space; `src/locales/dayjs-arabic.js` registers it with both fixed (unit-tested, checked in the browser).

**Known limits to revisit (phase 9, reports & dashboard):**
- Reports are computed on the fly from the ledgers (no summary tables). Measured in phase 10 on 30,000 sales a year: 30-day reports 0.04-0.4 s, 365-day 0.4-1.8 s. A tenant with several times that volume may need summaries. `run_report` builds every row before paging (it trims only the page), so very long lists cost more than one page.
- Report period presets are worked out on the device and read as days in the business time zone (both Beirut for now).
- Product, category and location names in reports are today's names, not the names when sold (sale lines keep a snapshot of the item name, used for the variant report). The category filter uses each product's current category.
- Net sales count refunds against the day of the sale (as the sales list does); the refunds report, tax refunded and the tender reports use the refund's day. Commissions use `earned_at`; hours the local day the shift started.
- Stock value uses today's average cost and counts only stock above zero (items below zero are counted apart). Dead stock = in stock longer than N days with no sale or service use at that location.
- Lapsed clients use the clients' cached stats across all locations (no location filter). New vs returning: "new" = first purchase ever (any location) in that period.
- Tender and drawer reports never add currencies together; their base values use the rates on each payment. Cash over/short is per currency only.
- PDFs are generated in the browser (English, Roboto, first 5,000 rows); CSV is built by the server with every row. Charts show the top 10 (8 for donuts) or every period.
- Manager role has `reports.view` but not `reports.financial`: no profit, tax or payroll summary for managers unless a role adds it.
- Checked in the browser (admin, localhost, not a till): dashboard (working location: $64.10 net, 3 sales, $17.10 refunded, 14-day and hourly charts, top sellers, 6 tills / 4 open, LBP rate, 1 low-stock item), the report list, sales by day (chart, totals, sorting by net into the URL, grouping by week and month), sales by product, payment method (donut), tenders per currency (LBP 85,000 change, LBP 1,530,450 refunded = $17.10), rate history (line), profit by product, stock value (all locations), register sessions, refunds and voids (links to the sale), hours, commissions ($1.95 − $1.00), top clients, CSV (read back) and PDF (rendered). **Not checked in the browser:** the remaining reports one by one (all are covered by `90_reports.test.sql`), a manager or cashier login (permissions are database-tested), very large data, the PDF of a multi-page report, Electron.

**Known limits to revisit (phase 8, staff, time & payroll):**
- Commissions start at the phase 8 migration; sales before it never earn any. Rule changes don't touch past entries. A seller change gives the new seller the line's commission under today's rules (not the rules at the sale).
- Commission and pay are in the base currency; a salary can't be set in LBP. The net per currency is rounded to the currency's decimals, not its cash step (LBP 545,950, not 545,000 / 550,000).
- Overtime is per day or per calendar week (Monday–Sunday) in the business time zone; a week split across two runs counts only the days inside each run. Overtime pay for salaried staff needs their own overtime rate. No night / holiday rates.
- One run covers the whole business (no per-location runs); periods can't overlap. Run numbers are never reused, so a deleted draft leaves a gap. Salaries are paid for the share of each month the period covers; someone who started or left mid-month needs their base pay set by hand.
- An advance is taken off the first run whose period ends on or after its date; to push it to a later run, change its date. Approving refuses negative nets.
- Staff can read their own payslip lines once a run is paid (RLS), but there's no "my payslips" screen yet. Payslips and statements are in English with Roboto (Arabic names won't render: translation pass). PDFs are generated in the browser (not stored).
- Manager time entries are typed in the device's time zone; the database counts days in the business's time zone (both Beirut for now).
- Checked in the browser (admin, this browser registered as till "zz Payroll test till" at hamra): pay & commission dialog (hourly $5, 50/50 USD/LBP, 10% default), rules (category 5% on Hair care → its Oils child), a sale with Test Cashier as seller (oil 5% = $0.95, service 10% = $1.00), a seller edit taking $1.00 back, the commission statement PDF (rendered), a shift added by hand with a break, the timesheet, a December draft run ($16.25 hours + $0.95 commission, LBP advance, $12.20 split $6.10 + LBP 545,950), payslip PDF (rendered), CSV export, approve → time locked → reopen → delete (claims released), November run approved and paid, overtime settings saved. **Not checked in the browser:** clocking in / out with a PIN at the till (PINs are credentials; the PIN screen was reached, and the database tests cover the clock), a refund's commission reversal (database-tested), staff-only views (own time / commissions / payslip lines; database-tested), Electron.

**Known limits to revisit (phase 7, sales management):**
- Refunds use the sale's rates for every currency; refunding at today's rate (the plan's "with permission" option) isn't built.
- Edits cover the client, note, sellers and a payment's method / reference. Changing items, quantities or prices is a refund plus a new sale (no one-step exchange screen).
- ~~Commissions~~ built in phase 8 (ledger fed by sales, refunds, voids and seller edits).
- Voids only while the sale's till session is open, never once refunded. Voiding or refunding doesn't reverse card / transfer payments at the bank: the dialogs say so, staff do it on the terminal.
- Cash refunds need a registered till with an open session (the back office refunds by card, transfer or other). Restocked goods go to the refunding till's store, or the sale's store from the back office.
- Services are never restocked by a refund (their components were used); a void puts the components back.
- Staff without `sales.refund` / `sales.void` / `sales.edit` need a manager PIN, which only works on a registered till.
- In Inventory → Movements, refund movements show their RF number but don't link to the sale (the view has no sale id); sale and void movements do.
- Checked in the browser (back office, not a registered till): sales list with filters (method, period, search, till session), sale detail, an edit (client + note, and the refused cash → card switch on a sale that gave change), a void (cash to hand back, stock and the service's component back), a partial card refund in LBP at the sale's rate (stock back at its cost), History. **Not checked in the browser:** cash refunds from a till, manager PIN approvals (admin has every permission; database tests cover them), the print dialog / paper layout of reprints and refund slips (HTML unit-tested), the Z report after refunds (database-tested).
- `sale_list` works out sellers and payment methods per row with subqueries; fine for now, add stored / indexed columns if sales grow large. The period filter uses the device's time zone. Sales CSV comes from the reports (refunds, voids, discounts, sales by …) rather than the sales list.

**Known limits to revisit (phase 6, the desktop app):**
- Tested on macOS only, without till hardware: the shell, bridge, device setup, settings and test page in the dev and packaged app; driver printing as PDF (same page as the silent print); ESC/POS bytes decoded back to an image; raw jobs and drawer pulses received by a stand-in network printer on port 9100. **Not tested:** a real silent print, a thermal printer by USB (`lp -o raw`), a cash drawer opening, a serial scanner reading codes, anything on Windows (raw spooler path, silent print), and the Windows installer (the cross-build timed out downloading Electron for Windows here). Try them on a till with Settings > Hardware.
- Installers are unsigned until the Apple Developer ID / Windows certificate are set up (env vars in docs/ELECTRON.md); auto-update needs `SHIFTPOS_UPDATE_URL` and was not exercised end to end. App icon is the template logo.
- Hardware settings stay on the device; not synced to `registers` (a replaced computer is set up again).
- ~~The till token is still in localStorage~~: in the OS keychain since phase 10 (desktop app; browsers keep localStorage).
- Settings > Hardware needs `registers.manage`; a cashier can't open it.
- The drawer opens through the receipt printer only (no separate serial/USB drawer).
- ~~No Content-Security-Policy on the bundled app~~: added in phase 10 (and on the web).

**Known limits to revisit (phase 5, the till):**
- ~~Refunds and voids~~ built in phase 7 (the till menu opens this session's sales; voids of refunded sales are refused).
- One cart discount per sale (columns on `sales`), not a separate `sale_discounts` table.
- The X report (till menu) shows expected cash to anyone who can sell; closing is blind, but a strict blind count would need a separate permission for the X report.
- Two tills could resume the same held cart; whichever completes first wins, the other's `complete_sale` returns that sale (no double charge, but the second till believes it sold). Resume doesn't lock the cart yet.
- Receipts print in English (the receipt / client language comes with the translation pass); logo shown when uploaded.
- The till screen needs a tablet-landscape or desktop width (on a phone only the cart shows).
- The till's stock warning uses the stock when the item was added; the server checks again when completing.
- Idle lock is fixed at 5 minutes (not a setting yet). PIN switch and idle lock weren't exercised in the browser (they sign the person out); manager approvals at the till are covered by database tests, not the browser.
- Cash drawer and silent printing need the desktop app (phase 6, built); in a browser the receipt opens the print dialog.

**Known limits to revisit (phase 4, clients):**
- Phones without + or 00 are read as Lebanese (the main market); a business elsewhere would need a default country setting.
- Refunds call `private.apply_client_refund`, voids `private.reverse_client_sale` (phase 7); voids of refunded sales are refused, so refunds never stay counted on a voided sale.
- Consent who/when is the latest change only; the full trail is in History. Opt-out by reply ("STOP") arrives with messaging (phase 11).
- History shows the phone in E.164 (+9613123456) and the birthday month as a number.
- No client CSV import/export yet.

**Known limits to revisit (phase 3, purchasing):**
- Receipts use the rate fixed when the order was placed, not the rate on the invoice date. If the supplier invoices at another rate, adjust the unit cost while receiving.
- Receiving more than ordered is allowed (the order then shows as received); there's no over-receipt warning yet.
- Supplier invoices, payments and balances (accounts payable) aren't tracked; only goods and their cost.
- The variant cost is one average across all locations (no per-location costing).
- Purchase orders aren't printable / emailable yet (reports list open orders and received vs ordered, with CSV/PDF).

**Known limits to revisit (phase 3, inventory):**
- A transfer shortage is written off in transit (recorded on the line, not booked anywhere else). If the sender simply sent less, fix the source with an adjustment.
- Count "expected" is on hand when posting, so sales during a count are counted as if they happened before it. Count when the store is closed, or post soon after counting.
- Blind counts hide expected quantities on the count screen only; people with `stock.view` can still open the stock list. Give counters a role with `stock.count` but not `stock.view` for a strict blind count.
- The stock list builds every stocked variant × location row on the fly (fine for thousands of variants; revisit with an index-backed table if catalogs grow much larger).
- Phase 5's `complete_sale` must post `sale` / `service_consumption` movements through `private.post_stock_movement()`; the negative-stock rule already applies to them.

**Known limits to revisit (phase 2):**
- Removing a variant, barcode, location price or picture is a soft delete, so it needs `products.delete` as well as `products.manage` (Admin and Manager have both; matters only for custom roles).
- CSV import: blank cells leave values unchanged (a field can't be cleared by import). Imports go in batches of 100 products, each all or nothing; if a later batch failed after the preview passed, earlier batches stay saved (the dialog says so).
- Brand pickers and the brand filter load at most 500 brands (search covers the rest in the Brands page).
- History of a product's barcodes/prices filters `audit_log` on `new_data->>variant_id` without an index: fine now, add an index if the log grows large.
