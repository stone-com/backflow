-- M-C tests: jobs, tester visibility through assigned jobs, test drafts, signing + compliance blocking,
-- immutability of signed tests, legacy flags -> jobs.
\set ON_ERROR_STOP 1

create or replace function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, false);
end $$;
create or replace function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin if not coalesce(p_ok, false) then raise exception 'FAIL: %', p_label; end if; end $$;
create or replace function pg_temp.expect_error(p_sql text, p_label text, p_like text default null) returns void language plpgsql as $$
declare v_msg text;
begin
  begin execute p_sql; exception when others then
    v_msg := sqlerrm;
    if p_like is not null and v_msg not ilike '%' || p_like || '%' then
      raise exception 'FAIL (wrong error "%"): %', v_msg, p_label;
    end if;
    return;
  end;
  raise exception 'FAIL (expected an error): %', p_label;
end $$;

-- A valid-looking PNG data URL for signatures
create temp table sig as select 'data:image/png;base64,' || repeat('iVBORw0KGgo', 30) as s;
grant select on sig to authenticated;

insert into auth.users (id, email) values
  ('f0000000-0000-4000-8000-000000000001', 'owner-j@example.com'),
  ('f0000000-0000-4000-8000-000000000002', 'tester-j@example.com'),
  ('f0000000-0000-4000-8000-000000000003', 'tester-j2@example.com'),
  ('f1000000-0000-4000-8000-000000000001', 'owner-j-other@example.com');
select app.bootstrap_organization('Org J', 'owner-j@example.com', 'Owner J');
select app.bootstrap_organization('Org J Other', 'owner-j-other@example.com', 'Owner Other');
insert into public.profiles (id, organization_id, name, email, role, bat_cert_number, bat_cert_expiry)
select x.id, p.organization_id, x.name, x.email, 'tester', x.cert, x.expiry
from public.profiles p, (values
  ('f0000000-0000-4000-8000-000000000002'::uuid, 'Tester J', 'tester-j@example.com', 'BAT-1', (current_date + 100)),
  ('f0000000-0000-4000-8000-000000000003'::uuid, 'Tester J2', 'tester-j2@example.com', 'BAT-2', (current_date + 100))
) as x(id, name, email, cert, expiry)
where p.id = 'f0000000-0000-4000-8000-000000000001';
-- Tester J's kit: verified 400 days ago (too old under the WA rule set's 365 days)
insert into public.test_kits (id, organization_id, user_id, make, model, serial_number, last_lab_verification_date, is_primary)
select 'f2000000-0000-4000-8000-000000000001', organization_id, id, 'Mid-West', '845', 'KIT-J', current_date - 400, true
from public.profiles where id = 'f0000000-0000-4000-8000-000000000002';

set role authenticated;
select pg_temp.act_as('f0000000-0000-4000-8000-000000000001');
select public.import_records($json$[
  {"customer_name":"Ann Flag","site_street":"1 Elm St","site_zip":"98503","assembly_type":"DCVA","serial_number":"J-1","service_month":"2","legacy_status_flag":"Feb","last_test_date":"2025-02-01","last_test_result":"pass"},
  {"customer_name":"Ann Flag","site_street":"1 Elm St","site_zip":"98503","assembly_type":"PVBA","serial_number":"J-2","service_month":"2","legacy_status_flag":"Feb"},
  {"customer_name":"Bo Flag","site_street":"2 Oak St","site_zip":"98503","assembly_type":"RPBA","serial_number":"J-3","service_month":"5","legacy_status_flag":"X"},
  {"customer_name":"Cy Flag","site_street":"3 Ash St","site_zip":"98503","assembly_type":"DCVA","serial_number":"J-4","service_month":"4","legacy_status_flag":"C"},
  {"customer_name":"Di Flag","site_street":"4 Fir St","site_zip":"98503","assembly_type":"DCVA","serial_number":"J-5","service_month":"6","legacy_status_flag":"Jun Auto"},
  {"customer_name":"Ed Flag","site_street":"5 Yew St","site_zip":"98503","assembly_type":"DCVA","serial_number":"J-6","legacy_status_flag":"??"}
]$json$::jsonb, 'flags.csv', '{}', '{}', false);

