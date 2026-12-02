begin;
create extension if not exists pgtap;
select plan(37);

select ok(
  not exists (
    select 1
    from unnest(array['anon','authenticated','service_role']) as roles(role_name)
    where has_function_privilege(
      role_name,
      'private.platform_configuration_scope_is_owned(uuid,text,text,text)',
      'EXECUTE'
    )
  ),
  'scope ownership lookup can only be called by privileged database owners'
);

insert into auth.users (id, email) values
  ('b1000000-0000-0000-0000-000000000001', 'ep004b-admin-a@test.invalid'),
  ('b1000000-0000-0000-0000-000000000002', 'ep004b-member-a@test.invalid'),
  ('b1000000-0000-0000-0000-000000000003', 'ep004b-admin-b@test.invalid');
insert into public.organizations (id, name, slug) values
  ('b2000000-0000-0000-0000-000000000001', 'EP004B A', 'ep004b-a'),
  ('b2000000-0000-0000-0000-000000000002', 'EP004B B', 'ep004b-b');
insert into public.profiles (id,organization_id,auth_user_id,role,status,email,approved_at) values
  ('b3000000-0000-0000-0000-000000000001','b2000000-0000-0000-0000-000000000001','b1000000-0000-0000-0000-000000000001','administrator','approved','ep004b-admin-a@test.invalid',now()),
  ('b3000000-0000-0000-0000-000000000002','b2000000-0000-0000-0000-000000000001','b1000000-0000-0000-0000-000000000002','umpire','approved','ep004b-member-a@test.invalid',now()),
  ('b3000000-0000-0000-0000-000000000003','b2000000-0000-0000-0000-000000000002','b1000000-0000-0000-0000-000000000003','administrator','approved','ep004b-admin-b@test.invalid',now());
-- Memberships and roles are provisioned by the existing
-- profiles_sync_workspace_membership trigger.
-- Validate that contract instead of inserting duplicate rows.

do $fixture$
declare
  v_expected record;
  v_membership_id uuid;
  v_count integer;
begin
  for v_expected in
    select *
    from (
      values
        (
          'b1000000-0000-0000-0000-000000000001'::uuid,
          'b2000000-0000-0000-0000-000000000001'::uuid,
          'b3000000-0000-0000-0000-000000000001'::uuid,
          'administrator'::text
        ),
        (
          'b1000000-0000-0000-0000-000000000002'::uuid,
          'b2000000-0000-0000-0000-000000000001'::uuid,
          'b3000000-0000-0000-0000-000000000002'::uuid,
          'umpire'::text
        ),
        (
          'b1000000-0000-0000-0000-000000000003'::uuid,
          'b2000000-0000-0000-0000-000000000002'::uuid,
          'b3000000-0000-0000-0000-000000000003'::uuid,
          'administrator'::text
        )
    ) as expected(
      auth_user_id,
      organization_id,
      profile_id,
      role_code
    )
  loop
    select count(*)::integer
    into v_count
    from public.organization_memberships m
    where m.organization_id = v_expected.organization_id
      and m.auth_user_id = v_expected.auth_user_id;

    if v_count <> 1 then
      raise exception
        'EP004B fixture expected exactly one provisioned membership';
    end if;

    select m.id
    into strict v_membership_id
    from public.organization_memberships m
    where m.organization_id = v_expected.organization_id
      and m.auth_user_id = v_expected.auth_user_id
      and m.profile_id = v_expected.profile_id
      and m.status::text = 'approved'
      and m.approved_at is not null;

    select count(*)::integer
    into v_count
    from public.organization_membership_roles r
    where r.organization_id = v_expected.organization_id
      and r.membership_id = v_membership_id;

    if v_count <> 1 then
      raise exception
        'EP004B fixture expected exactly one provisioned role';
    end if;

    if not exists (
      select 1
      from public.organization_membership_roles r
      where r.organization_id = v_expected.organization_id
        and r.membership_id = v_membership_id
        and r.role_code::text = v_expected.role_code
    ) then
      raise exception
        'EP004B fixture provisioned role mismatch';
    end if;

    insert into public.user_workspace_contexts(
      auth_user_id,
      organization_id,
      membership_id
    )
    values (
      v_expected.auth_user_id,
      v_expected.organization_id,
      v_membership_id
    )
    on conflict (auth_user_id) do update
    set organization_id = excluded.organization_id,
        membership_id = excluded.membership_id;

    if not exists (
      select 1
      from public.user_workspace_contexts c
      where c.auth_user_id = v_expected.auth_user_id
        and c.organization_id = v_expected.organization_id
        and c.membership_id = v_membership_id
    ) then
      raise exception
        'EP004B fixture active workspace context mismatch';
    end if;
  end loop;
