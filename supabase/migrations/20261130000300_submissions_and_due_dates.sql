-- M-E Submission + due dates (spec M5, M9, M10, 6.3, 6.5).
--  * submissions: one row per approved report to send to its purveyor (email or portal-assist queue)
--  * next due date on the assembly when a passing test is approved
--  * jobs for what is coming due (Auto customers: confirmed; others: due), by hand or daily via pg_cron

-- ---------------------------------------------------------------------------
-- Submissions
-- ---------------------------------------------------------------------------
create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  report_id uuid not null references public.reports(id),
  test_id uuid not null references public.tests(id),
  purveyor_id uuid references public.purveyors(id),   -- null: the site has no water system set
  method text not null check (method in ('email', 'portal_assist')),
  status text not null default 'queued' check (status in ('queued', 'sent', 'marked_submitted', 'rejected', 'cancelled')),
  failed_test boolean not null default false,          -- shown first; some purveyors want failed tests filed right away
  test_mode boolean,                                   -- email: true when it went to the owner instead of the purveyor
  to_emails text[],
  cc_emails text[],
  message_id text,
  last_error text,
  attempts int not null default 0,
  sent_at timestamptz,
  sent_by uuid references public.profiles(id),
  confirmation_number text,
  rejection_reason text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
create index submissions_queue_idx on public.submissions(organization_id, status) where deleted_at is null;
create index submissions_test_idx on public.submissions(test_id);
select app.track_table('public.submissions');

alter table public.submissions enable row level security;
revoke all on public.submissions from anon, authenticated;
grant select on public.submissions to authenticated;
grant all on public.submissions to service_role;
-- Owner reads all. Written only by the functions below and the send-submission Edge Function (service role).
create policy submissions_read on public.submissions for select to authenticated
  using (organization_id = app.current_org_id() and deleted_at is null and app.is_owner());

