-- M-B: spreadsheet import (dry run, commit, rollback) and record search.
--
-- The browser parses the spreadsheet and maps columns to the field names below; the database
-- does matching, duplicate detection and writes, in one transaction.
--
-- Row fields (all text, all optional unless noted):
--   customer_name (required), customer_type, contact_name, phone, phone_alt, email,
--   billing_street, billing_city, billing_state, billing_zip, customer_legacy_id, auto_renew ('true'/'false'),
--   site_street (required), site_city, site_state, site_zip, facility_name, site_class, purveyor_name,
--   purveyor_account_number, meter_numbers, access_notes, gate_code, site_notes,
--   assembly_type, manufacturer, model, serial_number, size, location, hazard_type, service_month (1-12),
--   legacy_status_flag, assembly_meter_number, assembly_notes,
--   last_test_date (YYYY-MM-DD), last_test_result (pass/fail), tester_name, legacy_job_number,
--   _raw (object: the original spreadsheet row, stored with legacy history)

revoke execute on function public.replace_assembly(uuid, jsonb) from public, anon;

create or replace function app.blank(p text) returns boolean language sql immutable as $$
  select p is null or btrim(p) = ''
$$;

create or replace function app.import_records(
  p_rows jsonb, p_file_name text, p_mapping jsonb, p_options jsonb, p_dry_run boolean
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := app.current_org_id();
  v_on_dup text := coalesce(p_options ->> 'on_duplicate', 'skip');   -- skip | fill_blanks
  v_batch uuid := gen_random_uuid();
  v_row jsonb;
  v_i int := 0;
  v_results jsonb := '[]'::jsonb;
  v_updates jsonb := '[]'::jsonb;
  v_counts jsonb := '{"customers_created":0,"customers_matched":0,"sites_created":0,"sites_matched":0,
                      "assemblies_created":0,"assemblies_matched":0,"assemblies_updated":0,"history_created":0,
                      "rows_ok":0,"rows_skipped":0,"rows_error":0}'::jsonb;
  v_customer uuid; v_site uuid; v_assembly uuid; v_purveyor uuid;
  v_status text; v_msgs text[]; v_type text; v_month int; v_before jsonb; v_after jsonb;
  v_result jsonb;
