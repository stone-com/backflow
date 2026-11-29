# Lacey Backflow App: Product and Technical Specification

Version: 1.0 (from plan draft 3.1)
Date: 2026-11-29
Prepared for: Claude (AI coding assistant), on behalf of Stone (builder) and the owner of Lacey Backflow & Irrigation (LBF)

---

## 1. How to use this document

Claude, please:

1. **Read this whole document before you plan anything.** It is the single source of truth for what to build.
2. **Write your own phased execution and build plan.** This document is a product and technical spec. It is not a build plan. Break the work into milestones that follow the phases in section 5 (MVP, Phase 2, Phase 3, Later). Each milestone should end with something the owner can use and test.
3. **Ask before you build anything marked `OPEN`.** `OPEN` means the owner has not decided yet. List those questions at the top of your plan and propose a sensible default for each, but do not lock in a default without confirmation.
4. **Never invent regulatory or technical values marked `UNVERIFIED`.** Pass/fail thresholds, purveyor email addresses, vendor API capabilities and similar items marked `UNVERIFIED` must be stored as **editable configuration data**, seeded only with values the owner confirms. Until then, the app must not auto-decide pass/fail from an unconfirmed threshold. The tester's own pass/fail selection is authoritative.
5. **Honor the future-proofing decisions in section 13.** They are cheap now and costly later.
6. **Scope is backflow testing only.** No irrigation services, no other trades.
7. **Do not build SaaS features now** (sign-up, subscription billing, super-admin). The architecture just needs to allow them later.

Labels used in this document:

| Label | Meaning |
|---|---|
| `OPEN` | Owner has not decided. Ask. |
| `UNVERIFIED` | Researched but not confirmed from an authoritative source or by the owner. Do not hardcode. |
| `MVP`, `P2`, `P3`, `LATER` | Delivery phase (section 5). |

---

## 2. Context

### 2.1 The business

- **Company:** Lacey Backflow & Irrigation ("LBF"), based in Lacey, Washington (Thurston County). The app scope is backflow only.
- **Who runs it:** one owner-operator who is a Washington State Department of Health (DOH) certified Backflow Assembly Tester (BAT). He plans to hire more testers.
- **What he does:** tests backflow prevention assemblies for residential and commercial customers, files the test report with the customer's water purveyor (water utility), and bills the customer.
- **Volume (estimate):** City of Lacey is about 40% of his tests, about 1,100 a year. That puts the total near **2,750 tests a year**. This is an estimate from the owner's rough numbers. Testing is roughly annual per assembly, so the same customers come back every year.
- **Connectivity:** he has cell service about 98% of the time in the field.

### 2.2 What it replaces

The app replaces a patchwork of tools:

| Today | Pain |
|---|---|
| **"Old Job Tracker"**, a Windows desktop app holding jobs and customers | Desktop only, dated, no mobile |
| A **separate test-results window/app** where readings are entered | Double entry |
| **QuickBooks Online**: re-typing invoices; customers pay through QuickBooks payment links | Re-entry; he likes the payment links because they update his books |
| A **printed spreadsheet customer list** with status flags (C, X, a month, Auto) | Paper tracking |
| **Road Warrior**, a route-planning app | A separate app; he wants its features built in |

The exact name and export ability of the Old Job Tracker are `OPEN`. Fields known from its screens are listed in section 7.

### 2.3 Goals

1. One app for customer records, scheduling, routing, field testing, reports, purveyor submission, invoicing and tracking.
2. Every assembly keeps its full history across years of tests, repairs and replacements.
3. A test entered on a phone becomes a correct, signed report for the right purveyor, sent the way that purveyor wants it.
4. The owner stays in control as testers join: nothing goes to a purveyor or customer until he approves it.
5. Getting paid stays as easy as today: QuickBooks payment links and checks, with QuickBooks always up to date.
6. Works well on a phone in the field and on a desktop in the office (responsive React PWA).
7. Built for LBF now, structured so other testing companies could use it later.

### 2.4 Out of scope (now)

- Irrigation services (start-ups, winterization, blowouts) or any non-backflow work.
- SaaS: self sign-up, subscription billing, multi-company admin (see section 13).
- Direct API submission to purveyor portals (no tester-side API is known; see section 9).
- Turn-by-turn navigation inside the app (hand off to Google or Apple Maps instead).

---

## 3. Users and roles

### 3.1 Roles

| Capability | Owner | Tester |
|---|---|---|
| See customers, sites, assemblies | All | Jobs assigned to them (owner can widen per tester) |
| Create and edit customers, sites, assemblies | Yes | Add or correct assemblies on assigned jobs (changes logged) |
| Schedule and route | All testers | Own day (view, reorder own stops) |
| Enter and sign tests | Yes | Yes, with their own BAT cert # and their own test kit |
| Approve tests (approval queue) | Yes | No |
| Send reports to purveyors and customers | Yes, on approval | No (`OPEN`: optional per-tester auto-approve later) |
| Invoices | Create, send, edit | No (`OPEN`: whether testers may ever send invoices) |
| Record payments | Yes | Record a check collected on site; owner confirms |
| Settings, price list, purveyors, QuickBooks connection | Yes | No |
| Reports and dashboards | All | Own work |

Roles are enforced on the server (Supabase row-level security), not just hidden in the UI.

### 3.2 Per-tester credentials

Every user who tests has:

- Name, phone, email.
- **DOH BAT certification number**, expiry date (Washington certificates are valid through December 31 each year) and an uploaded copy of the certification card.
- One or more **test kits (gauges)**, each with make, model, serial number, **last lab accuracy verification/calibration date** and the uploaded lab document.

The report always shows the **testing tester's** name, cert # and test kit. Owner approval does **not** replace the tester's signature. Washington requires the signature of the BAT who did the test (WAC 246-292-036(13)).

### 3.3 Approval queue

1. The tester completes and signs a test.
2. The test enters **Awaiting review**.
3. The owner opens it, sees all data and a PDF preview, then either:
   - **Approves.** The report is sent (section 6.3), the invoice is created or queued (section 6.4) and the next due date is set.
   - **Edits with a note.** The edit is audit-logged. If readings or pass/fail change, the test goes back to the tester to re-sign.
   - **Returns to tester** with a comment.
4. Signed and approved tests are read-only. Corrections create an **amended report** that links to the original.

---

## 4. Glossary

