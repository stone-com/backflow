# Progress

Update this file at the end of every work session. Newest entries at the top of the log.

## Status by release

| Release | Status | Branch / PR |
| --- | --- | --- |
| M-A Foundation | Done, merged | PR #1 |
| M-B Records + import | Done, merged | PR #2 |
| M-C Field test | Done, merged | PR #3 |
| M-D Approval + reports | Done, in review | branch `m-d-approval-reports` |
| M-E Submission + due dates | Done, in review | branch `m-e-submission-due-dates` (stacked on M-D) |
| Phase 2a Office | Not started | |
| Phase 2b Money | Not started | |
| Phase 2c Customers + field | Not started | |
| Phase 3 | Not started | |

## Next up

- Review and merge the M-D pull request, then the M-E one (M-E is built on top of M-D).
- **Go-live setup** (see SETUP.md "Email"): create a Resend account, verify the sending domain, set the `RESEND_API_KEY` and
  `EMAIL_FROM` secrets, deploy `send-submission`, enable pg_cron for the daily Auto jobs. Then switch purveyors live one at a time.
- MVP goal: run a full week of real tests end to end, collect the owner's feedback.
- Get the blank **City of Lacey** and **Washington Water** test report PDFs from the owner, so the reports can match them field for field.
- Confirm with the owner: route-sheet codes (d, dd, l, o, t, p, ww), flags (sold, sent, HH, NH), row colors, "Buffer" and "Held backpressure".
- Then Phase 2a (calendar, dispatch, route planning).

## M-E Submission + due dates checklist

- [x] Migration `20261130000300_submissions_and_due_dates.sql`: `submissions` table (queued / sent / marked_submitted / rejected / cancelled),
  queued automatically when an approved test gets its first report; amendments replace a still-queued original
- [x] Next due date on approval of a passing test: end of the service month one cycle later; assemblies with a service month
  but no due date (imports) get the next end of their service month
- [x] `create_due_jobs` (owner, with preview) and a daily pg_cron job for Auto customers (confirmed jobs, 30 days ahead)
- [x] Edge Function `send-submission` + email adapter (`supabase/functions/_shared/email.ts`): Resend, or log-only without a key.
  Test mode sends to the owner until a purveyor is switched live; cert card and kit document attached when the purveyor wants them