begin
  if v_org is null or not app.is_owner() then
    raise exception 'Only the owner can import records' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'rows must be an array'; end if;
  if jsonb_array_length(p_rows) > 20000 then raise exception 'Import at most 20,000 rows at a time'; end if;
  if v_on_dup not in ('skip', 'fill_blanks') then raise exception 'on_duplicate must be skip or fill_blanks'; end if;

  begin  -- subtransaction: a dry run raises at the end to undo every write
    insert into public.import_batches (id, organization_id, file_name, mapping, options, row_count)
    values (v_batch, v_org, p_file_name, coalesce(p_mapping, '{}'), coalesce(p_options, '{}'), jsonb_array_length(p_rows));

    for v_row in select * from jsonb_array_elements(p_rows) loop
      v_i := v_i + 1;
      v_msgs := '{}'; v_status := 'ok';
      v_customer := null; v_site := null; v_assembly := null; v_purveyor := null;

      -- Validate --------------------------------------------------------------
      if app.blank(v_row ->> 'customer_name') then v_msgs := array_append(v_msgs, 'Customer name is missing.'); end if;
      if app.blank(v_row ->> 'site_street') then v_msgs := array_append(v_msgs, 'Service address is missing.'); end if;
      v_type := upper(nullif(btrim(v_row ->> 'assembly_type'), ''));
      if v_type is not null and not exists (select 1 from public.assembly_types where code = v_type) then
        v_msgs := array_append(v_msgs, format('Unknown assembly type "%s".', v_row ->> 'assembly_type'));
      end if;
      if v_type is null and not (app.blank(v_row ->> 'serial_number') and app.blank(v_row ->> 'manufacturer')) then
        v_msgs := array_append(v_msgs, 'Assembly type is missing.');
      end if;
      v_month := null;
      if not app.blank(v_row ->> 'service_month') then
        if (v_row ->> 'service_month') ~ '^\s*([1-9]|1[0-2])\s*$' then v_month := (v_row ->> 'service_month')::int;
        else v_msgs := array_append(v_msgs, format('Service month "%s" is not 1-12.', v_row ->> 'service_month')); end if;
      end if;
      if not app.blank(v_row ->> 'last_test_date') and (v_row ->> 'last_test_date') !~ '^\d{4}-\d{2}-\d{2}$' then
        v_msgs := array_append(v_msgs, format('Last test date "%s" is not a date.', v_row ->> 'last_test_date'));
      end if;
      if not app.blank(v_row ->> 'last_test_result') and lower(v_row ->> 'last_test_result') not in ('pass', 'fail') then
        v_msgs := array_append(v_msgs, format('Last test result "%s" must be pass or fail.', v_row ->> 'last_test_result'));
      end if;

      if cardinality(v_msgs) > 0 then
        v_counts := jsonb_set(v_counts, '{rows_error}', to_jsonb((v_counts ->> 'rows_error')::int + 1));
        v_results := v_results || jsonb_build_object('row', v_i, 'status', 'error', 'messages', to_jsonb(v_msgs));
        continue;
      end if;

      -- Customer: match on name (case-insensitive) ------------------------------
      select id into v_customer from public.customers
      where organization_id = v_org and deleted_at is null and lower(btrim(name)) = lower(btrim(v_row ->> 'customer_name'))
      order by created_at limit 1;
      if v_customer is null then
        insert into public.customers (organization_id, name, type, contact_name, phone, phone_alt, email,
          billing_street, billing_city, billing_state, billing_zip, legacy_id, auto_renew_annual_service, import_batch_id)
        values (v_org, btrim(v_row ->> 'customer_name'),
          coalesce(nullif(v_row ->> 'customer_type', ''), 'residential_owner'),
          nullif(btrim(v_row ->> 'contact_name'), ''), nullif(btrim(v_row ->> 'phone'), ''), nullif(btrim(v_row ->> 'phone_alt'), ''),
          nullif(btrim(v_row ->> 'email'), ''), nullif(btrim(v_row ->> 'billing_street'), ''), nullif(btrim(v_row ->> 'billing_city'), ''),
          nullif(btrim(v_row ->> 'billing_state'), ''), nullif(btrim(v_row ->> 'billing_zip'), ''),
          nullif(btrim(v_row ->> 'customer_legacy_id'), ''), coalesce(lower(v_row ->> 'auto_renew') in ('true','t','yes','y','1'), false), v_batch)
        returning id into v_customer;
        v_counts := jsonb_set(v_counts, '{customers_created}', to_jsonb((v_counts ->> 'customers_created')::int + 1));
      else
        v_counts := jsonb_set(v_counts, '{customers_matched}', to_jsonb((v_counts ->> 'customers_matched')::int + 1));
        if coalesce(lower(v_row ->> 'auto_renew') in ('true','t','yes','y','1'), false) then
          update public.customers set auto_renew_annual_service = true
          where id = v_customer and not auto_renew_annual_service
          returning to_jsonb(customers.*) into v_after;
          if v_after is not null then
            v_updates := v_updates || jsonb_build_object('table', 'customers', 'id', v_customer, 'before', jsonb_build_object('auto_renew_annual_service', false));
            v_after := null;
          end if;
        end if;
      end if;

      -- Purveyor by name -------------------------------------------------------
      if not app.blank(v_row ->> 'purveyor_name') then
        select id into v_purveyor from public.purveyors
        where (organization_id = v_org or organization_id is null) and deleted_at is null
          and (lower(name) = lower(btrim(v_row ->> 'purveyor_name'))
               or lower(name) = 'city of ' || lower(btrim(v_row ->> 'purveyor_name'))
               or lower(name) like lower(btrim(v_row ->> 'purveyor_name')) || '%')
        order by length(name) limit 1;
        if v_purveyor is null then v_msgs := array_append(v_msgs, format('Purveyor "%s" not found; left blank.', v_row ->> 'purveyor_name')); end if;
      end if;

      -- Site: match on normalized street (+ zip when both have one) under this customer --
      select id into v_site from public.sites
      where customer_id = v_customer and deleted_at is null
        and app.normalize_street(street) = app.normalize_street(v_row ->> 'site_street')
        and (zip is null or app.blank(v_row ->> 'site_zip') or left(zip, 5) = left(btrim(v_row ->> 'site_zip'), 5))
      order by created_at limit 1;
      if v_site is null then
        if exists (select 1 from public.sites s where s.organization_id = v_org and s.deleted_at is null
                   and s.customer_id <> v_customer
                   and app.normalize_street(s.street) = app.normalize_street(v_row ->> 'site_street')) then
          v_msgs := array_append(v_msgs, 'This address is also on another customer.');
        end if;
        insert into public.sites (organization_id, customer_id, facility_name, street, city, state, zip, site_class,
          purveyor_id, purveyor_account_number, meter_numbers, access_notes, gate_code, notes, import_batch_id)
        values (v_org, v_customer, nullif(btrim(v_row ->> 'facility_name'), ''), btrim(v_row ->> 'site_street'),
          nullif(btrim(v_row ->> 'site_city'), ''), coalesce(nullif(btrim(v_row ->> 'site_state'), ''), 'WA'),
          nullif(btrim(v_row ->> 'site_zip'), ''),
          case when lower(coalesce(v_row ->> 'site_class', '')) in ('commercial', 'c', 'com', 'non-residential') then 'commercial' else 'residential' end,
          v_purveyor, nullif(btrim(v_row ->> 'purveyor_account_number'), ''), nullif(btrim(v_row ->> 'meter_numbers'), ''),
          nullif(btrim(v_row ->> 'access_notes'), ''), nullif(btrim(v_row ->> 'gate_code'), ''), nullif(btrim(v_row ->> 'site_notes'), ''), v_batch)
        returning id into v_site;
        v_counts := jsonb_set(v_counts, '{sites_created}', to_jsonb((v_counts ->> 'sites_created')::int + 1));
      else
        v_counts := jsonb_set(v_counts, '{sites_matched}', to_jsonb((v_counts ->> 'sites_matched')::int + 1));
      end if;

      -- Assembly: match on serial at this site (or same type with no serial) -------
      if v_type is not null then
        select id into v_assembly from public.assemblies a
        where a.site_id = v_site and a.deleted_at is null and a.status = 'active'
          and (case when app.blank(v_row ->> 'serial_number')
                    then a.serial_number is null and a.assembly_type = v_type
                    else lower(btrim(a.serial_number)) = lower(btrim(v_row ->> 'serial_number')) end)
        order by created_at limit 1;

        if v_assembly is null then
          if not app.blank(v_row ->> 'serial_number') and exists (
              select 1 from public.assemblies a where a.organization_id = v_org and a.deleted_at is null
              and lower(btrim(a.serial_number)) = lower(btrim(v_row ->> 'serial_number'))) then
            v_msgs := array_append(v_msgs, 'This serial number is also on another site.');
          end if;
          insert into public.assemblies (organization_id, site_id, assembly_type, manufacturer, model, serial_number, size,
            location, hazard_type, service_month, legacy_status_flag, meter_number, notes, import_raw, import_batch_id)
          values (v_org, v_site, v_type, nullif(btrim(v_row ->> 'manufacturer'), ''), nullif(btrim(v_row ->> 'model'), ''),
            nullif(btrim(v_row ->> 'serial_number'), ''), nullif(btrim(v_row ->> 'size'), ''), nullif(btrim(v_row ->> 'location'), ''),
            nullif(btrim(v_row ->> 'hazard_type'), ''), v_month, nullif(btrim(v_row ->> 'legacy_status_flag'), ''),
            nullif(btrim(v_row ->> 'assembly_meter_number'), ''), nullif(btrim(v_row ->> 'assembly_notes'), ''),
            v_row -> '_raw', v_batch)
          returning id into v_assembly;
          v_counts := jsonb_set(v_counts, '{assemblies_created}', to_jsonb((v_counts ->> 'assemblies_created')::int + 1));
        elsif v_on_dup = 'skip' then
          v_status := 'skipped';
          v_msgs := array_append(v_msgs, 'Assembly already exists; row skipped.');
          v_counts := jsonb_set(v_counts, '{assemblies_matched}', to_jsonb((v_counts ->> 'assemblies_matched')::int + 1));
        else
          -- fill_blanks: only fill fields that are empty today; remember old values for rollback
          select to_jsonb(a.*) into v_before from public.assemblies a where a.id = v_assembly;
          update public.assemblies a set
            manufacturer = coalesce(a.manufacturer, nullif(btrim(v_row ->> 'manufacturer'), '')),
            model = coalesce(a.model, nullif(btrim(v_row ->> 'model'), '')),
            size = coalesce(a.size, nullif(btrim(v_row ->> 'size'), '')),
            location = coalesce(a.location, nullif(btrim(v_row ->> 'location'), '')),
            hazard_type = coalesce(a.hazard_type, nullif(btrim(v_row ->> 'hazard_type'), '')),
            service_month = coalesce(a.service_month, v_month),
            legacy_status_flag = coalesce(a.legacy_status_flag, nullif(btrim(v_row ->> 'legacy_status_flag'), '')),
            meter_number = coalesce(a.meter_number, nullif(btrim(v_row ->> 'assembly_meter_number'), ''))
          where a.id = v_assembly;
          v_updates := v_updates || jsonb_build_object('table', 'assemblies', 'id', v_assembly,
            'before', v_before - 'updated_at' - 'updated_by' - 'created_at' - 'created_by');
          v_counts := jsonb_set(v_counts, '{assemblies_updated}', to_jsonb((v_counts ->> 'assemblies_updated')::int + 1));
        end if;

        -- Legacy test history (never duplicated for the same assembly + date)
        if v_status = 'ok' and not app.blank(v_row ->> 'last_test_date') and not exists (
            select 1 from public.legacy_test_records l where l.assembly_id = v_assembly and l.deleted_at is null
            and l.test_date = (v_row ->> 'last_test_date')::date) then
          insert into public.legacy_test_records (organization_id, assembly_id, test_date, result, tester_name,
            legacy_job_number, raw, import_batch_id)
          values (v_org, v_assembly, (v_row ->> 'last_test_date')::date, nullif(lower(v_row ->> 'last_test_result'), ''),
            nullif(btrim(v_row ->> 'tester_name'), ''), nullif(btrim(v_row ->> 'legacy_job_number'), ''),
            coalesce(v_row -> '_raw', '{}'::jsonb), v_batch);
          v_counts := jsonb_set(v_counts, '{history_created}', to_jsonb((v_counts ->> 'history_created')::int + 1));
        end if;
      end if;

      if v_status = 'skipped' then
        v_counts := jsonb_set(v_counts, '{rows_skipped}', to_jsonb((v_counts ->> 'rows_skipped')::int + 1));
      else
        v_counts := jsonb_set(v_counts, '{rows_ok}', to_jsonb((v_counts ->> 'rows_ok')::int + 1));
      end if;
      v_results := v_results || jsonb_build_object('row', v_i, 'status', v_status, 'messages', to_jsonb(v_msgs),
        'customer_id', v_customer, 'site_id', v_site, 'assembly_id', v_assembly);
    end loop;

    update public.import_batches set summary = v_counts || jsonb_build_object('updates', v_updates), row_results = v_results
    where id = v_batch;

    v_result := jsonb_build_object('batch_id', case when p_dry_run then null else v_batch end,
      'dry_run', p_dry_run, 'summary', v_counts, 'rows', v_results);

    if p_dry_run then
      raise exception using errcode = 'P0D01', message = 'dry run';
    end if;
  exception when sqlstate 'P0D01' then
    null;  -- dry run: everything above is rolled back, v_result survives
  end;

  return v_result;
