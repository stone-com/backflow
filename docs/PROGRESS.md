# Progress

Update this file at the end of every work session. Newest entries at the top of the log.

## Status by release

| Release | Status | Branch / PR |
| --- | --- | --- |
| M-A Foundation | Done, in review | `m-a-foundation` (PR) |
| M-B Records + import | Not started | |
| M-C Field test | Not started | |
| M-D Approval + reports | Not started | |
| M-E Submission + due dates | Not started | |
| Phase 2a Office | Not started | |
| Phase 2b Money | Not started | |
| Phase 2c Customers + field | Not started | |
| Phase 3 | Not started | |

## Next up

- Review and merge the M-A pull request.
- Start **M-B Records + import**: customers, sites, assemblies (with replacement links and history timeline), fast search,
  generic CSV/Excel import wizard (dry run + rollback), geocode on save. Excel files from the owner will drive the import mapping.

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

### 2026-11-29
- Spec read; build plan written and approved.
- Repo created by Stone; scaffold and docs added.
- M-A Foundation built on branch `m-a-foundation`: schema + RLS + audit, settings screens, credentials, invite function.
  Verified: `npm run build`, `npm test` (10 unit tests), `npm run db:test` (RLS tests), RLS tests on local Supabase,
  and a headless-browser click-through as owner (desktop) and tester (phone).
