# Design audit: Shift POS (22 Dec 2026)

How this was done: I went through the live app (dev project, signed in as admin) at 1440×900 in English and Arabic: Dashboard, Catalog, Inventory, Sales (+ sale detail), Clients, Purchasing, Reports, Staff, Payroll, Settings, New product, New adjustment and the till/POS. Four reviewers read the code, one per slice (shell/settings/auth, catalog/inventory/purchasing, sales/clients/reports/staff/payroll, till/POS), and a pattern scanner ran over `src/`. I checked the key claims against the code (marked ✔).

Nothing was changed in the code.

---

## Verdict

The bones are good. Nearly every list screen uses the same structure: `CustomBreadcrumbs` → module tabs → `Card` → `ListFilters` → `DataGrid`. Deletes go through `ConfirmDialog`, statuses use `<Label variant="soft">` from maps in `src/api/*`, and icons are consistent (`mingcute:add-line`, `solar:trash-bin-trash-bold`, `solar:pen-bold`). Arabic RTL mirrors properly, and the scanner found almost nothing.

The problems sit in three places:

1. **Template leftovers** make it look like a Minimals demo, not a POS: the Blank page, the sign-in marketing copy, template nav icons, the spinning settings cog, a hidden "This is an info Alert.", and a display drawer with a dead RTL toggle.
2. **Small decisions that drift between screens**: button order in dialogs, Cancel styles, how a row opens, where Save sits, skeletons, empty messages, status colours, naming.
3. **The till** is careful about money but not built for speed or touch: small targets, no status strip, extra taps for change, and scans leaking into focused fields.

Nielsen score: **23/40 (Acceptable)**.

| # | Heuristic | Score | Key issue |
|---|---|---|---|
| 1 | Visibility of system status | 2 | The till has no offline/printer/drawer status; the list shows "0–0 of 0" while still loading |
| 2 | Match with the real world | 3 | Mostly plain; "Close" (order) and "Who" vs "Name" vs "Cashier" vs "Seller" drift |
| 3 | User control & freedom | 2 | Only the product form guards unsaved changes; no undo for removed cart lines or a discarded held sale |
| 4 | Consistency & standards | 2 | Dialog button order flips; 3 Cancel styles; 3 ways to open a row; 2 save placements |
| 5 | Error prevention | 2 | Payroll adjustment delete with no confirm; blank received qty = "all"; backdrop click drops payments |
| 6 | Recognition over recall | 3 | Labels are good; Settings icon is `{?}`; the "Showing" control repeats the header location |
| 7 | Flexibility & efficiency | 2 | No till shortcuts; ⌘K only (no Ctrl+K on Windows); search only covers nav items |
| 8 | Aesthetic & minimalist | 3 | Clean; the PO header can show 6 buttons; dashboard KPI colours mean nothing |
| 9 | Error recovery | 3 | `getErrorMessage` everywhere is good; the discount reason only fails at payment |
| 10 | Help & documentation | 1 | Report hints are good, little else in context |

---

## P0 / P1: fix first

### Till / POS
1. **A scan types into whatever field has focus** ✔. `src/hardware/scanner.js:44-46` buffers the keys but doesn't swallow them, and it only blocks the final Enter. With the payment amount, discount, client search or line dialog focused, the barcode digits land in that field *and* the item is added behind the dialog. **Fix:** swallow printable keys during a burst; ignore or route scans while a modal is open.
2. **A cash overpay can't be completed until change is assigned by hand** ✔ (`src/pos/payment.js:59`, `isSettled` requires `!overBase`). Customer hands $50 for $37.50: type 50 → Add → tap "Give $12.50" → Complete. **Fix:** pre-fill change in the tendered currency, show Change as the biggest number, Enter completes.
3. **Touch targets too small.** The cart +/− and the payment × are ~30px (`pos-cart.jsx:150-166`, `pos-payment-dialog.jsx:243,284`). I saw it on screen too. **Fix:** ≥48px with 8px gap.
4. **The LBP total is visually secondary** (grey subtitle2 under the USD total, `pos-cart.jsx:197-206`). In a shop where LBP is often the cash handed over, both should be near-equal weight.
5. **No till status**: online/offline, printer, drawer, rate age (`pos-view.jsx:220-278`). A dropped connection shows up only when Complete fails. No auto-print option.
6. **Untranslated till strings**: `pos-cart.jsx:144` "Only N in stock", `pos-register-dialogs.jsx:171` "Cash taken out / put in", `pin-pad.jsx:76` aria-label.
7. **Discarding a held sale**: the trash icon sits next to Resume, with no confirm and no undo (`pos-sale-dialogs.jsx:175-191`).