end;
$fixture$;

insert into public.platform_configuration_key_definitions(configuration_key,owner_domain,allowed_scopes,impact_class) values
  ('test.compact','platform',array['workspace','product'],'consequential'),
  ('test.immutable','platform',array['workspace'],'consequential');
update public.platform_configuration_key_definitions set immutable=true where configuration_key='test.immutable';

select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','b1000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select lives_ok($$select public.prepare_platform_configuration_change(
  'b5000000-0000-0000-0000-000000000001','test.compact','workspace',
  'b2000000-0000-0000-0000-000000000001','organization','{"enabled":true}',false,
  'Enable compact view','{"consequential":true}','{"domain":"workspace"}',0,now()+interval '10 minutes')$$,'administrator prepares change');
-- BLK005: invalid confirmation evidence must not create a revision.
select throws_ok($$select public.confirm_platform_configuration_change(
  (select id from public.organization_configuration_change_requests
   where client_request_id='b5000000-0000-0000-0000-000000000001'),
  null)$$,'22023','configuration_preview_hash_mismatch','null preview hash rejected');

select throws_ok($$select public.confirm_platform_configuration_change(
  (select id from public.organization_configuration_change_requests
   where client_request_id='b5000000-0000-0000-0000-000000000001'),
  '00000000000000000000000000000000')$$,
  '22023','configuration_preview_hash_mismatch','incorrect preview hash rejected');

select throws_ok($$select public.confirm_platform_configuration_change(
  'b5000000-0000-0000-0000-000000000001',
  (select preview_hash from public.organization_configuration_change_requests
   where client_request_id='b5000000-0000-0000-0000-000000000001'))$$,
  '42501','configuration_request_not_authorized','client identifier cannot substitute for server request identifier');

select is(
  (select count(*)::bigint from public.organization_configuration_revisions),
  0::bigint,
  'invalid confirmations create no revision'
);

select lives_ok($$select public.confirm_platform_configuration_change(
  (select id from public.organization_configuration_change_requests where client_request_id='b5000000-0000-0000-0000-000000000001'),
  (select preview_hash from public.organization_configuration_change_requests where client_request_id='b5000000-0000-0000-0000-000000000001'))$$,'administrator confirms change');
select is((select count(*)::bigint from public.organization_configuration_revisions),1::bigint,'one revision created');
select is((select version from public.organization_configuration_revisions),1::bigint,'version starts at one');
select is((select count(*)::bigint from public.workspace_audit_events where action='configuration.set'),1::bigint,'one audit event created');
select lives_ok($$select public.confirm_platform_configuration_change(
  (select id from public.organization_configuration_change_requests where client_request_id='b5000000-0000-0000-0000-000000000001'),
  (select preview_hash from public.organization_configuration_change_requests where client_request_id='b5000000-0000-0000-0000-000000000001'))$$,'duplicate confirmation is idempotent');
select is((select count(*)::bigint from public.organization_configuration_revisions),1::bigint,'duplicate creates no revision');

select throws_ok($$select public.confirm_platform_configuration_change(
  (select id from public.organization_configuration_change_requests
   where client_request_id='b5000000-0000-0000-0000-000000000001'),
  null)$$,'22023','configuration_preview_hash_mismatch','confirmed replay rejects null hash');

