\set ON_ERROR_STOP on
begin;

create function pg_temp.require_case(label text, observed boolean)
returns text language plpgsql as $$
begin
  if observed is distinct from true then
    raise exception 'Calendar preference assertion failed: %', label;
  end if;
  return 'PASS ' || label;
end
$$;

select pg_temp.require_case('PF-02 forced RLS and effective grants', (
  select c.relrowsecurity and c.relforcerowsecurity and c.relowner <> r.oid
    and not r.rolcanlogin and not r.rolinherit and not r.rolbypassrls
    and not has_schema_privilege(r.oid, 'private', 'CREATE')
    and not has_table_privilege(r.oid, c.oid, 'DELETE,TRUNCATE,REFERENCES,TRIGGER')
    and not exists (
      select from unnest(array['anon','authenticated','service_role']) role_name
      where has_table_privilege(role_name, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        or has_any_column_privilege(role_name, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
    )
  from pg_class c cross join pg_roles r
  where c.oid = 'private.calendar_presentation_preferences'::regclass
    and r.rolname = 'calendar_preference_executor'
));
select pg_temp.require_case('PF-02 exact callable ACL', (
  select count(*) = 4 and bool_and(
    p.prosecdef = (n.nspname = 'private') and p.proconfig = array['search_path=pg_catalog, pg_temp']
    and has_function_privilege('authenticated', p.oid, 'EXECUTE')
    and not has_function_privilege('anon', p.oid, 'EXECUTE')
    and not has_function_privilege('service_role', p.oid, 'EXECUTE')
  ) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('private', 'public')
    and p.proname in ('get_calendar_presentation_preferences', 'set_calendar_presentation_preferences')
));
select pg_temp.require_case('PF-07 exact cascading parents', (
  select count(*) = 2 and bool_and(confdeltype = 'c')
    and count(distinct confrelid) = 2
    and bool_and(confrelid in ('auth.users'::regclass, 'public.organizations'::regclass))
  from pg_constraint
  where conrelid = 'private.calendar_presentation_preferences'::regclass and contype = 'f'
));

insert into public.organizations (id,name,slug) values
('05240000-0000-4000-8000-000000000001','Calendar preferences A','ep0524-sql-a'),
('05240000-0000-4000-8000-000000000002','Calendar preferences B','ep0524-sql-b');
insert into auth.users (id,email) values
('05240000-0000-4000-8000-000000000011','ep0524-a@test.invalid'),
('05240000-0000-4000-8000-000000000012','ep0524-b@test.invalid'),
('05240000-0000-4000-8000-000000000013','ep0524-c@test.invalid'),
('05240000-0000-4000-8000-000000000014','ep0524-d@test.invalid');
insert into public.profiles (id,organization_id,auth_user_id,role,status,email,approved_at) values
('05240000-0000-4000-8000-000000000021','05240000-0000-4000-8000-000000000001',
  '05240000-0000-4000-8000-000000000011','umpire','approved','ep0524-a@test.invalid',now()),
('05240000-0000-4000-8000-000000000022','05240000-0000-4000-8000-000000000001',
  '05240000-0000-4000-8000-000000000012','administrator','approved','ep0524-b@test.invalid',now());

set local role authenticated;
set local request.jwt.claim.sub = '05240000-0000-4000-8000-000000000011';
select pg_temp.require_case('PF-01 absent envelope', public.get_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000001') = '{"ok":true,"status":"absent","preference":null}');
select pg_temp.require_case('PF-01 override-only save exact envelope', public.set_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000001','{"field":"weekStart","value":0,"expectedRevision":0}')
  = '{"ok":true,"status":"ok","preference":{"view":null,"week_start_override":0,"revision":1}}');
select pg_temp.require_case('PF-05 stale creation exact conflict', public.set_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000001','{"field":"lastView","value":"day","expectedRevision":0}')
  = '{"ok":false,"status":"revision_conflict","preference":null}');
select pg_temp.require_case('PF-01 view preserves override', public.set_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000001','{"field":"lastView","value":"week","expectedRevision":1}')
  = '{"ok":true,"status":"ok","preference":{"view":"week","week_start_override":0,"revision":2}}');
select pg_temp.require_case('C6-03 rejected invalid weekday', public.set_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000001','{"field":"weekStart","value":7,"expectedRevision":2}')
  = '{"ok":false,"status":"invalid_request","preference":null}');
select pg_temp.require_case('PF-01 rejected owner injection', public.set_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000001','{"field":"lastView","value":"day","expectedRevision":2,"owner":"foreign"}')
  = '{"ok":false,"status":"invalid_request","preference":null}');
select pg_temp.require_case('PF-03 foreign workspace denied', public.get_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000002') = '{"ok":false,"status":"denied","preference":null}');
set local request.jwt.claim.sub = '05240000-0000-4000-8000-000000000012';
select pg_temp.require_case('PF-02 administrator sees only own absence', public.get_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000001') = '{"ok":true,"status":"absent","preference":null}');
select pg_temp.require_case('PF-02 administrator saves only own view', public.set_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000001','{"field":"lastView","value":"agenda","expectedRevision":0}')
  = '{"ok":true,"status":"ok","preference":{"view":"agenda","week_start_override":null,"revision":1}}');

reset role;
update public.organization_memberships set status = 'revoked', approved_at = null, revoked_at = now()
where auth_user_id = '05240000-0000-4000-8000-000000000011';
set local role authenticated;
set local request.jwt.claim.sub = '05240000-0000-4000-8000-000000000011';
select pg_temp.require_case('PF-04 revoked read denied', public.get_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000001') = '{"ok":false,"status":"denied","preference":null}');
select pg_temp.require_case('PF-04 revoked write denied', public.set_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000001','{"field":"weekStart","value":null,"expectedRevision":2}')
  = '{"ok":false,"status":"denied","preference":null}');
reset role;
select pg_temp.require_case('PF-04 retained row unchanged', exists (
  select from private.calendar_presentation_preferences where owner_user_id = '05240000-0000-4000-8000-000000000011'
    and revision = 2 and last_view = 'week' and week_start_override = 0
));
update public.organization_memberships set status = 'approved', approved_at = now(), revoked_at = null
where auth_user_id = '05240000-0000-4000-8000-000000000011';
set local role authenticated;
select pg_temp.require_case('PF-04 exact reapproval restoration', public.get_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000001')
  = '{"ok":true,"status":"ok","preference":{"view":"week","week_start_override":0,"revision":2}}');
select pg_temp.require_case('C6-02 explicit reset preserves view', public.set_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000001','{"field":"weekStart","value":null,"expectedRevision":2}')
  = '{"ok":true,"status":"ok","preference":{"view":"week","week_start_override":null,"revision":3}}');

reset role;
-- Recreate membership using the same profile and a distinct identifier.
create temp table old_calendar_membership as
select * from public.organization_memberships
where auth_user_id = '05240000-0000-4000-8000-000000000011';
delete from public.organization_memberships
where auth_user_id = '05240000-0000-4000-8000-000000000011';
set local role authenticated;
select pg_temp.require_case('PF-04 removed membership denied', public.get_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000001') = '{"ok":false,"status":"denied","preference":null}');
reset role;
insert into public.organization_memberships (id, organization_id, auth_user_id, profile_id, status, approved_at)
select '05240000-0000-4000-8000-000000000099', organization_id, auth_user_id, profile_id, status, approved_at
from old_calendar_membership;
insert into public.organization_membership_roles (organization_id, membership_id, role_code)
values ('05240000-0000-4000-8000-000000000001','05240000-0000-4000-8000-000000000099','umpire');
set local role authenticated;
select pg_temp.require_case('PF-04 recreated membership restores exact preference', public.get_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000001')
  = '{"ok":true,"status":"ok","preference":{"view":"week","week_start_override":null,"revision":3}}');
reset role;
update auth.users set banned_until = now() + interval '1 hour'
where id = '05240000-0000-4000-8000-000000000011';
set local role authenticated;
select pg_temp.require_case('PF-04 banned account denied', public.get_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000001') = '{"ok":false,"status":"denied","preference":null}');
reset role;
update auth.users set banned_until = null where id = '05240000-0000-4000-8000-000000000011';

-- Create through the real operation, then remove the disposable eligibility fixtures
-- before exercising allowed physical parent deletion. Use synthetic preassigned
-- personnel IDs to avoid generating restrictive counter rows in the deletable workspace.
insert into public.profiles (id,organization_id,auth_user_id,role,status,email,approved_at,personnel_id,personnel_id_issued_at) values
('05240000-0000-4000-8000-000000000023','05240000-0000-4000-8000-000000000001',
  '05240000-0000-4000-8000-000000000013','umpire','approved','ep0524-c@test.invalid',now(),'UMP-943',now()),
('05240000-0000-4000-8000-000000000024','05240000-0000-4000-8000-000000000002',
  '05240000-0000-4000-8000-000000000014','umpire','approved','ep0524-d@test.invalid',now(),'UMP-944',now());
set local role authenticated;
set local request.jwt.claim.sub = '05240000-0000-4000-8000-000000000013';
select pg_temp.require_case('PF-07 account fixture saved while eligible', public.set_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000001','{"field":"lastView","value":"month","expectedRevision":0}')
  = '{"ok":true,"status":"ok","preference":{"view":"month","week_start_override":null,"revision":1}}');
set local request.jwt.claim.sub = '05240000-0000-4000-8000-000000000014';
select pg_temp.require_case('PF-07 workspace fixture saved while eligible', public.set_calendar_presentation_preferences(
  '05240000-0000-4000-8000-000000000002','{"field":"lastView","value":"day","expectedRevision":0}')
  = '{"ok":true,"status":"ok","preference":{"view":"day","week_start_override":null,"revision":1}}');
reset role;
delete from public.organization_memberships where auth_user_id in (
  '05240000-0000-4000-8000-000000000013','05240000-0000-4000-8000-000000000014');
delete from public.profiles where auth_user_id in (
  '05240000-0000-4000-8000-000000000013','05240000-0000-4000-8000-000000000014');
delete from public.organizations where id = '05240000-0000-4000-8000-000000000002';
select pg_temp.require_case('PF-07 physical workspace cascade scoped', (
  select count(*) = 3 and count(*) filter (where organization_id = '05240000-0000-4000-8000-000000000002') = 0
    from private.calendar_presentation_preferences
));
delete from auth.users where id = '05240000-0000-4000-8000-000000000013';
select pg_temp.require_case('PF-07 physical account cascade scoped', (
  select count(*) = 2 and count(*) filter (where owner_user_id = '05240000-0000-4000-8000-000000000013') = 0
    from private.calendar_presentation_preferences
));
do $$
begin
  begin
    delete from auth.users where id = '05240000-0000-4000-8000-000000000011';
    raise exception 'Existing account deletion restriction bypassed';
  exception when foreign_key_violation then null;
  end;
  begin
    delete from public.organizations where id = '05240000-0000-4000-8000-000000000001';
    raise exception 'Existing workspace deletion restriction bypassed';
  exception when foreign_key_violation then null;
  end;
end
$$;
select pg_temp.require_case('PF-07 restricted deletes retain preferences and profiles', (
  select count(*) = 2 from private.calendar_presentation_preferences
) and (select count(*) = 2 from public.profiles where organization_id = '05240000-0000-4000-8000-000000000001'));
rollback;
