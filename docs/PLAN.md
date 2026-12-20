# Shift POS — Product & Build Plan

> Living document. Update it as decisions are made. Items marked **❓** are open questions (see the end).
> Last updated: 2026-12-20

---

## 1. What we're building

An all-in-one, multi-tenant point-of-sale system sold to many businesses ("tenants"). Each tenant gets their own branding, staff, locations, catalog, stock, clients, payroll and reports. It runs:

- **In the browser** (back office + POS), and
- **As an Electron desktop app** (same UI) that adds silent receipt printing, cash-drawer kick, and serial-mode barcode scanners.

**Stack:** React 19 + Vite + MUI 7 (Minimals design system) · Supabase (Postgres, Auth, RLS, Edge Functions, Storage) · Electron.

---

## 2. Core principles (apply to every feature)

| Principle | What it means in practice |
|---|---|
| **Tenant isolation** | Every business table has `org_id`. Row-Level Security (RLS) enforces `org_id = current_org()` on every query. No exceptions. |
| **Nothing is deleted** | Every table has `deleted_at timestamptz` + `deleted_by uuid`. No `DELETE` policy exists; a trigger blocks hard deletes. "Delete" in the UI = soft delete. Default queries filter `deleted_at is null`. |
| **Full audit trail** | One generic trigger writes every INSERT/UPDATE/soft-DELETE to `audit_log` (table, row id, action, old/new JSON, changed fields, actor, device, location, timestamp). A "History" tab on every record reads from it. |
| **Money & stock change only through server functions** | Completing a sale, refunding, adjusting stock and running payroll are Postgres functions (RPC) running in one transaction. The client never writes `stock_levels`, totals or commissions directly. |
| **Ledgers, not counters** | Stock = sum of `stock_movements`. Commissions = rows in `commission_entries`. Cached totals (stock level, client spend) are kept in sync by triggers but can always be rebuilt from the ledger. |
| **Snapshots on documents** | A sale stores the price, name, tax, discount and commission rate *as they were at the time of sale*. Later catalog edits never change history. |
| **Server-side lists** | Every list paginates, sorts, searches and filters on the server. Filter state lives in the URL (shareable, survives refresh). |
| **Permissions, not role names** | Code checks `can('sales.refund')`, never `role === 'manager'`. Roles are just named bundles of permissions, editable per tenant. |
| **Same app, two shells** | Hardware features go through one `hardware` interface with a web adapter and an Electron adapter. Feature code never checks "am I in Electron?". |

---

## 3. Architecture

```
┌─────────────────────────── React app (src/) ───────────────────────────┐
│  pages / sections (UI)  →  hooks (TanStack Query)  →  src/api/*        │
│                                   │                                    │
│  src/hardware/  ── web adapter (window.print, keyboard-wedge, WebSerial)│
│                 └─ electron adapter (window.shiftpos bridge)           │
└───────────────────────────────────┼────────────────────────────────────┘
                                    │ supabase-js (REST/RPC/Realtime)
┌───────────────────────────────────▼────────────────────────────────────┐
│ Supabase                                                               │
│  Postgres: tables + RLS + triggers (audit, soft delete, stock, stats)  │
│            RPC functions: complete_sale, refund_sale, adjust_stock,…   │
│  Auth: owner/manager email login + staff PIN sessions                  │
│  Edge Functions: pin-login, send-messages, payroll-export, webhooks    │
│  Storage: logos, product images, receipts/payslips PDFs                │
└────────────────────────────────────────────────────────────────────────┘
┌──────────── Electron (electron/) ────────────┐
│ main: printers (silent/ESC-POS), drawer kick, │
│       serialport scanner, auto-update         │
│ preload: contextBridge → window.shiftpos      │
└───────────────────────────────────────────────┘
```

**About "server-side rendering":** I'm reading this as *server-side pagination/filtering/sorting* for lists. True SSR (Next.js) doesn't fit an Electron app well and isn't needed for a logged-in tool. **❓ Q3**

