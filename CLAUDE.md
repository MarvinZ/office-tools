# OfficeTools — Claude Context File

This file is for Claude to understand the project, decisions made, and what to build next.

---

## What This App Is

A multi-tenant SaaS platform: an internal admin creates client companies ("tenants"), enables tools per tenant, and each tenant gets a portal showing only its enabled tools. This is the founder's own "tool of tools" — a suite of small business-ops modules (payroll, employees, assets, clients, providers, quotes, invoices, coverage mapping) intended to eventually be sold as a product.

**This is a real, working app, not a scaffold.** Multi-tenancy, tool-gating, auth, i18n, and 8 feature modules are implemented against a live Neon Postgres schema. Treat it accordingly — changes should match the quality bar of the existing code, not greenfield-prototype shortcuts.

---

## Tech Stack

| Layer | Choice |
|-------|--------|
| Framework | Next.js 16 (App Router), React 19 |
| Language | TypeScript |
| Auth | Clerk (Organizations = tenants) |
| Database | PostgreSQL via Neon (+ PostGIS for coverage areas) |
| ORM | Drizzle ORM |
| Email | Resend |
| File Storage | Vercel Blob |
| Queue / Worker | QStash (Upstash) — used for payroll email fan-out |
| i18n | next-intl (EN/ES) |
| Styling | Tailwind CSS v4 + shadcn/ui + next-themes (dark mode) |
| Forms | react-hook-form + zod |
| Deployment | Vercel |

---

## Architecture

### Multi-Tenancy
- Each client company = one **Clerk Organization**. The internal team is a separate Clerk org, identified by `INTERNAL_ORG_ID` env var.
- `src/services/tenants.ts` resolves the current tenant from the signed-in user's active Clerk org (`getCurrentTenant`/`requireTenant`, matched via `tenants.clerkOrgId`).
- `src/app/(app)/layout.tsx` redirects internal-org members to `/admin`; everyone else must resolve to a tenant or gets sent to `/select-org`.
- Every tenant-owned table has a `tenant_id` column (text, references `tenants.id`). All queries must filter by it — there is no RLS, so this is enforced by convention in the `services/*` layer only. Be careful here when adding new queries.
- Subdomain routing is still deferred (no domain yet) — routing is org-based via Clerk's active-org switching, not path/subdomain based.

### Admin vs Tenant Apps
- Two route groups: `src/app/(admin)/` and `src/app/(app)/`.
- `(admin)` — internal org only. Admins list/create tenants (`admin/page.tsx`), open a tenant detail page (`admin/[id]/`) to toggle active status and enable/disable tools (`tool-toggles.tsx`, `status-toggle.tsx`), and there's a demo-seed panel for spinning up demo data per tenant.
- `(app)` — the tenant-facing product. Nav in `(app)/layout.tsx` filters to only the tools enabled for that tenant.

### Tools System
- `tools` table + `tenant_tools` join table (see `src/db/schema.ts`). Enabled tools per tenant are read via `adminGetEnabledTools` (`src/services/admin/tenants.ts`).
- Current tools (seeded in `src/db/seed-tools.ts`): **payroll, assets, employees, quotes, clients, providers, invoices, coverage, barbers, webhooks, cards**.
- Adding a new tool = new row in `TOOLS` seed array + a new route under `(app)/` with a `layout.tsx` that calls `requireTool(slug)` + nav entry in `(app)/layout.tsx`'s `NAV_LINKS`. No schema changes needed for the gating mechanism itself.
- **Gating is enforced, not just hidden:** every tool folder's `layout.tsx` calls `requireTool(slug)` (`src/services/tenants.ts`), which redirects to /dashboard unless the tool is enabled AND the tenant `isActive`. Route handlers skip layouts, so they call `getAvailableTools(tenant)` themselves. Server actions are not individually gated (only reachable from gated pages), except in Barbers, where every action checks the person's role.

### Payroll Tool Flow (the original flagship flow, now one of many)
1. Upload `.xlsx` (`(app)/payroll/_components/upload-zone.tsx`) → parsed via `src/lib/payroll/parser.ts`.
2. File hashed (dedup) and stored in Vercel Blob → `payroll_uploads` row.
3. Draft `payroll_batches` row created → user reviews rows + email preview (`[batchId]/_components/batch-review.tsx`).
4. On confirm, batch → `queued`, one `payroll_emails` row per recipient, QStash fans out a job per email to `src/app/api/workers/payroll/send-email/route.ts`.
5. Worker verifies the QStash signature, sends via Resend, updates `payroll_emails.status`, and flips the batch to `sent`/`failed` once all rows are terminal.
6. Retry = new email record (not a mutation of the old one) — not yet built, still TODO.

