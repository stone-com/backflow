-- M-B Records: customers, sites, assemblies, imported legacy test history, import batches.
-- Conventions as in M-A: organization_id + RLS, row meta + audit triggers, soft delete.

create extension if not exists pg_trgm;

-- Who may see customer records. Owners always; testers only with the
-- can_view_all_customers permission for now. M-C widens this to "sites on my assigned jobs".
create or replace function app.can_view_all_customers() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select role = 'owner' or coalesce((permissions ->> 'can_view_all_customers')::boolean, false)
    from public.profiles where id = auth.uid() and active and deleted_at is null
  ), false)
$$;
grant execute on function app.can_view_all_customers() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Import batches (created first so records can reference them)
-- ---------------------------------------------------------------------------
create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  kind text not null default 'records' check (kind in ('records')),
  file_name text,
  mapping jsonb not null default '{}'::jsonb,       -- spreadsheet column -> app field
  options jsonb not null default '{}'::jsonb,       -- e.g. {"on_duplicate":"skip"}
  status text not null default 'committed' check (status in ('committed', 'rolled_back')),
  row_count int not null default 0,
  summary jsonb not null default '{}'::jsonb,       -- counts created/matched/skipped/errors
  row_results jsonb not null default '[]'::jsonb,   -- per-row outcome
  rolled_back_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
select app.track_table('public.import_batches');

-- ---------------------------------------------------------------------------
-- Customers
-- ---------------------------------------------------------------------------
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null,
  type text not null default 'residential_owner'
    check (type in ('residential_owner', 'business', 'hoa', 'property_manager', 'other')),
  contact_name text,
  phone text,
  phone_alt text,
  email text,
  email_alt text,
  billing_street text,
  billing_city text,
  billing_state text,
  billing_zip text,
  mailing_street text,
  mailing_city text,
  mailing_state text,
  mailing_zip text,
  auto_renew_annual_service boolean not null default false,
  consolidated_billing boolean not null default false,
  preferred_contact_method text check (preferred_contact_method in ('email', 'phone', 'text', 'mail')),
  reminder_opt_out_email boolean not null default false,
  reminder_opt_out_sms boolean not null default false,
  qbo_customer_id text,
  qbo_sync_status text,
  legacy_id text,
  notes text,
  import_batch_id uuid references public.import_batches(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
create index customers_org_idx on public.customers(organization_id) where deleted_at is null;
create index customers_name_trgm on public.customers using gin (name gin_trgm_ops);
create index customers_contact_trgm on public.customers using gin (
  (coalesce(phone, '') || ' ' || coalesce(phone_alt, '') || ' ' || coalesce(email, '') || ' ' || coalesce(email_alt, '') || ' ' || coalesce(contact_name, '')) gin_trgm_ops);
select app.track_table('public.customers');

-- ---------------------------------------------------------------------------
-- Sites (service locations)
-- ---------------------------------------------------------------------------
create table public.sites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  customer_id uuid not null references public.customers(id),
  facility_name text,
  street text not null,
  city text,
  state text default 'WA',
  zip text,
  lat double precision,
  lng double precision,
  geocode_status text not null default 'pending' check (geocode_status in ('pending', 'ok', 'failed', 'manual')),
  geocoded_at timestamptz,
  site_class text not null default 'residential' check (site_class in ('commercial', 'residential')),
  purveyor_id uuid references public.purveyors(id),
  purveyor_account_number text,
  pws_id_override text,
  meter_numbers text,
  contact_name text,
  contact_phone text,
  contact_email text,
  access_notes text,
  gate_code text,
  hazard_warnings text,               -- dogs, etc.
  confined_space boolean not null default false,
  preferred_time_window text,
  legacy_id text,
  notes text,
  import_batch_id uuid references public.import_batches(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
create index sites_customer_idx on public.sites(customer_id);
create index sites_address_trgm on public.sites using gin (
  (coalesce(facility_name, '') || ' ' || street || ' ' || coalesce(city, '') || ' ' || coalesce(zip, '')) gin_trgm_ops);
create index sites_meter_trgm on public.sites using gin (
  (coalesce(meter_numbers, '') || ' ' || coalesce(purveyor_account_number, '')) gin_trgm_ops);
select app.track_table('public.sites');

-- Address normalization for duplicate detection ("123 N Main St." = "123 north main street").
create or replace function app.normalize_street(p text) returns text
language sql immutable as $$
  select trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    lower(coalesce(p, '')),
    '[.,#]', ' ', 'g'),
    '\m(street)\M', 'st', 'g'),
    '\m(avenue)\M', 'ave', 'g'),
    '\m(north|south|east|west|northeast|northwest|southeast|southwest|n|s|e|w|ne|nw|se|sw)\M',
      '', 'g'),
    '\s+', ' ', 'g'))
$$;
-- Note: direction words are dropped and suffixes shortened; kept deliberately simple.
-- The import preview shows every match so the owner can catch a wrong one.

