# Decisions log

Newest first. Each entry: date, decision, why, who decided.

## 2026-11-30 (M-E)

| Decision | Why | Decided by |
| --- | --- | --- |
| Route-sheet codes guessed: d/dd = DuPont, l = Lacey, o = Olympia, t = Tumwater, ww = Washington Water; "p" and other codes left blank on import | Owner not reachable; Stone: go with the guesses for the MVP | Stone |
| Next due date = end of the service month one cycle after the approved passing test | Spec 6.5; Lacey counts "within the month due" | Claude (M-E) |
| Email goes through an Edge Function with a Resend adapter; without an API key it only logs | Secrets stay server-side; dev can never email a city | Claude (M-E) |
| Test-mode sends count as "sent to you"; once the purveyor is live the owner can send them again for real | The owner can try the whole flow before going live | Claude (M-E) |
| Auto customers' jobs are made by a daily pg_cron job 30 days ahead; other due jobs by the owner from the Due dates page | Spec M5 (lead time configurable: `organizations.settings.auto_renew_lead_days`) | Claude (M-E) |

## 2026-11-30 (M-D)

| Decision | Why | Decided by |
| --- | --- | --- |
| Reports are drawn as our own layouts (generic WA, Lacey, Washington Water), not printed onto the official PDF forms | We don't have the blank Lacey / Washington Water forms; the layouts carry the same fields and can be swapped for overlays later | Claude (M-D) |
| PDFs are rendered in the owner's browser at approval and stored (bucket `reports`), then never redrawn silently | No server PDF service to run; a stored file is what was sent. "Make a new PDF" saves a new version | Claude (M-D) |
| Owner edits that touch readings, results, test date or kit send the test back to be re-signed; other edits are kept with a note | The tester's signature covers the readings; spec 3.3 | Claude (M-D) |
| Corrections to an approved test are amendments (a linked copy re-signed by the tester), never edits | CLAUDE.md rule: signed/approved tests are immutable | Claude (M-D) |
| Bulk approve only for tests with no warnings and not amendments | Anything flagged deserves a look at the PDF first | Claude (M-D) |
| Updating the assembly's next due date on approval waits for M-E | Due-date rules are part of M-E | Claude (M-D) |

## 2026-11-30

| Decision | Why | Decided by |
| --- | --- | --- |
| In-app map uses Leaflet with free OpenStreetMap tiles (no key); tile URL can be swapped with `VITE_MAP_TILE_URL` | Owner asked for a map inside the app; free to start, and spec 10.2 keeps maps behind an adapter | Stone (asked), Claude (provider) |
| Repairs are off by default (Settings > Company > "We repair assemblies"); a failed assembly is recorded as failed and its job needs a retest. Data fields stay so it can be turned on | Stone: the owner only tests, no repairs | Stone |
| "This assembly was replaced" stays: it records a new assembly someone else installed, keeping the old serial the WA report needs | Recording a replacement isn't doing one | Claude |
| Apple Maps button only shows on Apple devices; Navigate (Google Maps) shows everywhere | Owner may not have an iPhone | Stone |
| Testers see records on jobs assigned to them; cancelled jobs don't count | Spec 3.1 | Claude (M-C) |
| Flag mapping: C = completed, X = confirmed, Auto = confirmed, a month = scheduled for the next such month (this month counts); one job per address per outcome | Spec 6.5; the year isn't in the flag, so the next occurrence is the safe guess | Claude (M-C) |
| A job can have an exact date or only a target month | Imported month flags have no day; scheduling UI is Phase 2 | Claude (M-C) |
| Signing is checked again on the server (cert, kit age from the rule set, result present); only the tester who did the test can sign | Spec M7 and WAC 246-292-036(13); the UI check alone could be bypassed | Claude (M-C) |
| Signatures are stored as PNG images in their own table, not in Storage | Keeps them immutable with the test and out of the audit log's before/after copies | Claude (M-C) |
| A failed test that isn't passed after repair sets the job to needs retest; passing jobs stay as they are until approval (M-D) | Spec 6.1 step 7 and 6.2 step 4 | Claude (M-C) |
| Drafts autosave on the phone and save to the server at each step | No offline mode in the MVP; a dropped signal mustn't lose readings | Claude (M-C) |
| Testers see customer records only with the "can see all customers" permission until M-C adds job assignment | Spec 3.1 says testers see their assigned jobs; jobs don't exist yet | Claude (M-B) |
| Import matches customers by name, sites by normalized street + ZIP under that customer, assemblies by serial at that site | Spec M2 asks for duplicate detection on address and serial; the preview shows every match before anything is written | Claude (M-B) |
| Imports offer "skip" or "fill in blanks only"; they never overwrite existing values | Safer default; any import can be undone | Claude (M-B) |
| Every original spreadsheet row is kept as JSON on the imported assembly (and on its past test record) | Spec 7.3: "add fields rather than dropping data" | Claude (M-B) |
| Default geocoder is the free US Census geocoder; Google is a setting | No API key or billing needed to start; adapter per spec 10.2 | Claude (M-B) |
| .xlsx and .csv only (no legacy .xls) | The safe, maintained Excel reader doesn't read .xls; Excel can re-save in seconds | Claude (M-B) |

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
