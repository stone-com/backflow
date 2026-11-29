-- Row-level security tests for M-A Foundation.
-- Two organizations: A (owner A + tester A + tester A2) and B (owner B).
\set ON_ERROR_STOP 1

create or replace function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, false);
end $$;

create or replace function pg_temp.expect_error(p_sql text, p_label text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    return;
  end;
  raise exception 'FAIL (expected an error): %', p_label;
end $$;

create or replace function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL: %', p_label; end if;
end $$;

-- Setup as superuser ----------------------------------------------------------
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'owner-a@example.com'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'tester-a@example.com'),
  ('aaaaaaaa-0000-4000-8000-000000000003', 'tester-a2@example.com'),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'owner-b@example.com');

select app.create_organization_with_owner('Org A', 'aaaaaaaa-0000-4000-8000-000000000001', 'Owner A', 'owner-a@example.com');
select app.create_organization_with_owner('Org B', 'bbbbbbbb-0000-4000-8000-000000000001', 'Owner B', 'owner-b@example.com');

insert into public.profiles (id, organization_id, name, email, role)
select u.id, p.organization_id, u.email, u.email, 'tester'
from auth.users u, public.profiles p
where u.id in ('aaaaaaaa-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000003')
  and p.id = 'aaaaaaaa-0000-4000-8000-000000000001';

select app.seed_south_sound_purveyors(organization_id) from public.profiles where id = 'aaaaaaaa-0000-4000-8000-000000000001';

insert into public.test_kits (organization_id, user_id, make, serial_number, last_lab_verification_date)
select organization_id, id, 'Mid-West', 'KIT-' || left(id::text, 8), '2026-06-01'
from public.profiles where role = 'tester';

select id as org_a from public.organizations where name = 'Org A' \gset

-- Seed sanity ------------------------------------------------------------------
select pg_temp.check((select count(*) from public.pass_fail_thresholds) = 0, 'thresholds are seeded empty');
select pg_temp.check((select count(*) from public.purveyors) = 7, 'seven starter purveyors');
select pg_temp.check((select bool_and(not live_sending) from public.purveyor_settings), 'all purveyors start in test mode');
select pg_temp.check((select count(*) from public.assembly_types) = 8, 'eight assembly types');

-- Owner A ----------------------------------------------------------------------
set role authenticated;
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-000000000001');

select pg_temp.check((select count(*) from public.organizations) = 1, 'owner A sees only own org');
select pg_temp.check((select name from public.organizations) = 'Org A', 'owner A sees Org A');
select pg_temp.check((select count(*) from public.profiles) = 3, 'owner A sees 3 people in org A');
select pg_temp.check((select count(*) from public.test_kits) = 2, 'owner A sees all org kits');
select pg_temp.check((select count(*) from public.purveyors) = 7, 'owner A sees own purveyors');
select pg_temp.check((select count(*) from public.rule_sets) = 1, 'built-in WA rule set visible');
select pg_temp.check((select count(*) from public.report_templates) = 3, 'built-in templates visible');

update public.organizations set phone = '360-555-0100';
select pg_temp.check((select phone from public.organizations) = '360-555-0100', 'owner can edit org');

update public.purveyors set submission_email = 'reports@tumwater.example' where name = 'City of Tumwater';
select pg_temp.check((select submission_email from public.purveyors where name = 'City of Tumwater') = 'reports@tumwater.example', 'owner can edit purveyor');

insert into public.pass_fail_thresholds (organization_id, rule_set_id, assembly_type, reading_key, operator, value)
values (app.current_org_id(), '00000000-0000-4000-8000-000000000001', 'DCVA', 'cv1_held_psid', '>=', 1.0);
select pg_temp.check((select count(*) from public.pass_fail_thresholds) = 1, 'owner can add a threshold');

-- built-in rows are read-only even for the owner
update public.rule_sets set calibration_max_age_days = 9999;
update public.report_templates set name = 'hacked';
reset role;
select pg_temp.check((select calibration_max_age_days from public.rule_sets where organization_id is null) = 365, 'built-in rule set unchanged');
select pg_temp.check((select count(*) from public.report_templates where name = 'hacked') = 0, 'built-in templates unchanged');
set role authenticated;
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-000000000001');

select pg_temp.expect_error($$update public.profiles set role = 'tester' where id = auth.uid()$$, 'owner cannot demote self');
select pg_temp.expect_error($$update public.organizations set id = gen_random_uuid()$$, 'org id immutable via policy/fk');
select pg_temp.expect_error($$update public.test_kits set organization_id = '00000000-0000-4000-8000-0000000000ff'$$, 'organization_id cannot change');
select pg_temp.expect_error($$delete from public.purveyors$$, 'no hard deletes');