**Known dev shortcuts still in the payroll path (`src/lib/constants.ts`)** — needs cleanup before this is real:
- `DEV_ROW_LIMIT` caps processed rows to 20, hardcoded in `[batchId]/page.tsx` and `[batchId]/actions.ts`.
- `DEV_EMAIL_OVERRIDE` sends every email to one hardcoded address instead of the real per-row recipient — the Excel schema doesn't have a real email column wired in yet.

### Other Modules (clients, providers, employees, assets, quotes, invoices, coverage)
- All follow the same shape: `services/<module>/*.ts` (tenant-scoped DB access) → `(app)/<module>/actions.ts` (server actions) → `page.tsx` + `_components/*-list-client.tsx` (client list/detail UI) → optional `[id]/` detail route with tabs, documents, notes, activity history.
- **Building a new module? Read [`MODULE_BLUEPRINT.md`](./MODULE_BLUEPRINT.md) first.** It's the exact as-built pattern (schema shape, service conventions, action file split, component layout, i18n structure, tool-gating steps) derived from the `clients` module, including where it diverges from this file's stack table (no zod/react-hook-form in practice — see blueprint §0).
- Quotes and invoices share a near-identical shape (line items + activity log + status enum) and both link to `clients`.
- Assets and employees both support document/photo uploads to Vercel Blob and have their own history/audit tables (`asset_history`, activity logs).
- Coverage is different: maps trade-based service areas as PostGIS polygons (`coverage_areas.geom`), rendered via `@react-google-maps/api` in `coverage-map-client.tsx`.
- Shared UI constants (status configs, industry lists, category enums) live in each module's `_constants/data.ts` (called `_mock/` until Dec 2026; the dead `MOCK_*` arrays were removed). Real data comes from the DB via `services/*`.
- **Errors outside Barbers:** actions return `{ error }` built with `actionError(code)` (`src/lib/action-error.ts`, texts in `common.errors`), never a hardcoded English string; anything that still throws lands on the localized `(app)/error.tsx` boundary instead of Next's bare error page.