### Proposed `src/` layout (additions to the template)

```
src/
  api/            # one file per domain: products.js, sales.js… (supabase calls only)
  hooks/          # useServerTable, usePermission, useCurrentLocation, …
  hardware/       # printer, drawer, scanner — web + electron adapters
  pos/            # the POS terminal screen (cart, payment, park, receipts)
  sections/<domain>/   # back-office screens (template convention)
  pages/<domain>/      # route pages (template convention)
supabase/
  migrations/     # SQL, versioned (Supabase CLI)
  functions/      # Edge Functions
  seed.sql
electron/
  main.js, preload.js, printer.js, serial.js
```

---

## 4. Tenancy, users, roles & authentication

### Tenancy
- **Recommended:** one Supabase project, shared tables, `org_id` + RLS. Cheapest to run and one deploy updates everyone. **❓ Q1**
- `orgs` (tenant) → `locations` (stores + warehouses) → `registers` (POS devices).
- A platform "super admin" area (just for you) to create tenants, set their plan, and suspend them.

### Roles & permissions
- Default roles seeded per tenant: **Admin, Manager, Staff, Warehouse, Client**. A tenant admin can edit them or add their own.
- `permissions` are fixed keys, grouped by module, e.g.
  `pos.sell`, `pos.discount.apply`, `pos.discount.override_limit`, `pos.price.override`, `sales.view_all`, `sales.edit`, `sales.edit_after_close`, `sales.refund`, `sales.void`, `stock.adjust`, `stock.transfer`, `stock.count`, `products.manage`, `clients.manage`, `staff.manage`, `payroll.run`, `reports.view`, `reports.financial`, `settings.manage`, `audit.view`, `messaging.send`.
- Staff can be limited to specific locations (`staff_locations`).
- Permissions are put into the JWT through a Supabase **Custom Access Token Hook**, so RLS can check `has_permission('sales.refund')` cheaply. The UI uses the same keys (`can()` hook, nav `allowedRoles` → `requiredPermission`).
- **❓ Q2:** what does the **Client** role mean? See questions.

### Authentication (recommendation)
Email login on its own is clunky at a till, so use two layers:

1. **Owners/managers (back office, web):** email + password (or magic link). Normal Supabase Auth.
2. **The register device:** a manager signs in once on the till and "registers" it to a location. The device gets a long-lived device token.
3. **Staff at the till:** tap your name → enter a **4–6 digit PIN** → you're in. Fast user switching between sales, auto-lock after X minutes idle.
   - Implemented with an Edge Function `pin-login`. It checks the device token and the hashed PIN, rate-limits and locks out after failed tries, then issues a real Supabase session for that staff user. RLS and the audit log therefore always know *which* staff member did what.
   - Staff without an email still get an auth user (internal synthetic login). They never see it.
4. Optional later: badge or barcode card login (scan your staff card instead of typing a PIN).

**❓ Q4** confirms this approach.

---

## 5. Branding & theming (per tenant)

The template already supports runtime palette changes (`src/theme/with-settings`). We extend it:

- `org_settings.branding = { primary: '#hex', secondary: '#hex', logo_url, logo_dark_url, default_mode, font, radius }`.
- A `generatePalette(hex)` helper builds the full MUI scale (lighter/light/main/dark/darker + contrastText) from **one** chosen color. The admin just picks a color.
- Branding loads at sign-in, before the first paint (cached in localStorage to avoid a color flash).
- A **Branding settings page** with a live preview, color pickers, the existing presets as quick picks, and logo upload. The receipt template uses the logo too.
- Individual users keep personal display prefs only (light/dark, nav layout, font size), via the existing settings drawer, minus the color picker.
- Sign-in page: shows the tenant's logo/colors when opened from that tenant's link or device.

---

## 6. Domain model (first cut)

Every table below also has: `id uuid`, `org_id`, `created_at/by`, `updated_at/by`, `deleted_at/by`.