-- ---------------------------------------------------------------------------
-- Assemblies
-- ---------------------------------------------------------------------------
create table public.assemblies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  site_id uuid not null references public.sites(id),
  assembly_type text not null references public.assembly_types(code),
  manufacturer text,
  model text,
  serial_number text,
  size text,                          -- inches as written, e.g. 3/4, 1, 1 1/2, 2
  location text,                      -- e.g. "front yard by meter"
  hazard_type text,                   -- e.g. irrigation, boiler, fire sprinkler
  hazard_degree text not null default 'unknown' check (hazard_degree in ('high', 'low', 'unknown')),
  protection text not null default 'unknown' check (protection in ('premises', 'in_premises', 'unknown')),
  wa_approved boolean,
  usc_approved boolean,
  proper_installation boolean,
  proper_orientation boolean,
  installation_status text not null default 'existing' check (installation_status in ('existing', 'new', 'replacement')),
  install_date date,
  old_serial_number text,
  replaces_assembly_id uuid references public.assemblies(id),
  replaced_by_assembly_id uuid references public.assemblies(id),
  meter_number text,
  purveyor_assembly_id text,          -- e.g. DuPont "Assembly ID", Washington Water "Hazard ID"/SPID
  bypass_manufacturer text,           -- DCDA/RPDA bypass assembly
  bypass_model text,
  bypass_serial_number text,
  bypass_size text,
  status text not null default 'active' check (status in ('active', 'replaced', 'removed')),
  service_month int check (service_month between 1 and 12),
  next_due_date date,
  test_frequency_months int not null default 12 check (test_frequency_months > 0),
  legacy_status_flag text,            -- owner's printed-list flag (C, X, a month, Auto) as imported
  legacy_id text,
  import_raw jsonb,                   -- the original spreadsheet row this assembly came from, nothing dropped
  notes text,
  import_batch_id uuid references public.import_batches(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
create index assemblies_site_idx on public.assemblies(site_id);
create index assemblies_serial_trgm on public.assemblies using gin (
  (coalesce(serial_number, '') || ' ' || coalesce(old_serial_number, '') || ' ' || coalesce(meter_number, '') || ' ' || coalesce(purveyor_assembly_id, '')) gin_trgm_ops);
create index assemblies_due_idx on public.assemblies(organization_id, next_due_date) where deleted_at is null and status = 'active';
select app.track_table('public.assemblies');

-- ---------------------------------------------------------------------------
-- Imported legacy test history (from spreadsheets / Old Job Tracker).
-- Tests entered in the app live in the tests table (M-C); these are read-only history.
-- ---------------------------------------------------------------------------
create table public.legacy_test_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  assembly_id uuid not null references public.assemblies(id),
  test_date date,
  result text check (result in ('pass', 'fail')),
  tester_name text,
  legacy_job_number text,
  readings jsonb not null default '{}'::jsonb,
  notes text,
  raw jsonb not null default '{}'::jsonb,   -- the original spreadsheet row, nothing dropped
  import_batch_id uuid references public.import_batches(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
create index legacy_tests_assembly_idx on public.legacy_test_records(assembly_id, test_date desc);
select app.track_table('public.legacy_test_records');

-- ---------------------------------------------------------------------------
-- Replacing an assembly: keep the old record, link both ways, carry the old serial.
-- ---------------------------------------------------------------------------
create or replace function public.replace_assembly(p_old uuid, p_new jsonb) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_old public.assemblies; v_new uuid;
begin
  select * into v_old from public.assemblies where id = p_old and deleted_at is null for update;
  if not found then raise exception 'Assembly not found'; end if;
  if v_old.status <> 'active' then raise exception 'Only an active assembly can be replaced'; end if;

  insert into public.assemblies (
    organization_id, site_id, assembly_type, manufacturer, model, serial_number, size, location,
    hazard_type, hazard_degree, protection, installation_status, install_date, old_serial_number,
    replaces_assembly_id, meter_number, purveyor_assembly_id, service_month, test_frequency_months, notes
  ) values (
    v_old.organization_id, v_old.site_id,
    coalesce(p_new ->> 'assembly_type', v_old.assembly_type),
    p_new ->> 'manufacturer', p_new ->> 'model', p_new ->> 'serial_number',
    coalesce(p_new ->> 'size', v_old.size),
    coalesce(p_new ->> 'location', v_old.location),
    v_old.hazard_type, v_old.hazard_degree, v_old.protection,
    'replacement', (p_new ->> 'install_date')::date, v_old.serial_number,
    v_old.id, v_old.meter_number, v_old.purveyor_assembly_id, v_old.service_month, v_old.test_frequency_months,
    p_new ->> 'notes'
  ) returning id into v_new;

  update public.assemblies set status = 'replaced', replaced_by_assembly_id = v_new where id = v_old.id;
  return v_new;
end $$;
grant execute on function public.replace_assembly(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.import_batches enable row level security;
alter table public.customers enable row level security;
alter table public.sites enable row level security;
alter table public.assemblies enable row level security;
alter table public.legacy_test_records enable row level security;

revoke all on public.import_batches, public.customers, public.sites, public.assemblies, public.legacy_test_records from anon, authenticated;
grant select, insert, update on public.customers, public.sites, public.assemblies to authenticated;
grant select on public.import_batches, public.legacy_test_records to authenticated;
grant all on public.import_batches, public.customers, public.sites, public.assemblies, public.legacy_test_records to service_role;

create policy import_batches_owner_read on public.import_batches for select to authenticated
  using (organization_id = app.current_org_id() and app.is_owner());

create policy customers_read on public.customers for select to authenticated
  using (organization_id = app.current_org_id() and app.can_view_all_customers() and (deleted_at is null or app.is_owner()));
create policy customers_owner_insert on public.customers for insert to authenticated
  with check (organization_id = app.current_org_id() and app.is_owner());
create policy customers_owner_update on public.customers for update to authenticated
  using (organization_id = app.current_org_id() and app.is_owner())
  with check (organization_id = app.current_org_id());

create policy sites_read on public.sites for select to authenticated
  using (organization_id = app.current_org_id() and app.can_view_all_customers() and (deleted_at is null or app.is_owner()));
create policy sites_owner_insert on public.sites for insert to authenticated
  with check (organization_id = app.current_org_id() and app.is_owner());
create policy sites_owner_update on public.sites for update to authenticated
  using (organization_id = app.current_org_id() and app.is_owner())
  with check (organization_id = app.current_org_id());

-- Testers who can see a site may add or correct its assemblies (spec 3.1; changes are audit-logged).
create policy assemblies_read on public.assemblies for select to authenticated
  using (organization_id = app.current_org_id() and app.can_view_all_customers() and (deleted_at is null or app.is_owner()));
create policy assemblies_insert on public.assemblies for insert to authenticated
  with check (organization_id = app.current_org_id() and app.can_view_all_customers());
create policy assemblies_update on public.assemblies for update to authenticated
  using (organization_id = app.current_org_id() and app.can_view_all_customers())
  with check (organization_id = app.current_org_id());

create policy legacy_tests_read on public.legacy_test_records for select to authenticated
  using (organization_id = app.current_org_id() and app.can_view_all_customers() and deleted_at is null);

-- Testers can't soft-delete assemblies or change their status to removed: owner only.
create or replace function app.guard_assembly_update() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null and not app.is_owner() then
    if new.deleted_at is distinct from old.deleted_at then
      raise exception 'only the owner can delete an assembly';
    end if;
  end if;
  if new.site_id is distinct from old.site_id and auth.uid() is not null and not app.is_owner() then
    raise exception 'only the owner can move an assembly to another site';
  end if;
  return new;
end $$;
create trigger guard_assembly_update before update on public.assemblies
  for each row execute function app.guard_assembly_update();

-- A site's customer and an assembly's site must belong to the same organization.
create or replace function app.check_same_org() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb := to_jsonb(new);
begin
  -- to_jsonb(new) because NEW has different columns per table (plpgsql resolves NEW.x eagerly).
  if tg_table_name = 'sites' then
    if not exists (select 1 from public.customers c
                   where c.id = (r ->> 'customer_id')::uuid and c.organization_id = new.organization_id) then
      raise exception 'customer belongs to another organization';
    end if;
    if (r ->> 'purveyor_id') is not null and not exists (
        select 1 from public.purveyors p where p.id = (r ->> 'purveyor_id')::uuid
          and (p.organization_id is null or p.organization_id = new.organization_id)) then
      raise exception 'purveyor belongs to another organization';
    end if;
  elsif tg_table_name = 'assemblies' then
    if not exists (select 1 from public.sites s
                   where s.id = (r ->> 'site_id')::uuid and s.organization_id = new.organization_id) then
      raise exception 'site belongs to another organization';
    end if;
  end if;
  return new;
end $$;
create trigger check_same_org before insert or update on public.sites
  for each row execute function app.check_same_org();
create trigger check_same_org before insert or update on public.assemblies
  for each row execute function app.check_same_org();

-- An address change means the stored coordinates are stale: queue the site for geocoding again.
create or replace function app.reset_site_geocode() returns trigger
language plpgsql as $$
begin
  if (new.street, new.city, new.state, new.zip) is distinct from (old.street, old.city, old.state, old.zip)
     and (new.lat, new.lng) is not distinct from (old.lat, old.lng) then
    new.lat := null; new.lng := null; new.geocode_status := 'pending'; new.geocoded_at := null;
  end if;
  return new;
end $$;
create trigger reset_site_geocode before update on public.sites
  for each row execute function app.reset_site_geocode();
