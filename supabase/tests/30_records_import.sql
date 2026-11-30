-- M-B tests: records RLS, import (dry run, commit, duplicates, rollback), search, replacement.
\set ON_ERROR_STOP 1

create or replace function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, false);
end $$;
create or replace function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin if not coalesce(p_ok, false) then raise exception 'FAIL: %', p_label; end if; end $$;
create or replace function pg_temp.expect_error(p_sql text, p_label text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then return; end;
  raise exception 'FAIL (expected an error): %', p_label;
end $$;

insert into auth.users (id, email) values
  ('d0000000-0000-4000-8000-000000000001', 'owner-m@example.com'),
  ('d0000000-0000-4000-8000-000000000002', 'tester-m@example.com'),
  ('e0000000-0000-4000-8000-000000000001', 'owner-other@example.com');
select app.bootstrap_organization('Org M', 'owner-m@example.com', 'Owner M');
select app.bootstrap_organization('Org Other', 'owner-other@example.com', 'Owner Other');
insert into public.profiles (id, organization_id, name, email, role)
select 'd0000000-0000-4000-8000-000000000002', organization_id, 'Tester M', 'tester-m@example.com', 'tester'
from public.profiles where id = 'd0000000-0000-4000-8000-000000000001';

set role authenticated;
select pg_temp.act_as('d0000000-0000-4000-8000-000000000001');

-- Rows: two assemblies at one site, one at a second site of the same customer (Auto),
-- a commercial site with a purveyor short name, and two bad rows.
create temp table rows as select $json$[
  {"customer_name":"Jane Smith","phone":"(360) 555-0101","email":"jane@example.com","site_street":"123 N Main Street","site_city":"Lacey","site_zip":"98503",
   "purveyor_name":"Lacey","assembly_type":"DCVA","manufacturer":"Watts","model":"007","serial_number":"ABC123","size":"3/4",
   "location":"Front yard by meter","service_month":"2","legacy_status_flag":"Feb","last_test_date":"2025-02-14","last_test_result":"pass","_raw":{"Name":"Jane Smith"}},
  {"customer_name":"jane smith","site_street":"123 Main St.","site_zip":"98503","assembly_type":"RPBA","serial_number":"RP-9","auto_renew":"true"},
  {"customer_name":"Jane Smith","site_street":"77 Oak Ave","site_city":"Olympia","assembly_type":"PVBA","serial_number":"PV-1"},
  {"customer_name":"Acme Storage LLC","site_street":"9 Industrial Way","site_class":"commercial","purveyor_name":"Thurston PUD","assembly_type":"dcda","serial_number":"DD-77","meter_numbers":"M-5566"},
  {"customer_name":"","site_street":"1 Nowhere Rd","assembly_type":"DCVA"},
  {"customer_name":"Bad Type","site_street":"2 Nowhere Rd","assembly_type":"XYZ","service_month":"13"}
]$json$::jsonb as j;

-- Dry run writes nothing
select public.import_records((select j from rows), 'test.xlsx', '{}', '{}', true) as r \gset dry_
select pg_temp.check((:'dry_r'::jsonb -> 'summary' ->> 'rows_ok')::int = 4, 'dry run: 4 good rows');
select pg_temp.check((:'dry_r'::jsonb -> 'summary' ->> 'rows_error')::int = 2, 'dry run: 2 error rows');
select pg_temp.check((:'dry_r'::jsonb -> 'summary' ->> 'customers_created')::int = 2, 'dry run: 2 customers');
select pg_temp.check((:'dry_r'::jsonb ->> 'batch_id') is null, 'dry run has no batch');
select pg_temp.check((select count(*) from public.customers) = 0, 'dry run created no customers');
select pg_temp.check((select count(*) from public.import_batches) = 0, 'dry run left no batch');

-- Commit
select public.import_records((select j from rows), 'test.xlsx', '{}', '{}', false) as r \gset c1_
select pg_temp.check((select count(*) from public.customers) = 2, 'two customers (name match is case-insensitive)');
select pg_temp.check((select count(*) from public.sites) = 3, 'three sites (123 N Main Street = 123 Main St.)');
select pg_temp.check((select count(*) from public.assemblies) = 4, 'four assemblies');
select pg_temp.check((select count(*) from public.legacy_test_records) = 1, 'one history record');
select pg_temp.check((select raw ->> 'Name' from public.legacy_test_records) = 'Jane Smith', 'raw row kept');
select pg_temp.check((select import_raw ->> 'Name' from public.assemblies where serial_number = 'ABC123') = 'Jane Smith', 'raw row kept on assembly');
select pg_temp.check((select auto_renew_annual_service from public.customers where name = 'Jane Smith'), 'Auto flag set on customer');
select pg_temp.check((select site_class from public.sites where street = '9 Industrial Way') = 'commercial', 'commercial site');
select pg_temp.check((select p.name from public.sites s join public.purveyors p on p.id = s.purveyor_id where s.street = '123 N Main Street') = 'City of Lacey', 'purveyor short name matched');
select pg_temp.check((select assembly_type from public.assemblies where serial_number = 'DD-77') = 'DCDA', 'type upper-cased');
select pg_temp.check((select service_month from public.assemblies where serial_number = 'ABC123') = 2, 'service month');
select pg_temp.check((:'c1_r'::jsonb -> 'rows' -> 4 ->> 'status') = 'error', 'row 5 error reported');
select pg_temp.check((:'c1_r'::jsonb -> 'rows' -> 5 -> 'messages') ? 'Service month "13" is not 1-12.', 'row 6 month error');

-- Re-import with skip: nothing new
select public.import_records((select j from rows), 'again.xlsx', '{}', '{"on_duplicate":"skip"}', false) as r \gset c2_
select pg_temp.check((:'c2_r'::jsonb -> 'summary' ->> 'rows_skipped')::int = 4, 're-import skips 4 duplicates');
select pg_temp.check((select count(*) from public.assemblies) = 4, 'still four assemblies');

-- Fill blanks: adds a missing manufacturer, rollback restores it
select public.import_records('[{"customer_name":"Jane Smith","site_street":"77 Oak Ave","assembly_type":"PVBA","serial_number":"PV-1","manufacturer":"Febco"}]'::jsonb,
  'fill.xlsx', '{}', '{"on_duplicate":"fill_blanks"}', false) as r \gset c3_
select pg_temp.check((select manufacturer from public.assemblies where serial_number = 'PV-1') = 'Febco', 'fill_blanks filled manufacturer');
select public.rollback_import((:'c3_r'::jsonb ->> 'batch_id')::uuid);
select pg_temp.check((select manufacturer from public.assemblies where serial_number = 'PV-1') is null, 'rollback restored blank manufacturer');

-- Search (owner)
select pg_temp.check(exists (select 1 from public.search_records('abc1') where kind = 'assembly'), 'search by serial');
select pg_temp.check(exists (select 1 from public.search_records('360-555-0101') where kind = 'customer'), 'search by phone digits');
select pg_temp.check(exists (select 1 from public.search_records('main st') where kind = 'site'), 'search by address');
select pg_temp.check(exists (select 1 from public.search_records('M-5566') where kind = 'site'), 'search by meter');
select pg_temp.check(exists (select 1 from public.search_records('acme') where kind = 'customer'), 'search by name');

-- Replacement keeps history and links both ways
select public.replace_assembly((select id from public.assemblies where serial_number = 'ABC123'),
  '{"manufacturer":"Zurn","model":"350","serial_number":"NEW-1","install_date":"2026-11-01"}') as new_id \gset
select pg_temp.check((select status from public.assemblies where serial_number = 'ABC123') = 'replaced', 'old marked replaced');
select pg_temp.check((select old_serial_number from public.assemblies where id = :'new_id') = 'ABC123', 'old serial carried');
select pg_temp.check((select replaced_by_assembly_id from public.assemblies where serial_number = 'ABC123') = :'new_id'::uuid, 'linked both ways');
select pg_temp.expect_error($$select public.replace_assembly((select id from public.assemblies where serial_number = 'ABC123'), '{}')$$, 'cannot replace twice');

-- Tester without permission sees nothing and cannot import ------------------------
select pg_temp.act_as('d0000000-0000-4000-8000-000000000002');
select pg_temp.check((select count(*) from public.customers) = 0, 'tester without permission sees no customers');
select pg_temp.check((select count(*) from public.search_records('jane')) = 0, 'tester search sees nothing');
select pg_temp.expect_error($$select public.import_records('[]', null, '{}', '{}', false)$$, 'tester cannot import');
select pg_temp.expect_error($$insert into public.customers (name) values ('x')$$, 'tester cannot add customers');

-- With can_view_all_customers: sees and can correct assemblies, still can't delete or add customers
reset role;
select pg_temp.act_as('d0000000-0000-4000-8000-000000000001');  -- the owner grants the permission
update public.profiles set permissions = '{"can_view_all_customers": true}' where id = 'd0000000-0000-4000-8000-000000000002';
set role authenticated;
select pg_temp.act_as('d0000000-0000-4000-8000-000000000002');
select pg_temp.check((select count(*) from public.customers) = 2, 'permitted tester sees customers');
update public.assemblies set location = 'Behind garage' where serial_number = 'RP-9';
select pg_temp.check((select location from public.assemblies where serial_number = 'RP-9') = 'Behind garage', 'tester corrected assembly');
select pg_temp.expect_error($$update public.assemblies set deleted_at = now() where serial_number = 'RP-9'$$, 'tester cannot delete assembly');
select pg_temp.expect_error($$insert into public.customers (name) values ('x')$$, 'permitted tester still cannot add customers');
update public.customers set name = 'Hacked' where name = 'Jane Smith';
reset role;
select pg_temp.check((select count(*) from public.customers where name = 'Hacked') = 0, 'tester cannot edit customers');
select pg_temp.check((select count(*) from public.audit_log where entity = 'assemblies' and actor_id = 'd0000000-0000-4000-8000-000000000002') = 1, 'tester edit audited');

-- Other organization sees nothing and cannot attach to our records ------------------
set role authenticated;
select pg_temp.act_as('e0000000-0000-4000-8000-000000000001');
select pg_temp.check((select count(*) from public.customers) = 0, 'other org sees no customers');
select pg_temp.check((select count(*) from public.search_records('a')) = 0, 'other org search empty');
reset role;
select id as foreign_customer from public.customers where name = 'Jane Smith' \gset
set role authenticated;
select pg_temp.act_as('e0000000-0000-4000-8000-000000000001');
select pg_temp.expect_error(format($$insert into public.sites (customer_id, street) values (%L, 'x')$$, :'foreign_customer'), 'cannot attach site to another org customer');

-- Rollback of the first import removes its records -----------------------------------
select pg_temp.act_as('d0000000-0000-4000-8000-000000000001');
select public.rollback_import((:'c1_r'::jsonb ->> 'batch_id')::uuid);
reset role;
select pg_temp.check((select count(*) from public.customers where deleted_at is null and organization_id = (select organization_id from public.profiles where id = 'd0000000-0000-4000-8000-000000000001')) = 0, 'rollback removed customers');
select pg_temp.check((select count(*) from public.assemblies where deleted_at is null and serial_number = 'ABC123') = 0, 'rollback removed assemblies');
select pg_temp.check((select status from public.import_batches where id = (:'c1_r'::jsonb ->> 'batch_id')::uuid) = 'rolled_back', 'batch marked rolled back');
set role authenticated;
select pg_temp.act_as('d0000000-0000-4000-8000-000000000001');
select pg_temp.expect_error(format($$select public.rollback_import(%L)$$, :'c1_r'::jsonb ->> 'batch_id'), 'cannot roll back twice');
reset role;
