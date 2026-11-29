-- Starter purveyor list for the Thurston County / South Sound area (docs/SPEC.md section 9).
-- Defined as a function, not inserted here, because purveyors belong to an organization.
-- Everything is seeded as 'unverified' except where the spec says it was verified from
-- the purveyor's own site; the owner confirms or edits in Settings > Purveyors.
-- Every purveyor gets a purveyor_settings row with live_sending = false (test mode).

create or replace function app.seed_south_sound_purveyors(p_org uuid) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  generic uuid := '00000000-0000-4000-8000-000000000101';
  lacey_t uuid := '00000000-0000-4000-8000-000000000102';
  wawater_t uuid := '00000000-0000-4000-8000-000000000103';
  n int;
begin
  insert into public.purveyors (
    organization_id, name, type, address, phone, website, ccs_contact_email,
    default_submission_method, submission_email, portal_name, portal_url, report_template_id,
    requires_cert_and_kit_docs, failed_test_rule, file_failed_tests_immediately, failed_repair_notice_days,
    due_rule_text, due_rule, requires_test_tag, notes, verification_status
  ) values
  (p_org, 'City of Lacey', 'city', 'City of Lacey Water Resources, Attn: Cross Connection Specialist, 420 College St SE, Lacey, WA 98503',
   null, 'https://cityoflacey.org/backflow-prevention-program/', 'Backflow@cityoflacey.org',
   'email', 'Backflow@cityoflacey.org', null, null, lacey_t,
   true, null, false, null,
   'Annual reports due within the due month; new or repair reports within 30 days.',
   '{"annual":"within_due_month","new_or_repair_days":30}', true,
   'Own form allowed if complete. Testers on the city list submit cert card, calibration and Lacey business license. Tag required on the assembly.',
   'verified'),
  (p_org, 'Thurston PUD', 'pud', '1230 Ruddell Road, Lacey, WA 98503', null, 'http://www.thurstonpud.org/',
   'backflow@thurstonpud.org', 'email', 'backflow@thurstonpud.org', null, null, generic,
   false, null, false, null, null, '{}', false, 'Keeps a pre-verified tester list.', 'verified'),
  (p_org, 'City of Tumwater', 'city', null, '360-754-4150',
   'https://www.ci.tumwater.wa.us/departments/water-resources-sustainability-department/utility-operations/cross-connections',
   'tumwaterbackflow@ci.tumwater.wa.us', 'email', null, null, null, generic,
   false, null, false, null, null, '{}', false,
   'Submission email not confirmed: reports queue as "needs address" until filled in. Tester list requires a Tumwater business license.',
   'unverified'),
  (p_org, 'Washington Water', 'water_company', 'Gig Harbor, WA', null, 'https://www.wawater.com/guidelines/',
   'customerservice@wawater.com', 'email', 'customerservice@wawater.com', null, null, wawater_t,
   true, null, false, 3, null, '{}', false,
   'Fax 253-857-4001. Include BAT certification and gauge accuracy verification. Notify the utility if a failed assembly cannot be repaired within 3 days.',
   'verified'),
  (p_org, 'City of Olympia', 'city', null, '360-753-8161',
   'https://www.olympiawa.gov/services/water_utilities/drinking_water/backflow_prevention.php',
   'pwwaterbackflow@ci.olympia.wa.us', 'portal_assist', null, 'Syncta', 'https://www.syncta.com/backflow-testers', generic,
   false, 'File failed tests right after the test.', true, null, null, '{}', false,
   'Reports only through the Syncta tester portal since 2026-03-01. Certs and gauge info must be current in Syncta. New or not-found assemblies are emailed on the city form (secondary source, unverified).',
   'verified'),
  (p_org, 'City of Yelm', 'city', null, '360-458-8406', 'https://www.ci.yelm.wa.us/departments/public_services/water.php',
   null, 'portal_assist', null, 'HydroSoft', 'https://portal.hydrosoft.io/auth/registertest', generic,
   false, null, false, null, null, '{}', false, 'Filing fees unknown.', 'unverified'),
  (p_org, 'City of DuPont', 'city', null, null, 'https://www.dupontwa.gov/249/Cross-Connections',
   'Backflow@dupontwa.gov', 'portal_assist', null, 'SwiftComply', 'https://www.swiftcomply.com/backflow-testers/', generic,
   true, null, false, null, null, '{}', false,
   'Electronic submission through SwiftComply, free to testers. Each tester needs their own account.',
   'verified');

  get diagnostics n = row_count;

  insert into public.purveyor_settings (organization_id, purveyor_id, live_sending)
  select p_org, id, false from public.purveyors where organization_id = p_org
  on conflict (organization_id, purveyor_id) do nothing;

  return n;
end $$;
revoke all on function app.seed_south_sound_purveyors(uuid) from public, anon, authenticated;
grant execute on function app.seed_south_sound_purveyors(uuid) to service_role;
