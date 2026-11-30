# Progress

Update this file at the end of every work session. Newest entries at the top of the log.

## Status by release

| Release | Status | Branch / PR |
| --- | --- | --- |
| M-A Foundation | Done, merged | PR #1 |
| M-B Records + import | Done, in review | `m-b-records` (PR) |
| M-C Field test | Not started | |
| M-D Approval + reports | Not started | |
| M-E Submission + due dates | Not started | |
| Phase 2a Office | Not started | |
| Phase 2b Money | Not started | |
| Phase 2c Customers + field | Not started | |
| Phase 3 | Not started | |

## Next up

- Review and merge the M-B pull request.
- When the owner's real Excel files are available: run them through Import > Preview and adjust the column aliases in
  `src/lib/importer.ts` (IMPORT_FIELDS) if headings aren't recognized.
- Start **M-C Field test**: jobs and status pipeline (legacy C/X/month flags become jobs), Today screen with Maps handoff,
  phone test form for all 8 assembly types, repairs + final test, kit/cert blocking, signature, photos, draft autosave.
  M-C also widens tester access from "can_view_all_customers" to "sites on my assigned jobs" (see `app.can_view_all_customers`).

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