### Back office
8. **Price fields hard-code `$`** ✔ (`product-edit-view.jsx:66`, `product-variants-table.jsx:33`, `variant-extras.jsx:97`), and the subheader says "The till also shows LBP". This is wrong for a shop with LBP (or anything else) as base currency. Use the base currency from `useCurrencies`.
9. **`ConfirmDialog` puts the destructive button first** ✔ (`components/custom-dialog/confirm-dialog.jsx:17-23` renders `[action][Cancel]`). Every form dialog is `[Cancel][Save]`, so "Delete" sits where "Cancel" usually is. I saw it on the till "Clear the cart?" dialog. One-line fix in the shared component.
10. **Unsaved-changes guard only on the product form**, and even there in-app navigation isn't blocked. Purchase orders, transfers, adjustments, returns, and the Business/Hardware/Roles settings tabs lose edits silently. **Fix:** a shared `useUnsavedChangesGuard(dirty)` (beforeunload + router block).
11. **Payroll adjustment delete has no confirm and no labels** (`payroll-run-view.jsx:654-667`). Every other delete in the app confirms.
12. **Dashboard relative time is wrong** ✔: `fToNow` returns "2 days" with no "ago", so the screen reads "Set 2 days by tarik jarrah" (seen on screen) and "4 sales, last 5 minutes" (`overview-view.jsx:188,191,320`). Use `fFromNow`.
13. **Template leftovers visible to every user** ✔:
    - "Blank" in the nav (`nav-config-dashboard.jsx:57`, no permission).
    - Sign-in panel says "Manage the job / More effectively with optimized workflows" over a template illustration (`layouts/auth-split/section.jsx:21`). This is the first screen each tenant sees.
    - Hidden "This is an info Alert." in all four layouts (`layouts/*/layout.jsx`).
    - Settings nav icon is `ic-params`, which is drawn as `{?}`. Stock = `ic-kanban`, Clients = `ic-booking`, Till = `ic-ecommerce`, a different icon family from the Solar icons in tabs.
14. **No Arabic typeface.** The font packages are all Latin-only, so Arabic falls back to the system font beside Public Sans numbers. Add IBM Plex Sans Arabic or Noto Sans Arabic for `ar`.
15. **Language toast is in the previous language.** Switching to Arabic shows "Language changed"; switching back shows "تم تغيير اللغة" (seen on screen).
16. **Report and payroll totals don't line up with their columns.** Report totals are a wrapped "Label: value" strip (`report-view.jsx:401-425`), and the payroll run table has 9 money columns with no totals row (`payroll-run-view.jsx:347-430`).

---

## P2: consistency system

These are mostly the same decision made differently in different places. Decide each once, put it in a shared component, and the drift stops.