select pg_temp.check((select count(*) from public.audit_log) > 0, 'owner can read audit log');
select pg_temp.check((select count(*) from public.audit_log where entity = 'purveyors' and action = 'update') >= 1, 'purveyor edit was audited');
select pg_temp.check(
  (select actor_id from public.audit_log where entity = 'organizations' and action = 'update' order by id desc limit 1)
  = 'aaaaaaaa-0000-4000-8000-000000000001', 'audit log records the actor');
select pg_temp.expect_error($$insert into public.audit_log (action, entity) values ('x', 'y')$$, 'cannot write audit log directly');
select pg_temp.expect_error($$update public.audit_log set action = 'x'$$, 'cannot edit audit log');
select pg_temp.expect_error($$delete from public.audit_log$$, 'cannot delete audit log');

-- Tester A ---------------------------------------------------------------------
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-000000000002');

select pg_temp.check((select count(*) from public.test_kits) = 1, 'tester sees only own kit');
select pg_temp.check((select count(*) from public.audit_log) = 0, 'tester cannot read audit log');
select pg_temp.check((select count(*) from public.pass_fail_thresholds) = 1, 'tester can read thresholds');

update public.organizations set phone = '000';
update public.purveyors set submission_email = 'evil@example.com';
reset role;
select pg_temp.check((select phone from public.organizations where name = 'Org A') = '360-555-0100', 'tester cannot edit org');
select pg_temp.check((select count(*) from public.purveyors where submission_email = 'evil@example.com') = 0, 'tester cannot edit purveyors');
set role authenticated;
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-000000000002');

update public.profiles set bat_cert_number = 'BAT-1234', bat_cert_expiry = '2026-12-31' where id = auth.uid();
select pg_temp.check((select bat_cert_number from public.profiles where id = auth.uid()) = 'BAT-1234', 'tester can update own cert');
update public.profiles set bat_cert_number = 'NOPE' where id = 'aaaaaaaa-0000-4000-8000-000000000003';
select pg_temp.check((select bat_cert_number from public.profiles where id = 'aaaaaaaa-0000-4000-8000-000000000003') is null, 'tester cannot edit coworker');
select pg_temp.expect_error($$update public.profiles set role = 'owner' where id = auth.uid()$$, 'tester cannot promote self');
select pg_temp.expect_error($$update public.profiles set permissions = '{"can_view_all_customers":true}' where id = auth.uid()$$, 'tester cannot grant self permissions');

insert into public.test_kits (organization_id, user_id, make, serial_number)
values (app.current_org_id(), auth.uid(), 'Watts', 'KIT-NEW');
select pg_temp.check((select count(*) from public.test_kits) = 2, 'tester can add own kit');
select pg_temp.expect_error($$insert into public.test_kits (organization_id, user_id, make, serial_number)
  values (app.current_org_id(), 'aaaaaaaa-0000-4000-8000-000000000003', 'Watts', 'KIT-X')$$, 'tester cannot add kit for coworker');
select pg_temp.expect_error($$insert into public.pass_fail_thresholds (organization_id, rule_set_id, assembly_type, reading_key, operator, value)
  values (app.current_org_id(), '00000000-0000-4000-8000-000000000001', 'RPBA', 'relief_valve_opened_at_psid', '>=', 2.0)$$, 'tester cannot add thresholds');
select pg_temp.expect_error($$update public.purveyor_settings set live_sending = true returning 1/0$$, 'tester cannot switch purveyor live');

-- Owner B: sees nothing of org A -------------------------------------------------
select pg_temp.act_as('bbbbbbbb-0000-4000-8000-000000000001');
select pg_temp.check((select count(*) from public.purveyors) = 0, 'org B sees no org A purveyors');
select pg_temp.check((select count(*) from public.test_kits) = 0, 'org B sees no org A kits');
select pg_temp.check((select count(*) from public.profiles) = 1, 'org B sees only itself');
select pg_temp.check((select count(*) from public.audit_log where organization_id <> app.current_org_id()) = 0, 'org B sees no org A audit rows');
select pg_temp.expect_error(format($$insert into public.purveyors (organization_id, name) values (%L, 'x')$$, :'org_a'), 'org B cannot add purveyor to org A');
select pg_temp.expect_error(format($$insert into public.test_kits (organization_id, user_id, make, serial_number)
  values (%L, 'aaaaaaaa-0000-4000-8000-000000000002', 'x', 'x')$$, :'org_a'), 'org B cannot add kit to org A tester');
update public.organizations set name = 'pwned' where id = :'org_a';
reset role;
select pg_temp.check((select count(*) from public.organizations where name = 'pwned') = 0, 'org B cannot edit org A');

-- Anonymous: sees nothing --------------------------------------------------------
set role anon;
select pg_temp.expect_error($$select * from public.organizations$$, 'anon cannot read organizations');
reset role;

select 'foundation RLS: all checks passed' as result;