### Barbers Module (`(app)/barbers/`) — built for NOURA Center, a Costa Rica barbershop/salon
- Front-desk logging of services per barber/location/payment method, daily check-in roster, vales (cash advances), product sales on credit, tips, payout report, and **fortnightly settlements** ("liquidaciones").
- Source spec: `NOURA_Especificacion_Funcional_Tecnica_Sistema_Liquidaciones.pdf` (v1.3, not in repo — contains personal/bank data). **Keep it simple**: small shop, plain per-barber fields over rule engines.
- **Settlement engine** is a pure function in `src/lib/barbers/settlement.ts` (decimal.js, no intermediate rounding, unit-tested against the spec's CA cases in `settlement.test.ts`). `services/barbers/settlements.ts` only loads data and calls it. Per line: commission = price ÷ (1+IVA) × rate. Card fee = base × payment method `feeRate`, a settlement deduction (not a commission reduction). Maintenance = days with ≥1 service × daily fee. Then net → IVA → invoice → + tips = transfer.
- Per-barber settlement fields live on `barbers` (`appliesMaintenance`, `ivaBaseRate`, `ivaInformative`, `fortnightlyAddition`); shop-wide IVA % and maintenance fee in `barber_settings` (one row per tenant). No effective dating on purpose: settlements are computed live while a fortnight is open; **closing** it (Barbers admins, `barber_fortnight_closings`) stores the full result as a jsonb snapshot, which is what the page/exports show from then on (with a warning if live data drifts). Closings are versioned: reopen stamps `reopenedAt` on the current row (kept as history, viewable with `?version=N`), closing again adds version+1; a partial unique index allows one current closing per fortnight. Carry-over is **manual** (spec §8.1/§8.5): on a closed fortnight an admin moves all or part of a barber's shortfall to the next one (`barber_carry_overs`), deducted there as `carryOver`. Barbers with `shortfallToSalary` (Brayan) never carry; their shortfall is shown as a salary deduction. Reopening requires a reason.
- Barbers also hold `idNumber` (cédula), `iban` and `aliases` (spellings used in CIERRE files, for the importer). Personal data — tenant-only.
- Exports: `settlements/export` route → .xlsx (summary, bank transfers, one sheet per barber; route checks tenant + tool itself since route handlers skip layouts). `settlements/print` → printable per-barber pages; "Save as PDF" in the browser is the PDF export (no PDF lib). Both share `src/lib/barbers/settlement-document.ts`.
- **Dates are Costa Rica business days** (`src/lib/barbers/dates.ts`, fixed UTC−6). Never bucket `performedAt` by UTC day.
- **Daily-closing import** (`/barbers/imports`, spec §4): pure parsers (`parse-facturacion.ts`, `parse-cierre-general.ts`) and a pure **planner** (`plan-import.ts`) decide everything: name matching (exact on full name or alias first, then bare first name — so an alias beats someone else's first name; unknown names become questions, answerable with a barber, "create new" or "not a professional"), supplier lines (Meterasa/Metersa…) kept apart, rate = barber's `fixedCommissionRate` else the written %, any cash outflow made out to a professional = deduction, services on credit deducted from the receiver (§8.2), products on credit from G40:L45. `services/barbers/closing-imports.ts` previews (read-only) and imports in ONE `db.batch` per file (retire the date's previous import, delete its rows, insert the new file + rows); originals go to Vercel Blob with a random suffix; `barber_closing_files` keeps hash, version and a summary. Imported lines have `serviceId = null` + `description`, and carry `closingFileId`/`sourceRow`/`ticketId`/`writtenRate`. Import is admin-only; a closed fortnight blocks it.
- **Real client files** (personal + bank data) live in gitignored `docs/files/` and `fixtures/noura/`. `closing-import/noura-nov-2026.golden.test.ts` imports the real 1–15 Nov 2026 closings and compares every person's payment with the accountant's slips (6/9 exact, 3 known data gaps); it skips itself where the files aren't present.
- Shop settings also hold `cardFeeOnGross` (accountant charges 6.5% on the IVA-included price; spec §6.5 says on the base) and `invoiceEmail` (printed on receipts). Engine output splits `invoice` (IVA-bearing part + IVA) from `nonInvoiced` (Maicol's other 50%). **Maicol** ("Regla especial", Dec 2026, acceptance test in `settlement.test.ts`): fixed 100 % + `ivaBaseRate` 0.5 = 50 % taxable (all deductions, once, then IVA) + 50 % complement without IVA; the two parts are rounded separately (₡503,814.25 for 16–30 Nov). Documents show `taxableIncome` / netTaxable / highlighted complement for him. Closings write his lines at 50 %: a written % = fixed × ivaBaseRate is accepted without a question and stored at 100 %. Receipts (`settlementDocLines(s, "receipt")`) omit the IVA line for people paid without IVA.
- **Services are never deleted** (spec §8.7–8.10): `barber_activities.status` is active / voided (reason required, excluded from pay and days) / courtesy (normal commission, no card fee) / warranty (a redo row pointing at the original via `warrantyOfActivityId`; same barber = rate 0, colleague = their rate, and the original barber gets a `warrantyClawback` in the redo's fortnight). Row actions live in `_components/activity-row-actions.tsx`.
- **Audit trail:** every pay-affecting action calls `auditBarbers()` (`services/barbers/audit.ts`, stored in `audit_logs` with `barbers.*` actions, field-level old→new + reason). Add a call for any new pay-affecting action. Shown at `/barbers/history` and on each barber page.
- Engine output includes `byRate` (services per commission rate) → "By commission rate" table + Excel sheet (spec §10.3 mixtos).
- **Dated commission changes** (Brayan's "option B"): `barber_rate_changes` (scope = barber fixed rate or one service; rate or null; `effectiveFrom`; `previousRate`). Rates resolve as of each service's own date (`lib/barbers/rate-schedule.ts`); `barbers.fixed_commission_rate` / `barber_service_rates` mirror the value in force today. A change starting in the past re-rates logged services from that date in open fortnights only. All rate edits go through `recordRateChange`.
- **Precio colaborador** (master spec §10, Dec 2026): optional `products.collaborator_price`; a product sold to a barber on credit (`product_sales`) is priced at it, else at `price`. Editable in the product form and the product import (column "Precio colaborador").
- **Product sales to customers + product closing** (`/barbers/product-closing`): products have a fixed `commissionAmount` per unit and `chargesIva` (IVA added on top of the price). `product_customer_sales` snapshots price/IVA/commission; commissions are paid there (pending → paid, date, optional cash outflow), never in the service settlement. Math in `lib/barbers/product-commissions.ts`. (`product_sales` = products sold to barbers on credit, a different thing.)
- **Roles** (`lib/barbers/permissions.ts`, `services/barbers/roles.ts`): admin / cashier / accountant over areas operate / view / settle / configure. `barber_member_roles` is authoritative inside Barbers (Team invites used to make everyone org:admin); no row → org:admin = admin, else cashier. Every Barbers server action starts with `requireBarbersAccess([...])`, every section folder has a layout calling `requireBarbersPage(PAGE_AREAS[...])`, export routes check `can(role, "view")`, and tabs are filtered by role. Add all three for any new Barbers page/action.
- **Cash shortfalls** (`/barbers/cash`): per-shift differences (CIERRE GENERAL row 25) stored in each imported closing's summary; a positive difference is charged to that shift's cashier in the same fortnight (report only; cashier pay is outside the system).
- **Mixed tickets** (Brayan, Nov 2026): the Registro form charges services AND products on one ticket. `services/barbers/tickets.ts` validates both (`prepareActivityBatch` + `prepareCustomerSale`) and writes them in ONE `db.batch`, sharing a `ticketId`; product commissions still settle in the product closing (default earner = the ticket's barber, changeable per line or none).
- **Price import** (`/barbers/price-import`, Catálogos → Importar precios, admins): download an Excel template pre-filled with the current catalog (sheet Servicios: name, category, commission %, one price column per location; sheet Productos: price without IVA, commission ₡, charge with IVA), edit, upload, preview, apply. Matched by normalized name; creates or updates, never deletes; empty cell = keep. Pure logic in `lib/barbers/price-import.ts`.
- **Errors shown to people** (all Barbers actions): services throw `BarbersError(code, values)` (`lib/barbers/errors.ts`); every action body is wrapped in `barbersAction()` (`services/barbers/action.ts`), which returns `{ ok, data | error }` with the message translated from `barbers.errors.<code>`. Next.js hides thrown messages in production, so never rely on `throw new Error("…")` reaching the screen. Client code calls actions through `unwrap(...)`, which throws the translated message for the usual `catch (e) { setError(e.message) }`. New error → add a code + EN/ES text.
- **Admin panel** (`/barbers/panel`, NOURA "Módulo 1" spec, admins only via the `overview` area): today's and the month's sales, goals, month comparison, latest visits, rule-based recommendations, drill-down to the movements behind every figure (`/barbers/panel/detail`). Sales = what customers paid, IVA included: `active` services + `product_customer_sales` (to confirm with NOURA). Rules and goal math are pure in `lib/barbers/panel.ts`; `services/barbers/panel.ts` shares one where-builder between totals and the detail list so they always match. Goals live on `locations` (`monthly_goal`, `daily_goal`), closed weekdays on `barber_settings.closed_weekdays`, recommendation decisions in `barber_panel_alerts`. Today's bookings, the next appointment and the month's bookings come from the agenda (`getAgendaSummary`, cancelled/no-shows left out) and link to it.
- **Cash register** (`/barbers/register`, replaces the CIERRE GENERAL sheet): one open shift per location (`barber_cash_shifts`, partial unique index), usually Corte 1 and 2 a day. Sales recorded while a shift is open at that location (same business day) are stamped with `cash_shift_id` (services and product sales), so a closing adds up exactly its own sales. Closing counts each payment method (kind read from the method's name, `lib/barbers/cash-register.ts`): cash expected = float + cash sales − outflows; credit isn't counted; difference > 0 is a shortfall charged to the cashier and shows in `/barbers/cash` with the imported ones. Outflows (`barber_cash_outflows`) made out to a professional also create their vale (deleting it is only possible from the register). With the register closed Registro only warns (Brayan, Nov 2026). A shift left open from an earlier day is "cierre pendiente": blocks opening and is a panel alert. Admins can limit people to locations (`barber_member_roles.location_ids`), enforced by `requireBarbersLocation` on front-desk actions.
- **Expenses** (`/barbers/expenses`, admins + accountant; cashiers never see them, Módulo 1 §15): `barber_expenses` with a fixed category list (`lib/barbers/expenses.ts`), status pending / approved / rejected (reason required). Admin-recorded = approved at once; a register outflow that isn't a vale creates a pending "pettyCash" expense in the same batch (`cash_outflow_id`), whose amount/date/location stay locked to the register. Only approved expenses count on the panel (Gastos card, month comparison); pending ones are a panel follow-up. A location filter excludes business-wide (no location) expenses.
- **Clients** (`/barbers/clients`, admins only via `overview`; the front desk only searches/creates them in Registro's client picker): `barber_clients` (name, phone, email, birth date, notes); services and product sales carry `client_id` (customer_name stays as the written name, and a typed name with no record still works). Rules in `lib/barbers/clients.ts` (ages, the PDF's age ranges, birthdays, missing fields, usual professional, WhatsApp link that only opens a draft). Panel: unique clients new/returning, birthdays of the month, ages. Data only from when the shop starts picking clients.
- **Split payments** (Registro → "Dividir el pago"): `barber_ticket_payments` holds each method's amount per ticket (written in the ticket's batch, stamped with the register shift). Lines keep the method paid the most and a **blended fee rate** Σ(amount × fee) ÷ total (`lib/barbers/payments.ts`; `payment_method_fee_rate` is numeric(12,10) for this), so the settlement engine is unchanged and the card fee only falls on the card part. The register counts ticket payments (scaled down when lines are voided) and falls back to the lines' method for tickets without payment rows.
- **Product commissions paid in cash** come out of an open register: one `commission` outflow (`barber_cash_outflows.kind`) per collaborator, sales linked via `commission_outflow_id`; undone by deleting that outflow in the register.
- **Closing gate** (Brayan, Dec 2026: a fortnight only closes when it matches the daily closings): `lib/barbers/closing-checks.ts` (pure, tested) + `services/barbers/closing-checks.ts` (facts). Checks: invoice + nonInvoiced = netBillable + ivaPaid per row and in TOTAL; no negative invoice/transfer; every operating day has a closing (imported file or closed register shift); no open register shift; each imported file still has all its lines and no total/amount/method/rate import warnings; no "Pendiente" payment method; imported lines at the person's fixed rate as of their date; line fee snapshot = method's current fee (split tickets excepted). A failing check blocks `closeFortnight` unless an admin gives a documented exception (`barber_fortnight_closings.checks` / `exception_reason`, shown on the page). Status: Preliminar → Corregido (reopened) → Cerrado.
- **Settlement columns**: `net` is the calculated net (control, can be negative); `netBillable` = max(0, net) feeds IVA/invoice; `shortfall` is the "Saldo pendiente" column. TOTAL compares netBillable with IVA and invoice; panel, Excel and receipts show the same.
- **Closing import blocks, never guesses**: file-name date ≠ internal date → admin chooses the date (`decisions.dates`); written % ≠ person's fixed rate → admin confirms (`decisions.confirmFixedRates`); unknown service-on-credit receivers are name questions. CIERRE GENERAL sections are found by their headers and read down to their TOTAL row (no fixed row ranges).
- **Register difference is cash only** (counted vs expected cash); card/SINPE mismatches are control figures. Shortfalls are never charged automatically: `/barbers/cash` → admin decides charge / no charge / pending with a note (`barber_shortfall_decisions`, keyed `shift:<id>` or `file:<id>:<1|2>`); a cashier can't decide on her own shift.
- **"Registro" is now "Vender"** in the UI (Agenda spec), route still `/barbers`.
- **Vender discounts, tip, change** (master spec §11, Dec 2026): a service line below the location's list price is a discount (`lib/barbers/discounts.ts`): reason required, cashiers capped by `barber_settings.max_cashier_discount_rate` (default 10 %, admins unlimited); stored as `barber_activities.list_price` + `discount_reason`; commission stays on `priceCharged`. Optional tip on the ticket → `barber_tips` row with `ticket_id` (not part of the charged total). Cash received → change is display-only. Product lines have no discounts (fixed prices).
- **Customer receipts** (`/barbers/tickets/[ticketId]`, operate + view): built from the ticket's rows (`lib/barbers/ticket-receipt.ts`, voided services left out); `barber_ticket_receipts` gives a consecutive number per tenant the first time it's opened (`T-000123`, unique index + retry) and counts prints (first = original, then "Copia"; prints and emails audited). Email via Resend to the client's address; WhatsApp is a draft link. Linked after saving in Vender and from the day's list (imported lines have no receipt).
- **Staff vs professionals** (Dec 2026): `barbers.kind` = professional | staff (cashiers, admin people). Staff never appear in settlements or the Vender barber list, unless `providesServices` (e.g. Genesis Salas, estética): then they're in Vender/Agenda and settled for their own services/tips only, in fortnights where they have some; their vales, products/services on credit and the shortfalls an admin decided to charge (matched by name/alias) are a report at `/barbers/staff` (`services/barbers/staff-deductions.ts`), marked applied per fortnight (`barber_staff_deductions_applied`). Barbers also have `bankName`, `specialty` (receipts) and `photoUrl` (Vercel Blob, shown on agenda columns via `_components/barber-avatar.tsx`; initials otherwise). Tabs follow the master spec order (Dec 2026): Panel, Clientes, Agenda, Vender, Caja, …, Liquidaciones, Reportes, Catálogos, Historial, Ayuda.
- **Service on credit to a colleague** (Vender → "Servicio a crédito para un colaborador"): `tickets.ts` forces a credit-kind method (creates "Crédito a colaborador" if none), no products or split payment, and writes a `service_received` vale per line in the same batch (`barber_vouchers.activity_id/ticket_id`). Voiding the service drops the vale from pay (queries skip vales whose activity is voided); the vale itself can't be deleted (`valeFromService`).
- **Receipts** (reconciliation §10): `services/barbers/receipts.ts` adds a number (`NOURA-<period>-NNN v<version>`, closed only), status (preliminary / corrected / closed / approved / superseded), card base × rate and itemized deductions. Closing → **Approve** (`approvedAt/By` on the closing) → **Send receipts** (Resend, xlsx attached, only when approved, logged in `barber_receipt_sends`; `RESEND_FROM` env sets the sender). Excel per person or ZIP (`settlements/receipts` route, fflate); print page uses the same data.
- **Register handover and reports**: closing a shift records cash handed over and to whom (next shift / admin / deposit); opening the next shift at that location (same day or the next) shows and prefills it, storing `received_expected` and `handover_difference`. `listShiftSummaries` (cash-register service) gives each shift's concepts (sales by kind, products, voided, vales, expenses, net cash, expected/counted, difference, handed over). Pure helpers in `lib/barbers/shift-report.ts` (concept order, totals, per cashier, quick ranges, filters, missing/open warnings). Pages: `/barbers/register/day` (shifts side by side + day total, print/Excel) and `/barbers/closings-report` (admins + accountant; filters, per cashier, available for deposit, warnings, Excel).
- **Orders on hold** (Vender → "Poner en espera", master spec §11): `barber_held_orders` keeps the form's cart as jsonb per location (`lib/barbers/held-orders.ts` cleans it); listed above the form, Resume loads it back and deletes the row, Discard deletes it. A draft only: not priced, charged or audited until saved as a ticket. Split payment / credit to a colleague aren't held (chosen at charge time).
- **Sales report** (`/barbers/sales-report`, Reportes menu, admins + accountant via `view`; master spec §16): any date range and location → totals, by day / payment method (same split-payment logic as the register) / professional / service / product, discounts and vales; print and Excel (`sales-report/export`). Pure in `lib/barbers/sales-report.ts`, data in `services/barbers/sales-report.ts`. Same sales rule as the panel (active services + customer product sales, IVA included, no tips).
- **Bulk imports** (Dec 2026, admins via `configure`): `/barbers/client-import` and `/barbers/product-import` share one flow (`_components/bulk-import-client.tsx`): template → file (.xlsx/.csv) → relate columns (`suggestMapping`) → preview → per-row duplicate decisions → confirm. Pure planners in `lib/barbers/client-import.ts` / `product-import.ts` (cell parsing in `bulk-import.ts`); services write everything in ONE `db.batch` and record `barber_bulk_imports` (counts, per-row results for the errors file, `undo` snapshot). Clients match by phone / ID number / email (skip / update / merge / review). Products match by SKU / barcode / internal code (then name, with a warning); the mode (new / add / count / update) must be chosen explicitly. Revert only while nothing later depends on it (clients: no sales/appointments, not edited since; products: no later stock movements or sales, not edited since). Errors file: `<import>/[id]/errors`. The same file (sha256) can't be imported twice while the earlier import stands (`assertFileNotImported`; revert first). Product rows with price < cost get a warning.
- **Inventory** (`/barbers/inventory`): `product_stock` (quantity per product × location, `min_stock`) + `product_stock_movements` (signed, kind sale / sale_reversal / import_*). Product sales to customers (Vender tickets and product closing) take stock out in the same batch; deleting one puts it back and needs a reason (the audit keeps the whole sale). Products on credit to barbers (`product_sales`) have no location and don't move stock. Admins also record changes by hand on the page (`recordStockChange`, rules pure in `lib/barbers/inventory.ts`): purchase received (+), adjustment with a reason (damaged / internal use / lost / count correction / expired / other; can't go below zero), transfer between locations (two movements sharing a `ref_id`); minimum stock is edited inline. Both audited (`inventory.*`). **Physical count** (`/inventory/count`, admins): type counts, review differences, confirm → one `adjustment` per difference (note `countCorrection · physicalCount`), computed against stock at confirmation. **Kardex** (`/inventory/product/[id]`): movements oldest first with running balance (`kardex()` in `lib/barbers/inventory.ts`, from 0 since stock only changes through movements), date range, Excel. `/inventory/export` → stock with cost and value, or one product's kardex. Cost is never shown to cashiers (inventory/products pages are admin/accountant).
- **Agenda** (`/barbers/agenda`, NOURA Agenda v0.2; "Agenda" sits before "Vender"): day view with a column per professional at the location (time axis, now-line, blocks, appointments), week and month overviews. Rules are pure in `lib/barbers/agenda.ts`: availability = location hours (`barber_location_hours`, default Mon–Sat 9–19 / Sun 10–16; `barber_location_closures` win) ∩ the person's schedule (`barber_schedules`; none = location hours; a temporary range replaces the permanent one) − blocks − appointments. Total time = Σ(duration + prep + finish) from `services`; the whole span must fit. Conflicts block saving; only an admin may book over them, with a reason (stored on the appointment, audited). Services limited by `barber_authorized_services`: **none assigned = can't be booked or billed** (Brayan, Dec 2026; `serviceAuthorizationProblem`, enforced in the agenda and in `prepareActivityBatch`, i.e. Vender; imports are exempt). Assigned by category from what each person records in the closings (barbers BARBERIA, stylists ESTILISMO, nails UÑAS, Genesis Salas ESTETICA + DEPILACION); the settings screen groups services by category with All/None. A new service must be assigned to whoever does it. Blocks (`barber_agenda_blocks`): lunch is admin-only, "other" needs a reason, removal needs a reason and is soft (`deleted_at`) or per day (`skip_dates`). Statuses pending → confirmed → arrived → in progress → finished, cancelled (reason) / no-show; "charged" only through Vender: the panel links to `/barbers?locationId=…&appointment=id`, the ticket carries `appointmentId` and marks it charged in its batch. Times are minutes from midnight in CR time on a business date. Settings at `/barbers/agenda/settings` (hours, closures, schedules, authorized services, service durations). AI/natural-language booking is deferred.
- **Company look** (`/barbers/branding`, Catálogos → Identidad visual, admins via `configure`; NOURA Dec 2026): `tenant_branding` (one row per tenant: display name, logo in Blob, primary/secondary #RRGGBB). `(app)/layout.tsx` sets `--brand` / `--brand-foreground` (black or white by WCAG contrast, `lib/branding.ts`) / `--brand-secondary`, a brand line on top, logo + name in the header; the active Barbers tab underline (`.brand-active`) and printed receipts use it. Simple on purpose: no drafts/versions (the audit keeps old → new), documents re-render with the current look.
- **Help** (`/barbers/help`, "Ayuda" tab, every role): how-to guides in Spanish, one file per guide in `src/lib/barbers/help/articles/` (plain text in a small markdown subset, `lib/barbers/help/markdown.ts`), listed in `lib/barbers/help/index.ts`; each guide has `areas` and only shows to roles that have one. Tests check slugs, sections and that every link points to a real page. When a Barbers screen changes, update its guide.
- **Returns (spec §8.9) are not built**: the pay rule is in the original spec, which isn't in the repo.
- Tests: `npm test` (Vitest).

### Cards module (TwinsCards mobile backend)
- Spec: `docs/specs/cards-module.md`. First module consumed by a **native app**: JSON REST under `/api/cards/v1/*`, not server actions. Tenant = family, Clerk user = collector, `org:admin` = parent.
- Auth: `Authorization: Bearer <Clerk session JWT>`. `/api/cards/(.*)` is public in `proxy.ts`; `requireCardsApiContext` (`src/lib/cards/api-auth.ts`) authenticates and returns JSON 401/403/409. Tool gating uses `getAvailableTools` (route handlers skip layouts). Every handler is wrapped in `withCardsApi` so errors are always JSON.
- Diverges from the blueprint on purpose: zod validation (`src/lib/cards/validation.ts`), composite unique constraints + indexes (the upserts depend on them), money as integer cents (`src/lib/cards/money.ts`), and it writes `audit_logs` (`src/services/audit.ts`).
- `card_catalog` / `card_price_points` are **global** (no tenant_id); `card_collectors` / `collection_items` are tenant data.
- Pure logic lives in `src/lib/cards/*` and is unit-tested with Vitest (`npm test`).
- DB has **no transactions** (neon-http): use `db.batch([...])` when two writes must be atomic.
- Not built yet (milestone B2): `/summary` endpoint, daily TCGCSV price-refresh worker + QStash schedule.

### File Storage
- Vercel Blob, already configured and in use (asset photos/documents, employee documents, payroll uploads).
- Dedup via SHA-256 hash on payroll uploads.

### i18n & Theming
- `next-intl` with EN/ES locales (`src/i18n/request.ts`, `locale-switcher.tsx`); locale set via a server action in `src/app/actions/locale.ts`.
- Dark mode via `next-themes` (`theme-provider.tsx`, `theme-toggle.tsx`).

---

## Database

Schema lives entirely in `src/db/schema.ts` (Drizzle). No separate migrations-as-docs — the file itself is the source of truth. Key table families:

- **Platform**: `tenants`, `tools`, `tenant_tools`
- **Payroll**: `payroll_uploads`, `payroll_batches`, `payroll_emails`
- **Employees**: `departments`, `employees`, `employee_documents`
- **Assets**: `assets`, `asset_photos`, `asset_documents`, `asset_history`
- **Clients**: `clients`, `client_contacts`, `client_documents`, `client_notes`
- **Providers**: `providers`, `provider_contacts`, `provider_documents`, `provider_notes`
- **Quotes**: `quotes`, `quote_line_items`, `quote_activity`
- **Invoices**: `invoices`, `invoice_line_items`, `invoice_activity`
- **Coverage**: `trades`, `coverage_areas` (PostGIS geometry column)
- **Webhooks**: `webhook_endpoints` (one per tenant, HMAC-SHA256 signing secret), `webhook_events` (logged payloads, verified or not)
- **Barbers**: `barbers`, `locations`, `services`, `products`, `payment_methods`, `barber_settings`, `barber_activities`, `barber_vouchers`, `barber_tips`, `product_sales` (to barbers, on credit), `product_customer_sales`, `barber_rate_changes`, `barber_fortnight_closings`, `barber_carry_overs`, `barber_closing_files`, `barber_member_roles`, `barber_receipt_sends`, `barber_staff_deductions_applied`, cash register tables, `barber_bulk_imports`, `product_stock`, `product_stock_movements`, agenda tables (`barber_location_hours`, `barber_location_closures`, `barber_schedules`, `barber_authorized_services`, `barber_agenda_blocks`, `barber_appointments`, `barber_appointment_services`), plus roster/location/rate join tables
- **Cards**: `card_catalog`, `card_price_points` (global), `card_collectors`, `collection_items`
- **Audit**: `audit_logs` — written by Barbers (`barbers.*`, shown in its History) and Cards; the other modules don't write it yet

Run `npm run db:push` (or `db:generate`/`db:migrate`) after schema changes. Seed scripts: `db:seed`, `db:seed-tools`, `db:seed-trades`. PostGIS setup: `npm run db:setup-postgis`.

---

## Current State

### Working end-to-end
- Clerk auth + Clerk Organizations as tenants, admin org routed separately
- Admin dashboard: create tenants, toggle active status, enable/disable tools per tenant, demo data seeding
- Tenant dashboard with tool-gated nav
- Payroll: upload → parse → draft → review → queue → QStash → Resend send, with per-email status tracking
- Employees, Assets, Clients, Providers, Quotes, Invoices — full CRUD + detail pages, documents/notes/activity where applicable
- Coverage: trade-based service area mapping with PostGIS + Google Maps
- Barbers (NOURA): agenda, client/product bulk imports, inventory, front desk, daily-closing import, fortnightly settlements with closing/versions, exports, dated commissions, product closing, roles, audit trail — validated against the accountant's November 2026 slips
- Webhooks: tenant-configured single inbound endpoint (`/api/webhooks/ingest/[endpointId]`), HMAC-SHA256 verified (`X-Signature` header, raw body), logs every delivery (verified or not) for inspection in the portal
- i18n (EN/ES), dark mode

### Known gaps / cleanup needed
- [ ] Payroll dev hardcodes: `DEV_ROW_LIMIT` (20-row cap) and `DEV_EMAIL_OVERRIDE` (all emails go to one address) — need the Excel schema to include a real recipient email column, then remove both
- [ ] Payroll retry/resend/cancel flows for batches — not built yet
- [ ] `audit_logs` is written by Barbers and Cards only; other modules don't record changes yet
- [ ] Subdomain routing — deferred until a domain is purchased; tenant resolution is Clerk-org-based for now

### Deferred
- [ ] Subdomain routing per tenant (`slug.domain.com`)

---

## File Structure (high level)

```
src/
  app/
    (admin)/admin/              # internal-org-only: tenant CRUD, tool toggles
    (app)/                      # tenant product: payroll, assets, employees,
                                 # clients, providers, quotes, invoices, coverage
    api/
      workers/payroll/send-email/route.ts   # QStash worker, signature-verified
      files/route.ts
      email/test/route.ts
    select-org/                 # shown when a user has no resolvable tenant
    sign-in/ sign-up/
  db/
    schema.ts                   # single source of truth for DB schema
    seed.ts / seed-tools.ts / seed-trades.ts
  services/
    tenants.ts                  # tenant resolution (getCurrentTenant/requireTenant)
    admin/                      # admin-only tenant + tool management
    payroll/ employees/ assets/ clients/ providers/ quotes/ invoices/ coverage/
  lib/
    payroll/parser.ts, email-template.ts
    resend.ts, qstash.ts
    constants.ts                # DEV_* hardcodes — see "Known gaps" above
  i18n/                         # next-intl config
  proxy.ts                      # Clerk middleware (renamed from middleware.ts for Next 16)
```

---

## Key Conventions
- Server actions live in `actions.ts` co-located with the route that uses them; DB access goes through `services/<module>/*.ts`, not directly from actions/pages.
- Client components explicitly marked `"use client"`.
- **All tenant-data queries must filter by `tenant_id`** — there's no DB-level enforcement (no RLS), so this is a manual discipline everywhere in `services/*`.
- Never expose data across tenant/org boundaries — double-check this in any new service function. Lookups by id must include `tenantId` in the same WHERE (child rows may rely on a parent already verified).
- `/dev`, `/api/files` and `/api/email/test` are early scaffolding and 404 in production (unscoped blob listing / open email relay). Don't re-enable them there.
- Env vars in `.env.local` (gitignored, never commit). Required: `DATABASE_URL`, Clerk keys, `INTERNAL_ORG_ID`, Resend key, `BLOB_READ_WRITE_TOKEN`, QStash token + signing keys, Google Maps key (coverage).
- Middleware file is `src/proxy.ts`, not `middleware.ts` — renamed for a Next.js 16 compatibility fix. Don't rename it back.
