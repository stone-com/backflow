-- M-A Foundation
-- Conventions (see CLAUDE.md):
--   * organization_id on every business table, enforced by row-level security
--   * created_at / updated_at / created_by / updated_by / deleted_at on every business table
--   * app.set_row_meta() keeps the meta columns honest; app.audit_row() writes the append-only audit log
--   * enumerations that may vary are lookup tables, not Postgres enums

create extension if not exists pgcrypto;

create schema if not exists app;
grant usage on schema app to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Organizations
-- ---------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  legal_name text,
  logo_path text,                       -- Storage path in the "branding" bucket
  address_line1 text,
  address_line2 text,
  city text,
  state text default 'WA',
  zip text,
  phone text,
  email text,
  website text,
  contractor_license_number text,
  business_license_numbers jsonb not null default '{}'::jsonb,  -- e.g. {"Lacey": "123", "Tumwater": "456"}
  default_invoice_terms text,
  report_footer_text text,
  timezone text not null default 'America/Los_Angeles',
  jurisdiction text not null default 'WA',
  default_start_address text,           -- routing start point (Phase 2)
  default_start_lat double precision,
  default_start_lng double precision,
  owner_notification_email text,        -- where test-mode emails go
  settings jsonb not null default '{}'::jsonb,  -- feature flags
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);

-- ---------------------------------------------------------------------------
-- Users (profile row per auth user)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id),
  name text not null,
  email text not null,
  phone text,
  role text not null check (role in ('owner', 'tester')),
  active boolean not null default true,
  bat_cert_number text,
  bat_cert_expiry date,
  bat_cert_card_path text,              -- Storage path in the "credentials" bucket
  permissions jsonb not null default '{}'::jsonb,  -- overrides, e.g. {"can_view_all_customers": true}
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
create index profiles_org_idx on public.profiles(organization_id);

-- ---------------------------------------------------------------------------
-- Helper functions used by RLS. SECURITY DEFINER so they can read profiles
-- without recursing through profiles' own policies.
-- ---------------------------------------------------------------------------
create or replace function app.current_org_id() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select organization_id from public.profiles
  where id = auth.uid() and active and deleted_at is null
$$;

create or replace function app.current_role() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select role from public.profiles
  where id = auth.uid() and active and deleted_at is null
$$;

create or replace function app.is_owner() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(app.current_role() = 'owner', false)
$$;

grant execute on function app.current_org_id(), app.current_role(), app.is_owner() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Row meta trigger: timestamps + who; organization_id defaults to the caller's org
-- and can never be changed by an update.
-- ---------------------------------------------------------------------------
create or replace function app.set_row_meta() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := coalesce(new.created_at, now());
    new.updated_at := new.created_at;
    new.created_by := coalesce(new.created_by, auth.uid());
    new.updated_by := coalesce(new.updated_by, auth.uid());
    if to_jsonb(new) ? 'organization_id' and (to_jsonb(new) ->> 'organization_id') is null
       and tg_table_name <> 'organizations' then
      new := jsonb_populate_record(new, jsonb_build_object('organization_id', app.current_org_id()));
    end if;
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.updated_at := now();
    new.updated_by := coalesce(auth.uid(), new.updated_by);
    if to_jsonb(new) ? 'organization_id'
       and (to_jsonb(new) ->> 'organization_id') is distinct from (to_jsonb(old) ->> 'organization_id') then
      raise exception 'organization_id cannot be changed';
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Audit log (append-only). Written only by the trigger below.
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  organization_id uuid,
  actor_id uuid,
  action text not null,              -- insert | update | delete | soft_delete | restore, or app actions (approve, send, ...)
  entity text not null,              -- table name
  entity_id uuid,
  before jsonb,
  after jsonb,
  device text,                       -- from request header x-client-info / user-agent when available
  created_at timestamptz not null default now()
);
create index audit_log_entity_idx on public.audit_log(entity, entity_id);
create index audit_log_org_time_idx on public.audit_log(organization_id, created_at desc);

create or replace function app.request_device() returns text
language plpgsql stable as $$
declare h jsonb;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    return null;
  end;
  return coalesce(h ->> 'user-agent', h ->> 'x-client-info');
end $$;

create or replace function app.audit_row() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_before jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_after  jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row    jsonb := coalesce(v_after, v_before);
  v_action text  := lower(tg_op);
  v_org    uuid;