end $$;

create or replace function public.import_records(
  p_rows jsonb, p_file_name text default null, p_mapping jsonb default '{}', p_options jsonb default '{}', p_dry_run boolean default true
) returns jsonb language sql security invoker set search_path = public, pg_temp as $$
  select app.import_records(p_rows, p_file_name, p_mapping, p_options, p_dry_run)
$$;
revoke execute on function public.import_records(jsonb, text, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.import_records(jsonb, text, jsonb, jsonb, boolean) to authenticated;
grant execute on function app.import_records(jsonb, text, jsonb, jsonb, boolean) to authenticated;

-- Undo an import: soft-delete everything it created and restore anything it filled in.
create or replace function public.rollback_import(p_batch uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_batch public.import_batches; v_u jsonb; n_c int; n_s int; n_a int; n_h int;
begin
  if not app.is_owner() then raise exception 'Only the owner can undo an import' using errcode = '42501'; end if;
  select * into v_batch from public.import_batches where id = p_batch and organization_id = app.current_org_id() for update;
  if not found then raise exception 'Import not found'; end if;
  if v_batch.status = 'rolled_back' then raise exception 'This import was already undone'; end if;

  update public.legacy_test_records set deleted_at = now() where import_batch_id = p_batch and deleted_at is null;
  get diagnostics n_h = row_count;
  update public.assemblies set deleted_at = now() where import_batch_id = p_batch and deleted_at is null;
  get diagnostics n_a = row_count;
  update public.sites set deleted_at = now() where import_batch_id = p_batch and deleted_at is null;
  get diagnostics n_s = row_count;
  update public.customers set deleted_at = now() where import_batch_id = p_batch and deleted_at is null;
  get diagnostics n_c = row_count;

  for v_u in select * from jsonb_array_elements(coalesce(v_batch.summary -> 'updates', '[]')) loop
    if v_u ->> 'table' = 'assemblies' then
      update public.assemblies a set
        manufacturer = b.manufacturer, model = b.model, size = b.size, location = b.location, hazard_type = b.hazard_type,
        service_month = b.service_month, legacy_status_flag = b.legacy_status_flag, meter_number = b.meter_number
      from jsonb_populate_record(null::public.assemblies, v_u -> 'before') b
      where a.id = (v_u ->> 'id')::uuid;
    elsif v_u ->> 'table' = 'customers' then
      update public.customers set auto_renew_annual_service = (v_u -> 'before' ->> 'auto_renew_annual_service')::boolean
      where id = (v_u ->> 'id')::uuid;
    end if;
  end loop;

  update public.import_batches set status = 'rolled_back', rolled_back_at = now() where id = p_batch;
  perform app.log_event('rollback_import', 'import_batches', p_batch,
    jsonb_build_object('customers', n_c, 'sites', n_s, 'assemblies', n_a, 'history', n_h));
  return jsonb_build_object('customers', n_c, 'sites', n_s, 'assemblies', n_a, 'history', n_h);
end $$;
revoke execute on function public.rollback_import(uuid) from public, anon;
grant execute on function public.rollback_import(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Search across customers, sites and assemblies. SECURITY INVOKER: RLS decides what you see.
-- Matches name, contact, phone (digits only), email, address, facility, meter #, purveyor account #,
-- serial # (current and old) and purveyor assembly ID.
-- ---------------------------------------------------------------------------
create or replace function public.search_records(p_query text, p_limit int default 25)
returns table (kind text, id uuid, title text, subtitle text, customer_id uuid, site_id uuid)
language sql stable security invoker set search_path = public, pg_temp as $$
  with q as (
    select '%' || replace(replace(btrim(p_query), '%', '\%'), '_', '\_') || '%' as pat,
           nullif(regexp_replace(p_query, '\D', '', 'g'), '') as digits
  )
  (select 'customer', c.id, c.name,
          concat_ws(' · ', nullif(c.contact_name, ''), nullif(c.phone, ''), nullif(c.email, '')),
          c.id, null::uuid
   from public.customers c, q
   where c.deleted_at is null and (
     c.name ilike q.pat
     or (coalesce(c.phone, '') || ' ' || coalesce(c.phone_alt, '') || ' ' || coalesce(c.email, '') || ' ' || coalesce(c.email_alt, '') || ' ' || coalesce(c.contact_name, '')) ilike q.pat
     or (q.digits is not null and length(q.digits) >= 4 and regexp_replace(coalesce(c.phone, '') || ' ' || coalesce(c.phone_alt, ''), '\D', '', 'g') like '%' || q.digits || '%'))
   order by c.name limit p_limit)
  union all
  (select 'site', s.id, concat_ws(', ', s.street, s.city),
          concat_ws(' · ', c.name, nullif(s.facility_name, ''),
            case when s.meter_numbers is not null then 'Meter ' || s.meter_numbers end,
            case when s.purveyor_account_number is not null then 'Acct ' || s.purveyor_account_number end),
          s.customer_id, s.id
   from public.sites s join public.customers c on c.id = s.customer_id, q
   where s.deleted_at is null and (
     (coalesce(s.facility_name, '') || ' ' || s.street || ' ' || coalesce(s.city, '') || ' ' || coalesce(s.zip, '')) ilike q.pat
     or (coalesce(s.meter_numbers, '') || ' ' || coalesce(s.purveyor_account_number, '')) ilike q.pat)
   order by s.street limit p_limit)
  union all
  (select 'assembly', a.id,
          concat_ws(' ', a.assembly_type, a.manufacturer, a.model, case when a.serial_number is not null then 'SN ' || a.serial_number end),
          concat_ws(' · ', s.street, c.name, case when a.status <> 'active' then a.status end),
          s.customer_id, s.id
   from public.assemblies a join public.sites s on s.id = a.site_id join public.customers c on c.id = s.customer_id, q
   where a.deleted_at is null and
     (coalesce(a.serial_number, '') || ' ' || coalesce(a.old_serial_number, '') || ' ' || coalesce(a.meter_number, '') || ' ' || coalesce(a.purveyor_assembly_id, '')) ilike q.pat
   order by a.serial_number limit p_limit)
$$;
revoke execute on function public.search_records(text, int) from public, anon;
grant execute on function public.search_records(text, int) to authenticated;