- [x] Approval sends email submissions right away (unless the purveyor is set to daily batching)
- [x] Submissions page: grouped by water system, failed tests first, send / send all, portal copy view with copy buttons and
  Mark submitted (confirmation #), rejected and "don't send"
- [x] Due dates page (overdue, this month, next 60 days) and Home tiles: reports to send, due this month, overdue
- [x] CSV export of every main table (Settings > Export)
- [x] Import of the owner's route sheets: one-cell addresses split, Comment -> assembly location, water-system letter codes
- [x] Tests: `supabase/tests/60_submissions_due.sql`, `email.test.ts`, `csv.test.ts`, importer route-sheet tests; click-through

### Known gaps / notes (M-E)

- The `send-submission` Edge Function could not be run in the build sandbox (it can't download its npm imports there).
  Its email logic is unit tested and the click-through used a stand-in; try one test-mode send after deploying.
- Daily batching (`batch_sending = 'daily'`) only holds emails back; they are sent with "Send all" on the Submissions page.
- Rejections are recorded; the correction is an amendment from the test page.
- Invoices on approval (Auto customers) wait for Phase 2b.

## M-D Approval + reports checklist

- [x] Migration `20261130000200_approval_and_reports.sql`: `reports` table (versions, one current per test), `reports` storage bucket,
  `tests.amended_by_test_id`; owner-only RPCs `approve_test`, `regenerate_report`, `return_test`, `owner_edit_test`, `amend_test`
- [x] Approving sets the job to completed when every assembly on it has an approved passing test, or needs retest if one failed
- [x] Owner edit with a required note. Readings, results, test date or kit changes send the test back to the tester to re-sign;
  other fields (comments, line pressure, reason...) are kept. Every change is in the audit log.
- [x] Return to tester with a note; the tester sees it on Home ("Tests returned to you"), the Review page and the test form, fixes it and signs again
- [x] Amendment of an approved test: a linked copy goes back to the tester; when approved, its report replaces the original's. The original stays on record.
- [x] PDF reports drawn with pdf-lib in the owner's browser (`src/lib/report/`): generic WA, City of Lacey, Washington Water layouts.
  The purveyor's form is picked by default (Settings > Purveyors); a template's `field_mappings` can override the layout.
- [x] Review queue (`/review`): bulk approve tests with no warnings; others open for a closer look with a PDF preview
- [x] Approved test: report versions with download, "Make a new PDF" (new version), "Correct this test" (amendment)
- [x] Tests: `supabase/tests/50_approval_reports.sql`, `src/lib/report/render.test.ts`; click-through of approve, return, re-sign, bulk approve, regenerate, amend

### Known gaps / notes (M-D)

- The Lacey and Washington Water reports are our own layouts with the fields those forms ask for, not overlays on the official PDFs
  (we don't have the blank forms yet). With the blank PDFs we can switch either to an overlay.
- Next due date is not changed on approval yet; that is M-E.
- The PDF preview uses the browser's PDF viewer. On an iPhone it may only show the first page; "Open the preview in a new tab" shows all of it.
- Bulk approve skips tests with warnings and amendments: those need to be opened.

## M-C Field test checklist

- [x] Tables: jobs, job_assemblies, tests, test_signatures, photos (`supabase/migrations/20261130000100_jobs_and_tests.sql`)
- [x] Tester access widened: testers see the customers, sites, assemblies, history and photos on jobs assigned to them
      (cancelled jobs don't count), or everything with the "can see all customers" permission. Testers can reorder their stops
      and record arrival, but can't create jobs or change status/dates (trigger)
- [x] Job numbers from a sequence (old Job Tracker # kept when given); statuses due → contacted → scheduled → confirmed →
      completed / needs retest / cancelled; exact date or just a target month
- [x] Legacy flags → jobs: `jobs_from_legacy_flags()` with preview. C = completed, X and Auto = confirmed, a month = scheduled for
      the next such month; assemblies at one address share a job; safe to run again
- [x] Screens: Jobs (filters, flags tool), Job (plan the visit, assemblies on the job; field panel with access notes, navigate,
      arrived/leaving, add an assembly found on site or a replacement), Today (stops in order, Google/Apple Maps, reorder),
      jobs on the Site page, home tiles (my stops, awaiting review, needs retest, unassigned)
- [x] Phone test form, 5 steps: confirm assembly → initial test (form per type for all 8 types, detector main + bypass) →
      repair (per-component cleaned/replaced + parts) and test after repair, or "can't repair now" → other fields (line pressure,
      shutoffs, meter reading, service restored, comments, photos) → kit + sign
- [x] Pass/fail: tester chooses; a suggestion appears only when the owner has entered thresholds, and a disagreement is saved
      as a warning for the reviewer (never blocks)
- [x] Signing (`sign_test()`, server side): blocked by an expired BAT cert, a kit verified more than the rule set's
      `calibration_max_age_days` before the test date, missing result, or a repair with no description/parts. Only the tester who
      did the test can sign. Snapshots cert #, kit and assembly details; locks the test; failed → job `needs_retest`
- [x] Signed tests are read-only (RLS + trigger); review fields can only change through functions
- [x] Draft autosave on the phone (localStorage) plus save to the server on every step; restored after a reload
- [x] Photos: camera or library, compressed to 1600 px JPEG before upload, private `photos` bucket, shown on the test and assembly
- [x] Assembly timeline shows app tests; test detail page
- [x] Tests: 38 unit tests, SQL tests `40_jobs_tests.sql`, headless-browser run as tester on an iPhone 13 (two full tests incl. a
      repair, reload restore, kit blocking) and owner on desktop, no console errors

### Known gaps / notes (M-C)
- A different BAT doing the final test after a repair: columns exist (`final_tester_id`, `final_test_kit_id`), no screen yet.
- Owner edits of a signed test, returning it, and approval are M-D. Until then a signed test can't be changed by anyone.
- "Buffer" and "Held backpressure" are stored with their old labels and kept off reports until their meaning is known.
- Photos can't be deleted from the screen yet (soft delete is allowed by the database).
- Running the SQL tests on a seeded local Supabase: `10_foundation_rls.sql` counts all purveyors as superuser and fails because
  of the dev seed. The tests are meant for the empty database `npm run db:test` creates.

## M-B Records + import checklist

- [x] Tables: customers, sites, assemblies, legacy_test_records, import_batches (`supabase/migrations/20261129000600_records.sql`)
- [x] RLS: owner full access; testers only with the `can_view_all_customers` permission (until M-C adds job assignment); testers can add/correct assemblies but not delete them or edit customers/sites; cross-organization links blocked by trigger
- [x] Replacement: `replace_assembly()` keeps the old record (status `replaced`), links both ways, carries the old serial
- [x] Search: `search_records()` over name, contact, phone (digits), email, address, facility, meter #, account #, serial (current/old), purveyor assembly ID. ~0.2 s at 5,200 assemblies / 3,000 customers / 31,000 history rows (plain Postgres, this machine)
- [x] Import: `import_records()` with dry run, duplicate detection (customer name, normalized address + ZIP, serial per site), skip or fill-blanks, per-row errors and warnings, original row kept as JSON, `rollback_import()` undo
- [x] Import wizard UI: .xlsx/.csv upload, sheet + heading row, auto column matching, preview, import, past imports with Undo. Template at `public/import-template.csv`
- [x] Legacy flags: month → service month, Auto → customer auto-renew, C/X kept on the assembly as `legacy_status_flag` (turned into job statuses in M-C)
- [x] Screens: Customers (list + search), Customer, Site (with purveyor, access notes, manual map pin), Assembly (all spec fields, detector bypass, history timeline, replacement, mark removed)
- [x] Geocoding: `geocode-sites` Edge Function + adapter (`supabase/functions/_shared/geocode.ts`): US Census (free, default) or Google (`GEOCODER=google`, `GOOGLE_MAPS_API_KEY`). Address changes re-queue geocoding (trigger). Runs after each site save and after an import
- [x] Demo data in `supabase/seed.sql` (10 assemblies, loaded through the import function)
- [x] Tests: 22 unit tests, SQL tests `30_records_import.sql`, headless-browser run of every M-B screen (desktop + phone)

### Known gaps / notes (M-B)
- Geocoding was unit-tested with sample responses only. The build environment could not reach the Census or Google APIs, so the first real call happens on your machine or hosted project.
- Old `.xls` files are not read; save as `.xlsx` or `.csv` first.
- The `next_due_date` column exists but is filled by the due-date engine in M-E.
- Timeline shows imported tests, replacements and record changes; app tests, reports, submissions, invoices and payments join it in later releases.

## M-A Foundation checklist

- [x] Vite + React + TypeScript scaffold, Tailwind v4, PWA manifest
- [x] Repo docs: CLAUDE.md, PLAN, PROGRESS, DECISIONS, SPEC, SETUP
- [x] Database: organizations, profiles, test kits, purveyors, purveyor settings, tester portal accounts, report templates, rule sets, pass/fail thresholds, assembly types, job types, audit log (`supabase/migrations/2026112900*`)
- [x] Conventions: organization_id + RLS everywhere, row meta trigger, append-only audit trigger, soft delete, no hard deletes for app users
- [x] Row-level security + SQL tests (`supabase/tests/`), passing on plain Postgres and on local Supabase
- [x] Seed: WA rule set (thresholds empty), assembly types, built-in report templates, starter purveyor list (test mode, unverified flags)
- [x] `app.bootstrap_organization()` for first-time setup of a hosted project
- [x] Login (password or email link), app shell (sidebar on desktop, top menu on phone)
- [x] Settings: Company (branding, logo, licenses, test-mode email), Team (invite, role, active, permissions, portal accounts, credentials), Purveyors (method, test/live switch, rules, details), Rules (calibration days, alerts, certification statement, thresholds), Audit log
- [x] My credentials: BAT cert #, expiry, card upload; test kits with verification date, document, primary
- [x] Compliance helpers (`src/lib/compliance.ts`) with unit tests; home screen shows expiring/expired certs and kits
- [x] `invite-user` Edge Function. Permission checks verified; the email step was not tested (no mail server in the build environment)

### Known gaps / notes
- The invite email itself has only been tested up to the Supabase call. Test it locally with Mailpit or after setting up SMTP.
- `src/lib/types.ts` is hand-written; switch to `npx supabase gen types typescript --local` when convenient.
- The certification statement wording was drafted from WAC 246-292-036(12). The owner should confirm it (Settings > Rules).

## Log

### 2026-11-30 (M-E)
- M-E Submission + due dates built on branch `m-e-submission-due-dates`. Stone: keep going on the MVP with the guessed
  route-sheet codes; the owner can't be asked right now. Screenshots: project files `screenshots/m-e/`.

### 2026-11-30 (M-D)
- M-D Approval + reports built on branch `m-d-approval-reports` (stacked on `hide-repairs`). See the checklist above.
- Screenshots and sample PDFs: project files `screenshots/m-d/`.

### 2026-11-30 (later)
- M-C merged (PR #3). Follow-up from Stone: map inside the app on Today and the job page (Leaflet + OpenStreetMap);
  Apple Maps button only on Apple devices. Demo sites in `seed.sql` got approximate coordinates.
- Follow-up from Stone: the owner only tests. Repair section hidden unless Settings > Company > "We repair assemblies"
  is on (off by default); a failed test marks the job needs retest. "Record a replacement" renamed "This assembly was replaced".
- M-B merged (PR #2). M-C Field test built on branch `m-c-field-test`.

### 2026-11-30
- M-B Records + import built on branch `m-b-records`. Browser run found and fixed two bugs (New customer page didn't open;
  the old assembly page showed stale data right after a replacement).

### 2026-11-29
- M-A merged (PR #1).
- Spec read; build plan written and approved.
- Repo created by Stone; scaffold and docs added.
- M-A Foundation built on branch `m-a-foundation`: schema + RLS + audit, settings screens, credentials, invite function.
  Verified: `npm run build`, `npm test` (10 unit tests), `npm run db:test` (RLS tests), RLS tests on local Supabase,
  and a headless-browser click-through as owner (desktop) and tester (phone).
