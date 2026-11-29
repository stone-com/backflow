-- M-A Foundation: built-in data shared by every organization, storage buckets,
-- and the function that creates an organization with its first owner.

-- ---------------------------------------------------------------------------
-- Washington rule set (organization_id null = jurisdiction default).
-- Values here are taken from the WACs cited in docs/SPEC.md section 8.
-- Pass/fail thresholds are NOT here: they are UNVERIFIED and seeded empty (spec 8.3).
-- ---------------------------------------------------------------------------
insert into public.rule_sets (
  id, organization_id, jurisdiction, name, version, effective_date, assembly_types,
  required_report_fields, calibration_max_age_days, cert_expiry_rule, expiry_alert_days,
  certification_statement, record_retention_years, source_notes
) values (
  '00000000-0000-4000-8000-000000000001', null, 'WA', 'Washington State (DOH)', '1', '2026-01-01',
  array['DCVA','RPBA','PVBA','SVBA','DCDA','RPDA','AVB','AG'],
  '[
    {"key":"facility_name","label":"Facility name","group":"facility"},
    {"key":"service_address","label":"Service address","group":"facility"},
    {"key":"owner_contact","label":"Owner or representative name and contact","group":"facility"},
    {"key":"downstream_hazard","label":"Downstream hazard or premises description (if known)","group":"facility","optional":true},
    {"key":"assembly_location","label":"Physical location","group":"assembly"},
    {"key":"assembly_type","label":"Assembly type","group":"assembly"},
    {"key":"manufacturer","label":"Manufacturer","group":"assembly"},
    {"key":"model","label":"Model","group":"assembly"},
    {"key":"serial_number","label":"Serial number (if applicable)","group":"assembly"},
    {"key":"size","label":"Size","group":"assembly"},
    {"key":"wa_approved","label":"Met WA approval requirements at time of inspection","group":"assembly"},
    {"key":"installation_status","label":"New, existing or replacement","group":"assembly"},
    {"key":"old_serial_number","label":"Previous assembly serial (replacements, if known)","group":"assembly","optional":true},
    {"key":"proper_installation","label":"Properly installed in an approved orientation","group":"installation"},
    {"key":"rp_air_gap_ok","label":"RPBA: air gap under relief valve meets requirements","group":"installation","applies_to":["RPBA","RPDA"]},
    {"key":"initial_readings","label":"Initial test readings","group":"results"},
    {"key":"final_readings","label":"Readings after maintenance or repair (if applicable)","group":"results","optional":true},
    {"key":"result_per_test","label":"Pass or fail for each test","group":"results"},
    {"key":"repairs","label":"Maintenance/repairs and parts used (if applicable)","group":"repairs","optional":true},
    {"key":"test_kit","label":"Test kit manufacturer, model, serial, last accuracy verification date","group":"test_kit"},
    {"key":"air_gap","label":"Air gap: supply pipe diameter, separation, approved","group":"air_gap","applies_to":["AG"]},
    {"key":"remarks","label":"Remarks: non-approved assembly, missing/defective parts, conditions","group":"remarks","optional":true},
    {"key":"bat_info","label":"BAT printed name, company, phone, DOH certification number","group":"bat"},
    {"key":"dates","label":"Date of each inspection, test, maintenance or repair","group":"bat"},
    {"key":"certification_statement","label":"Certification statement","group":"bat"},
    {"key":"bat_signature","label":"BAT signature","group":"bat"}
  ]'::jsonb,
  365, 'dec31', '{60,30}',
  'I certify that I personally inspected and field tested the assembly described above (or personally inspected the air gap or AVB), that I used field test procedures that meet the requirements of WAC 246-290-490(7)(d), and that the information in this report is true, complete and accurate.',
  5,
  'Required content: WAC 246-292-036. Kit accuracy within 12 months: WAC 246-292-034(6). Retention: WAC 246-290-490(8). Statement wording drafted from WAC 246-292-036(12); owner should confirm.'
);

-- ---------------------------------------------------------------------------
-- Built-in report templates. Field mappings are filled in M-D.
-- ---------------------------------------------------------------------------
insert into public.report_templates (id, organization_id, code, name, layout_type, includes_photos) values
  ('00000000-0000-4000-8000-000000000101', null, 'generic_wa', 'Generic WA report (WAC 246-292-036)', 'rendered', false),
  ('00000000-0000-4000-8000-000000000102', null, 'lacey', 'City of Lacey test report form', 'pdf_overlay', false),
  ('00000000-0000-4000-8000-000000000103', null, 'wa_water', 'Washington Water test report form', 'pdf_overlay', false);

-- ---------------------------------------------------------------------------
-- Create an organization and its first owner. Run with the service role
-- (or from SQL editor) after the owner's auth user exists.
-- ---------------------------------------------------------------------------
create or replace function app.create_organization_with_owner(
  p_org_name text, p_owner_user_id uuid, p_owner_name text, p_owner_email text
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid;
begin
  insert into public.organizations (name, owner_notification_email)
  values (p_org_name, p_owner_email) returning id into v_org;

  insert into public.profiles (id, organization_id, name, email, role)
  values (p_owner_user_id, v_org, p_owner_name, p_owner_email, 'owner');

  return v_org;
end $$;
revoke all on function app.create_organization_with_owner(text, uuid, text, text) from public, anon, authenticated;
grant execute on function app.create_organization_with_owner(text, uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- Storage buckets (Supabase only). Paths start with the organization id:
--   branding/<org_id>/logo.png, credentials/<org_id>/<user_id>/cert.pdf
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public) values
      ('branding', 'branding', false),
      ('credentials', 'credentials', false)
    on conflict (id) do nothing;

    execute $p$
      create policy "org members read org files" on storage.objects for select to authenticated
        using (bucket_id in ('branding', 'credentials')
               and (storage.foldername(name))[1] = app.current_org_id()::text)
    $p$;
    execute $p$
      create policy "owner writes branding" on storage.objects for insert to authenticated
        with check (bucket_id = 'branding' and app.is_owner()
                    and (storage.foldername(name))[1] = app.current_org_id()::text)
    $p$;
    execute $p$
      create policy "owner or self writes credentials" on storage.objects for insert to authenticated
        with check (bucket_id = 'credentials'
                    and (storage.foldername(name))[1] = app.current_org_id()::text
                    and (app.is_owner() or (storage.foldername(name))[2] = auth.uid()::text))
    $p$;
    execute $p$
      create policy "owner or self updates org files" on storage.objects for update to authenticated
        using (bucket_id in ('branding', 'credentials')
               and (storage.foldername(name))[1] = app.current_org_id()::text
               and (app.is_owner() or (storage.foldername(name))[2] = auth.uid()::text))
    $p$;
  end if;
end $$;
