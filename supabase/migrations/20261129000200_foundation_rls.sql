-- M-A Foundation: row-level security.
-- Rule of thumb: everyone signed in sees their own organization's settings data;
-- only the owner changes it. Testers see and edit their own credentials and kits.
-- Rows are never hard-deleted by app users (soft delete via deleted_at).

alter table public.organizations          enable row level security;
alter table public.profiles               enable row level security;
alter table public.audit_log              enable row level security;
alter table public.assembly_types         enable row level security;
alter table public.job_types              enable row level security;
alter table public.rule_sets              enable row level security;
alter table public.pass_fail_thresholds   enable row level security;
alter table public.test_kits              enable row level security;
alter table public.purveyors              enable row level security;
alter table public.purveyor_settings      enable row level security;
alter table public.tester_portal_accounts enable row level security;
alter table public.report_templates       enable row level security;

-- Table privileges. RLS still applies on top of these.
revoke all on public.organizations, public.profiles, public.audit_log, public.assembly_types, public.job_types,
  public.rule_sets, public.pass_fail_thresholds, public.test_kits, public.purveyors, public.purveyor_settings,
  public.tester_portal_accounts, public.report_templates from anon, authenticated;

grant select on public.assembly_types, public.job_types to authenticated;
grant select on public.audit_log to authenticated;
grant select, update on public.organizations to authenticated;
grant select, insert, update on public.profiles, public.rule_sets, public.pass_fail_thresholds, public.test_kits,
  public.purveyors, public.purveyor_settings, public.tester_portal_accounts, public.report_templates to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Lookups: readable by any signed-in user.
create policy assembly_types_read on public.assembly_types for select to authenticated using (true);
create policy job_types_read on public.job_types for select to authenticated using (true);

-- Organizations
create policy org_read on public.organizations for select to authenticated
  using (id = app.current_org_id());
create policy org_owner_update on public.organizations for update to authenticated
  using (id = app.current_org_id() and app.is_owner())
  with check (id = app.current_org_id());

-- Profiles: coworkers are visible (names on reports, assignment lists).
create policy profiles_read on public.profiles for select to authenticated
  using (organization_id = app.current_org_id() and (deleted_at is null or app.is_owner()));
create policy profiles_owner_insert on public.profiles for insert to authenticated
  with check (organization_id = app.current_org_id() and app.is_owner());
create policy profiles_update on public.profiles for update to authenticated
  using (organization_id = app.current_org_id() and (app.is_owner() or id = auth.uid()))
  with check (organization_id = app.current_org_id());
-- (app.guard_profile_update stops testers changing role/active/permissions.)

-- Audit log: owner reads; nobody writes directly (triggers do, as definer).
create policy audit_owner_read on public.audit_log for select to authenticated
  using (organization_id = app.current_org_id() and app.is_owner());

-- Shared-or-own tables: built-in rows (organization_id null) are read-only to everyone.
create policy rule_sets_read on public.rule_sets for select to authenticated
  using ((organization_id is null or organization_id = app.current_org_id()) and deleted_at is null);
create policy rule_sets_owner_insert on public.rule_sets for insert to authenticated
  with check (organization_id = app.current_org_id() and app.is_owner());
create policy rule_sets_owner_update on public.rule_sets for update to authenticated
  using (organization_id = app.current_org_id() and app.is_owner())
  with check (organization_id = app.current_org_id());

create policy purveyors_read on public.purveyors for select to authenticated
  using ((organization_id is null or organization_id = app.current_org_id()) and (deleted_at is null or app.is_owner()));
create policy purveyors_owner_insert on public.purveyors for insert to authenticated
  with check (organization_id = app.current_org_id() and app.is_owner());
create policy purveyors_owner_update on public.purveyors for update to authenticated
  using (organization_id = app.current_org_id() and app.is_owner())
  with check (organization_id = app.current_org_id());

create policy report_templates_read on public.report_templates for select to authenticated
  using ((organization_id is null or organization_id = app.current_org_id()) and deleted_at is null);
create policy report_templates_owner_insert on public.report_templates for insert to authenticated
  with check (organization_id = app.current_org_id() and app.is_owner());
create policy report_templates_owner_update on public.report_templates for update to authenticated
  using (organization_id = app.current_org_id() and app.is_owner())
  with check (organization_id = app.current_org_id());

-- Org-only tables, owner writes.
create policy thresholds_read on public.pass_fail_thresholds for select to authenticated
  using (organization_id = app.current_org_id() and (deleted_at is null or app.is_owner()));
create policy thresholds_owner_insert on public.pass_fail_thresholds for insert to authenticated
  with check (organization_id = app.current_org_id() and app.is_owner());
create policy thresholds_owner_update on public.pass_fail_thresholds for update to authenticated
  using (organization_id = app.current_org_id() and app.is_owner())
  with check (organization_id = app.current_org_id());

create policy purveyor_settings_read on public.purveyor_settings for select to authenticated
  using (organization_id = app.current_org_id());
create policy purveyor_settings_owner_insert on public.purveyor_settings for insert to authenticated
  with check (organization_id = app.current_org_id() and app.is_owner());
create policy purveyor_settings_owner_update on public.purveyor_settings for update to authenticated
  using (organization_id = app.current_org_id() and app.is_owner())
  with check (organization_id = app.current_org_id());

-- Test kits: owner sees and edits all; a tester sees and edits their own.
create policy test_kits_read on public.test_kits for select to authenticated
  using (organization_id = app.current_org_id()
         and (app.is_owner() or (user_id = auth.uid() and deleted_at is null)));
create policy test_kits_insert on public.test_kits for insert to authenticated
  with check (organization_id = app.current_org_id() and (app.is_owner() or user_id = auth.uid()));
create policy test_kits_update on public.test_kits for update to authenticated
  using (organization_id = app.current_org_id() and (app.is_owner() or user_id = auth.uid()))
  with check (organization_id = app.current_org_id() and (app.is_owner() or user_id = auth.uid()));

-- Portal accounts: owner manages; tester reads own.
create policy portal_accounts_read on public.tester_portal_accounts for select to authenticated
  using (organization_id = app.current_org_id() and (app.is_owner() or user_id = auth.uid()));
create policy portal_accounts_owner_insert on public.tester_portal_accounts for insert to authenticated
  with check (organization_id = app.current_org_id() and app.is_owner());
create policy portal_accounts_owner_update on public.tester_portal_accounts for update to authenticated
  using (organization_id = app.current_org_id() and app.is_owner())
  with check (organization_id = app.current_org_id());
