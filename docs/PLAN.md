# Build plan

Source of truth for *what* to build: [SPEC.md](SPEC.md). This file is *how and in what order*.
Live status of each item: [PROGRESS.md](PROGRESS.md). Why things were decided: [DECISIONS.md](DECISIONS.md).

The plan was also shared as a doc: https://claude.ai/artifact/61XS6Vanvw4fUEc5tgBT4H (this file is the copy that lives with the code).

## Summary

The spec is buildable as written on its recommended stack (React PWA + Supabase). The MVP is split into five
releases so the owner can test something real after each one. Phase 2 follows straight on, so two systems
don't run side by side for long.

## Stack

| Layer | Choice | Account needed | When |
| --- | --- | --- | --- |
| App | React + Vite + TypeScript PWA, Tailwind, TanStack Query, react-hook-form + zod, React Router | None | MVP |
| Database, login, files | Supabase (Postgres + row-level security, Auth, Storage, Edge Functions, pg_cron) | Supabase (free tier to start; Pro ~$25/mo before real customer data, for daily backups) | MVP |
| PDFs | pdf-lib for purveyor forms; server-rendered generic report | None | MVP |
| Email | Resend | Resend + DNS access to the company domain | MVP |
| Hosting | Vercel or Netlify | One of those | MVP |
| Geocoding, routing | Google Geocoding, Route Optimization, Routes APIs, behind adapters | Google Cloud with billing on | Geocode in MVP, routing in Phase 2 |
| Map | MapLibre GL or Leaflet + clustering | None | Phase 2 |
| Accounting | QuickBooks Online API behind `AccountingProvider` | Intuit developer account + owner's QBO login | Phase 2 |
| SMS | Twilio (A2P 10DLC registration, ~5 business days) | Twilio | Phase 2, optional |
| Testing | Vitest, Playwright, SQL tests for row-level security | None | Throughout |

## Milestones

Sizes are rough build effort, not calendar promises.

| Release | What ships | Spec items | The owner can test | Size |
| --- | --- | --- | --- | --- |
| **M-A Foundation** | Schema conventions (organization_id, RLS, soft delete, audit columns), login, Owner/Tester roles, Settings (branding, rule set, purveyors seeded from spec section 9, testers with cert # and test kits), audit log | M3, M13 (log), 7, 8.2, 13.1 | Log in, edit company info, purveyors and testers with cert # and kits | Large |
| **M-B Records + import** | Customers, sites, assemblies, replacement links, timeline, fast search, CSV/Excel import wizard with dry run and rollback, geocode on save | M1, M2 | Import a real customer list; search; open an assembly's history | Large |
| **M-C Field test** | Jobs and status pipeline, legacy flag mapping, Today screen with Maps handoff, phone test form for all 8 types, repairs + final test, kit/cert blocking, signature, photos, local draft autosave | M4, M6, M7, M11, M12 | Run a mock test on a phone from arrival to signature | Large |
| **M-D Approval + reports** | Approval queue with PDF preview, edit/return/bulk approve, amendments, Lacey / Washington Water / generic PDF templates | M8, 3.3, 6.2 | Approve a test and compare the PDF to the paper form | Medium |
| **M-E Submission + due dates** | Email submission with attachments, portal-assist queue (Olympia/Yelm/DuPont), submission tracking, due-date engine, Auto-renew job creation, dashboard, CSV export | M5, M9, M10, M13 (export) | A full week of real tests end to end (MVP goal) | Medium |
| **Phase 2a Office** | Calendar, dispatch board, map, route planning | P2-1 to P2-4 | Plan and drive a real day; retire Road Warrior | Large |
| **Phase 2b Money** | Price list, invoices, QuickBooks sync, checks, property-manager billing, late reminders | P2-5 to P2-7, P2-11, P2-13 | Invoice from an approved test; pay via QBO link | Large |
| **Phase 2c Customers + field** | Due reminders with booking link, On my way, repair quotes, purveyor due-list import, time tracking, offline fallback, dashboards | P2-8 to P2-10, P2-12, P2-14 to P2-16 | Retire the Old Job Tracker | Large |
| **Phase 3** | Customer portal, autopay, QR tags, nameplate reading, voice entry, inventory, analytics | P3-1 to P3-10 | One at a time | Small to medium each |

## Adjustments to the spec

- **Auto-renew billing (M5) depends on invoicing (Phase 2).** In the MVP, Auto customers get their job created automatically; billing stays manual until Phase 2b.
- **Today screen (M11) needs scheduled jobs, but scheduling is Phase 2.** In the MVP the owner sets date, tester and stop order on each job by hand.
- **Purveyor emails start in test mode.** Every purveyor/customer email goes to the owner's own inbox until the owner switches that purveyor live in Settings. Sending a report to a city can't be undone.
- **Purveyor facts from the spec are web research.** They are seeded as editable data marked `unverified` for the owner to confirm.
- **Pass/fail thresholds are seeded empty.** The tester's selection is final until the owner enters values (spec 8.3).

## Risks

- Matching purveyor PDF forms exactly (Lacey, Washington Water). First check whether the PDFs have fillable fields.
- Data import: the Old Job Tracker data is probably plain Excel. The generic import wizard comes first; a mapping for the real files once samples exist.
- Electronic signatures are allowed by WAC 246-292-036 for emailed reports. Portals (Syncta, HydroSoft, SwiftComply) use their own signature.

## How work is done

- Code lives in https://github.com/stone-com/backflow. One branch + pull request per release. The owner of the repo reviews and merges.
- Every release updates [PROGRESS.md](PROGRESS.md) and, where a choice was made, [DECISIONS.md](DECISIONS.md).
- Tests cover row-level security, compliance blocking, approval/amendment rules and PDF output.