**Org & people**
- `orgs`, `org_settings` (branding, tax, receipt, POS rules, negative stock, edit rules…)
- `locations` (type: `store` | `warehouse`, address, receipt header, tax overrides)
- `registers` (device, location, printer config)
- `staff` (linked `auth.users`, name, phone, PIN hash, role, pay type, base salary/hourly rate, default commission rate, hire date, status)
- `roles`, `role_permissions`, `staff_locations`

**Catalog**
- `categories` (tree), `brands`
- `products` (type: `product` | `service`; name, SKU, barcode(s), cost, **sale price**, tax class, track_stock, commission rule, image, active)
- `product_barcodes` (several barcodes per product)
- `product_location_prices` (optional price override per location)
- `product_components` (a service or bundle that **consumes stock**, e.g. "Hair coloring" uses 1 × dye tube)
- **❓ Q5:** variants (size/color) needed?

**Inventory**
- `stock_levels` (product × location → on_hand, reserved, reorder_point). Cache maintained by trigger.
- `stock_movements` (ledger: sale, refund, adjustment, transfer_out/in, count_correction, receive, service_consumption; qty, unit cost, reference doc)
- `stock_transfers` + items (draft → sent → received, between any two locations)
- `stock_counts` + items (stocktake: full or partial, blind-count option, expected vs counted → posts corrections)
- `suppliers`, `purchase_orders` + items, receiving. **❓ Q6**

**Clients**
- `clients` (name, phone, email, birthday, notes, marketing consent per channel, **tags**)
- Cached stats on the client row (kept by triggers, filterable/sortable on the server): `total_spent`, `visit_count`, `avg_ticket`, `first_visit_at`, `last_visit_at`, `total_refunded`, `outstanding_balance`
- `client_tags`, `client_notes`

**Sales**
- `sales` (number per location, location, register, cashier, client **or walk-in**, status: `held` | `completed` | `voided` | `refunded` | `partially_refunded`, subtotal, discount, tax, total, notes)
- `sale_items` (snapshot of product name/price/tax, qty, line discount **% or amount**, assigned **staff member** for commission, commission snapshot)
- `sale_discounts` (cart-level discounts: % or fixed, reason, approved_by)
- `payments` (split tender: cash, card, transfer, store credit, other; amount, reference, change given)
- `refunds` + `refund_items` (linked to the original sale, restock yes/no, refund method, reason, approved_by)
- `sale_revisions` (when a closed sale is edited: before/after + compensating stock/commission movements)
- `register_sessions` (open with float, cash in/out, close with counted cash, expected vs actual, Z-report)

**Staff & payroll**
- `time_entries` (clock in/out at the POS with PIN, breaks, manager corrections are audited)
- `commission_rules` (rate by staff, by product/category/service, or flat; % or fixed per item)
- `commission_entries` (ledger: + on sale, − on refund)
- `payroll_runs` (period, location(s), status: draft → approved → paid, locked after paid)
- `payroll_lines` (per staff: base pay, hours × rate, overtime, commissions, bonuses, deductions, advances, net), payslip PDFs

**Messaging**
- `message_templates`, `segments` (saved rules: tags + stats, e.g. "spent > 500 and no visit in 60 days")
- `campaigns` (segment, channel, template, schedule), `messages` (per recipient, status, provider id, cost), `opt_outs`

**System**
- `audit_log`, `numbering_sequences` (receipt/refund/transfer numbers per location), `devices`, `attachments`

---

## 7. Key business rules

