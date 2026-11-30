# CLAUDE.md

Guidance for Claude (or any developer) working in this repo.

## What this is

A web app (installable PWA) for **Lacey Backflow & Irrigation**, a Washington State backflow-testing company.
It replaces a desktop job tracker, spreadsheets, re-typed QuickBooks invoices and a route-planning app.
Scope is **backflow testing only**.

## Read these first

1. `docs/PROGRESS.md` — what is done, in progress and next. **Start here.**
2. `docs/PLAN.md` — releases (M-A … Phase 3) and the order of work.
3. `docs/DECISIONS.md` — choices already made and why. Don't re-litigate them without asking.
4. `docs/SPEC.md` — the full product spec. The source of truth for *what* to build.
5. `docs/REFERENCE-existing-tools.md` — the tools the owner uses today (Job Tracker, route sheets, QuickBooks).

At the end of every work session: update `docs/PROGRESS.md` (checklist + log), and add any new decision to `docs/DECISIONS.md`.

## Stack

- Frontend: React 19 + Vite + TypeScript, Tailwind CSS v4, React Router, TanStack Query, react-hook-form + zod, vite-plugin-pwa.
- Backend: Supabase (Postgres, Auth, Storage, Edge Functions). Schema lives in `supabase/migrations/`.
- Tests: Vitest (frontend), SQL tests in `supabase/tests/` for row-level security.

## Commands

```bash
npm install
npm run dev          # app at http://localhost:5173 (needs .env.local, see .env.example)
npm run build        # type-check + production build
npm test             # vitest
npm run db:test      # apply migrations + run SQL tests on a plain Postgres (needs PGHOST/PGPORT/PGUSER; see scripts/db-test.sh)
```

With the Supabase CLI and Docker installed you can instead run `npx supabase start` and `npx supabase db reset`
to get a full local Supabase (Auth, Storage, Studio) with the migrations and `supabase/seed.sql` applied.

## Rules (do not break these)

- **`organization_id` on every business table**, enforced by row-level security. No global singletons for company data.
- **Roles are enforced in the database (RLS), not only hidden in the UI.** Roles: `owner`, `tester`.
- **Never hardcode regulatory values marked UNVERIFIED in the spec.** Pass/fail thresholds, purveyor emails and rules are editable data. Thresholds are seeded empty; the tester's pass/fail choice is authoritative until the owner enters values.
- **Rules as data** (`rule_sets`), **report layouts as templates** (`report_templates`), **adapters** for integrations (accounting, routing, geocoding, email, SMS, payments).
- **Purveyor public facts** (`purveyors`) are separate from **organization-specific settings** (`purveyor_settings`).
- **Soft delete** (`deleted_at`) for business records. **Audit log is append-only** and written by triggers.
- **Signed/approved tests are immutable.** Corrections create an amended test/report linked to the original.
- **Money in integer cents. Store UTC; display America/Los_Angeles.**
- **Outgoing purveyor/customer email runs in test mode** (goes to the owner) until the owner switches a purveyor live. Never send to a real purveyor from dev or tests.
- **Secrets stay server-side** (Edge Functions). Only the Supabase anon key goes in the frontend.
- **No SaaS features now** (public sign-up, billing, super-admin). Just don't block them.

## Layout

```
src/
  lib/          supabase client, auth context, shared helpers
  components/   shared UI
  pages/        one folder per area (settings, ...)
supabase/
  migrations/   ordered SQL migrations (schema + RLS + global seed data)
  seed.sql      local dev data (LBF org + purveyors)
  functions/    Edge Functions (Deno)
  tests/        SQL tests (run with npm run db:test)
docs/           plan, progress, decisions, spec
```

## Conventions

- Every business table has: `id uuid`, `organization_id`, `created_at`, `updated_at`, `created_by`, `updated_by`, `deleted_at`, plus the `app.set_row_meta` and `app.audit_row` triggers. Copy an existing table's block when adding one.
- Helper functions in schema `app`: `app.current_org_id()`, `app.current_role()`, `app.is_owner()`.
- Enumerations that may vary are lookup tables (e.g. `assembly_types`), not Postgres enums.
- Git: one branch + pull request per release; commit messages say what and why.