begin
  if tg_op = 'UPDATE' then
    if v_before - 'updated_at' - 'updated_by' = v_after - 'updated_at' - 'updated_by' then
      return new;  -- nothing meaningful changed
    end if;
    if (v_before ->> 'deleted_at') is null and (v_after ->> 'deleted_at') is not null then
      v_action := 'soft_delete';
    elsif (v_before ->> 'deleted_at') is not null and (v_after ->> 'deleted_at') is null then
      v_action := 'restore';
    end if;
  end if;

  v_org := case when tg_table_name = 'organizations' then (v_row ->> 'id')::uuid
                else (v_row ->> 'organization_id')::uuid end;

  insert into public.audit_log (organization_id, actor_id, action, entity, entity_id, before, after, device)
  values (v_org, auth.uid(), v_action, tg_table_name, (v_row ->> 'id')::uuid, v_before, v_after, app.request_device());

  return coalesce(new, old);
end $$;

-- App-level events (approve, send, ...) recorded from server code or RPCs.
create or replace function app.log_event(p_action text, p_entity text, p_entity_id uuid, p_details jsonb default null)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.audit_log (organization_id, actor_id, action, entity, entity_id, after, device)
  values (app.current_org_id(), auth.uid(), p_action, p_entity, p_entity_id, p_details, app.request_device());
$$;
grant execute on function app.log_event(text, text, uuid, jsonb) to authenticated, service_role;

-- Convenience: attach both triggers to a table.
create or replace function app.track_table(p_table regclass) returns void
language plpgsql as $$
begin
  execute format('create trigger set_row_meta before insert or update on %s for each row execute function app.set_row_meta()', p_table);
  execute format('create trigger audit_row after insert or update or delete on %s for each row execute function app.audit_row()', p_table);
end $$;

select app.track_table('public.organizations');
select app.track_table('public.profiles');

-- ---------------------------------------------------------------------------
-- Lookup: assembly types (spec section 4 / 7.2)
-- ---------------------------------------------------------------------------
create table public.assembly_types (
  code text primary key,
  name text not null,
  testable boolean not null default true,   -- AVB and air gap are inspected, not field-tested
  reading_schema text not null,             -- which reading form: dcva | rpba | pvba | detector | avb | air_gap
  sort_order int not null default 0,
  active boolean not null default true
);

insert into public.assembly_types (code, name, testable, reading_schema, sort_order) values
  ('DCVA', 'Double Check Valve Assembly', true,  'dcva',     10),
  ('RPBA', 'Reduced Pressure Backflow Assembly', true, 'rpba', 20),
  ('PVBA', 'Pressure Vacuum Breaker Assembly', true, 'pvba', 30),
  ('SVBA', 'Spill-resistant Vacuum Breaker Assembly', true, 'pvba', 40),
  ('DCDA', 'Double Check Detector Assembly', true, 'detector', 50),
  ('RPDA', 'Reduced Pressure Detector Assembly', true, 'detector', 60),
  ('AVB',  'Atmospheric Vacuum Breaker', false, 'avb', 70),
  ('AG',   'Air Gap', false, 'air_gap', 80);

-- Lookup: job types (spec M4). Seeded with the three in scope.
create table public.job_types (
  code text primary key,
  name text not null,
  sort_order int not null default 0,
  active boolean not null default true
);
insert into public.job_types (code, name, sort_order) values
  ('backflow_test', 'Backflow test', 10),
  ('repair', 'Repair', 20),
  ('retest', 'Retest', 30);

-- ---------------------------------------------------------------------------
-- Rule sets (rules as data; WA first). organization_id null = jurisdiction default.
-- ---------------------------------------------------------------------------
create table public.rule_sets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id),
  jurisdiction text not null,
  name text not null,
  version text not null,
  effective_date date not null,
  assembly_types text[] not null,
  required_report_fields jsonb not null default '[]'::jsonb,
  calibration_max_age_days int not null,
  cert_expiry_rule text not null default 'dec31',     -- certificates valid through Dec 31 each year
  expiry_alert_days int[] not null default '{60,30}',
  certification_statement text not null,
  record_retention_years int not null default 5,
  source_notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
select app.track_table('public.rule_sets');

-- Pass/fail thresholds: UNVERIFIED in the spec. Seeded EMPTY on purpose (spec 8.3).
create table public.pass_fail_thresholds (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  rule_set_id uuid not null references public.rule_sets(id),
  assembly_type text not null references public.assembly_types(code),
  reading_key text not null,                 -- e.g. cv1_held_psid, relief_valve_opened_at_psid
  operator text not null check (operator in ('>=', '>', '<=', '<')),
  value numeric not null,
  unit text not null default 'psid',
  confirmed_by uuid references public.profiles(id),
  confirmed_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  unique (organization_id, rule_set_id, assembly_type, reading_key)
);
select app.track_table('public.pass_fail_thresholds');

