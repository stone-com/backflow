-- M-D tests: approve, return, owner edit, amendment, reports, job completion.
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
  ('a1000000-0000-4000-8000-000000000001', 'owner-r@example.com'),
  ('a1000000-0000-4000-8000-000000000002', 'tester-r@example.com');
select app.bootstrap_organization('Org R', 'owner-r@example.com', 'Owner R');
insert into public.profiles (id, organization_id, name, email, role, bat_cert_number, bat_cert_expiry)
select 'a1000000-0000-4000-8000-000000000002', organization_id, 'Tester R', 'tester-r@example.com', 'tester', 'BAT-R', current_date + 100
from public.profiles where id = 'a1000000-0000-4000-8000-000000000001';
insert into public.test_kits (organization_id, user_id, make, serial_number, last_lab_verification_date, is_primary)
select organization_id, id, 'Mid-West', 'KIT-R', current_date - 30, true from public.profiles where id = 'a1000000-0000-4000-8000-000000000002';

set role authenticated;
select pg_temp.act_as('a1000000-0000-4000-8000-000000000001');
select public.import_records($json$[
  {"customer_name":"Rita Review","site_street":"9 Pine St","site_zip":"98503","assembly_type":"DCVA","serial_number":"R-1"},
  {"customer_name":"Rita Review","site_street":"9 Pine St","site_zip":"98503","assembly_type":"PVBA","serial_number":"R-2"}
]$json$::jsonb, 'r.csv', '{}', '{}', false);
select organization_id as org, id as site_id from public.sites limit 1 \gset
insert into public.jobs (organization_id, site_id, status, assigned_tester_id, scheduled_date)
values (:'org', :'site_id', 'confirmed', 'a1000000-0000-4000-8000-000000000002', current_date - 1) returning id as job_id \gset
insert into public.job_assemblies (organization_id, job_id, assembly_id) select :'org', :'job_id', id from public.assemblies;
select id as a1 from public.assemblies where serial_number = 'R-1' \gset
select id as a2 from public.assemblies where serial_number = 'R-2' \gset
select id as generic from public.report_templates where code = 'generic_wa' \gset

-- tester does and signs both tests
select pg_temp.act_as('a1000000-0000-4000-8000-000000000002');
select public.start_test(:'job_id', :'a1') as t1 \gset
select public.start_test(:'job_id', :'a2') as t2 \gset
update public.tests set test_date = current_date - 1, initial_result = 'pass', comments = 'ok' where id in (:'t1', :'t2');
select public.sign_test(:'t1', (select s from sig));
select public.sign_test(:'t2', (select s from sig));
select pg_temp.expect_error(format($$select public.approve_test(%L, %L, %L)$$, :'t1', :'org' || '/' || :'t1' || '/r.pdf', :'generic'), 'tester cannot approve', 'only the owner');
select pg_temp.expect_error(format($$select public.return_test(%L, 'x')$$, :'t1'), 'tester cannot return', 'only the owner');

-- owner: bad path, then approve t1
select pg_temp.act_as('a1000000-0000-4000-8000-000000000001');
select pg_temp.expect_error(format($$select public.approve_test(%L, 'elsewhere/r.pdf', %L)$$, :'t1', :'generic'), 'report path must be under org/test', 'must be stored');
select public.approve_test(:'t1', :'org' || '/' || :'t1' || '/v1.pdf', :'generic', 1234) as r1 \gset
select pg_temp.check((select review_status = 'approved' and locked and reviewed_by is not null from public.tests where id = :'t1'), 'approved and locked');
select pg_temp.check((select version = 1 and is_current and template_code = 'generic_wa' from public.reports where id = :'r1'), 'report v1 stored');
select pg_temp.check((select status from public.jobs where id = :'job_id') = 'confirmed', 'job not complete with one test still in review');
select pg_temp.expect_error(format($$select public.approve_test(%L, %L, %L)$$, :'t1', :'org' || '/' || :'t1' || '/v2.pdf', :'generic'), 'cannot approve twice', 'awaiting review');

