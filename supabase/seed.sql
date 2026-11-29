-- Local development data only (applied by `npx supabase db reset`). Never run against production.
-- Logins (password for both: password123):
--   owner@lbf.local   (owner)
--   tester@lbf.local  (tester)

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change)
values
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated',
   'owner@lbf.local', crypt('password123', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '22222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated',
   'tester@lbf.local', crypt('password123', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), id, id::text, json_build_object('sub', id::text, 'email', email)::jsonb, 'email', now(), now(), now()
from auth.users where email in ('owner@lbf.local', 'tester@lbf.local');

select app.bootstrap_organization('Lacey Backflow & Irrigation (dev)', 'owner@lbf.local', 'Dev Owner');

insert into public.profiles (id, organization_id, name, email, role, bat_cert_number, bat_cert_expiry)
select '22222222-2222-4222-8222-222222222222', organization_id, 'Dev Tester', 'tester@lbf.local', 'tester', 'BAT-DEV-1', '2026-12-31'
from public.profiles where id = '11111111-1111-4111-8111-111111111111';

insert into public.test_kits (organization_id, user_id, make, model, serial_number, last_lab_verification_date, is_primary)
select organization_id, id, 'Mid-West Instrument', '845-5', 'DEV-KIT-1', current_date - 200, true
from public.profiles where id = '22222222-2222-4222-8222-222222222222';