| Decision | Today | Proposal |
|---|---|---|
| Dialog buttons | `[Delete][Cancel]` in ConfirmDialog, `[Cancel][Save]` elsewhere | Cancel always first (start), action last |
| Cancel style | ~20 text, 6 `inherit`, 7+ `outlined` | Text Cancel in dialogs; outlined only for page-level Cancel beside contained Save |
| Opening a row | One click (sales, clients, payroll, products), **double-click only** (staff, commission rules, brands), dialog (adjustments, returns) vs page (transfers, counts, POs) | One click everywhere, pointer cursor, Enter on keyboard; records with lines get a page |
| Row actions | ⋯ menu almost everywhere; Categories has 4 inline icons per row | ⋯ menu for DataGrids |
| Save placement | Product form: Save/Cancel at top, scrolls away. Line editors: at the bottom. Settings: per card or per page | One sticky bottom bar shown when dirty: "Discard" + "Save" |
| Words | Save / Save changes / Save branding / Save role; Discard vs "Undo changes"; Cashier / Seller / Sold by; Location vs Store; Who vs Name; Hidden vs Inactive | Settle in `src/locales/GLOSSARY.md` |
| Detail width | Sale, PO, transfer `lg`; client, count, supplier, product, payroll run full width | `lg` for record pages; full width for grids and reports |
| Loading | `Skeleton rounded`, `Skeleton` text-variant (squashed) on 7 pages, centred spinner on payroll run; chart skeleton 280 vs chart 320 (jump) | Shared `<DetailSkeleton>`; always `rounded` |
| Empty | "Nothing matches these filters" / "No staff match your search" / "Nothing for these filters" / "Nothing recorded" / "No X yet" even when filtered | Filtered → "Nothing matches these filters"; otherwise "No X yet" + next step via `EmptyContent` |
| Status colours | Out of stock = **grey** while Low = orange (inverted urgency, seen on screen); closed PO purple in one map, grey in another; Cancelled = Voided red; Refunded = Partly refunded orange | One status registry imported by screens *and* reports; Out of stock ≥ warning; Cancelled = default |
| History | Header button (sale), tab (client), tiny text link (payroll run), menu item (lists) | Outlined header button with `solar:clock-circle-bold` on detail pages |
| Export icon | `export-bold`, `download-bold` (also used for PDF payslip), `file-text-bold` | CSV = `export-bold`, PDF = `file-text-bold` |
| Tabs | 5 copy-pasted tab components; only settings has icons; only inventory/purchasing scroll; settings overflows with arrows at 1440px | One `<SectionTabs>`: scrollable, no icons, `mb: 3` |
| Breadcrumbs | Some tab pages get an auto back arrow (3 links), others don't; payroll tab shows "‹ Staff" but Team tab doesn't | Tab pages use 2 links or `backHref={false}` |
| Nav vs heading | Nav "Products" → heading "Catalog"; nav "Stock" → "Inventory"; heading "Purchasing" → crumb "Purchase orders" | Same word in nav, heading and tab title |
| Numbers | No `tabular-nums` anywhere; `type="number"` (17, wheel-scroll changes value) vs `inputMode="decimal"`; `toLocaleString('en-US')` for rates on the dashboard and payroll run | `fontVariantNumeric: 'tabular-nums'` on table cells and money typography in the theme; `inputMode="decimal"` everywhere; currency formatter |