-- ---------------------------------------------------------------------------
-- Test kits (gauges)
-- ---------------------------------------------------------------------------
create table public.test_kits (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  user_id uuid references public.profiles(id),
  make text not null,
  model text,
  serial_number text not null,
  last_lab_verification_date date,
  lab_document_path text,               -- Storage path in the "credentials" bucket
  is_primary boolean not null default false,
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
create index test_kits_org_user_idx on public.test_kits(organization_id, user_id);
select app.track_table('public.test_kits');

-- ---------------------------------------------------------------------------
-- Purveyors (public facts). organization_id null = shared library (future).
-- ---------------------------------------------------------------------------
create table public.purveyors (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id),
  name text not null,
  pws_id text,
  type text check (type in ('city', 'pud', 'water_company', 'district', 'other')),
  address text,
  phone text,
  website text,
  ccs_contact_name text,
  ccs_contact_email text,
  default_submission_method text not null default 'email' check (default_submission_method in ('email', 'portal_assist')),
  submission_email text,
  portal_name text,
  portal_url text,
  report_template_id uuid,              -- FK added after report_templates exists
  requires_cert_and_kit_docs boolean not null default false,
  failed_test_rule text,                -- e.g. "file immediately"
  file_failed_tests_immediately boolean not null default false,
  failed_repair_notice_days int,        -- e.g. Washington Water: notify if not repaired within 3 days
  due_rule_text text,
  due_rule jsonb not null default '{}'::jsonb,  -- structured, e.g. {"annual":"within_due_month","new_or_repair_days":30}
  requires_test_tag boolean not null default false,
  notes text,
  verification_status text not null default 'unverified' check (verification_status in ('verified', 'unverified')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
select app.track_table('public.purveyors');

-- Organization-specific purveyor settings.
create table public.purveyor_settings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  purveyor_id uuid not null references public.purveyors(id),
  submission_method text check (submission_method in ('email', 'portal_assist')),  -- null = purveyor default
  submission_email_override text,
  report_template_id uuid,
  cc_customer_default boolean not null default true,
  attach_cert_and_kit_docs boolean,     -- null = purveyor default
  batch_sending text not null default 'immediate' check (batch_sending in ('immediate', 'daily')),
  -- Test mode: emails go to the owner, not the purveyor, until switched live. Sends to cities can't be undone.
  live_sending boolean not null default false,
  tester_account_notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  unique (organization_id, purveyor_id)
);
select app.track_table('public.purveyor_settings');

-- Which testers hold an account on which purveyor portal (no passwords stored).
create table public.tester_portal_accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  user_id uuid not null references public.profiles(id),
  purveyor_id uuid not null references public.purveyors(id),
  username_hint text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  unique (user_id, purveyor_id)
);
select app.track_table('public.tester_portal_accounts');

-- ---------------------------------------------------------------------------
-- Report templates (layouts as data). organization_id null = built-in template.
-- ---------------------------------------------------------------------------
create table public.report_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id),
  purveyor_id uuid references public.purveyors(id),
  code text not null,                   -- e.g. generic_wa, lacey, wa_water
  name text not null,
  version text not null default '1',
  layout_type text not null check (layout_type in ('pdf_overlay', 'rendered')),
  source_pdf_path text,                 -- for pdf_overlay: the purveyor's blank form in Storage
  field_mappings jsonb not null default '{}'::jsonb,
  required_fields text[] not null default '{}',
  includes_photos boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
select app.track_table('public.report_templates');

alter table public.purveyors
  add constraint purveyors_report_template_fk foreign key (report_template_id) references public.report_templates(id);
alter table public.purveyor_settings
  add constraint purveyor_settings_report_template_fk foreign key (report_template_id) references public.report_templates(id);

-- ---------------------------------------------------------------------------
-- Guard: only an owner can change role, active, organization or permissions on a profile.
-- RLS lets a tester update their own row; this stops privilege escalation.
-- ---------------------------------------------------------------------------
create or replace function app.guard_profile_update() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null and not app.is_owner() then
    if new.role is distinct from old.role
       or new.active is distinct from old.active
       or new.permissions is distinct from old.permissions
       or new.email is distinct from old.email
       or new.deleted_at is distinct from old.deleted_at then
      raise exception 'only the owner can change role, active, email or permissions';
    end if;
  end if;
  -- An owner can't demote or deactivate themself (would leave the org without an owner).
  if auth.uid() = old.id and old.role = 'owner' and (new.role <> 'owner' or not new.active) then
    raise exception 'an owner cannot remove their own owner role';
  end if;
  return new;
end $$;
create trigger guard_profile_update before update on public.profiles
  for each row execute function app.guard_profile_update();
