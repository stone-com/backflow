-- M-D Approval + reports: the owner's review of signed tests (approve, edit with a note, return to tester),
-- amendments of approved tests, and the stored PDF report versions (spec 3.3, 6.2, M8).
-- PDFs are rendered by the app from the templates (src/lib/report) and stored in the private "reports" bucket:
--   reports/<org_id>/<test_id>/<file>.pdf

alter table public.tests add column amended_by_test_id uuid references public.tests(id);

-- ---------------------------------------------------------------------------
-- Reports (one row per PDF version of a test)
-- ---------------------------------------------------------------------------
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  test_id uuid not null references public.tests(id),
  template_id uuid references public.report_templates(id),
  template_code text not null,
  version int not null default 1,
  storage_path text not null,
  file_size int,
  generated_at timestamptz not null default now(),
  generated_by uuid references public.profiles(id),
  amended_from_report_id uuid references public.reports(id),
  is_current boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  unique (test_id, version)
);
create index reports_test_idx on public.reports(test_id);
create index reports_current_idx on public.reports(organization_id) where is_current and deleted_at is null;
select app.track_table('public.reports');

alter table public.reports enable row level security;
revoke all on public.reports from anon, authenticated;
grant select on public.reports to authenticated;
grant all on public.reports to service_role;
-- Owner: all. Tester: reports of tests they can see. Written only by the functions below.
create policy reports_read on public.reports for select to authenticated
  using (organization_id = app.current_org_id() and deleted_at is null
         and (app.is_owner() or test_id in (select id from public.tests)));

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function app.require_owner() returns void language plpgsql stable as $$
begin
  if not app.is_owner() then raise exception 'Only the owner can do this' using errcode = '42501'; end if;
end $$;

create or replace function app.check_report_path(p_test public.tests, p_path text) returns void
language plpgsql immutable as $$
begin
  if p_path is null or p_path not like p_test.organization_id::text || '/' || p_test.id::text || '/%.pdf' then
    raise exception 'Report file must be stored under %/%/', p_test.organization_id, p_test.id;
  end if;
end $$;