- **Discounts:** per line or whole cart, as **%** or **fixed amount**. Max discount % per role (beyond it needs manager PIN approval). Discount reasons optional or required (setting).
- **Hold / park orders:** a sale saved with status `held`, which doesn't touch stock. Resume from any register at the same location. Optional auto-expiry.
- **Negative stock:** setting `allow_negative_stock` (per org, overridable per location). When allowed: warn and continue. When not: block the sale line. Low-stock warning at the reorder point.
- **Services:** never tracked themselves, but consume their `product_components` from the selling location when sold.
- **Walk-in vs client:** sales default to walk-in. Attach a client by phone/name search or quick-create at the till. Client stats update only for attached sales.
- **Commission:** each line can be assigned to a staff member (default = the cashier, or the "seller" picked for the whole sale). Rate resolves in order: product rule → category rule → staff default. Stored on the line at sale time. Refunds reverse it automatically.
- **Editing sales:** controlled by settings + permissions:
  - `held` sales: freely editable.
  - `completed` same day / open register session: `sales.edit`.
  - After the session closes: `sales.edit_after_close`, or disabled entirely by setting.
  - Every edit makes a revision plus compensating stock/commission movements. Never silent.
- **Refunds:** full or partial by line, restock toggle, refund to original method or store credit, reason, permission-gated with optional manager approval.
- **Void/cancel:** only before the register session closes. Reverses everything. Reason required.
- **Numbering:** gapless per location (e.g. `DT-000123`), generated server-side.

---

## 8. POS terminal (the till screen)

- Full-screen, touch-friendly, works with keyboard + scanner. Separate from the back-office layout.
- Product grid (categories, favorites) + search + **scan to add**.
- Cart: qty, line discount, assign staff, notes, price override (permission).
- Client picker / walk-in, with the client's quick stats shown.
- Pay: split tender, cash change calculator, open drawer, print/email/WhatsApp receipt.
- Park/hold and resume orders, quick staff switch (PIN), lock screen.
- Register session open/close with cash count and Z-report.
- **❓ Q7:** does the till need to work **offline**?

---

## 9. Electron app & hardware

| Capability | Electron | Browser fallback |
|---|---|---|
| Receipt printing | Silent print to a named printer (`webContents.print({silent, deviceName})`) or raw ESC/POS to thermal printers | Print dialog (`window.print`) with an 80 mm/58 mm receipt layout |
| Cash drawer | ESC/POS "kick" pulse via the receipt printer (most drawers plug into the printer), or a serial/USB drawer | Not available (or kick via printer if the driver supports it) |
| Barcode scanner | Serial mode via `serialport` (COM/USB-CDC) **and** keyboard-wedge mode | Keyboard-wedge mode (fast-keystroke detection); optional Web Serial API in Chrome/Edge |
| Label printing | Later: barcode labels for products | Later |
| Customer display | Later: second-window pole/customer screen | — |

- `src/hardware/index.js` exposes `printReceipt()`, `openDrawer()`, `onScan()`, `listPrinters()`. It picks the Electron adapter when `window.shiftpos` exists.
- Electron loads the **bundled** app (not a remote URL), with `contextIsolation: true` and a minimal preload bridge.
- Per-register hardware settings (which printer, paper width, scanner port/baud, drawer pin) are stored on the device and synced to `registers`.
- Packaging: `electron-builder` (Windows first, then macOS), auto-update via `electron-updater`. **❓ Q8:** which OS and hardware do your clients use?

---

## 10. Reports

All built as Postgres functions/views with date range, location, staff and category filters, and CSV/PDF export:

- **Sales:** by day/week/month, by location, register, staff, product, category, payment method, hour of day; discounts given; voids; refunds
- **Profit:** revenue, cost (COGS), gross margin by product/category
- **Inventory:** stock on hand & value per location, low stock, movement history, dead stock, transfer and count variance
- **Clients:** top clients, new vs returning, lapsed clients, visit frequency
- **Staff:** sales per staff, commissions, hours worked, payroll summary
- **Cash:** register sessions, Z-reports, cash over/short
- **Tax:** tax collected by rate/period
- **Dashboard:** today's sales, live register status, low-stock alerts, top sellers

---

## 11. Messaging (WhatsApp + SMS)

