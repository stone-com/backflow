-- M-C Field test: jobs (visits), tests, signatures, photos.
-- Testers now see the customers, sites and assemblies on jobs assigned to them (spec 3.1).
-- Conventions as before: organization_id + RLS, row meta + audit triggers, soft delete.

-- ---------------------------------------------------------------------------
-- Jobs
-- ---------------------------------------------------------------------------
create sequence public.job_number_seq start 1001;

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  site_id uuid not null references public.sites(id),
  job_number text,                    -- human-readable; set from a sequence when blank
  legacy_job_number text,             -- Old Job Tracker job #
  job_type text not null default 'backflow_test' references public.job_types(code),
  status text not null default 'due'
    check (status in ('due', 'contacted', 'scheduled', 'confirmed', 'completed', 'needs_retest', 'cancelled')),
  assigned_tester_id uuid references public.profiles(id),
  scheduled_date date,
  target_month date,                  -- first day of the month the visit is planned for, when there is no exact date
  window_start time,
  window_end time,
  stop_order int,                     -- order on the tester's day (set by hand in the MVP; routing in Phase 2)
  confirmed_by text,
  confirmed_at timestamptz,
  source text not null default 'manual'
    check (source in ('manual', 'auto_renew', 'reminder_booking', 'purveyor_due_list', 'import')),
  legacy_flag text,                   -- the printed-list flag this job was created from
  arrival_note text,
  estimated_minutes int,
  arrived_at timestamptz,
  left_at timestamptz,
  invoice_id uuid,                    -- Phase 2b
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  check (window_end is null or window_start is null or window_end >= window_start)
);
create index jobs_site_idx on public.jobs(site_id);
create index jobs_day_idx on public.jobs(organization_id, assigned_tester_id, scheduled_date) where deleted_at is null;
create index jobs_status_idx on public.jobs(organization_id, status) where deleted_at is null;
select app.track_table('public.jobs');

create or replace function app.set_job_number() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.job_number is null or btrim(new.job_number) = '' then
    new.job_number := coalesce(nullif(btrim(new.legacy_job_number), ''), nextval('public.job_number_seq')::text);
  end if;
  return new;
end $$;
create trigger a_set_job_number before insert on public.jobs for each row execute function app.set_job_number();