-- owner edit: comment only -> stays awaiting review
select pg_temp.expect_error(format($$select public.owner_edit_test(%L, '{"comments":"x"}', '')$$, :'t2'), 'edit needs a note', 'note');
select pg_temp.expect_error(format($$select public.owner_edit_test(%L, '{"tester_id":null}', 'n')$$, :'t2'), 'cannot edit tester', 'can''t be edited');
select pg_temp.check(public.owner_edit_test(:'t2', '{"comments":"Typo fixed"}', 'fixed typo') = 'kept', 'comment edit keeps it in review');
select pg_temp.check((select comments = 'Typo fixed' and review_status = 'awaiting_review' and locked from public.tests where id = :'t2'), 'comment changed, still locked');
-- owner edit: result -> back to tester
select pg_temp.check(public.owner_edit_test(:'t2', '{"initial_result":"fail"}', 'reading says fail') = 'returned', 'result edit returns it');
select pg_temp.check((select review_status = 'returned' and not locked and review_notes like '%reading says fail%' from public.tests where id = :'t2'), 'returned with note');
select pg_temp.check((select count(*) from public.test_signatures where test_id = :'t2' and deleted_at is null) = 0, 'old signature set aside');

-- tester fixes and re-signs
select pg_temp.act_as('a1000000-0000-4000-8000-000000000002');
select pg_temp.expect_error(format($$update public.tests set review_notes = 'hidden' where id = %L$$, :'t2'), 'tester cannot change review notes');
update public.tests set initial_result = 'pass' where id = :'t2';
select public.sign_test(:'t2', (select s from sig));
select pg_temp.check((select review_status from public.tests where id = :'t2') = 'awaiting_review', 're-signed');

-- owner returns, tester re-signs, owner approves -> job completed
select pg_temp.act_as('a1000000-0000-4000-8000-000000000001');
select pg_temp.expect_error(format($$select public.return_test(%L, ' ')$$, :'t2'), 'return needs a comment', 'needs fixing');
select public.return_test(:'t2', 'Add line pressure');
select pg_temp.act_as('a1000000-0000-4000-8000-000000000002');
update public.tests set line_pressure_psi = 60 where id = :'t2';
select public.sign_test(:'t2', (select s from sig));
select pg_temp.act_as('a1000000-0000-4000-8000-000000000001');
select public.approve_test(:'t2', :'org' || '/' || :'t2' || '/v1.pdf', :'generic');
select pg_temp.check((select status from public.jobs where id = :'job_id') = 'completed', 'job completed when all tests approved and passing');

-- regenerate: v2, v1 no longer current
select public.regenerate_report(:'t1', :'org' || '/' || :'t1' || '/v2.pdf', :'generic', null, 'logo added') as r2 \gset
select pg_temp.check((select version from public.reports where id = :'r2') = 2, 'regenerated as v2');
select pg_temp.check((select count(*) from public.reports where test_id = :'t1' and is_current) = 1, 'one current report');

-- amendment
select public.amend_test(:'t1', 'Wrong serial on report') as t1b \gset
select pg_temp.check((select amended_by_test_id from public.tests where id = :'t1') = :'t1b'::uuid, 'original links to amendment');
select pg_temp.check((select review_status = 'returned' and amended_from_test_id = :'t1'::uuid and not locked from public.tests where id = :'t1b'), 'amendment goes to tester');
select pg_temp.check((select review_status from public.tests where id = :'t1') = 'approved', 'original unchanged');
select pg_temp.expect_error(format($$select public.amend_test(%L, 'again')$$, :'t1'), 'only one amendment at a time', 'already has');
select pg_temp.act_as('a1000000-0000-4000-8000-000000000002');
select pg_temp.check(public.start_test(:'job_id', :'a1') = :'t1b'::uuid, 'tester opening the assembly lands on the amendment');
select public.sign_test(:'t1b', (select s from sig));
select pg_temp.act_as('a1000000-0000-4000-8000-000000000001');
select public.approve_test(:'t1b', :'org' || '/' || :'t1b' || '/v1.pdf', :'generic') as r3 \gset
select pg_temp.check((select amended_from_report_id from public.reports where id = :'r3') = :'r2'::uuid, 'amended report links to the original''s current report');
select pg_temp.check((select count(*) from public.reports where test_id in (:'t1', :'t1b') and is_current) = 1, 'only the amended report is current');
select pg_temp.check((select status from public.jobs where id = :'job_id') = 'completed', 'job still completed after amendment');

-- tester sees reports of own tests; cannot insert reports directly
select pg_temp.act_as('a1000000-0000-4000-8000-000000000002');
select pg_temp.check((select count(*) from public.reports) = 4, 'tester sees reports of own tests');
select pg_temp.expect_error(format($$insert into public.reports (organization_id, test_id, template_code, storage_path) values (%L, %L, 'x', 'y')$$, :'org', :'t1'), 'no direct report inserts');

reset role;
