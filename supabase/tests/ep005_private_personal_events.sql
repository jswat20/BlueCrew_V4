\set ON_ERROR_STOP on
begin;

create function pg_temp.assert_personal_case(case_id text, passed boolean)
returns text
language plpgsql as $$
begin
  if passed is distinct from true then raise exception 'Personal event SQL assertion failed: %', case_id; end if;
  return 'PASS ' || case_id;
end;
$$;

-- Check effective privileges, including inherited grants and actual ownership.
select pg_temp.assert_personal_case('P0520-13 executor and table', (
  select not r.rolcanlogin and not r.rolinherit and not r.rolbypassrls and not r.rolsuper
    and not r.rolcreaterole and not r.rolcreatedb
    and c.relrowsecurity and c.relforcerowsecurity and c.relowner <> r.oid
    and not has_schema_privilege(r.oid, 'private', 'CREATE')
    -- PostgreSQL 17 records a bootstrap-superuser ADMIN-only grant for a CREATEROLE creator.
    -- No SET or INHERIT option or application-role membership may survive.
    and not exists (
      select from pg_catalog.pg_auth_members m
      where m.member = r.oid or (m.roleid = r.oid and not (
        m.member = (select relowner from pg_class where oid = c.oid)
        and m.grantor = 10 and m.admin_option and not m.set_option and not m.inherit_option))
    )
    and not exists (
      select from unnest(array['anon','authenticated','service_role']) app_role
      where has_table_privilege(app_role, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
         or has_any_column_privilege(app_role, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES'))
    and has_table_privilege(r.oid, c.oid, 'SELECT')
    and has_table_privilege(r.oid, c.oid, 'INSERT')
    and has_table_privilege(r.oid, c.oid, 'UPDATE')
    and has_table_privilege(r.oid, c.oid, 'DELETE')
    and not has_table_privilege(r.oid, c.oid, 'TRUNCATE,REFERENCES,TRIGGER')
  from pg_roles r cross join pg_class c
  where r.rolname = 'personal_calendar_executor' and c.oid = 'private.personal_calendar_events'::regclass
));

select pg_temp.assert_personal_case('P0520-13 endpoint grants and search paths', (
  select count(*) = 8 and bool_and(
    p.proconfig = array['search_path=pg_catalog, pg_temp']
    and p.prosecdef = (n.nspname = 'private')
    and (n.nspname <> 'private' or r.rolname = 'personal_calendar_executor')
    and has_function_privilege('authenticated', p.oid, 'EXECUTE')
    and not has_function_privilege('anon', p.oid, 'EXECUTE')
    and not has_function_privilege('service_role', p.oid, 'EXECUTE')
    and not exists (select from aclexplode(coalesce(p.proacl, acldefault('f',p.proowner))) a
      where a.grantee = 0 and a.privilege_type = 'EXECUTE')
  )
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    join pg_roles r on r.oid = p.proowner
  where n.nspname in ('public','private')
    and p.proname in ('personal_calendar_create','personal_calendar_list','personal_calendar_update','personal_calendar_delete')
));

select pg_temp.assert_personal_case('P0520-13 validation helpers isolated', (
  select count(*) = 5 and bool_and(proconfig = array['search_path=pg_catalog, pg_temp']
    and not prosecdef and not has_function_privilege('authenticated',p.oid,'EXECUTE')
    and not has_function_privilege('anon',p.oid,'EXECUTE')
    and not has_function_privilege('service_role',p.oid,'EXECUTE'))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private'
    and p.proname in ('personal_calendar_has_keys','personal_calendar_date',
      'personal_calendar_parse_event','personal_calendar_record','personal_calendar_execute')
));

select pg_temp.assert_personal_case('P0520-13 subject bridge only to executor', (
  select prosecdef and provolatile = 's' and proconfig = array['search_path=pg_catalog, pg_temp']
    and has_function_privilege('personal_calendar_executor',oid,'EXECUTE')
    and not has_function_privilege('authenticated',oid,'EXECUTE')
    and not has_function_privilege('anon',oid,'EXECUTE')
    and not has_function_privilege('service_role',oid,'EXECUTE')
  from pg_proc where oid = 'private.personal_calendar_subject()'::regprocedure
));

insert into public.organizations (id,name,slug)
values ('05200000-0000-4000-8000-000000000001','Private SQL fixture','ep0520-sql-fixture');
insert into auth.users(id,email)
values ('05200000-0000-4000-8000-000000000002','ep0520-sql@test.invalid');
insert into public.profiles(id,organization_id,auth_user_id,role,status,email,approved_at)
values ('05200000-0000-4000-8000-000000000003','05200000-0000-4000-8000-000000000001',
  '05200000-0000-4000-8000-000000000002','umpire','approved','ep0520-sql@test.invalid',now());

set local role authenticated;
set local "request.jwt.claim.sub" = '05200000-0000-4000-8000-000000000002';
set local datestyle = 'SQL, DMY';
set local timezone = 'Asia/Kathmandu';

do $$
declare
  workspace constant text := '05200000-0000-4000-8000-000000000001';
  event jsonb := '{"title":" literal <title> ","location":null,"notes":null,
    "timing":{"kind":"timed","startDate":"2026-11-01","endDate":"2026-11-01",
      "startTime":"01:30:00","endTime":"01:30:00","timeZone":"America/New_York",
      "startOffsetSeconds":-14400,"endOffsetSeconds":-18000}}';
  payload jsonb := jsonb_build_object('expectedWorkspaceId',workspace,'event',event);
  result jsonb;
begin
  result := private.personal_calendar_create(payload);
  perform pg_temp.assert_personal_case('P0520-12 private operation checks authenticated owner',
    result -> 'ok' = 'true'::jsonb);
  perform pg_temp.assert_personal_case('P0520-25 UTC output independent of settings',
    result #>> '{data,timing,startInstant}' = '2026-11-01T05:30:00Z'
    and result #>> '{data,timing,endInstant}' = '2026-11-01T06:30:00Z');
  perform pg_temp.assert_personal_case('P0520-10 private operation denies forged scope',
    private.personal_calendar_create(payload || '{"expectedWorkspaceId":"05200000-0000-4000-8000-000000000004"}')
      = '{"ok":false,"code":"denied"}');
  perform pg_temp.assert_personal_case('P0520-19 direct helper denies unknown key',
    private.personal_calendar_create(payload || '{"visibility":"workspace"}')
      = '{"ok":false,"code":"invalid_input"}');
  begin
    perform count(*) from private.personal_calendar_events;
    raise exception 'Direct table read unexpectedly allowed';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select pg_temp.assert_personal_case('P0520-12 P0520-25 protected helper and literal fold', true);
rollback;