-- ---- Legacy flags -> jobs ----
select public.jobs_from_legacy_flags(true) as r \gset dry_
select pg_temp.check((:'dry_r'::jsonb ->> 'jobs_created')::int = 4, 'dry run: 4 jobs (two Feb assemblies share one)');
select pg_temp.check((:'dry_r'::jsonb ->> 'flags_not_understood')::int = 1, 'dry run: one flag not understood');
select pg_temp.check((select count(*) from public.jobs) = 0, 'dry run created no jobs');
select public.jobs_from_legacy_flags(false) as r \gset c_
select pg_temp.check((select count(*) from public.jobs) = 4, '4 jobs created');
select pg_temp.check((select count(*) from public.job_assemblies) = 5, '5 assemblies on jobs');
select pg_temp.check((select status from public.jobs j join public.sites s on s.id = j.site_id where s.street = '1 Elm St') = 'scheduled', 'month flag -> scheduled');
select pg_temp.check((select extract(month from target_month) from public.jobs j join public.sites s on s.id = j.site_id where s.street = '1 Elm St') = 2, 'scheduled for February');
select pg_temp.check((select target_month >= date_trunc('month', current_date) from public.jobs j join public.sites s on s.id = j.site_id where s.street = '1 Elm St'), 'month flag -> next February');
select pg_temp.check((select status from public.jobs j join public.sites s on s.id = j.site_id where s.street = '2 Oak St') = 'confirmed', 'X -> confirmed');
select pg_temp.check((select status from public.jobs j join public.sites s on s.id = j.site_id where s.street = '3 Ash St') = 'completed', 'C -> completed');
select pg_temp.check((select target_month <= date_trunc('month', current_date) from public.jobs j join public.sites s on s.id = j.site_id where s.street = '3 Ash St'), 'C -> this cycle (past or current month)');
select pg_temp.check((select status from public.jobs j join public.sites s on s.id = j.site_id where s.street = '4 Fir St') = 'confirmed', 'Auto -> confirmed');
select pg_temp.check((select bool_and(job_number is not null and source = 'import') from public.jobs), 'job numbers assigned, source import');
select public.jobs_from_legacy_flags(false) as r \gset again_
select pg_temp.check((:'again_r'::jsonb ->> 'jobs_created')::int = 0, 'running again creates nothing');

-- ---- Tester visibility ----
select id as any_site, organization_id as org_j from public.sites limit 1 \gset
select pg_temp.act_as('f0000000-0000-4000-8000-000000000002');
select pg_temp.check((select count(*) from public.customers) = 0, 'unassigned tester sees no customers');
select pg_temp.check((select count(*) from public.jobs) = 0, 'unassigned tester sees no jobs');
select pg_temp.expect_error(format($$insert into public.jobs (organization_id, site_id) values (%L, %L)$$, :'org_j', :'any_site'), 'tester cannot create jobs');

select pg_temp.act_as('f0000000-0000-4000-8000-000000000001');
select j.id as job_id, j.site_id from public.jobs j join public.sites s on s.id = j.site_id where s.street = '1 Elm St' \gset
select id as asm1 from public.assemblies where serial_number = 'J-1' \gset
update public.jobs set assigned_tester_id = 'f0000000-0000-4000-8000-000000000002', scheduled_date = current_date, stop_order = 1
where id = :'job_id';

select pg_temp.act_as('f0000000-0000-4000-8000-000000000002');
select pg_temp.check((select count(*) from public.jobs) = 1, 'assigned tester sees the job');
select pg_temp.check((select count(*) from public.customers) = 1, 'assigned tester sees that customer only');
select pg_temp.check((select count(*) from public.sites) = 1, 'assigned tester sees that site only');
select pg_temp.check((select count(*) from public.assemblies) = 2, 'assigned tester sees the site''s assemblies');
select pg_temp.check((select count(*) from public.legacy_test_records) = 1, 'assigned tester sees the assembly history');
select pg_temp.check((select count(*) from public.search_records('Flag', 20)) >= 1, 'search finds the assigned customer');
select pg_temp.check((select count(*) from public.search_records('Bo Flag', 20)) = 0, 'search does not find other customers');
update public.jobs set stop_order = 2, arrived_at = now() where id = :'job_id';
select pg_temp.check((select stop_order from public.jobs where id = :'job_id') = 2, 'tester can reorder own stop');
select pg_temp.expect_error(format($$update public.jobs set status = 'completed' where id = %L$$, :'job_id'), 'tester cannot change job status', 'only reorder');
select pg_temp.expect_error(format($$update public.jobs set scheduled_date = current_date + 1 where id = %L$$, :'job_id'), 'tester cannot reschedule', 'only reorder');
-- tester can add an assembly found on site
insert into public.assemblies (organization_id, site_id, assembly_type, serial_number)
values ((select organization_id from public.sites where id = :'site_id'), :'site_id', 'DCVA', 'J-NEW');
select pg_temp.check((select count(*) from public.assemblies) = 3, 'tester added an assembly at the job site');