-- The email that a submission goes to, and whether this purveyor is live (otherwise: test mode to the owner).
create or replace function app.submission_target(p_org uuid, p_purveyor uuid)
returns table (method text, to_email text, live boolean, cc_customer boolean, attach_docs boolean, file_failed_now boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(ps.submission_method, p.default_submission_method),
         coalesce(nullif(btrim(ps.submission_email_override), ''), nullif(btrim(p.submission_email), '')),
         coalesce(ps.live_sending, false), coalesce(ps.cc_customer_default, true),
         coalesce(ps.attach_cert_and_kit_docs, p.requires_cert_and_kit_docs), p.file_failed_tests_immediately
  from public.purveyors p
  left join public.purveyor_settings ps on ps.purveyor_id = p.id and ps.organization_id = p_org and ps.deleted_at is null
  where p.id = p_purveyor
$$;

-- ---------------------------------------------------------------------------
-- Next due date: after a passing approved test, the same service month one cycle later (spec 6.5).
-- Due at the end of that month (Lacey: "within the month due").
-- ---------------------------------------------------------------------------
create or replace function app.next_due_after(p_test_date date, p_service_month int, p_frequency_months int)
returns date language sql immutable as $$
  select (date_trunc('month', case
            when p_frequency_months % 12 = 0 and p_service_month is not null
              then make_date(extract(year from p_test_date)::int + p_frequency_months / 12, p_service_month, 1)
            else (date_trunc('month', p_test_date) + make_interval(months => p_frequency_months))::date
          end) + interval '1 month' - interval '1 day')::date
$$;

-- When an approved test gets its first report: queue the submission and move the due date.
-- (Regenerated PDFs are version 2+ and change neither.)
create or replace function app.after_first_report() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.tests; v_purveyor uuid; tg record; v_sm int; v_freq int;
begin
  if new.version <> 1 then return new; end if;
  select * into t from public.tests where id = new.test_id;
  if t.review_status <> 'approved' then return new; end if;

  select s.purveyor_id into v_purveyor from public.jobs j join public.sites s on s.id = j.site_id where j.id = t.job_id;
  select * into tg from app.submission_target(t.organization_id, v_purveyor);
  -- an amendment replaces what is still waiting to be sent for the original
  update public.submissions set status = 'cancelled', notes = 'Replaced by an amended report'
  where test_id = t.amended_from_test_id and status = 'queued' and deleted_at is null;
  insert into public.submissions (organization_id, report_id, test_id, purveyor_id, method, failed_test, created_by)
  values (t.organization_id, new.id, t.id, v_purveyor, coalesce(tg.method, 'email'), t.overall_result = 'fail', auth.uid());

  if t.overall_result = 'pass' and t.amended_from_test_id is null then
    select coalesce(service_month, extract(month from t.test_date)::int), test_frequency_months into v_sm, v_freq
    from public.assemblies where id = t.assembly_id;
    update public.assemblies
    set service_month = v_sm,
        next_due_date = greatest(coalesce(next_due_date, '-infinity'::date), app.next_due_after(t.test_date, v_sm, v_freq))
    where id = t.assembly_id and status = 'active';
  end if;
  return new;
end $$;
create trigger reports_after_first after insert on public.reports for each row execute function app.after_first_report();

-- Portal-assist: the owner entered it in the portal.
create or replace function public.mark_submitted(p_submission uuid, p_confirmation text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require_owner();
  update public.submissions set status = 'marked_submitted', confirmation_number = nullif(btrim(p_confirmation), ''),
    sent_at = now(), sent_by = auth.uid()
  where id = p_submission and organization_id = app.current_org_id() and status in ('queued', 'rejected') and deleted_at is null;
  if not found then raise exception 'Submission not found or already done'; end if;
  perform app.log_event('mark_submitted', 'submissions', p_submission, jsonb_build_object('confirmation', p_confirmation));
end $$;

-- The purveyor rejected the report. The test is then corrected through an amendment (spec 6.3 step 5).
create or replace function public.reject_submission(p_submission uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require_owner();
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Say why it was rejected'; end if;
  update public.submissions set status = 'rejected', rejection_reason = p_reason
  where id = p_submission and organization_id = app.current_org_id() and status in ('sent', 'marked_submitted', 'queued') and deleted_at is null;
  if not found then raise exception 'Submission not found'; end if;
  perform app.log_event('reject_submission', 'submissions', p_submission, jsonb_build_object('reason', p_reason));
end $$;

-- Not sending this one (e.g. sent another way). Kept on record.
create or replace function public.cancel_submission(p_submission uuid, p_note text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require_owner();
  update public.submissions set status = 'cancelled', notes = p_note
  where id = p_submission and organization_id = app.current_org_id() and status = 'queued' and deleted_at is null;
  if not found then raise exception 'Only a queued submission can be cancelled'; end if;
  perform app.log_event('cancel_submission', 'submissions', p_submission, jsonb_build_object('note', p_note));
end $$;

revoke execute on function public.mark_submitted(uuid, text), public.reject_submission(uuid, text), public.cancel_submission(uuid, text) from public, anon;
grant execute on function public.mark_submitted(uuid, text), public.reject_submission(uuid, text), public.cancel_submission(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Jobs for what is coming due (spec M5, M10). Groups assemblies per site. Assemblies already on an open job are skipped.
-- Auto customers get a confirmed job; others a "due" job for the owner to schedule.
-- ---------------------------------------------------------------------------
alter table public.jobs drop constraint jobs_source_check;
alter table public.jobs add constraint jobs_source_check
  check (source in ('manual', 'auto_renew', 'reminder_booking', 'purveyor_due_list', 'import', 'due_date'));

create or replace function app.create_due_jobs(p_org uuid, p_through date, p_auto_only boolean, p_dry_run boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; v_job uuid; n_jobs int := 0; n_auto int := 0; n_asm int := 0; v_result jsonb;
begin
  begin
    for r in
      select a.site_id, c.auto_renew_annual_service as auto,
             date_trunc('month', min(a.next_due_date))::date as month, array_agg(a.id order by a.assembly_type) as ids
      from public.assemblies a
      join public.sites s on s.id = a.site_id and s.deleted_at is null
      join public.customers c on c.id = s.customer_id and c.deleted_at is null
      where a.organization_id = p_org and a.deleted_at is null and a.status = 'active'
        and a.next_due_date is not null and a.next_due_date <= p_through
        and (not p_auto_only or c.auto_renew_annual_service)
        and not exists (select 1 from public.job_assemblies ja join public.jobs j on j.id = ja.job_id
                        where ja.assembly_id = a.id and ja.deleted_at is null and j.deleted_at is null
                          and j.status not in ('completed', 'cancelled'))
      group by a.site_id, c.auto_renew_annual_service
    loop
      insert into public.jobs (organization_id, site_id, job_type, status, target_month, source, notes)
      values (p_org, r.site_id, 'backflow_test', case when r.auto then 'confirmed' else 'due' end, r.month,
              case when r.auto then 'auto_renew' else 'due_date' end,
              case when r.auto then 'Auto customer: created automatically for the annual test.' else 'Created from the due date.' end)
      returning id into v_job;
      insert into public.job_assemblies (organization_id, job_id, assembly_id) select p_org, v_job, unnest(r.ids);
      n_jobs := n_jobs + 1; n_asm := n_asm + cardinality(r.ids);
      if r.auto then n_auto := n_auto + 1; end if;
    end loop;
    v_result := jsonb_build_object('dry_run', p_dry_run, 'jobs_created', n_jobs, 'auto_jobs', n_auto, 'assemblies', n_asm, 'through', p_through);
    if p_dry_run then raise exception using errcode = 'P0D01', message = 'dry run'; end if;
  exception when sqlstate 'P0D01' then
    return v_result;
  end;
  return v_result;
end $$;

create or replace function public.create_due_jobs(p_through date, p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
  perform app.require_owner();
  v := app.create_due_jobs(app.current_org_id(), p_through, false, p_dry_run);
  if not p_dry_run then perform app.log_event('create_due_jobs', 'jobs', null, v); end if;
  return v;
end $$;
revoke execute on function public.create_due_jobs(date, boolean) from public, anon;
grant execute on function public.create_due_jobs(date, boolean) to authenticated;

-- Daily: jobs for Auto customers due within the lead time (organizations.settings.auto_renew_lead_days, default 30).
create or replace function app.daily_auto_renew() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare o record; v jsonb;
begin
  for o in select id, timezone, coalesce((settings ->> 'auto_renew_lead_days')::int, 30) as lead from public.organizations loop
    v := app.create_due_jobs(o.id, ((now() at time zone o.timezone)::date + o.lead), true, false);
    if (v ->> 'jobs_created')::int > 0 then
      insert into public.audit_log (organization_id, actor_id, action, entity, entity_id, after)
      values (o.id, null, 'auto_renew_jobs', 'jobs', null, v);
    end if;
  end loop;
end $$;

-- Schedule it where pg_cron is available (hosted Supabase: enable it under Database > Extensions).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('lbf-daily-auto-renew', '15 13 * * *', 'select app.daily_auto_renew()');  -- 5:15 AM Pacific (UTC-8)
  end if;
exception when others then
  raise notice 'pg_cron not scheduled: %', sqlerrm;
end $$;

-- ---------------------------------------------------------------------------
-- Assemblies with a service month but no due date yet (imported records, new assemblies):
-- due at the end of the next occurrence of the service month, this month included.
-- ---------------------------------------------------------------------------
create or replace function app.next_service_month_end(p_service_month int, p_today date)
returns date language sql immutable as $$
  select case when p_service_month is null then null else (
    select (d + interval '1 month' - interval '1 day')::date
    from (select case when make_date(extract(year from p_today)::int, p_service_month, 1) < date_trunc('month', p_today)::date
                      then make_date(extract(year from p_today)::int + 1, p_service_month, 1)
                      else make_date(extract(year from p_today)::int, p_service_month, 1) end as d) x
  ) end
$$;

create or replace function app.default_next_due() returns trigger language plpgsql as $$
begin
  if new.next_due_date is null and new.service_month is not null and new.status = 'active' then
    new.next_due_date := app.next_service_month_end(new.service_month,
      (now() at time zone coalesce((select timezone from public.organizations where id = new.organization_id), 'America/Los_Angeles'))::date);
  end if;
  return new;
end $$;
create trigger assemblies_default_next_due before insert or update of service_month, next_due_date, status on public.assemblies
  for each row execute function app.default_next_due();

update public.assemblies set next_due_date = app.next_service_month_end(service_month, (now() at time zone 'America/Los_Angeles')::date)
where next_due_date is null and service_month is not null and status = 'active' and deleted_at is null;
