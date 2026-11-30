# What the owner uses today (reference)

Screenshots and a sample monthly route sheet the owner sent on 2026-11-29. The originals hold customer data and are
**not** in this repo; they are in the project files (`uploads/`). This page records only what matters for the app.

## Old Job Tracker (Java desktop app)

Main window, one record per job/assembly. Fields and where they live in the app:

| Job Tracker | App |
| --- | --- |
| Job #, Customer name, Phone, Email, Commercial/Residential | `jobs.job_number`, `customers`, `sites.site_class` |
| Customer address / city / zip | customer billing address |
| Name, Field location | site contact name, `assemblies.location` |
| Service address / city / zip | `sites` address |
| Premise Isolation (dropdown), Hazard type, assembly type (DCVA...) | `assemblies.protection`, `hazard_type`, `assembly_type` |
| Installation (Existing), Proper installation?, Assembly (make/model), WA State approved?, Serial #, Meter, Old SN # | `assemblies` fields |
| Initial date, Name (tester), Passed, Tester (cert #), Test kit, Test gauge, Last calibration date | `tests` + tester profile + `test_kits` snapshot |
| Repairs, Final test, Passed | repairs (off by default, the owner only tests) |
| Print Report / Print Invoice / Print Old Invoice / Manage Services | M-D reports; invoices and services are Phase 2b |
| Backup Database | not needed (Supabase backups) |

Readings window ("View ... Assembly"): check valve 1 and 2 (held at psid, leaked, closed tight), relief valve (opened at,
did not open), PVB/SVB air inlet and check valve, a type checkbox list (RPVA, DCVA, PVBA, SVB, DCDA, RPDA, Air Gap, AVB),
the same layout again for the final test, then comments, line pressure, **Held backpressure**, **#2 shutoff**, **Relief valve exercised**.
**Buffer** sits in the relief-valve column next to "PSID? Leaked". Our reading guesses (still to confirm with the owner):
"Held backpressure" = check valve 2 held under backpressure (RP); "Buffer" = the RP buffer reading in psid.

## Monthly route sheet (Excel, printed per month, e.g. "April")

Columns: status flag (no header), Name, E-MAIL, Phone #, Address (street, city, state and ZIP in one cell), a one-letter
city / water-system code, Comment (where the assembly is: "Across sidewalk from meter", "AFM", "NTM", gate codes).
Some rows are highlighted in colors; the meaning is not known yet.

- Flags seen: `c`, `c feb`, `c auto`, `c july`, `c mar`, `x`, a month alone (`june`), `sold`, `sent`, `HH`, `c NH`, `?`.
  The importer handles `c`, `x`, `auto` and months; anything else is kept on the record and left alone.
- Codes seen: `d`, `dd`, `D`, `l`, `L`, `o`, `O`, `t`, `p`, `P`, `ww`. Likely d = DuPont, l = Lacey, o = Olympia, t = Tumwater;
  `dd` rows are all "Bell Hill"; `p` and `ww` unknown. To confirm before mapping the code to a purveyor.
- One customer (property managers, realtors) can have many addresses, and one address can have several assemblies
  ("... 1", "... 2"), which fits customers > sites > assemblies.
- Import gaps to close: split the one-cell address into street / city / ZIP, map Comment to the assembly location,
  and map the city code to a purveyor.

## QuickBooks Online customer form

Title, first / middle / last name, company name, customer display name (required), email, cc, bcc, phone, mobile, fax,
other, website, billing address (two street lines, city, state, ZIP, country). For the Phase 2b QuickBooks adapter:
our customer name maps to the display name; email, phone and billing address map directly.