select throws_ok($$select public.confirm_platform_configuration_change(
  (select id from public.organization_configuration_change_requests
   where client_request_id='b5000000-0000-0000-0000-000000000001'),
  '00000000000000000000000000000000')$$,
  '22023','configuration_preview_hash_mismatch','confirmed replay rejects incorrect hash');

select is(
  (select count(*)::bigint from public.organization_configuration_revisions),
  1::bigint,
  'invalid replay creates no additional revision'
);

select throws_ok($$select public.prepare_platform_configuration_change(
  'b5000000-0000-0000-0000-000000000002','test.compact','workspace',
  'b2000000-0000-0000-0000-000000000001','organization','{"enabled":false}',false,
  'Stale','{"consequential":true}','{"domain":"workspace"}',0,now()+interval '10 minutes')$$,'40001','configuration_stale_version','stale prepare rejected');
select throws_ok($$select public.prepare_platform_configuration_change(
  'b5000000-0000-0000-0000-000000000003','test.immutable','workspace',
  'b2000000-0000-0000-0000-000000000001','organization','true',false,
  'Override','{"consequential":true}','{"domain":"workspace"}',0,now()+interval '10 minutes')$$,'42501','configuration_key_immutable','immutable key rejected');
select throws_ok($$select public.prepare_platform_configuration_change(
  'b5000000-0000-0000-0000-000000000004','test.unknown','workspace',
  'b2000000-0000-0000-0000-000000000001','organization','true',false,
  'Unknown','{"consequential":true}','{"domain":"workspace"}',0,now()+interval '10 minutes')$$,'22023','configuration_key_unknown','unknown key rejected');
select throws_ok($$select public.prepare_platform_configuration_change(
  'b5000000-0000-0000-0000-000000000005','test.compact','workspace',
  'b2000000-0000-0000-0000-000000000002','organization','true',false,
  'Cross tenant','{"consequential":true}','{"domain":"workspace"}',0,now()+interval '10 minutes')$$,'42501','configuration_scope_not_authorized','cross-tenant scope rejected');
reset role;

select set_config('request.jwt.claim.sub','b1000000-0000-0000-0000-000000000002',true);
set local role authenticated;
select is((select count(*)::bigint from public.get_platform_configuration_layers('test.compact')),1::bigint,'approved member reads active layer');
select throws_ok($$select public.prepare_platform_configuration_change(
  'b5000000-0000-0000-0000-000000000006','test.compact','workspace',
  'b2000000-0000-0000-0000-000000000001','organization','false',false,
  'Unauthorized','{"consequential":true}','{"domain":"workspace"}',1,now()+interval '10 minutes')$$,'42501','configuration_administrator_required','member cannot prepare');
select is((select count(*)::bigint from public.organization_configuration_change_requests),0::bigint,'member cannot read requests');
reset role;

select set_config('request.jwt.claim.sub','b1000000-0000-0000-0000-000000000003',true);
set local role authenticated;
select is((select count(*)::bigint from public.get_platform_configuration_layers('test.compact')),0::bigint,'other workspace sees no layer');
select is((select count(*)::bigint from public.organization_configuration_revisions),0::bigint,'other workspace sees no revision');
reset role;