- Build a **segment** from tags + stats (spent, visits, last visit, birthday month, location) → preview the recipient count → pick a **template** → send now or schedule.
- Also **automations** later: birthday message, "we miss you" after N days, receipt via WhatsApp.
- Sending runs through an Edge Function + queue, with provider delivery webhooks updating status.
- Consent: per-client opt-in per channel, automatic opt-out handling ("STOP").
- WhatsApp marketing messages must use **Meta-approved templates**. Free-form text only within 24 h of the client messaging you.
- **❓ Q9:** provider and country.

---

## 12. Lists: the server-side pattern (built once, reused everywhere)

- `useServerTable({ resource, columns, defaultSort })`: syncs page/pageSize/sort/search/filters with URL search params and builds the Supabase query (`.range()`, `.order()`, `.ilike()`/full-text, filters, `count: 'exact'`).
- MUI DataGrid in `paginationMode/sortingMode/filterMode="server"`, or the template's custom table for simpler lists.
- Postgres indexes per filterable column; `pg_trgm` for fuzzy name/phone search.
- Reusable filter toolbar + "filters result" chips (the template has these components).
- Export CSV of the *filtered* result (server-side).

---

## 13. Build phases

Each phase ends with something usable and demoable. Check items off as we go.

### Phase 0: Foundation ✅ (in progress)
- [x] Strip the template (demo apps, mock data, 4 unused auth providers, ~40 unused packages)
- [x] Supabase-only auth wiring, clean routes (`/auth/*`, `/dashboard`, `/error/*`)
- [ ] Decide TypeScript vs JavaScript **❓ Q10**
- [ ] Supabase CLI local dev (`supabase/` folder, migrations, seed), `.env.local`
- [ ] Add TanStack Query + `src/api` layer + error/toast conventions
- [ ] Base migration: `orgs`, soft-delete + audit triggers, `current_org()` / `has_permission()` helpers, RLS template

### Phase 1: Tenancy, auth, roles, branding
- [ ] `orgs`, `org_settings`, `locations`, `staff`, `roles`, `permissions` + seed defaults
- [ ] Custom access token hook (org, role, permissions, locations in JWT)
- [ ] Owner/manager email sign-in; invite staff; register device; **PIN login Edge Function**
- [ ] `can()` hook, `<PermissionGuard>`, nav filtered by permission
- [ ] Branding engine (`generatePalette`), branding settings page, logo upload
- [ ] Settings area skeleton (general, locations, roles & permissions, POS rules)
- [ ] Platform super-admin: create tenant + first admin

### Phase 2: Catalog
- [ ] `useServerTable` + filter toolbar (the reusable list pattern)
- [ ] Categories, products & services CRUD, barcodes, images, cost/sale price, tax class
- [ ] Per-location price override, service components
- [ ] Record **History** tab (audit log viewer component, reused everywhere)
- [ ] CSV import/export of products

### Phase 3: Inventory & locations
- [ ] Stock levels per location, movement ledger, manual adjustments with reasons
- [ ] Transfers store ⇄ warehouse ⇄ store
- [ ] Stock counts (stocktake) with variance posting
- [ ] Negative-stock setting + warnings, low-stock alerts
- [ ] Location switcher in the header (reuse `workspaces-popover`)
- [ ] (if Q6 = yes) Suppliers, purchase orders, receiving

### Phase 4: Clients
- [ ] Clients CRUD, tags, notes, consent flags
- [ ] Stats triggers (spent, visits, last visit…), server-side filter/sort on them
- [ ] Client profile: purchase history, stats, history tab

### Phase 5: POS terminal
- [ ] Register sessions (open/close, cash in/out, Z-report)
- [ ] Till UI: grid/search/scan, cart, line & cart discounts (%/$), staff assignment, client/walk-in
- [ ] `complete_sale` RPC (stock, commission, client stats, numbering, audit, all in one transaction)
- [ ] Split payments, change, hold/park & resume
- [ ] Receipt template (browser print first), quick PIN switch, idle lock
- [ ] `src/hardware` interface with the web adapter (keyboard-wedge scanner, print dialog)

