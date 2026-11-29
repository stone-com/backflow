\set ON_ERROR_STOP 1
insert into auth.users (id, email) values ('cccccccc-0000-4000-8000-000000000001', 'Boss@Example.com');
do $$
declare v_org uuid;
begin
  v_org := app.bootstrap_organization('LBF', 'boss@example.com', 'Boss');
  if (select count(*) from public.purveyors where organization_id = v_org) <> 7 then raise exception 'FAIL: purveyors not seeded'; end if;
  if (select role from public.profiles where id = 'cccccccc-0000-4000-8000-000000000001') <> 'owner' then raise exception 'FAIL: owner profile'; end if;
  begin
    perform app.bootstrap_organization('LBF again', 'boss@example.com', 'Boss');
    raise exception 'FAIL: second bootstrap should error';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
end $$;
set role authenticated;
do $$ begin
  begin
    perform app.bootstrap_organization('x', 'boss@example.com', 'x');
    raise exception 'FAIL: authenticated must not bootstrap';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