-- Store a new PDF version of an approved test; earlier versions stay, marked not current.
create or replace function app.add_report(p_test public.tests, p_path text, p_template uuid, p_size int, p_notes text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; v_version int; v_code text; v_prev uuid;
begin
  perform app.check_report_path(p_test, p_path);
  select code into v_code from public.report_templates where id = p_template
    and (organization_id is null or organization_id = p_test.organization_id);
  if v_code is null then raise exception 'Unknown report template'; end if;
  select coalesce(max(version), 0) + 1 into v_version from public.reports where test_id = p_test.id;
  -- an amended test's first report replaces the original test's current report
  select id into v_prev from public.reports
  where test_id = coalesce(case when v_version = 1 then p_test.amended_from_test_id end, p_test.id) and is_current and deleted_at is null
  order by version desc limit 1;
  update public.reports set is_current = false
  where is_current and test_id in (p_test.id, coalesce(p_test.amended_from_test_id, p_test.id));
  insert into public.reports (organization_id, test_id, template_id, template_code, version, storage_path, file_size,
    generated_by, amended_from_report_id, notes)
  values (p_test.organization_id, p_test.id, p_template, v_code, v_version, p_path, p_size, auth.uid(), v_prev, p_notes)
  returning id into v_id;
  return v_id;
end $$;

-- A job is completed once every active assembly on it has an approved, passing test.
create or replace function app.refresh_job_after_review(p_job uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_open int; v_failed int;
begin
  select count(*) filter (where t.id is null or t.review_status <> 'approved'),
         count(*) filter (where t.review_status = 'approved' and t.overall_result = 'fail')
  into v_open, v_failed
  from public.job_assemblies ja
  join public.assemblies a on a.id = ja.assembly_id and a.status = 'active' and a.deleted_at is null
  left join lateral (
    select * from public.tests t where t.job_id = ja.job_id and t.assembly_id = ja.assembly_id
      and t.deleted_at is null and t.amended_by_test_id is null
    order by t.created_at desc limit 1
  ) t on true
  where ja.job_id = p_job and ja.deleted_at is null;
  if v_open = 0 then
    update public.jobs set status = case when v_failed > 0 then 'needs_retest' else 'completed' end
    where id = p_job and status not in ('cancelled');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Approve (spec 6.2 step 4). The PDF is uploaded first; approval and the report row are one transaction.
-- ---------------------------------------------------------------------------
create or replace function public.approve_test(p_test uuid, p_report_path text, p_template uuid, p_file_size int default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.tests; v_report uuid;
begin
  perform app.require_owner();
  select * into t from public.tests where id = p_test and organization_id = app.current_org_id() and deleted_at is null for update;
  if not found then raise exception 'Test not found'; end if;
  if t.review_status <> 'awaiting_review' then raise exception 'Only a signed test awaiting review can be approved'; end if;

  perform set_config('app.system_write', 'on', true);
  update public.tests set review_status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), locked = true
  where id = p_test returning * into t;
  v_report := app.add_report(t, p_report_path, p_template, p_file_size, null);
  perform app.refresh_job_after_review(t.job_id);
  perform set_config('app.system_write', 'off', true);
  perform app.log_event('approve', 'tests', p_test, jsonb_build_object('report_id', v_report));
  return v_report;
end $$;

-- A new PDF for an already approved test (e.g. company details or template changed). Earlier versions are kept.
create or replace function public.regenerate_report(p_test uuid, p_report_path text, p_template uuid, p_file_size int default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.tests; v_report uuid;
begin
  perform app.require_owner();
  select * into t from public.tests where id = p_test and organization_id = app.current_org_id() and deleted_at is null;
  if not found then raise exception 'Test not found'; end if;
  if t.review_status <> 'approved' then raise exception 'Only an approved test has a report'; end if;
  v_report := app.add_report(t, p_report_path, p_template, p_file_size, p_note);
  perform app.log_event('regenerate_report', 'tests', p_test, jsonb_build_object('report_id', v_report, 'note', p_note));
  return v_report;
end $$;

-- ---------------------------------------------------------------------------
-- Return to tester with a comment: unlocks the test; the tester fixes it and signs again.
-- ---------------------------------------------------------------------------
create or replace function app.reopen_test(p_test uuid, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform set_config('app.system_write', 'on', true);
  update public.tests set review_status = 'returned', locked = false, signed_at = null, review_notes = p_note,
    reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_test;
  update public.test_signatures set deleted_at = now() where test_id = p_test and deleted_at is null;
  perform set_config('app.system_write', 'off', true);
end $$;

create or replace function public.return_test(p_test uuid, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.tests;
begin
  perform app.require_owner();
  if p_note is null or btrim(p_note) = '' then raise exception 'Say what needs fixing'; end if;
  select * into t from public.tests where id = p_test and organization_id = app.current_org_id() and deleted_at is null for update;
  if not found then raise exception 'Test not found'; end if;
  if t.review_status <> 'awaiting_review' then raise exception 'Only a signed test awaiting review can be returned'; end if;
  perform app.reopen_test(p_test, p_note);
  perform app.log_event('return_to_tester', 'tests', p_test, jsonb_build_object('note', p_note));
end $$;

-- ---------------------------------------------------------------------------
-- Owner edit with a note (spec 3.3). The audit trigger keeps before/after.
-- If readings, results, kit or date change, the test goes back to the tester to sign again.
-- ---------------------------------------------------------------------------
create or replace function public.owner_edit_test(p_test uuid, p_changes jsonb, p_note text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.tests; n public.tests;
  v_allowed text[] := array['test_time', 'reason', 'line_pressure_psi', 'shutoff_1_status', 'shutoff_2_status',
    'relief_valve_exercised', 'shutoff_closed_on_arrival', 'service_restored', 'rp_air_gap_ok', 'detector_meter_reading',
    'detector_meter_unit', 'comments', 'confined_space', 'repair_description', 'repaired_by', 'repair_date',
    'held_backpressure', 'buffer',
    -- these send the test back for re-signing:
    'initial_readings', 'initial_result', 'final_readings', 'final_result', 'repaired', 'could_not_repair', 'test_date', 'test_kit_id'];
  v_resign text[] := array['initial_readings', 'initial_result', 'final_readings', 'final_result', 'repaired',
    'could_not_repair', 'test_date', 'test_kit_id'];
  v_bad text; v_changed text[]; v_outcome text;
begin
  perform app.require_owner();
  if p_note is null or btrim(p_note) = '' then raise exception 'Add a note saying why'; end if;
  select * into t from public.tests where id = p_test and organization_id = app.current_org_id() and deleted_at is null for update;
  if not found then raise exception 'Test not found'; end if;
  if t.review_status <> 'awaiting_review' then raise exception 'Only a signed test awaiting review can be edited'; end if;
  select k into v_bad from jsonb_object_keys(p_changes) k where k <> all (v_allowed) limit 1;
  if v_bad is not null then raise exception 'Field % can''t be edited here', v_bad; end if;

  n := jsonb_populate_record(t, p_changes);
  select array_agg(k) into v_changed from jsonb_object_keys(p_changes) k
  where (to_jsonb(n) -> k) is distinct from (to_jsonb(t) -> k);
  if v_changed is null then return 'unchanged'; end if;

  perform set_config('app.system_write', 'on', true);
  update public.tests set
    test_time = n.test_time, reason = n.reason, line_pressure_psi = n.line_pressure_psi,
    shutoff_1_status = n.shutoff_1_status, shutoff_2_status = n.shutoff_2_status,
    relief_valve_exercised = n.relief_valve_exercised, shutoff_closed_on_arrival = n.shutoff_closed_on_arrival,
    service_restored = n.service_restored, rp_air_gap_ok = n.rp_air_gap_ok,
    detector_meter_reading = n.detector_meter_reading, detector_meter_unit = n.detector_meter_unit,
    comments = n.comments, confined_space = n.confined_space, repair_description = n.repair_description,
    repaired_by = n.repaired_by, repair_date = n.repair_date, held_backpressure = n.held_backpressure, buffer = n.buffer,
    initial_readings = n.initial_readings, initial_result = n.initial_result, final_readings = n.final_readings,
    final_result = n.final_result, repaired = n.repaired, could_not_repair = n.could_not_repair,
    test_date = n.test_date, test_kit_id = n.test_kit_id,
    review_notes = concat_ws(E'\n', t.review_notes, 'Owner edit: ' || p_note)
  where id = p_test;
  perform set_config('app.system_write', 'off', true);

  if v_changed && v_resign then
    perform app.reopen_test(p_test, 'Owner changed ' || array_to_string(v_changed, ', ') || ': ' || p_note);
    v_outcome := 'returned';
  else
    v_outcome := 'kept';
  end if;
  perform app.log_event('owner_edit', 'tests', p_test, jsonb_build_object('note', p_note, 'fields', v_changed, 'outcome', v_outcome));
  return v_outcome;
end $$;

-- ---------------------------------------------------------------------------
-- Amendment of an approved test: a linked copy goes back to the tester to correct and sign.
-- When approved, its report replaces the original's (amended_from_report_id). The original stays as it was.
-- ---------------------------------------------------------------------------
create or replace function public.amend_test(p_test uuid, p_note text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.tests; v_new uuid;
begin
  perform app.require_owner();
  if p_note is null or btrim(p_note) = '' then raise exception 'Say what needs correcting'; end if;
  select * into t from public.tests where id = p_test and organization_id = app.current_org_id() and deleted_at is null for update;
  if not found then raise exception 'Test not found'; end if;
  if t.review_status <> 'approved' then raise exception 'Only an approved test can be amended'; end if;
  if t.amended_by_test_id is not null then raise exception 'This test already has an amendment'; end if;

  perform set_config('app.system_write', 'on', true);
  insert into public.tests (organization_id, job_id, assembly_id, tester_id, test_kit_id, reason, test_date, test_time,
    initial_readings, initial_result, repaired, repairs, repair_description, repaired_by, repair_date, repair_time,
    could_not_repair, final_readings, final_result, final_tester_id, final_test_kit_id, line_pressure_psi, held_backpressure,
    buffer, shutoff_1_status, shutoff_2_status, relief_valve_exercised, shutoff_closed_on_arrival, service_restored,
    rp_air_gap_ok, detector_meter_reading, detector_meter_unit, comments, confined_space, warnings,
    review_status, review_notes, reviewed_by, reviewed_at, amended_from_test_id)
  select organization_id, job_id, assembly_id, tester_id, test_kit_id, reason, test_date, test_time,
    initial_readings, initial_result, repaired, repairs, repair_description, repaired_by, repair_date, repair_time,
    could_not_repair, final_readings, final_result, final_tester_id, final_test_kit_id, line_pressure_psi, held_backpressure,
    buffer, shutoff_1_status, shutoff_2_status, relief_valve_exercised, shutoff_closed_on_arrival, service_restored,
    rp_air_gap_ok, detector_meter_reading, detector_meter_unit, comments, confined_space, warnings,
    'returned', 'Amendment: ' || p_note, auth.uid(), now(), id
  from public.tests where id = p_test
  returning id into v_new;
  update public.tests set amended_by_test_id = v_new where id = p_test;
  perform set_config('app.system_write', 'off', true);
  perform app.log_event('amend', 'tests', p_test, jsonb_build_object('amendment_id', v_new, 'note', p_note));
  return v_new;
end $$;

revoke execute on function public.approve_test(uuid, text, uuid, int), public.regenerate_report(uuid, text, uuid, int, text),
  public.return_test(uuid, text), public.owner_edit_test(uuid, jsonb, text), public.amend_test(uuid, text) from public, anon;
grant execute on function public.approve_test(uuid, text, uuid, int), public.regenerate_report(uuid, text, uuid, int, text),
  public.return_test(uuid, text), public.owner_edit_test(uuid, jsonb, text), public.amend_test(uuid, text) to authenticated;

-- amended_by_test_id is set only by amend_test
create or replace function app.guard_test_write() returns trigger
language plpgsql as $$
declare protected text[] := array['review_status', 'locked', 'signed_at', 'signer_name', 'cert_number_snapshot',
  'cert_expiry_snapshot', 'kit_snapshot', 'final_kit_snapshot', 'assembly_snapshot', 'reviewed_by', 'reviewed_at',
  'overall_result', 'amended_from_test_id', 'amended_by_test_id', 'tester_id', 'job_id', 'assembly_id', 'review_notes'];
  k text;
begin
  if app.system_write() then return new; end if;
  if tg_op = 'UPDATE' then
    if old.locked then raise exception 'This test is signed and can''t be changed' using errcode = '42501'; end if;
    foreach k in array protected loop
      if (to_jsonb(new) -> k) is distinct from (to_jsonb(old) -> k) then
        raise exception 'Field % can only be changed by signing or review', k using errcode = '42501';
      end if;
    end loop;
  end if;
  return new;
end $$;

-- Testers insert drafts only; amendments and their notes come from amend_test.
drop policy tests_insert on public.tests;
create policy tests_insert on public.tests for insert to authenticated
  with check (organization_id = app.current_org_id() and tester_id = auth.uid()
              and review_status = 'draft' and not locked and signed_at is null
              and amended_from_test_id is null and amended_by_test_id is null and review_notes is null
              and (app.is_owner() or job_id in (select app.my_job_ids())));

-- ---------------------------------------------------------------------------
-- Storage: reports bucket
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('reports', 'reports', false, 20971520, array['application/pdf'])
    on conflict (id) do nothing;
    execute $p$
      create policy "read reports of visible tests" on storage.objects for select to authenticated
        using (bucket_id = 'reports'
               and (storage.foldername(name))[1] = app.current_org_id()::text
               and (app.is_owner() or (storage.foldername(name))[2] in (select id::text from public.tests)))
    $p$;
    execute $p$
      create policy "owner writes reports" on storage.objects for insert to authenticated
        with check (bucket_id = 'reports' and app.is_owner()
               and (storage.foldername(name))[1] = app.current_org_id()::text)
    $p$;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- start_test resumes the newest test in an amendment chain (the one not yet superseded),
-- so a tester opening the assembly on the job lands on the amendment they need to fix.
-- ---------------------------------------------------------------------------
create or replace function public.start_test(p_job uuid, p_assembly uuid) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_id uuid; v_job public.jobs; v_asm public.assemblies; v_kit uuid; v_site public.sites;
begin
  select id into v_id from public.tests
  where job_id = p_job and assembly_id = p_assembly and deleted_at is null and amended_by_test_id is null
  order by created_at desc limit 1;
  if v_id is not null then return v_id; end if;

  select * into v_job from public.jobs where id = p_job and deleted_at is null;
  if not found then raise exception 'Job not found'; end if;
  select * into v_asm from public.assemblies where id = p_assembly and deleted_at is null;
  if not found then raise exception 'Assembly not found'; end if;
  select * into v_site from public.sites where id = v_job.site_id;

  -- the assembly joins the job if it wasn't listed (e.g. a new or replacement assembly found on site)
  if not exists (select 1 from public.job_assemblies where job_id = p_job and assembly_id = p_assembly and deleted_at is null) then
    insert into public.job_assemblies (organization_id, job_id, assembly_id) values (v_job.organization_id, p_job, p_assembly);
  end if;

  select id into v_kit from public.test_kits
  where user_id = auth.uid() and active and deleted_at is null
  order by is_primary desc, last_lab_verification_date desc nulls last limit 1;

  insert into public.tests (organization_id, job_id, assembly_id, tester_id, test_kit_id, reason, confined_space)
  values (v_job.organization_id, p_job, p_assembly, auth.uid(), v_kit,
    case when v_job.job_type = 'repair' then 'repair' when v_job.job_type = 'retest' then 'retest'
         when v_asm.installation_status in ('new', 'replacement') and v_asm.created_at > now() - interval '90 days' then 'new_install'
         else 'annual' end,
    coalesce(v_site.confined_space, false))
  returning id into v_id;
  return v_id;
end $$;