### Phase 6: Electron
- [ ] Electron shell + preload bridge, dev & build scripts
- [ ] Silent printing / ESC-POS receipts, drawer kick, serial barcode scanner
- [ ] Per-register hardware settings, test page
- [ ] Installer + auto-update

### Phase 7: Sales management
- [ ] Sales list (server-side) + sale detail
- [ ] Refunds (full/partial, restock, method), voids
- [ ] Rule-based sale editing with revisions
- [ ] Reprint/email/WhatsApp receipt

### Phase 8: Staff, time & payroll
- [ ] Staff profiles, pay setup, commission rules
- [ ] Time clock at the POS, timesheets, manager corrections
- [ ] Commission ledger & statements
- [ ] Payroll runs (draft → approve → paid), payslip PDFs, export

### Phase 9: Reports & dashboard
- [ ] Report functions + report pages (section 10), CSV/PDF export
- [ ] Real dashboard widgets (reuse template chart/widget patterns from git history)

### Phase 10: Messaging
- [ ] Provider integration (Edge Function + webhooks), templates, consent/opt-out
- [ ] Segments builder, campaigns, scheduling, delivery log
- [ ] Automations (birthday, win-back, receipt by WhatsApp)

### Phase 11: Hardening & launch
- [ ] RLS test suite (tenant A can never see tenant B), permission tests
- [ ] Performance: indexes, report query plans, large-tenant seed
- [ ] Backups/PITR, error monitoring, logging
- [ ] Onboarding wizard for new tenants, docs, demo tenant

---

## 14. Template notes

- The original Minimals template is preserved in git commit `f3c4954`. To reuse a removed screen as a design reference:
  `git show f3c4954:src/sections/user/view/user-list-view.jsx`
  Useful references: `sections/user` (list + filters + table), `sections/order` (order details), `sections/invoice` (document + PDF), `sections/product` (forms, upload), `sections/overview/e-commerce` (dashboard widgets), `sections/account` (settings tabs).
- Kept: theme system, layouts (dashboard, auth-split, auth-centered, simple), all generic components (table, data-grid, hook-form, upload, chart, label, dialogs, popovers, date pickers, phone input…), i18n (en/fr/ar/cn/vi, RTL), Supabase auth views.
- Kept packages planned for later: `@react-pdf/renderer` (receipts/payslips/reports), `apexcharts` (reports), `mui-one-time-password-input` (PIN entry).

---

## 15. Open questions ❓

1. **Tenancy model:** one shared Supabase project for all tenants (recommended), or a separate project per client? Do any clients need their data hosted separately?
2. **"Client" role:** is this the *end customer* logging in (a portal to see their purchases/points), the *business owner who buys the software*, or something else?
3. **"Server-side rendering":** OK to read this as server-side pagination/filtering/sorting on all lists (keeping the Vite SPA)?
4. **Auth:** OK with email login for owners/managers + PIN login on registered tills for staff?
5. **Variants:** do products need variants (size/color/etc.), each with its own stock and barcode?
6. **Purchasing:** do you want suppliers, purchase orders and receiving stock in v1?
7. **Offline:** must the till keep selling when the internet drops? (Big scope item: affects architecture, mainly in Electron.)
8. **Hardware/OS:** Windows, macOS, or both? Which receipt printers (thermal ESC/POS 80 mm?), drawers, scanners?
9. **Market:** which country/countries, currency(ies) and languages (Arabic/RTL?), tax setup (VAT inclusive or exclusive prices, multiple rates?), any fiscal/e-invoicing rules? And which messaging provider (Twilio, Meta WhatsApp Cloud API, a local SMS gateway)?
10. **Language:** stay with JavaScript (matches the template) or move to TypeScript (safer for money/stock logic, generated Supabase types)?
11. **Also needed in v1?** Gift cards, store credit, loyalty points, appointments/booking (for service businesses), layaway/deposits, client debts (sell on credit), customer-facing display.
12. **Billing your tenants:** should the app handle tenant subscriptions/plans, or do you invoice them outside the app?
13. **Product name:** is "Shift POS" the name to use in the UI?