-- other tester sees nothing
select pg_temp.act_as('f0000000-0000-4000-8000-000000000003');
select pg_temp.check((select count(*) from public.jobs) = 0, 'other tester sees no jobs');
select pg_temp.check((select count(*) from public.assemblies) = 0, 'other tester sees no assemblies');
select pg_temp.expect_error(format($$select public.start_test(%L, %L)$$, :'job_id', :'asm1'), 'other tester cannot start a test', 'not found');

-- ---- Draft test ----
select pg_temp.act_as('f0000000-0000-4000-8000-000000000002');
select public.start_test(:'job_id', :'asm1') as test_id \gset
select pg_temp.check(public.start_test(:'job_id', :'asm1') = :'test_id'::uuid, 'start_test resumes the same draft');
select pg_temp.check((select test_kit_id from public.tests where id = :'test_id') = 'f2000000-0000-4000-8000-000000000001', 'primary kit chosen by default');
select pg_temp.check((select review_status from public.tests where id = :'test_id') = 'draft', 'new test is a draft');
update public.tests set initial_readings = '{"cv1_held_psid": 2.4, "cv1_closed_tight": true, "cv2_held_psid": 1.8, "cv2_closed_tight": true}',
  initial_result = 'pass', line_pressure_psi = 62 where id = :'test_id';
select pg_temp.expect_error(format($$update public.tests set review_status = 'approved' where id = %L$$, :'test_id'), 'cannot approve by direct update');
select pg_temp.expect_error(format($$update public.tests set locked = true where id = %L$$, :'test_id'), 'cannot lock by direct update');
select pg_temp.expect_error(format($$insert into public.tests (organization_id, job_id, assembly_id, tester_id, review_status)
  select organization_id, job_id, assembly_id, tester_id, 'approved' from public.tests where id = %L$$, :'test_id'), 'cannot insert an approved test');

-- ---- Signing: compliance blocking ----
select pg_temp.check(array_to_string(public.signing_blockers(:'test_id'), ' ') like '%more than 365 days%', 'old kit is reported as a blocker');
select pg_temp.expect_error(format($$select public.sign_test(%L, (select s from sig))$$, :'test_id'), 'kit older than 365 days blocks signing', '365 days');
reset role;
update public.test_kits set last_lab_verification_date = current_date - 30 where id = 'f2000000-0000-4000-8000-000000000001';
update public.profiles set bat_cert_expiry = current_date - 5 where id = 'f0000000-0000-4000-8000-000000000002';
set role authenticated;
select pg_temp.expect_error(format($$select public.sign_test(%L, (select s from sig))$$, :'test_id'), 'expired cert blocks signing', 'expired');
reset role;
update public.profiles set bat_cert_expiry = current_date + 30 where id = 'f0000000-0000-4000-8000-000000000002';
set role authenticated;
select pg_temp.expect_error(format($$select public.sign_test(%L, 'not a signature')$$, :'test_id'), 'signature required', 'signature');
select pg_temp.act_as('f0000000-0000-4000-8000-000000000001');
select pg_temp.expect_error(format($$select public.sign_test(%L, (select s from sig))$$, :'test_id'), 'owner cannot sign for the tester', 'only the tester');