-- Assemblies to test on a job
create table public.job_assemblies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  job_id uuid not null references public.jobs(id),
  assembly_id uuid not null references public.assemblies(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
create unique index job_assemblies_unique on public.job_assemblies(job_id, assembly_id) where deleted_at is null;
create index job_assemblies_assembly_idx on public.job_assemblies(assembly_id);
select app.track_table('public.job_assemblies');

-- ---------------------------------------------------------------------------
-- Tests (one per assembly per visit). Field set: spec 7.2 "Test" and 7.3.
-- Readings are JSON keyed as in src/lib/readings.ts (e.g. cv1_held_psid, cv1_leaked).
-- ---------------------------------------------------------------------------
create table public.tests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  job_id uuid not null references public.jobs(id),
  assembly_id uuid not null references public.assemblies(id),
  tester_id uuid not null references public.profiles(id),
  test_kit_id uuid references public.test_kits(id),
  reason text not null default 'annual' check (reason in ('annual', 'new_install', 'repair', 'relocation', 'retest')),
  test_date date not null default ((now() at time zone 'America/Los_Angeles')::date),
  test_time time,
  assembly_snapshot jsonb not null default '{}'::jsonb,   -- assembly details as they were when signed
  initial_readings jsonb not null default '{}'::jsonb,
  initial_result text check (initial_result in ('pass', 'fail')),
  repaired boolean not null default false,
  repairs jsonb not null default '{}'::jsonb,             -- {"components":{"cv1":{"cleaned":true,"replaced":false,"parts":["disc"]}},"parts":[{"name":"","qty":1}]}
  repair_description text,
  repaired_by text,
  repair_date date,
  repair_time time,
  could_not_repair boolean not null default false,        -- failed and not repaired on this visit -> job needs a retest
  final_readings jsonb not null default '{}'::jsonb,
  final_result text check (final_result in ('pass', 'fail')),
  final_tester_id uuid references public.profiles(id),    -- only if a different BAT did the final test (UI later)
  final_test_kit_id uuid references public.test_kits(id),
  overall_result text check (overall_result in ('pass', 'fail')),
  line_pressure_psi numeric,
  held_backpressure boolean,          -- legacy label; meaning to confirm (spec OPEN). Not on reports yet.
  buffer text,                        -- legacy label; meaning to confirm (spec OPEN). Not on reports yet.
  shutoff_1_status text check (shutoff_1_status in ('tight', 'leaking')),
  shutoff_2_status text check (shutoff_2_status in ('tight', 'leaking')),
  relief_valve_exercised boolean,
  shutoff_closed_on_arrival boolean,
  service_restored boolean,
  rp_air_gap_ok boolean,              -- RPBA/RPDA: air gap under the relief valve meets requirements
  detector_meter_reading numeric,
  detector_meter_unit text check (detector_meter_unit in ('gallons', 'cubic_feet')),
  comments text,
  confined_space boolean,
  warnings jsonb not null default '[]'::jsonb,            -- e.g. tester's result differs from the threshold suggestion
  signed_at timestamptz,
  signer_name text,
  cert_number_snapshot text,
  cert_expiry_snapshot date,
  kit_snapshot jsonb,                 -- make, model, serial, last_lab_verification_date at signing
  final_kit_snapshot jsonb,
  review_status text not null default 'draft' check (review_status in ('draft', 'awaiting_review', 'returned', 'approved')),
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  review_notes text,
  amended_from_test_id uuid references public.tests(id),
  locked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
create unique index tests_one_per_visit on public.tests(job_id, assembly_id)
  where deleted_at is null and amended_from_test_id is null;
create index tests_assembly_idx on public.tests(assembly_id, test_date desc);
create index tests_review_idx on public.tests(organization_id, review_status) where deleted_at is null;
select app.track_table('public.tests');

-- Signatures are kept apart from the test row so the (append-only) audit log of test edits stays small.
create table public.test_signatures (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  test_id uuid not null references public.tests(id),
  kind text not null default 'initial' check (kind in ('initial', 'final')),
  signer_id uuid not null references public.profiles(id),
  signer_name text not null,
  image_data text not null,           -- PNG data URL drawn on screen
  signed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
create index test_signatures_test_idx on public.test_signatures(test_id);
select app.track_table('public.test_signatures');

-- ---------------------------------------------------------------------------
-- Photos (site, assembly or test). Files in the "photos" bucket: <org_id>/<site_id>/<photo_id>.jpg
-- ---------------------------------------------------------------------------
create table public.photos (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  site_id uuid not null references public.sites(id),
  assembly_id uuid references public.assemblies(id),
  test_id uuid references public.tests(id),
  kind text not null default 'other' check (kind in ('location', 'nameplate', 'repair', 'other')),
  storage_path text not null,
  caption text,
  taken_at timestamptz,
  lat double precision,
  lng double precision,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
create index photos_assembly_idx on public.photos(assembly_id) where deleted_at is null;
create index photos_test_idx on public.photos(test_id) where deleted_at is null;
create index photos_site_idx on public.photos(site_id) where deleted_at is null;
select app.track_table('public.photos');

-- ---------------------------------------------------------------------------
-- Who can see what. Testers: records on jobs assigned to them (not cancelled or deleted),
-- or everything with the can_view_all_customers permission. Owners: everything.
-- Policies call these through (select ...) so they run once per query, not once per row.
-- ---------------------------------------------------------------------------
create or replace function app.my_job_ids() returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select id from public.jobs
  where assigned_tester_id = auth.uid() and organization_id = app.current_org_id()
    and deleted_at is null and status <> 'cancelled'
$$;
create or replace function app.my_job_site_ids() returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select distinct site_id from public.jobs where id in (select app.my_job_ids())
$$;
create or replace function app.my_job_customer_ids() returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select distinct s.customer_id from public.sites s where s.id in (select app.my_job_site_ids())
$$;
create or replace function app.my_job_assembly_ids() returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select a.id from public.assemblies a where a.site_id in (select app.my_job_site_ids())
$$;
grant execute on function app.my_job_ids(), app.my_job_site_ids(), app.my_job_customer_ids(), app.my_job_assembly_ids()
  to authenticated, service_role;

-- Replace the M-B record policies with the wider "or on my jobs" version.
drop policy customers_read on public.customers;
create policy customers_read on public.customers for select to authenticated
  using (organization_id = app.current_org_id() and (deleted_at is null or app.is_owner())
         and ((select app.can_view_all_customers()) or id in (select app.my_job_customer_ids())));

drop policy sites_read on public.sites;
create policy sites_read on public.sites for select to authenticated
  using (organization_id = app.current_org_id() and (deleted_at is null or app.is_owner())
         and ((select app.can_view_all_customers()) or id in (select app.my_job_site_ids())));

drop policy assemblies_read on public.assemblies;
drop policy assemblies_insert on public.assemblies;
drop policy assemblies_update on public.assemblies;
create policy assemblies_read on public.assemblies for select to authenticated
  using (organization_id = app.current_org_id() and (deleted_at is null or app.is_owner())
         and ((select app.can_view_all_customers()) or site_id in (select app.my_job_site_ids())));
create policy assemblies_insert on public.assemblies for insert to authenticated
  with check (organization_id = app.current_org_id()
              and ((select app.can_view_all_customers()) or site_id in (select app.my_job_site_ids())));
create policy assemblies_update on public.assemblies for update to authenticated
  using (organization_id = app.current_org_id()
         and ((select app.can_view_all_customers()) or site_id in (select app.my_job_site_ids())))
  with check (organization_id = app.current_org_id());

drop policy legacy_tests_read on public.legacy_test_records;
create policy legacy_tests_read on public.legacy_test_records for select to authenticated
  using (organization_id = app.current_org_id() and deleted_at is null
         and ((select app.can_view_all_customers()) or assembly_id in (select app.my_job_assembly_ids())));

-- ---------------------------------------------------------------------------
-- RLS for the new tables
-- ---------------------------------------------------------------------------
alter table public.jobs enable row level security;
alter table public.job_assemblies enable row level security;
alter table public.tests enable row level security;
alter table public.test_signatures enable row level security;
alter table public.photos enable row level security;

revoke all on public.jobs, public.job_assemblies, public.tests, public.test_signatures, public.photos from anon, authenticated;
grant select, insert, update on public.jobs, public.job_assemblies, public.tests, public.photos to authenticated;
grant select on public.test_signatures to authenticated;
grant all on public.jobs, public.job_assemblies, public.tests, public.test_signatures, public.photos to service_role;
grant usage on sequence public.job_number_seq to service_role;

create policy jobs_read on public.jobs for select to authenticated
  using (organization_id = app.current_org_id() and (app.is_owner() or (assigned_tester_id = auth.uid() and deleted_at is null)));
create policy jobs_owner_insert on public.jobs for insert to authenticated
  with check (organization_id = app.current_org_id() and app.is_owner());
create policy jobs_update on public.jobs for update to authenticated
  using (organization_id = app.current_org_id() and (app.is_owner() or (assigned_tester_id = auth.uid() and deleted_at is null)))
  with check (organization_id = app.current_org_id());

create policy job_assemblies_read on public.job_assemblies for select to authenticated
  using (organization_id = app.current_org_id() and (app.is_owner() or (job_id in (select app.my_job_ids()) and deleted_at is null)));
create policy job_assemblies_insert on public.job_assemblies for insert to authenticated
  with check (organization_id = app.current_org_id() and (app.is_owner() or job_id in (select app.my_job_ids())));
create policy job_assemblies_owner_update on public.job_assemblies for update to authenticated
  using (organization_id = app.current_org_id() and app.is_owner())
  with check (organization_id = app.current_org_id());

create policy tests_read on public.tests for select to authenticated
  using (organization_id = app.current_org_id() and (deleted_at is null or app.is_owner())
         and ((select app.can_view_all_customers()) or tester_id = auth.uid()
              or assembly_id in (select app.my_job_assembly_ids())));
-- New tests start as drafts by the person doing the test, on a job assigned to them (owner: any job).
create policy tests_insert on public.tests for insert to authenticated
  with check (organization_id = app.current_org_id() and tester_id = auth.uid()
              and review_status = 'draft' and not locked and signed_at is null
              and (app.is_owner() or job_id in (select app.my_job_ids())));
-- Only unsigned tests can be edited, and only by their tester (owner review edits come with M-D).
create policy tests_update on public.tests for update to authenticated
  using (organization_id = app.current_org_id() and tester_id = auth.uid() and not locked
         and review_status in ('draft', 'returned'))
  with check (organization_id = app.current_org_id() and tester_id = auth.uid());

create policy test_signatures_read on public.test_signatures for select to authenticated
  using (organization_id = app.current_org_id() and test_id in (select id from public.tests));

create policy photos_read on public.photos for select to authenticated
  using (organization_id = app.current_org_id() and deleted_at is null
         and ((select app.can_view_all_customers()) or site_id in (select app.my_job_site_ids())));
create policy photos_insert on public.photos for insert to authenticated
  with check (organization_id = app.current_org_id()
              and ((select app.can_view_all_customers()) or site_id in (select app.my_job_site_ids())));
create policy photos_update on public.photos for update to authenticated
  using (organization_id = app.current_org_id() and (app.is_owner() or created_by = auth.uid()))
  with check (organization_id = app.current_org_id());

-- ---------------------------------------------------------------------------
-- Guards
-- ---------------------------------------------------------------------------
-- Functions below set app.system_write = 'on' (transaction-local) for writes they are allowed to make.
create or replace function app.system_write() returns boolean language sql stable as $$
  select coalesce(current_setting('app.system_write', true), '') = 'on'
$$;

-- Testers may only reorder their stops and record arrival/leaving on their own jobs.
create or replace function app.guard_job_update() returns trigger
language plpgsql as $$
declare allowed text[] := array['stop_order', 'arrived_at', 'left_at', 'arrival_note', 'updated_at', 'updated_by'];
begin
  if auth.uid() is not null and not app.is_owner() and not app.system_write() then
    if (to_jsonb(new) - allowed) is distinct from (to_jsonb(old) - allowed) then
      raise exception 'Testers can only reorder stops and record arrival on their jobs' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger guard_job_update before update on public.jobs for each row execute function app.guard_job_update();

-- Same-organization links, and a job's assemblies must be at the job's site.
create or replace function app.check_job_links() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb := to_jsonb(new); v_site uuid;
begin
  if tg_table_name = 'jobs' then
    if not exists (select 1 from public.sites s where s.id = (r ->> 'site_id')::uuid and s.organization_id = new.organization_id) then
      raise exception 'site belongs to another organization';
    end if;
    if (r ->> 'assigned_tester_id') is not null and not exists (
        select 1 from public.profiles p where p.id = (r ->> 'assigned_tester_id')::uuid and p.organization_id = new.organization_id) then
      raise exception 'tester belongs to another organization';
    end if;
    if tg_op = 'UPDATE' and (r ->> 'site_id') is distinct from (to_jsonb(old) ->> 'site_id')
       and exists (select 1 from public.job_assemblies ja where ja.job_id = (r ->> 'id')::uuid and ja.deleted_at is null) then
      raise exception 'remove the assemblies before moving a job to another site';
    end if;
  else  -- job_assemblies, tests, photos: assembly must be at the job's / photo's site
    if tg_table_name in ('job_assemblies', 'tests') then
      select site_id into v_site from public.jobs where id = (r ->> 'job_id')::uuid and organization_id = new.organization_id;
      if v_site is null then raise exception 'job belongs to another organization'; end if;
    else
      v_site := (r ->> 'site_id')::uuid;
      if not exists (select 1 from public.sites s where s.id = v_site and s.organization_id = new.organization_id) then
        raise exception 'site belongs to another organization';
      end if;
    end if;
    if (r ->> 'assembly_id') is not null and not exists (
        select 1 from public.assemblies a where a.id = (r ->> 'assembly_id')::uuid and a.site_id = v_site) then
      raise exception 'assembly is not at this site';
    end if;
    if tg_table_name = 'tests' and (r ->> 'test_kit_id') is not null and not exists (
        select 1 from public.test_kits k where k.id = (r ->> 'test_kit_id')::uuid and k.organization_id = new.organization_id) then
      raise exception 'test kit belongs to another organization';
    end if;
    if tg_table_name = 'photos' and (r ->> 'test_id') is not null and not exists (
        select 1 from public.tests t where t.id = (r ->> 'test_id')::uuid and t.organization_id = new.organization_id) then
      raise exception 'test belongs to another organization';
    end if;
  end if;
  return new;
end $$;
create trigger check_job_links before insert or update on public.jobs for each row execute function app.check_job_links();
create trigger check_job_links before insert or update on public.job_assemblies for each row execute function app.check_job_links();
create trigger check_job_links before insert or update on public.tests for each row execute function app.check_job_links();
create trigger check_job_links before insert or update on public.photos for each row execute function app.check_job_links();

-- Signed tests are immutable; review fields and snapshots are only written by the functions below (and M-D's).
create or replace function app.guard_test_write() returns trigger
language plpgsql as $$
declare protected text[] := array['review_status', 'locked', 'signed_at', 'signer_name', 'cert_number_snapshot',
  'cert_expiry_snapshot', 'kit_snapshot', 'final_kit_snapshot', 'assembly_snapshot', 'reviewed_by', 'reviewed_at',
  'overall_result', 'amended_from_test_id', 'tester_id', 'job_id', 'assembly_id'];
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
create trigger guard_test_write before update on public.tests for each row execute function app.guard_test_write();

-- ---------------------------------------------------------------------------
-- Start (or resume) the draft test for one assembly on a job.
-- ---------------------------------------------------------------------------
create or replace function public.start_test(p_job uuid, p_assembly uuid) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_id uuid; v_job public.jobs; v_asm public.assemblies; v_kit uuid; v_site public.sites;
begin
  select id into v_id from public.tests
  where job_id = p_job and assembly_id = p_assembly and deleted_at is null and amended_from_test_id is null;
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
revoke execute on function public.start_test(uuid, uuid) from public, anon;
grant execute on function public.start_test(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Sign a test (spec 6.1 steps 9-10, M7). Compliance is checked here, on the server,
-- from the rule set: an expired BAT certificate or a test kit verified more than
-- calibration_max_age_days before the test date blocks signing.
-- ---------------------------------------------------------------------------
create or replace function app.signing_blockers(p_test uuid) returns text[]
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t public.tests; p public.profiles; k public.test_kits; rs public.rule_sets; v_org public.organizations;
  v text[] := '{}'; v_type public.assembly_types;
begin
  select * into t from public.tests where id = p_test;
  if not found then return array['Test not found.']; end if;
  select * into v_org from public.organizations where id = t.organization_id;
  select * into p from public.profiles where id = t.tester_id;
  select * into rs from public.rule_sets
  where jurisdiction = v_org.jurisdiction and active and deleted_at is null
    and (organization_id = t.organization_id or organization_id is null)
  order by organization_id nulls last, effective_date desc limit 1;
  if rs.id is null then return array['No rule set found for this organization.']; end if;
  select at.* into v_type from public.assemblies a join public.assembly_types at on at.code = a.assembly_type where a.id = t.assembly_id;

  if p.bat_cert_number is null or btrim(p.bat_cert_number) = '' then v := array_append(v, ('No BAT certification number on file.')::text); end if;
  if p.bat_cert_expiry is null then v := array_append(v, ('No BAT certification expiry date on file.')::text);
  elsif p.bat_cert_expiry < t.test_date then v := array_append(v, (format('BAT certification expired on %s.', p.bat_cert_expiry))::text); end if;

  if t.test_kit_id is null then v := array_append(v, ('Choose a test kit.')::text);
  else
    select * into k from public.test_kits where id = t.test_kit_id and organization_id = t.organization_id
      and active and deleted_at is null and (user_id = t.tester_id or user_id is null);
    if k.id is null then v := array_append(v, ('The chosen test kit is not one of yours or is inactive.')::text);
    elsif k.last_lab_verification_date is null then v := array_append(v, ('Test kit has no lab verification date.')::text);
    elsif t.test_date - k.last_lab_verification_date > rs.calibration_max_age_days then
      v := v || format('Test kit verification is more than %s days old (valid through %s).',
        rs.calibration_max_age_days, k.last_lab_verification_date + rs.calibration_max_age_days);
    end if;
  end if;

  if t.test_date > (now() at time zone v_org.timezone)::date then v := array_append(v, ('Test date is in the future.')::text); end if;
  if t.initial_result is null then
    v := array_append(v, (case when v_type.testable then 'Choose pass or fail for the initial test.' else 'Choose pass or fail for the inspection.' end)::text);
  end if;
  if t.initial_result = 'fail' and t.repaired and not t.could_not_repair and t.final_result is null then
    v := array_append(v, ('Choose pass or fail for the test after repair.')::text);
  end if;
  if t.repaired and (t.repair_description is null or btrim(t.repair_description) = '')
     and not exists (select 1 from jsonb_each(case when jsonb_typeof(t.repairs -> 'components') = 'object'
                                                   then t.repairs -> 'components' else '{}'::jsonb end) e
                     where e.value ->> 'cleaned' = 'true' or e.value ->> 'replaced' = 'true'
                        or jsonb_array_length(case when jsonb_typeof(e.value -> 'parts') = 'array' then e.value -> 'parts' else '[]'::jsonb end) > 0) then
    v := array_append(v, ('Describe the repair or tick the parts used.')::text);
  end if;
  return v;
end $$;
grant execute on function app.signing_blockers(uuid) to authenticated;

create or replace function public.signing_blockers(p_test uuid) returns text[]
language sql stable security invoker set search_path = public, pg_temp as $$
  select case when exists (select 1 from public.tests where id = p_test) then app.signing_blockers(p_test)
              else array['Test not found.'] end
$$;
revoke execute on function public.signing_blockers(uuid) from public, anon;
grant execute on function public.signing_blockers(uuid) to authenticated;

create or replace function public.sign_test(p_test uuid, p_signature text) returns public.tests
language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.tests; p public.profiles; k public.test_kits; fk public.test_kits; a public.assemblies;
  v_blockers text[];
begin
  select * into t from public.tests
  where id = p_test and organization_id = app.current_org_id() and deleted_at is null for update;
  if not found then raise exception 'Test not found'; end if;
  if t.tester_id is distinct from auth.uid() then
    raise exception 'Only the tester who did the test can sign it (WAC 246-292-036)' using errcode = '42501';
  end if;
  if t.review_status not in ('draft', 'returned') or t.locked then raise exception 'This test is already signed'; end if;
  if p_signature is null or p_signature !~ '^data:image/png;base64,' or length(p_signature) < 200 then
    raise exception 'Signature is missing';
  end if;
  if length(p_signature) > 500000 then raise exception 'Signature image is too large'; end if;

  v_blockers := app.signing_blockers(p_test);
  if array_length(v_blockers, 1) > 0 then
    raise exception 'Can''t sign yet: %', array_to_string(v_blockers, ' ') using errcode = 'P0D02';
  end if;

  select * into p from public.profiles where id = t.tester_id;
  select * into k from public.test_kits where id = t.test_kit_id;
  select * into fk from public.test_kits where id = t.final_test_kit_id;
  select * into a from public.assemblies where id = t.assembly_id;

  perform set_config('app.system_write', 'on', true);
  update public.tests set
    review_status = 'awaiting_review',
    locked = true,
    signed_at = now(),
    signer_name = p.name,
    cert_number_snapshot = p.bat_cert_number,
    cert_expiry_snapshot = p.bat_cert_expiry,
    kit_snapshot = jsonb_build_object('id', k.id, 'make', k.make, 'model', k.model, 'serial_number', k.serial_number,
      'last_lab_verification_date', k.last_lab_verification_date),
    final_kit_snapshot = case when fk.id is null then null else jsonb_build_object('id', fk.id, 'make', fk.make, 'model', fk.model,
      'serial_number', fk.serial_number, 'last_lab_verification_date', fk.last_lab_verification_date) end,
    assembly_snapshot = to_jsonb(a) - array['import_raw', 'created_at', 'updated_at', 'created_by', 'updated_by', 'deleted_at', 'organization_id'],
    overall_result = case when t.initial_result = 'fail' and t.repaired and not t.could_not_repair
                          then t.final_result else t.initial_result end
  where id = p_test
  returning * into t;

  insert into public.test_signatures (organization_id, test_id, kind, signer_id, signer_name, image_data)
  values (t.organization_id, t.id, 'initial', p.id, p.name, p_signature);

  -- Failed and not repaired on this visit: the job needs a retest (spec 6.1 step 7).
  if t.overall_result = 'fail' then
    update public.jobs set status = 'needs_retest' where id = t.job_id and status not in ('cancelled');
  end if;
  perform set_config('app.system_write', 'off', true);
  return t;
end $$;
revoke execute on function public.sign_test(uuid, text) from public, anon;
grant execute on function public.sign_test(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Legacy printed-list flags -> jobs (spec 6.5).
--   C = completed; X = confirmed; Auto = confirmed in the service month; a month = scheduled for that month.
-- Assemblies at the same site with the same outcome share one job. Runs once per assembly
-- (assemblies already on a job created from a flag are skipped), so it is safe to run again after a new import.
-- ---------------------------------------------------------------------------
create or replace function app.parse_legacy_flag(p_flag text, p_service_month int)
returns table (status text, month int)
language plpgsql immutable as $$
declare
  v_tokens text[] := regexp_split_to_array(lower(btrim(coalesce(p_flag, ''))), '[^a-z0-9]+');
  v_months text[] := array['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
  v_tok text; v_month int; v_c bool := false; v_x bool := false; v_auto bool := false;
begin
  foreach v_tok in array v_tokens loop
    if v_tok = 'c' then v_c := true;
    elsif v_tok = 'x' then v_x := true;
    elsif v_tok = 'auto' then v_auto := true;
    elsif length(v_tok) >= 3 and array_position(v_months, left(v_tok, 3)) is not null then
      v_month := array_position(v_months, left(v_tok, 3));
    elsif v_tok ~ '^[0-9]{1,2}$' and v_tok::int between 1 and 12 then v_month := v_tok::int;
    end if;
  end loop;
  v_month := coalesce(v_month, p_service_month);
  if v_c then return query select 'completed'::text, v_month;
  elsif v_x or v_auto then return query select 'confirmed'::text, v_month;
  elsif v_month is not null then return query select 'scheduled'::text, v_month;
  end if;
end $$;

create or replace function app.jobs_from_legacy_flags(p_dry_run boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := app.current_org_id();
  v_today date; v_this_month date; v_target date;
  r record; v_job uuid; v_result jsonb;
  n_jobs int := 0; n_asm int := 0; n_skipped int := 0;
  v_by_status jsonb := '{}'::jsonb;
begin
  if not app.is_owner() then raise exception 'Only the owner can create jobs from imported flags' using errcode = '42501'; end if;
  select (now() at time zone timezone)::date into v_today from public.organizations where id = v_org;
  v_this_month := date_trunc('month', v_today)::date;

  begin
    for r in
      select a.site_id, f.status, f.month, min(a.legacy_status_flag) as flag, array_agg(a.id order by a.assembly_type) as ids
      from public.assemblies a
      cross join lateral app.parse_legacy_flag(a.legacy_status_flag, a.service_month) f
      join public.sites s on s.id = a.site_id and s.deleted_at is null
      where a.organization_id = v_org and a.deleted_at is null and a.status = 'active'
        and a.legacy_status_flag is not null and btrim(a.legacy_status_flag) <> ''
        and not exists (select 1 from public.job_assemblies ja join public.jobs j on j.id = ja.job_id
                        where ja.assembly_id = a.id and ja.deleted_at is null and j.deleted_at is null and j.source = 'import')
      group by a.site_id, f.status, f.month
    loop
      if r.month is null then
        v_target := null;
      elsif r.status = 'completed' then  -- most recent occurrence of that month (this cycle)
        v_target := make_date(extract(year from v_today)::int, r.month, 1);
        if v_target > v_this_month then v_target := (v_target - interval '1 year')::date; end if;
      else                               -- next occurrence of that month, this month included
        v_target := make_date(extract(year from v_today)::int, r.month, 1);
        if v_target < v_this_month then v_target := (v_target + interval '1 year')::date; end if;
      end if;

      insert into public.jobs (organization_id, site_id, job_type, status, target_month, source, legacy_flag, notes)
      values (v_org, r.site_id, 'backflow_test', r.status, v_target, 'import', r.flag,
              format('Created from the imported flag "%s".', r.flag))
      returning id into v_job;
      insert into public.job_assemblies (organization_id, job_id, assembly_id)
      select v_org, v_job, unnest(r.ids);

      n_jobs := n_jobs + 1; n_asm := n_asm + cardinality(r.ids);
      v_by_status := jsonb_set(v_by_status, array[r.status], to_jsonb(coalesce((v_by_status ->> r.status)::int, 0) + 1));
    end loop;

    select count(*) into n_skipped from public.assemblies a
    where a.organization_id = v_org and a.deleted_at is null and a.status = 'active'
      and a.legacy_status_flag is not null and btrim(a.legacy_status_flag) <> ''
      and not exists (select 1 from app.parse_legacy_flag(a.legacy_status_flag, a.service_month));

    v_result := jsonb_build_object('dry_run', p_dry_run, 'jobs_created', n_jobs, 'assemblies', n_asm,
      'by_status', v_by_status, 'flags_not_understood', n_skipped);
    if p_dry_run then raise exception using errcode = 'P0D01', message = 'dry run'; end if;
  exception when sqlstate 'P0D01' then
    return v_result;  -- everything above is rolled back
  end;
  perform app.log_event('jobs_from_legacy_flags', 'jobs', null, v_result);
  return v_result;
end $$;

create or replace function public.jobs_from_legacy_flags(p_dry_run boolean default true) returns jsonb
language sql security invoker set search_path = public, pg_temp as $$
  select app.jobs_from_legacy_flags(p_dry_run)
$$;
revoke execute on function public.jobs_from_legacy_flags(boolean) from public, anon;
grant execute on function public.jobs_from_legacy_flags(boolean) to authenticated;
grant execute on function app.jobs_from_legacy_flags(boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Storage: photos bucket. Path <org_id>/<site_id>/<file>. Same visibility as the photos table.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('photos', 'photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;

    execute $p$
      create policy "read photos on visible sites" on storage.objects for select to authenticated
        using (bucket_id = 'photos'
               and (storage.foldername(name))[1] = app.current_org_id()::text
               and ((select app.can_view_all_customers())
                    or (storage.foldername(name))[2] in (select s::text from app.my_job_site_ids() s)))
    $p$;
    execute $p$
      create policy "add photos on visible sites" on storage.objects for insert to authenticated
        with check (bucket_id = 'photos'
               and (storage.foldername(name))[1] = app.current_org_id()::text
               and ((select app.can_view_all_customers())
                    or (storage.foldername(name))[2] in (select s::text from app.my_job_site_ids() s)))
    $p$;
  end if;
end $$;
