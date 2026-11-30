-- M-E tests: submission queue, next due date, jobs for what is due.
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
    if p_like is not null and v_msg not ilike '%' || p_like || '%' then raise exception 'FAIL (wrong error "%"): %', v_msg, p_label; end if;
    return;
  end;
  raise exception 'FAIL (expected an error): %', p_label;
end $$;

create temp table sig as select 'data:image/png;base64,' || repeat('iVBORw0KGgo', 30) as s;
grant select on sig to authenticated;

insert into auth.users (id, email) values
  ('a2000000-0000-4000-8000-000000000001', 'owner-s@example.com'),
  ('a2000000-0000-4000-8000-000000000002', 'tester-s@example.com');
select app.bootstrap_organization('Org S', 'owner-s@example.com', 'Owner S');
insert into public.profiles (id, organization_id, name, email, role, bat_cert_number, bat_cert_expiry)
select 'a2000000-0000-4000-8000-000000000002', organization_id, 'Tester S', 'tester-s@example.com', 'tester', 'BAT-S', current_date + 100
from public.profiles where id = 'a2000000-0000-4000-8000-000000000001';
insert into public.test_kits (organization_id, user_id, make, serial_number, last_lab_verification_date, is_primary)
select organization_id, id, 'Mid-West', 'KIT-S', date '2026-01-05', true from public.profiles where id = 'a2000000-0000-4000-8000-000000000002';

set role authenticated;
select pg_temp.act_as('a2000000-0000-4000-8000-000000000001');
select public.import_records($json$[
  {"customer_name":"Sam Submit","site_street":"5 Oak St","site_zip":"98503","assembly_type":"DCVA","serial_number":"S-1","service_month":"3"},
  {"customer_name":"Sam Submit","site_street":"5 Oak St","site_zip":"98503","assembly_type":"PVBA","serial_number":"S-2"}
]$json$::jsonb, 's.csv', '{}', '{}', false);
select organization_id as org, id as site_id from public.sites limit 1 \gset
insert into public.purveyors (organization_id, name, default_submission_method, submission_email)
values (:'org', 'Test City', 'email', 'backflow@testcity.example') returning id as pv \gset
update public.sites set purveyor_id = :'pv' where id = :'site_id';
insert into public.jobs (organization_id, site_id, status, assigned_tester_id, scheduled_date)
values (:'org', :'site_id', 'confirmed', 'a2000000-0000-4000-8000-000000000002', current_date - 1) returning id as job_id \gset
insert into public.job_assemblies (organization_id, job_id, assembly_id) select :'org', :'job_id', id from public.assemblies;
select id as a1 from public.assemblies where serial_number = 'S-1' \gset
select id as a2 from public.assemblies where serial_number = 'S-2' \gset
select id as generic from public.report_templates where code = 'generic_wa' \gset

select pg_temp.act_as('a2000000-0000-4000-8000-000000000002');
select public.start_test(:'job_id', :'a1') as t1 \gset
select public.start_test(:'job_id', :'a2') as t2 \gset
update public.tests set test_date = date '2026-03-10', initial_result = 'pass' where id = :'t1';
update public.tests set test_date = date '2026-03-10', initial_result = 'fail', could_not_repair = true where id = :'t2';
select public.sign_test(:'t1', (select s from sig));
select public.sign_test(:'t2', (select s from sig));

select pg_temp.act_as('a2000000-0000-4000-8000-000000000001');
select public.approve_test(:'t1', :'org' || '/' || :'t1' || '/v1.pdf', :'generic');
select public.approve_test(:'t2', :'org' || '/' || :'t2' || '/v1.pdf', :'generic');
select pg_temp.check((select count(*) from public.submissions) = 2, 'one submission per approved test');
select pg_temp.check((select method = 'email' and purveyor_id = :'pv'::uuid and status = 'queued' and not failed_test
  from public.submissions where test_id = :'t1'), 'email submission queued for the purveyor');
select pg_temp.check((select failed_test from public.submissions where test_id = :'t2'), 'failed test flagged');
select pg_temp.check((select next_due_date from public.assemblies where id = :'a1') = date '2027-03-31', 'next due: end of service month next year');
select pg_temp.check((select next_due_date is null from public.assemblies where id = :'a2'), 'failed test does not move the due date');