Other P2 items:
- **PO detail header can show 6 buttons**, and "Close" reads like "close this page". One primary per status, the rest in a ⋯ menu, rename to "Close order".
- **Sale list "Edited" chip overflows the Status column** (seen on HAMR-000004).
- **Sales filters wrap to two rows at 1440px**; the location filter is outlined-with-label while its neighbours are placeholder-only. Search placeholders truncate ("Search name, SKU or barc…").
- **Scanning an item already on a PO/transfer/adjustment** says "already on the list" instead of adding 1 (Counts already does this). Focus doesn't move to the new line's quantity.
- **Transfer "from → to" arrows and the breadcrumb/till chevrons don't flip in Arabic.**
- **Four number inputs stay right-aligned in Arabic** because they use inline `style` (`order-detail-view.jsx:398,417`, `count-detail-view.jsx:507`, `transfer-detail-view.jsx:357`). Use `sx` + `textAlign: 'end'`.
- **Display-settings drawer**: the RTL toggle is dead (direction follows language), it offers 4 Latin-only fonts, and the cog spins forever (`settings-button.jsx:39`). This wastes CPU on tills and looks like a second "Settings". Keep Mode/Compact/Nav in the account drawer.
- **⌘K only** (`searchbar/index.jsx:46`), with no Ctrl+K for the Windows desktop app.
- **No language switcher before sign-in** (auth and simple layouts).
- **Clickable rows aren't keyboard-reachable** (13 grids with `onRowClick`); `ListFilters` search has no `aria-label`; product variant inputs have no labels, and errors are shown only as a red border.
- **Payment dialog closes on backdrop click** and loses entered payments.
- **Manager approval is asked at Complete**, not when the discount is applied, and doesn't say the amount.
- **Idle lock doesn't fire while a dialog is open**, and the cart survives a lock, so the next cashier inherits it without being told.
- **Below 900px the POS catalog is hidden**; small 800×600 tills can only scan.
- **Clients**: purchases on the detail page are silently capped at 50 with no "View all in Sales"; marketing consent icons are colour-only without aria-labels.
- **Deleted staff**: the confirm says "an admin can restore them" but staff has no Deleted filter or Restore.
- **Staff "Invite by email"** sends straight from the menu with no confirm.

## P3: polish
- POS product tiles without images spend half their height on a grey letter; category chips are 32px and cut off at the edge.
- Variant picker dialog has no close button and a lot of empty space.
- Dashboard: four KPI icon colours carry no meaning; "Showing" select repeats the header location picker; the location name is shown as a breadcrumb.
- Primary green (#00A76F default) sits next to success green, so "Open" labels and the brand look the same.
- Spinning `AnimateBorder` on the avatar; bouncing 404.
- Dead code: `notifications-drawer` (half of all hex colours), `workspaces-popover`, unused `theme-overrides.js`, account menu with only "Dashboard".
- Two copies of the brand/avatar colour presets (`settings-business-view.jsx:54`, `staff-form-dialog.jsx:35`).
- Font sizes outside the type scale on the till (28, 24, 18) and avatars (14).
- Generic browser tab titles on detail pages ("Sale - Shift POS"): include the number or name.
- Settings branding preview shows a blue "Charge" button, but the real till Pay button is black. Either use the brand colour on Pay or change the preview.

---

## Bigger ideas (make it feel built for a POS)
1. **Inline payment panel instead of a modal**: a numeric keypad, quick-cash buttons ($5/10/20/50/100, 100k/500k LBP), and Due and Change as two equally large USD/LBP numbers; Enter completes and auto-prints. A cash sale becomes scan → Pay → $20 → done.
2. **Till status strip + keyboard layer**: connection, printer, drawer, rate age, session cash; F-keys (F2 search, F4 client, F6 discount, F8 hold, F12 pay) with hints on the buttons.
3. **Start shift in one step**: PIN once → clock in → open till. Returns inside the till by scanning the receipt barcode.
4. **Branded sign-in**: the tenant's logo, name and colour instead of the template illustration; a language switcher on it.
5. **Command palette that searches data**: sale number, client phone, barcode, not just nav items.

## Suggested order of work
1. **Quick wins (a day)**: ConfirmDialog order, `fFromNow`, remove Blank/alerts/template copy/dead drawers, stop the cog, `$` → base currency, tabular-nums in theme, Out of stock colour, translate the 4 strings and the toast, Ctrl+K, flip RTL arrows, inline-style `textAlign`.
2. **Till pass**: scanner swallowing, change pre-fill + Enter, 48px targets, LBP weight, held-sale/line undo, status strip.
3. **Consistency pass**: shared `SectionTabs`, `ServerDataGrid` defaults (row open, cursor, keyboard), sticky save bar + unsaved guard, status registry, empty/loading helpers, glossary terms.
4. **Identity**: icon set for nav, Arabic font, sign-in screen, brand colour on Pay.
