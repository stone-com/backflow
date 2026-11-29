# Decisions log

Newest first. Each entry: date, decision, why, who decided.

## 2026-11-29

| Decision | Why | Decided by |
| --- | --- | --- |
| Build in the cloud, push to `stone-com/backflow`; continue locally in VS Code later | Builder wants to download the code and keep working with Claude in VS Code | Stone |
| Keep the spec's stack (React + Vite + TS PWA, Supabase Postgres with RLS) | Fits the domain; RLS on `organization_id` gives roles now and multi-company later | Claude (plan), Stone approved |
| Split MVP into releases M-A to M-E | 13 MVP features is too much to test in one go | Claude (plan), Stone approved |
| Old Job Tracker data is likely plain Excel spreadsheets; write an import script/mapping later | Builder's understanding; no sample yet | Stone |
| "Buffer" and "Held backpressure" stored as optional fields with those labels, left off reports until their meaning is known | Spec open question 2; default accepted | Stone (default) |
| Pass/fail thresholds seeded empty; tester picks pass/fail; suggestions only after the owner enters values | Spec 8.3; default accepted | Stone (default) |
| Build all three report templates (Lacey, Washington Water, generic WA); each purveyor picks one in Settings | Spec open questions 6 and 10; default accepted | Stone (default) |
| Tumwater submission email left blank; Tumwater reports queue as "needs address" until filled in | Spec open question 5; default accepted | Stone (default) |
| Email sending domain not chosen yet; purveyor emails run in test mode (to the owner's inbox) until each purveyor is switched live | Spec open question 20; sends to cities can't be undone | Stone (default) |
| Auto-renew: jobs auto-created in MVP; automatic invoicing waits for Phase 2b | Invoicing is a Phase 2 feature | Claude (plan) |
| Today screen in MVP uses date/tester/order set by hand on the job | Scheduling UI is Phase 2 | Claude (plan) |
| Public sign-up disabled; owner invites testers through a server function | Spec section 2.4: no SaaS sign-up now; invite keeps role assignment server-side | Claude (M-A) |
| Purveyors have a nullable `organization_id` (null = shared library later); LBF's purveyors are seeded under LBF so the owner can edit them | Spec 13.1 item 6 | Claude (M-A) |

## Still open (ask the owner)

See [SPEC.md](SPEC.md) section 14. Not needed until Phase 2: pricing model, QuickBooks plan/Payments, auto-send vs draft invoices, Auto-customer notice and billing timing, SMS yes/no, route start point, time on site, Google review profile, other water systems, tester count, phone models.
