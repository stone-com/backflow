-- Local development data only (applied by `npx supabase db reset`). Never run against production.
-- Logins (password for both: password123):
--   owner@lbf.local   (owner)
--   tester@lbf.local  (tester)

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change)
values
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated',
   'owner@lbf.local', crypt('password123', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '22222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated',
   'tester@lbf.local', crypt('password123', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), id, id::text, json_build_object('sub', id::text, 'email', email)::jsonb, 'email', now(), now(), now()
from auth.users where email in ('owner@lbf.local', 'tester@lbf.local');

select app.bootstrap_organization('Lacey Backflow & Irrigation (dev)', 'owner@lbf.local', 'Dev Owner');

insert into public.profiles (id, organization_id, name, email, role, bat_cert_number, bat_cert_expiry)
select '22222222-2222-4222-8222-222222222222', organization_id, 'Dev Tester', 'tester@lbf.local', 'tester', 'BAT-DEV-1', '2026-12-31'
from public.profiles where id = '11111111-1111-4111-8111-111111111111';

insert into public.test_kits (organization_id, user_id, make, model, serial_number, last_lab_verification_date, is_primary)
select organization_id, id, 'Mid-West Instrument', '845-5', 'DEV-KIT-1', current_date - 200, true
from public.profiles where id = '22222222-2222-4222-8222-222222222222';

-- Demo customers, sites and assemblies (fake data), loaded through the same import function the app uses.
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select app.import_records($json$[
  {"customer_name":"Maria Lopez","phone":"360-555-0141","email":"maria@example.com","billing_street":"4410 Ruddell Rd SE","billing_city":"Lacey","billing_zip":"98503","site_street":"4410 Ruddell Rd SE","site_city":"Lacey","site_zip":"98503","purveyor_name":"Lacey","assembly_type":"DCVA","manufacturer":"Watts","model":"007M1","serial_number":"WT-448812","size":"3/4","location":"Front yard by meter","hazard_type":"Irrigation","service_month":"3","legacy_status_flag":"Mar","last_test_date":"2026-03-11","last_test_result":"pass","tester_name":"Owner"},
  {"customer_name":"Maria Lopez","site_street":"4410 Ruddell Rd SE","site_zip":"98503","assembly_type":"PVBA","manufacturer":"Febco","model":"765","serial_number":"FB-77120","size":"1","location":"Side yard","hazard_type":"Irrigation","service_month":"3","last_test_date":"2026-03-11","last_test_result":"pass"},
  {"customer_name":"Hawks Prairie HOA","customer_type":"hoa","contact_name":"Dana Reed (manager)","phone":"360-555-0177","email":"board@example.org","billing_street":"PO Box 3021","billing_city":"Lacey","billing_zip":"98516","site_street":"8200 Martin Way E","site_city":"Lacey","site_zip":"98516","facility_name":"Clubhouse","site_class":"commercial","purveyor_name":"Lacey","assembly_type":"RPBA","manufacturer":"Zurn Wilkins","model":"375","serial_number":"ZW-1188","size":"2","location":"Mechanical room","hazard_type":"Boiler","service_month":"6","legacy_status_flag":"Jun Auto","last_test_date":"2026-06-02","last_test_result":"pass"},
  {"customer_name":"Hawks Prairie HOA","site_street":"8240 Martin Way E","site_city":"Lacey","site_zip":"98516","facility_name":"Entrance irrigation","site_class":"commercial","purveyor_name":"Lacey","assembly_type":"DCVA","manufacturer":"Ames","model":"2000SS","serial_number":"AM-50211","size":"1 1/2","location":"Vault by entrance sign","hazard_type":"Irrigation","service_month":"6","legacy_status_flag":"Jun Auto","last_test_date":"2025-06-05","last_test_result":"fail"},
  {"customer_name":"Tumwater Auto Body","customer_type":"business","phone":"360-555-0190","email":"office@example.net","billing_street":"5501 Capitol Blvd SE","billing_city":"Tumwater","billing_zip":"98501","site_street":"5501 Capitol Blvd SE","site_city":"Tumwater","site_zip":"98501","site_class":"commercial","purveyor_name":"Tumwater","assembly_type":"RPBA","manufacturer":"Watts","model":"009M2","serial_number":"WT-009331","size":"1","location":"Shop, north wall","hazard_type":"Process water","service_month":"9","legacy_status_flag":"X","last_test_date":"2025-09-18","last_test_result":"pass"},
  {"customer_name":"Greg & Amy Chen","phone":"360-555-0122","site_street":"1622 Yelm Hwy SE","site_city":"Olympia","site_zip":"98501","purveyor_name":"Olympia","assembly_type":"DCVA","manufacturer":"Wilkins","model":"950XLT","serial_number":"WK-33010","size":"1","location":"Backyard valve box","hazard_type":"Irrigation","service_month":"4","legacy_status_flag":"C","last_test_date":"2026-04-20","last_test_result":"pass"},
  {"customer_name":"Yelm Family Dental","customer_type":"business","phone":"360-555-0105","site_street":"201 1st St S","site_city":"Yelm","site_zip":"98597","site_class":"commercial","purveyor_name":"Yelm","assembly_type":"RPBA","manufacturer":"Apollo","model":"RP4A","serial_number":"AP-62008","size":"3/4","location":"Under sink, op room 2","hazard_type":"Dental equipment","service_month":"11","legacy_status_flag":"Nov","last_test_date":"2025-11-07","last_test_result":"pass"},
  {"customer_name":"DuPont Logistics Center","customer_type":"business","phone":"253-555-0160","site_street":"1500 Center Dr","site_city":"DuPont","site_zip":"98327","site_class":"commercial","purveyor_name":"DuPont","assembly_type":"DCDA","manufacturer":"Ames","model":"3000SS","serial_number":"AM-DD4411","size":"6","location":"Fire riser room","hazard_type":"Fire sprinkler","service_month":"8","legacy_status_flag":"Aug","last_test_date":"2025-08-14","last_test_result":"pass"},
  {"customer_name":"Robert Fisher","phone":"360-555-0133","site_street":"3320 Willamette Dr NE","site_city":"Lacey","site_zip":"98516","purveyor_name":"Thurston PUD","assembly_type":"PVBA","manufacturer":"Febco","model":"765","serial_number":"FB-11007","size":"3/4","location":"Front flower bed","hazard_type":"Irrigation","service_month":"5","legacy_status_flag":"May","last_test_date":"2025-05-21","last_test_result":"pass"},
  {"customer_name":"Gig Harbor Rentals","customer_type":"property_manager","contact_name":"Lee Park","phone":"253-555-0188","email":"lee@example.com","site_street":"7700 Pioneer Way","site_city":"Gig Harbor","site_zip":"98335","purveyor_name":"Washington Water","assembly_type":"DCVA","manufacturer":"Watts","model":"LF007","serial_number":"WT-LF2290","size":"3/4","location":"Meter box","hazard_type":"Irrigation","service_month":"7","legacy_status_flag":"Jul","last_test_date":"2025-07-09","last_test_result":"pass"}
]$json$::jsonb, 'demo-seed', '{}', '{}', false);

-- Demo map pins: approximate coordinates (the geocoder fills these in for real sites).
update public.sites s set lat = v.lat, lng = v.lng, geocode_status = 'ok', geocoded_at = now()
from (values
  ('4410 Ruddell Rd SE', 47.0157, -122.8018), ('3320 Willamette Dr NE', 47.0790, -122.7720),
  ('5501 Capitol Blvd SE', 46.9890, -122.9070), ('8200 Martin Way E', 47.0560, -122.7530),
  ('8240 Martin Way E', 47.0566, -122.7518), ('1622 Yelm Hwy SE', 47.0050, -122.8670),
  ('201 1st St S', 46.9420, -122.6060), ('1500 Center Dr', 47.0960, -122.6540), ('7700 Pioneer Way', 47.3290, -122.5850)
) as v(street, lat, lng)
where s.street = v.street;

-- Jobs: turn the demo flags into jobs, then give the dev tester a day of work (today, in order).
select app.jobs_from_legacy_flags(false);
with today as (select (now() at time zone 'America/Los_Angeles')::date as d),
picked as (
  select j.id, row_number() over (order by s.street) as n
  from public.jobs j join public.sites s on s.id = j.site_id
  where j.status in ('scheduled', 'confirmed') and s.city in ('Lacey', 'Olympia', 'Tumwater')
)
update public.jobs j set assigned_tester_id = '22222222-2222-4222-8222-222222222222',
  scheduled_date = (select d from today), stop_order = p.n, status = 'confirmed',
  window_start = case p.n when 1 then '08:00'::time end, window_end = case p.n when 1 then '10:00'::time end
from picked p where p.id = j.id and p.n <= 3;