-- regenerating a PDF does not queue another submission
select public.regenerate_report(:'t1', :'org' || '/' || :'t1' || '/v2.pdf', :'generic', null, 'logo');
select pg_temp.check((select count(*) from public.submissions where test_id = :'t1') = 1, 'regenerate does not queue');

-- tester cannot see or change submissions
select pg_temp.act_as('a2000000-0000-4000-8000-000000000002');
select pg_temp.check((select count(*) from public.submissions) = 0, 'tester sees no submissions');
reset role;
select id as s1 from public.submissions where test_id = :'t1' \gset
select id as s2 from public.submissions where test_id = :'t2' \gset
set role authenticated;
select pg_temp.expect_error(format($$select public.mark_submitted(%L)$$, :'s1'), 'tester cannot mark submitted', 'only the owner');

select pg_temp.act_as('a2000000-0000-4000-8000-000000000001');
select public.mark_submitted(:'s1', 'CONF-1');
select pg_temp.check((select status = 'marked_submitted' and confirmation_number = 'CONF-1' from public.submissions where id = :'s1'), 'marked submitted');
select pg_temp.expect_error(format($$select public.mark_submitted(%L)$$, :'s1'), 'cannot mark twice', 'already done');
select public.reject_submission(:'s1', 'Wrong serial');
select pg_temp.check((select status from public.submissions where id = :'s1') = 'rejected', 'rejected');
select public.cancel_submission(:'s2', 'Mailed it');
select pg_temp.check((select status from public.submissions where id = :'s2') = 'cancelled', 'cancelled');

-- amendment: its report queues a new submission and replaces a still-queued one
select public.amend_test(:'t1', 'Serial fix') as t1b \gset
select pg_temp.act_as('a2000000-0000-4000-8000-000000000002');
select public.sign_test(:'t1b', (select s from sig));
select pg_temp.act_as('a2000000-0000-4000-8000-000000000001');
select public.approve_test(:'t1b', :'org' || '/' || :'t1b' || '/v1.pdf', :'generic');
select pg_temp.check((select status from public.submissions where test_id = :'t1b') = 'queued', 'amended report queued');

-- next_due_after
select pg_temp.check(app.next_due_after(date '2026-11-20', 2, 12) = date '2027-02-28', 'service month wins');
select pg_temp.check(app.next_due_after(date '2026-11-20', null, 12) = date '2027-11-30', 'no service month: same month next year');
select pg_temp.check(app.next_due_after(date '2026-11-20', 2, 6) = date '2027-05-31', 'six-month frequency');

-- jobs for what is due
update public.customers set auto_renew_annual_service = true;
reset role;
update public.assemblies set next_due_date = current_date + 10 where id = :'a2';
set role authenticated;
select pg_temp.act_as('a2000000-0000-4000-8000-000000000001');
update public.jobs set status = 'completed' where id = :'job_id';
select pg_temp.check((public.create_due_jobs(current_date + 30, true) ->> 'jobs_created')::int = 1, 'dry run counts one job');
select pg_temp.check((select count(*) from public.jobs) = 1, 'dry run creates nothing');
select public.create_due_jobs(current_date + 30, false);
select pg_temp.check((select status = 'confirmed' and source = 'auto_renew' from public.jobs where id <> :'job_id'), 'auto customer job confirmed');
select pg_temp.check((public.create_due_jobs(current_date + 30, false) ->> 'jobs_created')::int = 0, 'no duplicate job for an open one');
select pg_temp.act_as('a2000000-0000-4000-8000-000000000002');
select pg_temp.expect_error($$select public.create_due_jobs(current_date, false)$$, 'tester cannot create due jobs', 'only the owner');

reset role;
select app.daily_auto_renew();

-- default due date from the service month
select pg_temp.check(app.next_service_month_end(3, date '2026-11-30') = date '2027-03-31', 'past month: next year');
select pg_temp.check(app.next_service_month_end(11, date '2026-11-30') = date '2026-11-30', 'this month: end of this month');
select pg_temp.check(app.next_service_month_end(12, date '2026-11-30') = date '2026-12-31', 'next month');
insert into public.assemblies (organization_id, site_id, assembly_type, service_month)
values (:'org', :'site_id', 'DCVA', 6) returning next_due_date is not null as ok \gset
select pg_temp.check(:'ok'::boolean, 'new assembly with a service month gets a due date');