select set_config('request.jwt.claim.sub','b1000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select throws_ok($$update public.organization_configuration_revisions set purpose='tampered'$$,'42501',null,'direct revision update denied');
select throws_ok($$delete from public.organization_configuration_revisions$$,'42501',null,'direct revision delete denied');
select lives_ok($$select public.prepare_platform_configuration_change(
  'b5000000-0000-0000-0000-000000000007','test.compact','workspace',
  'b2000000-0000-0000-0000-000000000001','organization',null,true,
  'Clear compact view','{"consequential":true}','{"domain":"workspace"}',1,now()+interval '10 minutes')$$,'clear prepares');
select lives_ok($$select public.confirm_platform_configuration_change(
  (select id from public.organization_configuration_change_requests where client_request_id='b5000000-0000-0000-0000-000000000007'),
  (select preview_hash from public.organization_configuration_change_requests where client_request_id='b5000000-0000-0000-0000-000000000007'))$$,'clear confirms');
select is((select count(*)::bigint from public.get_platform_configuration_layers('test.compact')),0::bigint,'clear tombstone removes active layer');
select is((select count(*)::bigint from public.get_platform_configuration_history('test.compact')),2::bigint,'history retains set and clear');
reset role;

-- BLK005: pending requests must respect current mandatory definitions.

insert into public.platform_configuration_key_definitions(
  configuration_key,owner_domain,allowed_scopes,impact_class
) values (
  'test.revalidation','platform',array['workspace'],'consequential'
);

select set_config(
  'request.jwt.claim.sub',
  'b1000000-0000-0000-0000-000000000001',
  true
);

set local role authenticated;

select lives_ok($$select public.prepare_platform_configuration_change(
  'b5000000-0000-0000-0000-000000000008',
  'test.revalidation','workspace',
  'b2000000-0000-0000-0000-000000000001',
  'organization','true',false,
  'Revalidation probe',
  '{"consequential":true}',
  '{"domain":"workspace"}',
  0,now()+interval '10 minutes')$$,
  'administrator prepares revalidation probe');

reset role;

update public.platform_configuration_key_definitions
set immutable=true
where configuration_key='test.revalidation';

set local role authenticated;

select throws_ok($$select public.confirm_platform_configuration_change(
  (select id from public.organization_configuration_change_requests
   where client_request_id='b5000000-0000-0000-0000-000000000008'),
  (select preview_hash from public.organization_configuration_change_requests
   where client_request_id='b5000000-0000-0000-0000-000000000008'))$$,
  '42501','configuration_key_immutable',
  'confirmation rejects newly immutable definition');

reset role;

update public.platform_configuration_key_definitions
set immutable=false,active=false
where configuration_key='test.revalidation';

set local role authenticated;

select throws_ok($$select public.confirm_platform_configuration_change(
  (select id from public.organization_configuration_change_requests
   where client_request_id='b5000000-0000-0000-0000-000000000008'),
  (select preview_hash from public.organization_configuration_change_requests
   where client_request_id='b5000000-0000-0000-0000-000000000008'))$$,
  '22023','configuration_key_unknown',
  'confirmation rejects inactive definition');

reset role;

update public.platform_configuration_key_definitions
set active=true,allowed_scopes=array['product']
where configuration_key='test.revalidation';

set local role authenticated;

select throws_ok($$select public.confirm_platform_configuration_change(
  (select id from public.organization_configuration_change_requests
   where client_request_id='b5000000-0000-0000-0000-000000000008'),
  (select preview_hash from public.organization_configuration_change_requests
   where client_request_id='b5000000-0000-0000-0000-000000000008'))$$,
  '42501','configuration_scope_not_authorized',
  'confirmation rejects newly disallowed scope');

select is(
  (select count(*)::bigint
   from public.organization_configuration_revisions
   where configuration_key='test.revalidation'),
  0::bigint,
  'definition revalidation failures create no revision'
);

select throws_ok($$select public.prepare_platform_configuration_change(
  'b5000000-0000-0000-0000-000000000090',
  'test.compact','workspace','b2000000-0000-0000-0000-000000000001',
  'organization','10',false,'Null metadata',null,'{"domain":"workspace"}',
  0,now()+interval '10 minutes')$$,
  '22023','configuration_purpose_impact_ownership_required','SQL NULL metadata rejected 0');

select throws_ok($$select public.prepare_platform_configuration_change(
  'b5000000-0000-0000-0000-000000000091',
  'test.compact','workspace','b2000000-0000-0000-0000-000000000001',
  'organization','10',false,'Null metadata','{"mode":"test"}',null,
  0,now()+interval '10 minutes')$$,
  '22023','configuration_purpose_impact_ownership_required','SQL NULL metadata rejected 1');

reset role;

select * from finish();
rollback;