| Term | Meaning |
|---|---|
| **Backflow** | Unwanted reverse flow of water (or other substances) from a customer's plumbing into the public water supply. Caused by **backsiphonage** (negative supply pressure) or **backpressure** (downstream pressure higher than supply). |
| **Cross-connection** | Any actual or potential connection between the drinking-water system and a source of contamination. |
| **Backflow prevention assembly** | A testable device (with shutoff valves and test cocks) that prevents backflow. The unit the app tracks. |
| **DCVA** | Double Check Valve Assembly. Two independent check valves. For low-hazard connections. Readings: check valve 1 and check valve 2 (held at X psid, or leaked). |
| **RPBA** (also RP, RPZ) | Reduced Pressure Backflow Assembly. Two check valves with a relief valve between them. For high-hazard connections. Readings: relief valve opened at X psid (or did not open), check valve 2 closed tight or leaked (backpressure test), check valve 1 held at X psid. |
| **PVBA** (PVB) | Pressure Vacuum Breaker Assembly. Spring-loaded check plus air inlet valve. Backsiphonage only. Readings: air inlet opened at X psid (or did not open), opened fully yes/no, check valve held at X psid (or leaked). |
| **SVBA** (SVB) | Spill-resistant Vacuum Breaker Assembly. Like a PVBA, designed not to spill. Same reading structure as PVBA. |
| **DCDA** | Double Check Detector Assembly. A DCVA on the main line plus a bypass with a smaller assembly and a detector meter. Used on fire lines. Tested as main plus bypass; the detector meter reading is recorded. City of Olympia files the main and bypass as **one report** (secondary source, `UNVERIFIED`). |
| **RPDA** | Reduced Pressure Detector Assembly. RPBA version of a DCDA. |
| **AVB** | Atmospheric Vacuum Breaker. A non-testable device, often on residential irrigation. Inspected, not field-tested. |
| **Air gap (AG)** | A physical vertical separation between the water outlet and the flood rim of a receiving vessel. Inspected: supply pipe diameter, separation distance, approved yes/no. |
| **psid** | Pounds per square inch differential. The pressure difference measured across a valve by the differential test kit. |
| **psi** | Pounds per square inch. Line pressure. |
| **Test kit / gauge** | Differential pressure gauge used to field-test assemblies. Must be lab-verified for accuracy within 12 months before each test (WAC 246-292-034(6)). |
| **BAT** | Backflow Assembly Tester, certified by Washington DOH. |
| **CCS** | Cross-Connection Control Specialist. The purveyor's staff person who runs its program. |
| **Purveyor** | The water utility (city, PUD, water company) that serves the property and receives test reports. |
| **PWS ID** | Public Water System identification number of the purveyor. |
| **Hazard / degree of hazard** | What the assembly protects against (e.g. irrigation, boiler, fire system, medical). High-health hazards need an AG, RPBA or RPDA; low hazards may use a DCVA or DCDA (WAC 246-290-490 Table 8 and related). |
| **Premises isolation** | An assembly at the service connection that isolates the whole property from the public system. Contrast with **in-premises** (fixture) protection inside the building. |
| **Service connection / meter** | Where the customer's plumbing connects to the purveyor's system. The meter number is often on reports. |
| **USC Manual** | The Manual of Cross-Connection Control (University of Southern California Foundation for Cross-Connection Control and Hydraulic Research), 10th edition. Field test procedures and test-kit criteria referenced by Washington rules. |
| **Test tag** | Tag attached to the assembly showing test date and passing status (required by City of Lacey). |
| **Initial test / final test** | Initial test before any repair. Final test after repair. Both sets of readings go on the report. |
| **Service month** | The month an assembly is normally tested each year (the owner's "Feb" etc. flags). |

---

## 5. Features by phase

Every feature has user stories ("As a ... I want ... so that ...") and acceptance criteria (AC). Claude may split or merge features into its own milestones, but must keep the phase boundaries unless the owner agrees otherwise.

### 5.1 MVP

**MVP goal:** the owner and one tester can run a full week of tests in the app. That covers records, field test entry, approval, correct purveyor reports and submission, and tracking due dates. Scheduling, routing and invoicing can still happen the old way during MVP, but **MVP and Phase 2 should ship close together** so he isn't running two systems for long.

#### M1. Customers, sites, assemblies with history
- As the owner, I want every customer, site and assembly in one place, with every past test, so I can answer any question about a property quickly.
- AC:
  - A customer has many sites; a site has many assemblies; an assembly has many tests (section 7).
  - The assembly page shows a timeline of all tests, repairs, reports, submissions, invoices and payments, newest first.
  - Search by customer name, address, serial number, meter number, purveyor account #, phone or email returns results in under 1 second for about 5,000 assemblies.
  - Each site is flagged **Commercial** or **Residential**.
  - A billing contact can differ from the site contact (HOAs, property managers).
  - Replacing an assembly keeps the old record (status `replaced`), links it to the new one and makes the old serial available for the report's "Old S/N" field.

#### M2. Data import
- As the owner, I want to import my existing customers, sites, assemblies and history so I don't retype anything.
- AC:
  - CSV/Excel import wizard: upload, map columns to fields, preview, validate (show row-level errors), commit.
  - Supports the Old Job Tracker export format once known (`OPEN`: what it can export) and a generic template.
  - Imports the owner's status flags (C, X, month names, Auto) and maps them per section 6.5.
  - Duplicate detection on address and serial, with merge or skip.
  - Imports are reversible (an import batch can be rolled back).

#### M3. Users, roles, credentials
- As the owner, I want testers to have their own logins, cert numbers and test kits so each report is correct and I control what goes out.
- AC: Owner and Tester roles per section 3; per-tester cert # and expiry; test kits with calibration date and documents; enforced by row-level security.

#### M4. Jobs and status pipeline
- As the owner, I want each visit tracked as a job with a clear status, replacing my paper C/X/month flags.
- AC:
  - A job belongs to a site and lists the assemblies to test.
  - Job type: `backflow_test`, `repair` or `retest`. The type list is stored as data so more could be added later; only these three are seeded.
  - Statuses: `due`, `contacted`, `scheduled`, `confirmed`, `completed`, `needs_retest`, `cancelled`.
  - Report status and payment status are tracked separately and shown alongside.
  - Mapping of legacy flags per section 6.5.

#### M5. Auto-renew annual service
- As the owner, I want customers marked Auto to be scheduled and billed each year without asking them.
- AC:
  - Customer setting `auto_renew_annual_service` (boolean).
  - For Auto customers, a job is auto-created with status `confirmed` in each assembly's service month (configurable lead time, default 30 days ahead, `OPEN`).
  - On approval of the test, the invoice is created and sent automatically (still after owner approval).
  - `OPEN`: whether Auto customers get a heads-up notice before the visit, and whether billing happens on completion or on a set date.

#### M6. Field test entry (phone)
- As a tester, I want a fast form matched to the assembly type so I can enter readings at the assembly and get a correct report.
- AC:
  - Form adapts to assembly type (DCVA, RPBA, PVBA, SVBA, DCDA, RPDA, AVB inspection, air gap inspection). Field sets per section 7.2 ("Readings by assembly type").
  - Initial test, then optional repair section (parts cleaned/replaced checklist plus notes), then final test.
  - Pass/fail per test. **Auto pass/fail suggestion only if a rule set with owner-confirmed thresholds exists** (section 8.3). Otherwise the tester chooses pass or fail explicitly.
  - Line pressure, detector meter reading (gallons or cubic feet), and other fields per section 7.
  - Required-field validation driven by the rule set and the purveyor's template.
  - On-screen signature by the testing BAT.
  - Usable one-handed on a phone: large tap targets, numeric keypad for psid, works in bright sunlight (high contrast).

#### M7. Compliance checks
- As the owner, I want the app to stop a tester from signing when their kit or cert is out of date, so no invalid report goes out.
- AC:
  - Signing is blocked if the selected test kit's last lab verification is more than 12 months before the test date (WAC 246-292-034(6)), or the tester's BAT cert has expired.
  - These rules come from the rule set (section 8), not hardcoded.
  - Alerts to the owner and tester at 60 and 30 days before expiry (configurable).

#### M8. Report generation
- As the owner, I want reports to look exactly like each purveyor's form when required, or a clean generic WA report otherwise.
- AC:
  - Report templates stored as data, mapping fields to layout (section 7.5).
  - MVP templates: **City of Lacey form**, **Washington Water form**, **Generic WAC 246-292-036 report** (used for Thurston PUD, Tumwater and as the source for portal entry).
  - The PDF includes company branding from settings (logo, name, address, phone, license #).
  - The PDF includes everything required by WAC 246-292-036 (section 8.1).

#### M9. Per-purveyor submission
- As the owner, I want each approved report sent the way its purveyor requires, and to know which reports are still unsent.
- AC:
  - Each purveyor has a submission method: `email` or `portal_assist` (section 9).
  - `email`: on approval, the PDF is emailed to the purveyor address, with the tester's cert card and kit verification attached if the purveyor requires it. A customer copy is optional per purveyor or customer. Delivery is logged.
  - `portal_assist`: on approval, the test goes into that portal's queue. A copy-ready view lists fields in the portal's order with copy buttons, plus the PDF to upload, a link to the portal and a **Mark submitted** button with an optional confirmation #.
  - The submission queue is grouped by purveyor and shows queued / sent / marked submitted / rejected.

#### M10. Due-date engine and tracking
- As the owner, I want to see what's due, overdue, unsubmitted and unpaid at a glance.
- AC:
  - Each assembly has a service month and a next due date (default: one year after the last passing annual test, in the service month). Purveyor due rules are stored as data (e.g. Lacey: annual reports due within the due month; new or repair reports within 30 days).
  - Dashboard lists: due this month, overdue, awaiting review, reports not submitted (by purveyor), needs retest, cert/kit expiring.

#### M11. Today's jobs and navigation handoff
- As a tester, I want today's jobs in order with one tap to navigate, so I can start leaving Road Warrior for simple days.
- AC: list of today's assigned jobs in the planned order, with access notes. One tap opens Google Maps or Apple Maps directions to the site (URL handoff).

#### M12. Photos
- As a tester, I want to attach photos of the assembly location, nameplate and repairs.
- AC: multiple photos per assembly and per test, taken from the camera or library, compressed before upload, shown on the timeline. Including photos in reports is optional per template.

#### M13. Audit log and export
- As the owner, I want to know who changed, approved or sent what, and to be able to export all my data.
- AC: an append-only audit log of creates, updates, deletes (soft), approvals, sends and payment records, with user, time and before/after values. CSV export of every main entity.

### 5.2 Phase 2: office tools (retire the Old Job Tracker, Road Warrior and manual invoicing)

#### P2-1. Calendar and scheduling
- As the owner, I want a day/week calendar per tester so I can book jobs from the due list.
- AC: drag jobs from the due list onto a day and tester; time windows; status updates (scheduled to confirmed); Auto customers placed in their service month.

#### P2-2. Dispatch board
- As the owner, when I have more than one tester, I want to assign jobs to testers and days visually.
- AC: board with testers as columns and days as rows (or similar); drag and drop; shows each tester's load and drive time.

#### P2-3. Route planning (replaces Road Warrior)
- As a tester, I want my day's stops in the best order with ETAs, so I drive less.
- AC:
  - Build the day from that tester's scheduled and confirmed jobs; one tap optimizes the order from a start point (home or shop, configurable) and optional end point.
  - Drag to reorder; pin a stop to a position or time (e.g. "first thing"); ETAs recalculate.
  - Arrival notes per stop from the site record (gate code, assembly location, call ahead).
  - One-tap handoff to Google Maps or Apple Maps for each leg.
  - The route draws on the map, and the calendar shows the same order; a change in one updates the other.
  - Uses the route optimization provider via a server-side function (section 10.3).

#### P2-4. Map
- As the owner, I want a map of all customer sites with icons for commercial vs residential, so I can see my territory and plan.
- AC: every geocoded site shown; distinct icons for commercial and residential; color by job status or due status; filters (purveyor, status, due month, customer type); marker clustering; today's route overlay; click a marker to open the site.

#### P2-5. Invoicing
- As the owner, I want invoices created from approved tests using my price list.
- AC: price list per assembly type and size, plus extra line items (repair parts, labor, trip fee). `OPEN`: his pricing model. Invoices are created on approval (or queued). Property-manager customers can be billed per site or on one consolidated invoice (see P2-11).

#### P2-6. QuickBooks Online sync
- As the owner, I want invoices to go out from QuickBooks with the payment link like today, and payments to update automatically.
- AC: per section 10.1, covering OAuth connection, customer and item sync, invoice push, QuickBooks emails the invoice with its payment link, payment webhooks mark jobs paid, and sync errors appear in a visible queue with retry.

#### P2-7. Check payments
- As the owner, I want to record checks (often several at once) and have QuickBooks updated.
- AC: record check #, amount, date and invoice(s), with bulk entry; creates a QuickBooks Payment linked to the invoice(s); partial payments supported. A tester can record a check collected on site, held as pending until the owner confirms.

#### P2-8. Due-reminder campaigns with self-scheduling link
- As the owner, I want customers reminded automatically when their test is coming due, with a link to pick a time, so they rebook with me.
- AC: email reminders at configurable offsets (e.g. 45, 14, 0 days); optional SMS once registered (section 10.5); a link to a simple booking page showing available slots; booking creates or updates the job as `scheduled`. Auto customers are excluded (they are already confirmed). Opt-out handled.

#### P2-9. "On my way" text with ETA
- AC: one tap sends the customer an SMS or email with the ETA from the route. Requires SMS registration for texts.

#### P2-10. Repair quotes with customer approval
- As the owner, I want a failed test to turn into a repair quote the customer can approve, so repairs don't need a phone chase.
- AC: create a quote from a failed test (parts plus labor); send by email with an approve/decline link; approval creates a `repair` job; quote converts to invoice. Parts must be original-manufacturer (WAC 246-292-034(8)), so show a reminder on the parts list.

#### P2-11. Property-manager billing
- AC: a customer can be set to consolidated billing; one invoice or monthly statement covers many sites, with a line per site/assembly.

#### P2-12. Dashboards
- AC: revenue by month; tests due by month (next 12 months); pass/fail rate (overall, by assembly type, by make/model); AR aging (current, 30, 60, 90+); tests per tester.

#### P2-13. Late-payment reminders
- AC: scheduled reminders for unpaid invoices at configurable offsets, sent from the app or by triggering QuickBooks reminders (`UNVERIFIED`: whether the QBO API can trigger its reminders; decide during build).

#### P2-14. Purveyor due-list import
- AC: import a CSV (or type in from a purveyor notice) of assemblies due, with serial, size, type, address and due date; match to existing assemblies (serial plus address); create `due` jobs; unmatched rows go to a review list. `OPEN`: whether any purveyor gives him spreadsheets.

#### P2-15. Simple time tracking
- AC: clock in/out per tester per day; arrive/leave per job (auto-suggested from job status changes); exportable for payroll.

#### P2-16. Light offline fallback
- AC: today's jobs and their sites/assemblies are cached on the device; a test can be filled in and signed with no signal and is queued; it syncs automatically when the connection returns; the user sees a clear "not yet synced" indicator; there is no data loss if the app is closed.

### 5.3 Phase 3: growth

| ID | Feature | Acceptance criteria (summary) |
|---|---|---|
| P3-1 | Customer portal | Customer logs in by magic link; sees sites, assemblies and past report PDFs; pays open invoices; updates contact info; books a time. |
| P3-2 | Card on file and autopay for Auto customers | Payment processor stores the card; charged after approval; payment written to QuickBooks. Provider (QuickBooks Payments vs Stripe) is `OPEN`. |
| P3-3 | Pay in app | Customer pays inside the app or portal; payment recorded in QuickBooks. |
| P3-4 | Google review request | After an invoice is paid, optionally send a review link. `OPEN`: Google Business profile. |
| P3-5 | QR code on test tag | Printable tag/label with QR; scanning opens the assembly record (logged-in users) or a public "last test" summary (`OPEN`). |
| P3-6 | Nameplate photo reading | Read make/model/serial from a nameplate photo and prefill fields; the tester confirms. Accuracy `UNVERIFIED`; prototype first. |
| P3-7 | Voice entry of readings | Speak "check one held at two point four" and the field fills. Experimental. |
| P3-8 | Parts inventory | Per-truck stock; repairs deduct parts; restock list. |
| P3-9 | Deeper portal help | If Syncta, HydroSoft or SwiftComply offer a tester import or API (`UNVERIFIED`), add import files or autofill. |
| P3-10 | Analytics | Renewal rate, failure rates by make/model, revenue per tester, purveyor mix. |

### 5.4 Later (only if the app is sold to other companies)

See section 13.2. Not to be built now.

---

## 6. Key workflows

### 6.1 Field test on the phone

1. **Today screen:** tester sees their jobs in route order, with ETA, access notes and a navigate button.
2. **Arrive at site:** job auto-marks "arrived" (optional) and the site screen lists assemblies due, last result and photos.
3. **Pick assembly** (or add a new or replacement one: new assembly record, mark the old one `replaced`, carry the old serial).
4. **Confirm assembly details:** make, model, serial, size, location, WA approved (yes/no), installation existing/new/replacement, proper installation (yes/no), orientation OK.
5. **Enter initial test readings** in the form for that type (section 7.2, "Readings by assembly type").
6. **Pass/fail:** the tester selects; the app suggests only if confirmed thresholds exist.
7. **If failed:** repair section (parts checklist plus notes), then **final test** readings and pass/fail. If it can't be repaired now, the job becomes `needs_retest` and a repair quote can be started (P2-10). Note: Washington Water asks testers to notify the utility if a failed assembly can't be repaired within 3 days. Store that as a purveyor rule and show a reminder.
8. **Other fields:** line pressure, meter reading, shutoff valve checks, comments, photos.
9. **Select test kit** (defaults to the tester's primary kit) and run compliance checks (section 8.2).
10. **Sign** on screen. Status becomes `awaiting_review`.
11. **Optional:** record a check collected on site (pending owner confirmation).
12. Move to the next stop.

### 6.2 Owner approval

1. Owner opens the approval queue (badge count on dashboard).
2. Each item shows the test data, warnings (missing optional fields, unusual readings) and the PDF preview using the purveyor's template.
3. Approve, edit (audit-logged; readings or pass/fail changes return it for re-signing), or return with a comment.
4. On approval: generate the final PDF, then submission (6.3), invoice (6.4), next due date, and the job moves to `completed`.
5. Bulk approve: select many clean tests and approve together.

### 6.3 Report submission per purveyor

1. The approved test's site → purveyor → submission method.
2. **Email purveyors** (Lacey, Thurston PUD, Tumwater, Washington Water): send immediately (or batch daily, configurable) to the purveyor address with the PDF. Attach the tester's cert card and kit verification if the purveyor setting says so. CC the customer if set. Log the message id; show sent status.
3. **Portal purveyors** (Olympia: Syncta; Yelm: HydroSoft; DuPont: SwiftComply): add to that portal's queue. The owner or tester opens the copy-ready view, enters it in the portal, uploads the PDF if the portal accepts it, then clicks **Mark submitted** (optional confirmation #). Each portal requires each tester to have their own account; store which testers have accounts (not passwords).
4. Failed tests: some purveyors want failed tests filed right away (Olympia). Store this per purveyor and flag failed tests at the top of the queue.
5. Rejections: the owner can mark a submission `rejected` with a reason, which reopens the test for correction and resubmission (amended report).

### 6.4 Invoicing and payments

1. On approval, an invoice is created from the price list (Auto customers: created and sent automatically; others: created as draft or sent automatically, per setting `OPEN`).
2. The invoice is pushed to QuickBooks Online as an Invoice linked to the QBO Customer.
3. QuickBooks emails the invoice with its online **payment link** (as today). This requires QuickBooks Payments to be enabled (`UNVERIFIED`/`OPEN`: confirm in his account).
4. Customer pays via the link. QuickBooks records the payment, and a webhook tells the app, which marks the invoice and job paid.
5. **Checks:** the owner records check #, amount, date and invoice(s), and the app creates a QBO Payment linked to those invoice(s). Bulk entry for a stack of checks. A tester-recorded check stays pending until the owner confirms.
6. Unpaid invoices age on the AR dashboard, with late reminders (P2-13).
7. Later: pay in app or autopay (P3), always written to QuickBooks.

### 6.5 Annual due cycle and legacy flags

Cycle: **Due → (Contacted) → Scheduled → Confirmed → Tested → Approved → Submitted and invoiced → Paid.** Auto customers go straight from Due to Confirmed.

Mapping of the owner's printed-list flags:

| Flag | Meaning (owner's words) | In the app |
|---|---|---|
| `C` | Completed | Job status `completed` (report and payment status tracked separately) |
| `X` | Confirmed, just not tested yet | Job status `confirmed` |
| A month (e.g. `Feb`) | Tested last year in that month; now scheduled for it | Assembly `service_month` = that month; job status `scheduled` in that month |
| `Auto` | Come out each year and send a bill without asking | Customer `auto_renew_annual_service = true`; job auto-created as `confirmed` in the service month; invoice auto-sent after approval |

Next due date: after a passing annual test, next due = same service month next year. New installs, repairs and relocations are tested immediately (WAC 246-290-490(7)). Purveyor-specific due rules are stored as data. Some purveyors may require more frequent testing for high-hazard premises.

### 6.6 Route planning (Phase 2)

1. The owner (or tester) opens a tester's day; the list holds that tester's scheduled and confirmed jobs for the date.
2. **Optimize:** the server calls the route optimization provider with the start point, stops (site lat/lng), optional end point, pinned stops and time windows (if supported, `UNVERIFIED`) and estimated time on site (default per assembly count, configurable).
3. The result is an ordered stop list with ETAs and total drive time, saved as the Route.
4. The user can drag to reorder or pin stops; ETAs recalculate (Routes API).
5. The tester's Today screen shows the route; each stop has **Navigate** (Google/Apple Maps URL) and **On my way** (P2-9).
6. Map and calendar reflect the same order.

---

## 7. Data model

Conventions:
- Postgres (Supabase). UUID primary keys. `created_at`, `updated_at`, `created_by`, `updated_by` on every table.
- **`organization_id` on every business table**, enforced by row-level security (LBF is organization #1).
- Soft delete (`deleted_at`) for business records; the audit log records every change.
- Enumerations that might vary (assembly types, job types, statuses, hazard types) are stored as **lookup tables/data** where practical, seeded with the values below.
- Money in integer cents. Times in UTC; display in America/Los_Angeles.

### 7.1 Entity overview

```
Organization
 ├── User (role: owner | tester) ── TestKit (many per tester)
 ├── Purveyor  ── PurveyorSettings (org-specific) ── ReportTemplate
 ├── RuleSet (jurisdiction rules: WA first)
 ├── Customer ── Site ── Assembly ── Test ── Report ── Submission
 │                 │         └─ (replaced_by → Assembly)
 │                 └── Job (visit) ── Test (one per assembly tested)
 ├── Route ── RouteStop → Job
 ├── PriceListItem
 ├── Invoice ── InvoiceLine ── Payment (via PaymentApplication)
 ├── Quote (P2) ── QuoteLine
 ├── Photo (attached to Site, Assembly, or Test)
 ├── ReminderCampaign / MessageLog (P2)
 ├── TimeEntry (P2)
 ├── ImportBatch
 └── AuditLog
```

### 7.2 Entities and key fields

**Organization**
- name, legal_name, logo (file), address, phone, email, website, contractor/business license #, city business license numbers (per city, optional), default invoice terms, report footer text, timezone, default start location (for routing), settings (JSON for feature flags).

**User**
- organization_id, auth user id, name, email, phone, role (`owner` | `tester`), active.
- bat_cert_number, bat_cert_expiry, bat_cert_card_file.
- permissions overrides (e.g. can_view_all_customers, can_record_payments).
- portal_accounts: list of purveyors where this tester has a portal account (no passwords stored).

**TestKit (gauge)**
- organization_id, user_id (assigned tester), make, model, serial_number, last_lab_verification_date, lab_document_file, active, notes.

**Purveyor** (public facts; could be shared across organizations later)
- name, pws_id, type (city / PUD / water company / district), address, phone, website, cross-connection contact name and email.
- default_submission_method (`email` | `portal_assist`), submission_email, portal_name, portal_url.
- report_template_id (default), requires_cert_and_kit_docs (bool), failed_test_rule (e.g. "file immediately"), due_rule (text plus structured fields), notes, verification status (`verified` / `UNVERIFIED`).

**PurveyorSettings** (organization-specific)
- organization_id, purveyor_id, override submission email/method, cc_customer_default, batch_sending (immediate/daily), tester-account notes, active.

**ReportTemplate**
- name, purveyor_id (nullable for generic), version, layout type (`pdf_overlay` on a purveyor PDF, or `rendered`), field mappings (JSON: app field → position/label), required fields list, includes_photos (bool), active.

**RuleSet** (rules as data; WA first)
- jurisdiction (`WA`), name, version, effective_date.
- assembly_types enabled (DCVA, RPBA, PVBA, SVBA, DCDA, RPDA, AVB, AG).
- required_report_fields (list, from WAC 246-292-036).
- calibration_max_age_days (365, from WAC 246-292-034(6)).
- cert_validity rule (expires Dec 31 annually).
- pass_fail_thresholds per assembly type and reading: **`UNVERIFIED`, empty until the owner confirms** (section 8.3).
- certification_statement text (from WAC 246-292-036(12)).
- record_retention_years (at least 5).

**Customer**
- organization_id, name, type (`residential_owner` | `business` | `hoa` | `property_manager` | `other`), primary contact name, phone(s), email(s), billing address, mailing address.
- auto_renew_annual_service (bool), consolidated_billing (bool), preferred contact method, reminder opt-out flags (email/SMS).
- qbo_customer_id, qbo_sync_status.
- legacy_job_number / legacy ids (from Old Job Tracker), notes.

**Site (service location / property)**
- organization_id, customer_id, facility_name, service address (street, city, state, zip), lat, lng, geocode status.
- **site_class: `commercial` | `residential`** (drives map icon and the Lacey form's Residential/Non-Residential box).
- purveyor_id, purveyor account/file #, PWS ID override, meter number(s).
- site contact (name, phone, email) if different from the customer.
- access notes, gate code, dog/hazard warnings, confined space (bool), preferred time window.
- photos.

**Assembly**
- organization_id, site_id.
- assembly_type (DCVA, RPBA, PVBA, SVBA, DCDA, RPDA, AVB, AG).
- manufacturer (make), model, serial_number, size (inches).
- **field/physical location** (e.g. "front yard by meter", "mechanical room").
- hazard type / what it protects (e.g. irrigation, boiler, fire sprinkler); degree of hazard (`high` | `low` | unknown); premises isolation vs in-premises.
- **WA approved assembly** (bool, as of last inspection), USC-approved (bool), proper installation (bool), proper orientation (bool).
- installation status (`existing` | `new` | `replacement`), install_date.
- **old serial number** (for replacements) and `replaced_by_assembly_id` / `replaces_assembly_id`.
- meter number (if assembly-specific), purveyor assembly ID (e.g. DuPont "Assembly ID", Washington Water "Hazard ID"/SPID).
- detector meter (for DCDA/RPDA): bypass assembly make/model/serial/size.
- status (`active` | `replaced` | `removed`), service_month (1-12), next_due_date, test_frequency_months (default 12).
- photos, notes.

**Job (visit / appointment)**
- organization_id, site_id, job_number (human-readable; preserve legacy Old Job Tracker job #), job_type (`backflow_test` | `repair` | `retest`).
- status (`due` | `contacted` | `scheduled` | `confirmed` | `completed` | `needs_retest` | `cancelled`).
- assigned_tester_id, scheduled_date, time window start/end, confirmed_by/confirmed_at, source (`manual` | `auto_renew` | `reminder_booking` | `purveyor_due_list` | `import`).
- assemblies to test (join table), arrival note, estimated minutes on site, actual arrive/leave times.
- invoice_id (when invoiced), notes.

**Test** (one per assembly per visit; the field set comes from the Old Job Tracker test-results window plus the state and purveyor forms)
- organization_id, job_id, assembly_id, tester_id, test_kit_id.
- reason (`annual` | `new_install` | `repair` | `relocation` | `retest`), test_date, test_time.
- snapshot of assembly details at test time (type, make, model, serial, size, location, installation status, old SN, WA approved, proper installation, orientation, hazard).
- **initial test readings** (structure per type, below) and initial result (`pass` | `fail`).
- **repairs**: per component (CV1, CV2, relief valve, air inlet, PVB check, shutoff valves) cleaned / replaced, parts checklist (disc, spring, guide, seat, O-rings, module, rubber kit, diaphragm, float, air inlet disc/spring, check disc/spring), parts list with quantities, repair description, repaired_by (user or name), repair date/time.
- **final test readings** and final result (if repaired).
- overall result (`pass` | `fail`).
- line_pressure_psi.
- **held backpressure** (RPBA check valve 2 backpressure test: closed tight yes/no). Legacy field label; exact meaning to confirm (`OPEN`).
- **#2 shutoff valve** tight / leaking (and #1 if recorded).
- **relief valve exercised** before test (yes/no) (Washington Water form: "RV exercised before test").
- shutoff valve closed on arrival (yes/no) (Washington Water form), service restored (yes/no).
- **buffer**: legacy Old Job Tracker field, meaning to confirm with the owner (`OPEN`); store as an optional field.
- detector meter reading and unit (gallons / cubic feet), meter read.
- air gap: supply pipe diameter (in), air gap separation (in), approved (yes/no).
- **comments/remarks** (unapproved assembly, missing/defective parts, conditions affecting performance).
- confined space (yes/no).
- tester signature (image plus timestamp), signer name, cert # snapshot, test kit snapshot (make, model, serial, **calibration date**).
- second signature after repair if a different BAT did the repair/final test.
- review_status (`draft` | `awaiting_review` | `returned` | `approved`), reviewed_by, reviewed_at, review_notes.
- amended_from_test_id, locked (bool).

**Readings by assembly type** (initial and final each):

| Type | Fields |
|---|---|
| DCVA | cv1_held_psid (number) or cv1_leaked (bool); cv1_closed_tight (bool); cv2_held_psid or cv2_leaked; cv2_closed_tight |
| RPBA | relief_valve_opened_at_psid or relief_valve_did_not_open (bool); cv2_closed_tight / cv2_leaked (backpressure); cv1_held_psid (and cv1_closed_tight/leaked) |
| PVBA / SVBA | air_inlet_opened_at_psid or air_inlet_did_not_open; air_inlet_opened_fully (bool); check_held_psid or check_leaked |
| DCDA / RPDA | main assembly readings (as DCVA or RPBA) plus bypass assembly readings (same structure) plus detector meter reading |
| AVB | inspection: properly installed (bool), operating properly (bool), notes |
| Air gap | supply_pipe_diameter_in, separation_in, approved (bool) |

**Report**
- organization_id, test_id, template_id, version, pdf_file, generated_at, amended_from_report_id.

**Submission**
- organization_id, report_id, purveyor_id, method (`email` | `portal_assist`), status (`queued` | `sent` | `marked_submitted` | `rejected`), sent_at, sent_by, email message id / recipients, portal confirmation #, rejection reason.

**PriceListItem** (P2)
- name, assembly_type (nullable), size range (nullable), site_class (nullable), unit price, qbo_item_id, active.

**Invoice** (P2)
- organization_id, customer_id, job_id(s), number, date, due date, lines, subtotal, tax, total, status (`draft` | `sent` | `partially_paid` | `paid` | `void`), qbo_invoice_id, payment_link (if available), sync status.

**Payment** (P2)
- organization_id, customer_id, method (`qbo_online` | `check` | `card_in_app` | `cash` | `other`), amount, date, check_number, reference, recorded_by, status (`pending_confirmation` | `confirmed`), qbo_payment_id, sync status.
- **PaymentApplication**: payment_id, invoice_id, amount (supports one check paying several invoices).

**Quote** (P2), **Route / RouteStop** (P2: tester, date, start/end points, order, ETA, pinned, drive minutes), **Photo** (owner entity, file, caption, taken_at, lat/lng), **ReminderCampaign / MessageLog** (P2), **TimeEntry** (P2), **ImportBatch** (file, mapping, row results, rollback), **AuditLog** (actor, action, entity, entity id, before, after, timestamp, IP/device).

### 7.3 Fields from the Old Job Tracker and test-results window (must be preserved)

Every field the owner uses today must have a home:

| Legacy field | App field |
|---|---|
| Job # | Job.job_number (also keep legacy id) |
| Customer name and address | Customer.name, billing/mailing address |
| Service address | Site.service address |
| Field location | Assembly.location |
| Hazard type | Assembly.hazard type |
| Installation: existing / new | Assembly.installation_status (snapshotted on Test) |
| Proper installation | Assembly.proper_installation (snapshotted on Test) |
| WA approved assembly | Assembly.wa_approved (snapshotted on Test) |
| Serial | Assembly.serial_number |
| Meter | Site.meter / Assembly.meter |
| Old SN | Assembly.old_serial_number (replacements) |
| Check valve 1 held at PSID / leaked / closed tight | Test readings cv1_* |
| Check valve 2 held at PSID / leaked / closed tight | Test readings cv2_* |
| Relief valve opened at | Test readings relief_valve_* |
| Air inlet | Test readings air_inlet_* |
| Buffer | Test.buffer (`OPEN`: meaning) |
| Repairs | Test repairs section |
| Final test | Test final readings |
| Comments | Test.comments |
| Line pressure | Test.line_pressure_psi |
| Held backpressure | Test.held_backpressure (`OPEN`: confirm meaning) |
| #2 shutoff | Test.shutoff_2_status |
| Relief valve exercised | Test.relief_valve_exercised |
| Tester cert | User.bat_cert_number (snapshotted on Test) |
| Test kit / gauge | TestKit (snapshotted on Test) |
| Calibration date | TestKit.last_lab_verification_date (snapshotted on Test) |
| Pass / fail | Test.initial_result / final_result / overall_result |

If the Old Job Tracker export reveals more fields, add them rather than dropping data.

### 7.4 Relationships and rules
- Customer 1─N Site; Site 1─N Assembly; Site N─1 Purveyor.
- Site 1─N Job; Job N─N Assembly (assemblies to test); Job 1─N Test; Assembly 1─N Test.
- Test 1─N Report (versions/amendments); Report 1─N Submission.
- Job/Test → Invoice (N─1); Invoice N─N Payment via PaymentApplication.
- User 1─N TestKit; Test N─1 User (tester) and N─1 TestKit.
- Assembly self-link for replacement (replaces/replaced_by).
- A signed/approved Test is immutable; changes create an amendment.
- Records kept at least 5 years (purveyors must keep assembly records 5 years or the life of the assembly, WAC 246-290-490(8)). Default: keep forever, export available.

### 7.5 Report templates
- **Lacey:** the City of Lacey "Backflow Prevention Assembly Test Report" PDF. Fill as an overlay or render a faithful copy (`OPEN`: whether the PDF has fillable fields; inspect it). Extra fields beyond the state minimum: PWS ID, water system name, file #, Residential/Non-Residential, hazard type, confined space, USC-approved, proper install, proper orientation, line pressure, detector meter (gal/cu ft), service restored, repaired by, BAT signature for the initial test and again after repair, BAT company name/address.
- **Washington Water:** "Backflow Prevention Assembly Test Report" (Rev. 11/26). Extra fields: service address, location, mailing address/phone, hazard ID, meter no., protection, SPID, test due date, existing/new/removed/replaced, commercial/industrial/residential/construction, domestic/irrigation/fire, line pressure, meter read, RV exercised before test, S.O.V. closed on arrival, service restored, initial and final tester blocks (name, kit serial, cert #, calibration date, date, time, phone, signature).
- **Generic WA report:** all WAC 246-292-036 content (section 8.1) in a clean layout. Used for Thurston PUD, Tumwater, and as the source for portal entry.
- **DuPont paper form (reference only):** DuPont now requires SwiftComply; its paper form shows the field order the portal likely uses (Assembly ID, account #, meter #, schedule code, location ID, protection type, freeze protection, hazard type/level, etc.). Use it to order the portal-assist view.

---

## 8. Washington report requirements and rules

### 8.1 Required report content (WAC 246-292-036)

Every report must contain:

1. **Facility and hazard:** facility name; service address; name and contact info of the owner or owner's representative; description of downstream hazards or premises, if known.
2. **Assembly/AVB information:** physical location; assembly type; manufacturer; model; serial number (if applicable); size; whether it met WA approval requirements at the time of inspection; whether the installation is new, existing or a replacement; for a replacement, the serial number of the previous assembly, if known.
3. **Installation:** whether properly installed in an approved orientation; according to industry standards; and, for an RPBA, whether the air gap under the relief valve meets approved air-gap requirements.
4. **Test results:** accurate field test kit readings for the initial test; readings for the test after maintenance or repair, if applicable; pass or fail for each test.
5. **Maintenance and repair** (if applicable): description of maintenance, repairs made, materials/parts used.
6. **Test kit** for each test: manufacturer, model, serial number, date of most recent lab accuracy verification or calibration.
7. **Air gap inspections:** supply pipe diameter, air gap separation, whether it is an approved air gap.
8. **Remarks:** statement if the assembly/AVB doesn't meet approval requirements; list of missing or defective components (including shutoff valves and test cocks); conditions that could affect performance.
9. **BAT information:** printed name, company name, phone number, DOH BAT certification number.
10. **Dates** of each inspection, test, maintenance or repair.
11. **Certification statement:** the BAT personally inspected and field tested the assembly (or personally inspected the air gap/AVB), used field test procedures meeting WAC 246-290-490(7)(d), and provided true, complete and accurate information.
12. **Signature** of the BAT (original, copy, fax or electronic).

### 8.2 Rules to enforce (store in RuleSet)

| Rule | Source | App behavior |
|---|---|---|
| Assemblies tested at installation, after repair or relocation, and at least annually | WAC 246-290-490(7) | Due-date engine; new/repair tests flagged |
| Test kit lab-verified for accuracy within the 12 months before the test date, by an independent lab meeting USC Manual criteria | WAC 246-292-034(6) | Block signing if older than 365 days (configurable) |
| BAT must report results to the assembly owner **and** the purveyor | WAC 246-292-034(4) | Customer copy plus purveyor submission |
| BAT gives the purveyor lab documentation of kit accuracy and a copy of the BAT validation card | WAC 246-292-034(7) | Attach on email submissions where required; store docs per tester/kit |
| Only original-manufacturer replacement parts | WAC 246-292-034(8) | Reminder on parts/repairs |
| BAT certificates valid through Dec 31 each year; renewal requires professional growth (hands-on practical each 3-year cycle) | DOH OpCert annual report | Block signing after expiry; alerts |
| Test procedures acceptable to DOH, e.g. USC Manual | WAC 246-290-490(7)(d) | Certification statement on report |
| Records retention: purveyor keeps inventory 5 years or life of assembly | WAC 246-290-490(8) | Keep at least 5 years |
| City of Lacey: tag on assembly with test date and passing status; annual reports due within the due month; new/repair within 30 days; own form allowed if it has all required info | Lacey Appendix P 8.2 | Purveyor due rule; tag reminder |

### 8.3 Pass/fail thresholds: `UNVERIFIED` / `OPEN`

Typical USC 10th-edition criteria (for example, check valves holding at least 1.0 psid, and an RPBA relief valve opening at 2.0 psid or more with check valve 1 at least a set amount above it) are **`UNVERIFIED`** and must **not** be hardcoded.

- Build a thresholds table in the RuleSet (per assembly type and per reading, with comparison operator and value).
- Seed it **empty**. The owner provides values (`OPEN`).
- Until values exist, show readings without auto pass/fail; the tester's selection is final.
- When values exist, show a suggestion and warn if the tester's choice disagrees (don't block).

---

## 9. Purveyors and submission

| Purveyor | Method | What's known | Status |
|---|---|---|---|
| **City of Lacey** (about 40% of tests) | Email | Backflow@cityoflacey.org (or mail: City of Lacey Water Resources, Attn: Cross Connection Specialist, 420 College St SE, Lacey, WA 98503). Annual reports due within the month due; new/repair within 30 days. Own form allowed if complete; city form available. Testers on the city list submit cert card, calibration and Lacey business license. Tag required on the assembly. | Verified from city site |
| **Thurston PUD** | Email | backflow@thurstonpud.org (preferred) or mail 1230 Ruddell Road, Lacey, WA 98503. Keeps a pre-verified tester list. | Verified from PUD document |
| **City of Tumwater** | Email | Owner confirms direct email. The city lists tumwaterbackflow@ci.tumwater.wa.us and 360-754-4150; exact submission address `UNVERIFIED`/`OPEN`. Tester list requires a Tumwater business license. | Address to confirm |
| **Washington Water** (Washington Water Service) | Email | customerservice@wawater.com (also fax 253-857-4001 or mail, Gig Harbor). Include BAT certification and gauge accuracy verification. Own form allowed if it has all required info; the company has its own form. Notify the utility if a failed assembly can't be repaired within 3 days. | Verified from company site |
| **City of Olympia** | Portal-assist: **Syncta** | Since March 1, 2026, reports only through the city's Syncta tester portal (no fee). Certs and gauge info must be current in Syncta; digital signature required; failed tests filed right after the test. New or not-found assemblies are emailed using the city form (secondary source). Account setup: pwwaterbackflow@ci.olympia.wa.us, 360-753-8161. No public Syncta API found (`UNVERIFIED`). | Verified from city site |
| **City of Yelm** | Portal-assist: **HydroSoft** | HydroCorp's utility software; testers register at portal.hydrosoft.io. No tester import/API found (`UNVERIFIED`). Fees `OPEN`. Yelm CCS: 360-458-8406. | Owner confirmed portal |
| **City of DuPont** | Portal-assist: **SwiftComply** | City requires electronic submission through SwiftComply, free to testers. Each tester needs their own account (certification docs required; test kit info). Admin users can enter tests for their testers. Testers can export past reports to CSV/PDF. SwiftComply offers a REST API and CSV import **to utilities**; tester-side import `UNVERIFIED`. Questions: Backflow@dupontwa.gov. | Verified from city and vendor sites |

Other water systems (e.g. Thurston County utilities, private or HOA systems) may come up (`OPEN`). The purveyor list must be editable by the owner.

**Submission method setting (per purveyor):**
- `email`: to address(es), CC customer (default), attach tester cert card and kit verification (bool), template, batching (immediate/daily).
- `portal_assist`: portal name and URL, template for the copy-ready view (field order), which testers have accounts, "file failed tests immediately" flag.

---

## 10. Integrations

### 10.1 QuickBooks Online (Phase 2)
- **Auth:** OAuth 2.0 authorization-code flow, scope `com.intuit.quickbooks.accounting`. Store `realmId`, access token and refresh token **server-side only**, encrypted. Access tokens last 1 hour; refresh tokens are rolling 100 days with a 5-year hard limit. Always store the newest refresh token returned.
- **Entities:** Customer, Item, Invoice, Payment (Payment applies to invoices via linked transactions).
- **Flows:**
  - Customer sync: app → QBO (create/update), keep `qbo_customer_id`. Match existing QBO customers on first connect (review screen; don't create duplicates).
  - Items: map price list items to QBO Items.
  - Invoice: app → QBO on approval. Then have QBO email the invoice with its online payment link (`UNVERIFIED`: confirm the API send endpoint and that the payment link requires QuickBooks Payments enabled).
  - Payments: QBO webhooks (Invoice/Payment events; verify the HMAC signature, respond quickly, then fetch the entity by id) → mark paid in the app.
  - Checks: app → QBO Payment (with check # as the reference, linked to invoice(s)).
- **Cost:** the Intuit App Partner Program Builder tier is free; "Core" write calls are uncapped; "CorePlus" read calls are metered (500,000/month on Builder).
- **Errors:** sync queue with status, error message and retry; never silently drop.
- **Adapter:** wrap all accounting calls behind an `AccountingProvider` interface (QBO first; Xero possible later).

### 10.2 Maps and geocoding (Phase 2; geocode on save from MVP)
- Geocode each site address once on save; store lat/lng; allow manual pin adjustment.
- Map: MapLibre GL or Leaflet with marker clustering; custom icons for commercial vs residential; status colors.
- Geocoding provider: choose during build (Google, Mapbox or similar). Cost not researched (`OPEN`). Keep it behind an adapter.

### 10.3 Route optimization (Phase 2)
- **Recommended:** Google Route Optimization API (single-vehicle per tester-day) for ordering, plus Google Routes API (Compute Routes) for ETAs after manual reordering. Call from a server function (API key never on the client).
- **Rough cost (Google global price list, Nov 2026):** Route Optimization single-vehicle: 5,000 shipments/month free, then $10 per 1,000. Fleet (2+ vehicles in one request): 1,000 free, then $30 per 1,000. Compute Routes Essentials: 10,000/month free, then $5 per 1,000. At about 2,750 tests a year (estimate), usage should stay in the free tiers.
- **Alternatives:** Mapbox Optimization API v1 (max 12 coordinates per request; 100,000 requests/month free, then $2 per 1,000); OpenRouteService (VROOM; up to 50 locations and 3 vehicles per request; free plan 2,500 optimizations/day; commercial terms `UNVERIFIED`); self-hosted OSRM/VROOM (not worth it at this size).
- `UNVERIFIED`: time-window support details and Google's terms on displaying results on non-Google maps. Check before choosing the map library.
- Keep behind a `RoutingProvider` adapter.
- **Navigation handoff (MVP):** Google Maps URLs (`https://www.google.com/maps/dir/?api=1&destination=lat,lng`) and Apple Maps URLs (`https://maps.apple.com/?daddr=lat,lng`).

### 10.4 Email
- Transactional email provider (e.g. Postmark, Resend or SendGrid; choose during build) from a server function.
- Use a verified sending domain (SPF/DKIM/DMARC) on LBF's domain (`OPEN`: domain).
- Log every message (recipient, template, status, provider id). Handle bounces.

### 10.5 SMS (Phase 2, optional)
- Provider such as Twilio. US business texting from a 10-digit number requires **A2P 10DLC registration** (Brand plus Campaign). Twilio charges a $15 campaign vetting fee, and vetting can take up to about 5 business days. Opt-in, opt-out (STOP) and help handling are required. Plan registration before Phase 2 SMS features.
- `OPEN`: whether the owner wants SMS at all to start.

### 10.6 PDF generation
- Purveyor forms: `pdf-lib` to fill or overlay the purveyor's own PDF layout.
- Generic report and invoices (if rendered by the app): `@react-pdf/renderer` or a server-side HTML-to-PDF renderer.
- Generate the final approved PDF on the server and store it; also allow on-device preview.

### 10.7 Payments (Phase 3)
- Default: QuickBooks payment links (Phase 2). Later in-app payments via QuickBooks Payments or Stripe (`OPEN`), always recording the payment in QuickBooks. Wrap behind a `PaymentProvider` adapter.

---

## 11. Recommended technical stack

| Layer | Choice | Why |
|---|---|---|
| Frontend | React + Vite + TypeScript, installable PWA (`vite-plugin-pwa`) | One codebase for phone and desktop; installable on the home screen |
| UI | Tailwind CSS + shadcn/ui (Radix) components; React Router; TanStack Query; react-hook-form + zod; dnd-kit for drag-and-drop | Fast responsive UI, accessible components, typed forms and validation |
| Backend | Supabase: Postgres, Auth, Storage, Edge Functions, Realtime (optional) | Relational data fits the domain; SQL for due lists and reports; built-in auth and storage |
| Security model | Postgres row-level security keyed on `organization_id` plus role | Enforces Owner vs Tester and future multi-company separation at the database |
| Geo | PostGIS (optional) for map queries | Distance and area filters |
| Server logic | Supabase Edge Functions (or a small Node service) for QuickBooks OAuth/sync, webhooks, email, routing calls, PDF finalization, scheduled jobs (reminders, Auto job creation) | Keeps secrets server-side |
| Scheduled jobs | Supabase cron (pg_cron) or a scheduler calling Edge Functions | Reminders, Auto-renew job creation, expiry alerts, sync retries |
| Offline (Phase 2) | IndexedDB (Dexie) cache of today's jobs plus an outbox queue for tests and photos | Light fallback; about 98% coverage |
| Maps | MapLibre GL or Leaflet + clustering | Custom icons; route overlay |
| PDF | pdf-lib (purveyor forms), @react-pdf/renderer or server HTML-to-PDF (generic) | Pixel-matched forms |
| Hosting | Vercel, Netlify or Cloudflare Pages for the PWA; Supabase hosted | Low cost, simple deploys |
| Testing | Vitest + React Testing Library; Playwright end-to-end for key workflows; database tests for RLS policies | Confidence in approvals, roles and reports |

Design principles:
- **Mobile-first for field screens** (Today, Site, Test entry, Sign). **Desktop-first for office screens** (Dashboard, Calendar, Dispatch, Map, Approval queue, Invoices). All screens must work at both sizes.
- **Rules as data, templates as data, adapters for integrations** (section 13).
- Claude may propose alternatives with reasons, but should keep Postgres + RLS + organization_id.

---

## 12. Non-functional requirements

**Security and privacy**
- Supabase Auth (email + password or magic link; MFA for the owner recommended).
- RLS on every table; role checks server-side; least privilege.
- Secrets (QuickBooks tokens, API keys) only server-side, encrypted at rest.
- HTTPS everywhere; signed URLs for files (reports, photos, cert cards).
- No card data stored by the app (payment providers handle it).
- Session timeout on shared desktops (configurable).

**Data protection**
- Automated daily database backups plus point-in-time recovery if the Supabase plan allows (`UNVERIFIED`: plan features). Periodic tested restore.
- Storage bucket backups or replication for PDFs and photos.
- Soft deletes; audit log is append-only.
- Full CSV export of all entities on demand.

**Audit log**
- Every create/update/delete, approval, return, submission, invoice push and payment record: who, when, what (before/after), from which device.

**Data import**
- Import wizard (MVP) for the Old Job Tracker export and generic CSV/Excel (customers, sites, assemblies, past tests, legacy flags, job numbers). Validation report, dry run, rollback.

**Performance**
- Common screens load in under 2 seconds on 4G; search under 1 second for about 5,000 assemblies, 3,000 customers and 30,000 historical tests.
- Test entry must never lose data: autosave drafts locally every few seconds.

**Reliability**
- Background jobs (email, QBO sync, reminders) are retried with backoff; failures show in an admin queue.

**Accessibility and usability**
- WCAG 2.1 AA target: labels, contrast, keyboard navigation on desktop, large touch targets (44 px+) on mobile.
- High-contrast mode for outdoor use.
- Numeric keypads for numbers; minimal typing in the field.

**Time and locale**
- Store UTC; display America/Los_Angeles; US date formats; USD.

**Observability**
- Error tracking (e.g. Sentry) and basic usage logs.

---

## 13. Future-proofing

### 13.1 Decisions to honor now (cheap now, costly later)

1. **`organization_id` on every business record**, enforced by row-level security. LBF is organization #1. No global singletons for company data.
2. **Report rules as data:** assembly types, required fields, pass/fail thresholds, cert and calibration rules live in a RuleSet table keyed by jurisdiction (Washington first). No WA-specific logic scattered through code.
3. **Report layouts as templates** mapped to fields. A new purveyor form is a template, not new code.
4. **Branding and company details as settings:** logo, name, license #, contact info, invoice terms and report footer come from Organization settings.
5. **Adapters** for accounting (QuickBooks first), payments, routing, geocoding, email and SMS.
6. **Purveyor public facts separate from organization-specific purveyor settings.** Facts could be shared later; accounts and preferences stay private.
7. **Audit log, soft deletes, CSV export, server-side secrets, automatic backups** from day one.

### 13.2 Later, only if the app is sold (do not build now)
- Self sign-up, onboarding wizard and CSV import for new companies.
- Subscription billing (Stripe Billing supports per-seat pricing); Stripe Connect only if the app processes customer payments on behalf of other companies.
- Super-admin/support console.
- Shared purveyor and jurisdiction library; rule sets for other states.
- Xero and other accounting integrations (Xero's API covers contacts, invoices and payments).
- SOC 2-style security program (access reviews, written policies).
- Positioning and pricing research. For reference only: Syncta lists $99 per tester per month or $549 per month unlimited (billed annually) for testing companies.

---

## 14. Open questions (ask the owner)

**Data and migration**
1. What is the Old Job Tracker's actual name, and can it export customers, sites, assemblies and test history (CSV/Excel/database file)? How many years of history should come over?
2. Meaning of the legacy fields **"Buffer"** and **"Held backpressure"** in the test-results window.
3. Rough counts: customers, sites, assemblies.

**Purveyors and reports**
4. Test counts per purveyor beyond Lacey.
5. Exact Tumwater submission email address.
6. Does Washington Water require its own form, or is the generic report acceptable?
7. Any other water systems he tests for (Thurston County utilities, private/HOA systems)?
8. Does HydroSoft (Yelm) charge testers a filing fee?
9. Do any purveyors send him due lists as spreadsheets, or only letters to customers?
10. Is the City of Lacey PDF form fillable, and does Lacey prefer its form over a generic one?
11. Pass/fail thresholds he uses per assembly type and reading (to seed the rule set).

**Users**
12. When will testers start, and how many? Will they need their own Syncta, HydroSoft and SwiftComply accounts (portals require individual accounts)?
13. Will testers ever send invoices themselves, or always the owner after approval? Optional per-tester auto-approve?

**Billing and payments**
14. Pricing model: per assembly, by type/size, trip fee, commercial vs residential, repair parts and labor.
15. QuickBooks: Online plan; is QuickBooks Payments enabled; which items, classes and tax settings are used?
16. Should non-Auto invoices be sent automatically on approval or held as drafts?
17. For Auto customers: any notice before the visit? Bill on completion or on a set date?

**Customer communication**
18. Texts to customers (reminders, on my way), or email only to start?
19. Google Business profile for review requests?
20. Company email domain for sending reports and reminders.

**Routing and scheduling**
21. Typical stops per day; start and end point (home or shop); any customers with fixed time windows?
22. Average time on site per assembly (for route ETAs).

**Devices**
23. Phone model(s); phone or tablet in the field?

---

## 15. Sources

Regulations and state
- WAC 246-290-490 Cross-connection control: https://app.leg.wa.gov/wac/default.aspx?cite=246-290-490
- WAC 246-292-036 Backflow preventer inspection and field test report content: https://app.leg.wa.gov/wac/default.aspx?cite=246-292-036
- WAC 246-292-034 Duties of a BAT: https://www.law.cornell.edu/regulations/washington/WAC-246-292-034
- WA DOH Cross-Connection Control and Backflow Prevention: https://doh.wa.gov/community-and-environment/drinking-water/water-system-design-and-planning/cross-connection-control-backflow-prevention
- WA DOH Operator Certification annual report (BAT renewal): https://doh.wa.gov/sites/default/files/2025-09/2025OpCertAnnualReportToEPA.pdf
- WCS BAT certification exam: https://wcs.greenriver.edu/bat/cert-program/about_exam.shtm

Purveyors
- City of Lacey Backflow Prevention Program: https://cityoflacey.org/backflow-prevention-program/
- City of Lacey blank test report form: https://cityoflacey.org/wp-content/uploads/sites/3/2025/04/Backflow-Prevention-Assembly-Test-Report-Blank-1.pdf
- City of Lacey Cross-Connection Control Program (Appendix P): https://cityoflacey.org/wp-content/uploads/sites/3/2022/04/APPENDIX-P.pdf
- City of Olympia Backflow Prevention (Syncta): https://www.olympiawa.gov/services/water_utilities/drinking_water/backflow_prevention.php
- Olympia rules summary (secondary): https://backflowrules.com/wa/olympia/
- City of Tumwater Cross-connections: https://www.ci.tumwater.wa.us/departments/water-resources-sustainability-department/utility-operations/cross-connections
- Thurston PUD tester list (submission instructions): http://www.thurstonpud.org/docs/Forms/Pre-Approved%20Backflow%20Assembly%20Tester%20List.pdf
- Washington Water test guidelines: https://www.wawater.com/guidelines/
- Washington Water test report form: https://www.wawater.com/docs/ccc/Backflow_prevention_assembly_test_report_WA_2026.pdf
- City of DuPont Cross Connections: https://www.dupontwa.gov/249/Cross-Connections
- City of DuPont irrigation/backflow packet (paper form fields): https://www.dupontwa.gov/DocumentCenter/View/2432/Irrigation-Backflow-Packet
- City of Yelm Water: https://www.ci.yelm.wa.us/departments/public_services/water.php
- HydroSoft tester registration: https://portal.hydrosoft.io/auth/registertest
- HydroSoft (HydroCorp) software: https://hydrocorpinc.com/public-water-systems/backflow-prevention-software/
- SwiftComply for testers: https://www.swiftcomply.com/backflow-testers/
- SwiftComply integrations: https://www.swiftcomply.com/

Software and industry
- Syncta for testers: https://www.syncta.com/backflow-testers
- Syncta plans: https://help.syncta.com/en/articles/2842141-syncta-s-plans
- Backflow testing software market (Backflow Base): https://backflowbase.com/blog/backflow-testing-software-market
- Backflow testing software compared (Clevra): https://clevra.ai/blog/backflow-testing-software-alternatives
- Road Warrior spreadsheet upload: https://support.roadwarrior.app/adding-stops/spreadsheet

Integrations
- Intuit App Partner Program: https://blogs.intuit.com/2025/05/15/introducing-the-intuit-app-partner-program
- Intuit OAuth token management: https://blogs.intuit.com/2024/06/03/oauth-token-management-done-the-right-way/
- Google Maps Platform pricing: https://developers.google.com/maps/billing-and-pricing/pricing
- Google Route Optimization billing: https://developers.google.com/maps/documentation/route-optimization/usage-and-billing
- Google Routes API billing: https://developers.google.com/maps/documentation/routes/usage-and-billing
- Mapbox Optimization API v1: https://docs.mapbox.com/api/navigation/optimization-v1/
- Mapbox pricing: https://www.mapbox.com/pricing
- OpenRouteService restrictions: https://openrouteservice.org/restrictions/
- Twilio A2P 10DLC: https://www.twilio.com/docs/messaging/compliance/a2p-10dlc
- Twilio campaign vetting FAQ: https://help.twilio.com/articles/11587910480155-A2P-10DLC-Campaign-Vetting-FAQ
- Stripe per-seat pricing: https://docs.stripe.com/subscriptions/pricing-models/per-seat-pricing
- Stripe SaaS platforms (Connect): https://docs.stripe.com/connect/saas
- Xero OpenAPI: https://github.com/XeroAPI/Xero-OpenAPI/

---
End of specification.