select pg_temp.act_as('f0000000-0000-4000-8000-000000000002');
select pg_temp.check(cardinality(public.signing_blockers(:'test_id')) = 0, 'no blockers once kit and cert are current');
select (public.sign_test(:'test_id', (select s from sig))).review_status as signed_status \gset
select pg_temp.check(:'signed_status' = 'awaiting_review', 'signed test awaits review');
select pg_temp.check((select locked and overall_result = 'pass' and cert_number_snapshot = 'BAT-1'
  and kit_snapshot ->> 'serial_number' = 'KIT-J' and assembly_snapshot ->> 'serial_number' = 'J-1'
  and not (assembly_snapshot ? 'import_raw') from public.tests where id = :'test_id'), 'snapshots taken at signing');
select pg_temp.check((select count(*) from public.test_signatures where test_id = :'test_id') = 1, 'signature stored');
update public.tests set comments = 'changed' where id = :'test_id';  -- RLS: matches no rows once signed
select pg_temp.check((select comments from public.tests where id = :'test_id') is null, 'signed test unchanged');
select pg_temp.expect_error(format($$select public.sign_test(%L, (select s from sig))$$, :'test_id'), 'cannot sign twice', 'already signed');
reset role;
set role authenticated;

-- ---- Failed, could not repair -> needs retest ----
select id as asm2 from public.assemblies where serial_number = 'J-2' \gset
select public.start_test(:'job_id', :'asm2') as test2 \gset
update public.tests set initial_readings = '{"air_inlet_did_not_open": true, "check_held_psid": 1.2}', initial_result = 'fail',
  repaired = true, could_not_repair = true where id = :'test2';
select pg_temp.check(array_to_string(public.signing_blockers(:'test2'), ' ') like '%Describe the repair%', 'repair needs a description or parts');
update public.tests set repairs = '{"components":{"air_inlet":{"cleaned":true}}}' where id = :'test2';
select public.sign_test(:'test2', (select s from sig));
select pg_temp.check((select overall_result from public.tests where id = :'test2') = 'fail', 'not repaired -> overall fail');
select pg_temp.check((select status from public.jobs where id = :'job_id') = 'needs_retest', 'job needs retest');

-- ---- Repaired and passed -> overall pass ----
select pg_temp.act_as('f0000000-0000-4000-8000-000000000001');
select j.id as job2 from public.jobs j join public.sites s on s.id = j.site_id where s.street = '2 Oak St' \gset
select id as asm3 from public.assemblies where serial_number = 'J-3' \gset
select public.start_test(:'job2', :'asm3') as test3 \gset
reset role;
update public.profiles set bat_cert_number = 'BAT-OWNER', bat_cert_expiry = current_date + 30 where id = 'f0000000-0000-4000-8000-000000000001';
insert into public.test_kits (organization_id, user_id, make, serial_number, last_lab_verification_date)
select organization_id, id, 'Watts', 'KIT-OWNER', current_date - 10 from public.profiles where id = 'f0000000-0000-4000-8000-000000000001';
set role authenticated;
update public.tests set test_kit_id = (select id from public.test_kits where serial_number = 'KIT-OWNER'),
  initial_result = 'fail', repaired = true, repair_description = 'Replaced CV1 disc', final_result = 'pass' where id = :'test3';
select public.sign_test(:'test3', (select s from sig));
select pg_temp.check((select overall_result from public.tests where id = :'test3') = 'pass', 'repaired and passed -> overall pass');
select pg_temp.check((select status from public.jobs where id = :'job2') = 'confirmed', 'passing test leaves job status for approval');

-- ---- Cancelled job: tester loses access ----
update public.jobs set status = 'cancelled' where id = :'job_id';
select pg_temp.act_as('f0000000-0000-4000-8000-000000000002');
select pg_temp.check((select count(*) from public.sites) = 0, 'cancelled job no longer grants access');
select pg_temp.check((select count(*) from public.tests where tester_id = auth.uid()) = 2, 'tester still sees own tests');

-- ---- Other organization ----
select pg_temp.act_as('f1000000-0000-4000-8000-000000000001');
select pg_temp.check((select count(*) from public.jobs) = 0, 'other org sees no jobs');
select pg_temp.check((select count(*) from public.tests) = 0, 'other org sees no tests');
select pg_temp.check((select count(*) from public.test_signatures) = 0, 'other org sees no signatures');
select pg_temp.expect_error(format($$insert into public.jobs (organization_id, site_id) values (app.current_org_id(), %L)$$, :'site_id'),
  'cannot create a job on another org''s site');

reset role;
