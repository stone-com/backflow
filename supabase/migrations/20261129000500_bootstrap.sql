-- One-call setup for a new organization, run once from the Supabase SQL editor
-- after creating the owner's login (Authentication > Users > Add user):
--
--   select app.bootstrap_organization('Lacey Backflow & Irrigation', 'owner@example.com', 'Owner Name');
--
-- Creates the organization, the owner profile and the starter purveyor list (all in test mode).
create or replace function app.bootstrap_organization(p_org_name text, p_owner_email text, p_owner_name text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid; v_org uuid;
begin
  select id into v_user from auth.users where lower(email) = lower(p_owner_email);
  if v_user is null then
    raise exception 'No login found for %. Create the user in Authentication > Users first.', p_owner_email;
  end if;
  if exists (select 1 from public.profiles where id = v_user) then
    raise exception '% already belongs to an organization', p_owner_email;
  end if;
  v_org := app.create_organization_with_owner(p_org_name, v_user, p_owner_name, p_owner_email);
  perform app.seed_south_sound_purveyors(v_org);
  return v_org;
end $$;
revoke all on function app.bootstrap_organization(text, text, text) from public, anon, authenticated;
grant execute on function app.bootstrap_organization(text, text, text) to service_role;
