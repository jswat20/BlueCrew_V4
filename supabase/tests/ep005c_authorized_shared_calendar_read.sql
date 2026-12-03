\set ON_ERROR_STOP on
begin;

create function pg_temp.check_case(p_case text, p_ok boolean)
returns text language plpgsql as $$
begin
  if p_ok is distinct from true then
    raise exception 'Failed calendar acceptance: %', p_case;
  end if;
  return 'PASS ' || p_case;
end $$;

create function pg_temp.denied(p_workspace uuid)
returns boolean language plpgsql as $$
begin
  perform public.get_authorized_shared_calendar(p_workspace);
  return false;
exception when insufficient_privilege then
  return sqlerrm in ('calendar_access_denied', 'permission denied for function get_authorized_shared_calendar');
end $$;

insert into public.organizations (id,name,slug) values
  ('ec005c00-0000-4000-8000-000000000001','Calendar fixture A','ep005c-a'), ('ec005c00-0000-4000-8000-000000000002','Calendar fixture B','ep005c-b');

insert into auth.users (id,email)
select actor.id, 'ep005c-' || right(actor.id::text, 2) || '@test.invalid'
from (values ('ec005c00-0000-4000-8000-000000000003'::uuid), ('ec005c00-0000-4000-8000-000000000004'::uuid), ('ec005c00-0000-4000-8000-000000000005'::uuid), ('ec005c00-0000-4000-8000-000000000006'::uuid), ('ec005c00-0000-4000-8000-000000000007'::uuid), ('ec005c00-0000-4000-8000-000000000008'::uuid)) actor(id);

insert into public.profiles (id,organization_id,auth_user_id,role,status,email,approved_at)
select fixture.profile, fixture.workspace, fixture.actor, fixture.role::public.account_role,
  'approved', 'ep005c-' || right(fixture.actor::text, 2) || '@test.invalid', now()
from (values
  ('ec005c00-0000-4000-8000-000000000009'::uuid,'ec005c00-0000-4000-8000-000000000001'::uuid,'ec005c00-0000-4000-8000-000000000003'::uuid,'administrator'),
  ('ec005c00-0000-4000-8000-000000000010','ec005c00-0000-4000-8000-000000000002','ec005c00-0000-4000-8000-000000000003','administrator'),
  ('ec005c00-0000-4000-8000-000000000013','ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000004','assigner'),
  ('ec005c00-0000-4000-8000-000000000011','ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000005','umpire'),
  ('ec005c00-0000-4000-8000-000000000012','ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000006','league_viewer'),
  ('ec005c00-0000-4000-8000-000000000014','ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000007','administrator')
) fixture(profile,workspace,actor,role);

insert into public.organization_module_entitlements(organization_id,module_code,enabled,effective_at,expires_at)
select fixture.workspace, fixture.module, true, now() - interval '1 day', null
from (values ('ec005c00-0000-4000-8000-000000000001'::uuid,'league'), ('ec005c00-0000-4000-8000-000000000001','tournament'), ('ec005c00-0000-4000-8000-000000000002','league')) fixture(workspace,module)
on conflict (organization_id,module_code) do update set enabled=true,effective_at=excluded.effective_at,expires_at=null;

insert into public.seasons (id,organization_id,name,starts_on,ends_on)
values ('ec005c00-0000-4000-8000-000000000015','ec005c00-0000-4000-8000-000000000001','Calendar season','2026-01-01','2026-12-31');
insert into public.organization_sports (id,organization_id,sport_code,display_name) values ('ec005c00-0000-4000-8000-000000000016','ec005c00-0000-4000-8000-000000000001','baseball','Calendar baseball');
insert into public.leagues (id,organization_id,organization_sport_id,name,slug)
values ('ec005c00-0000-4000-8000-000000000017','ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000016','Calendar league','calendar-league');
insert into public.divisions (id,organization_id,league_id,season_id,name,code)
values ('ec005c00-0000-4000-8000-000000000018','ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000017','ec005c00-0000-4000-8000-000000000015','Calendar division','calendar-division');
insert into public.teams (id,organization_id,season_id,division_id,name) values
  ('ec005c00-0000-4000-8000-000000000019','ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000015','ec005c00-0000-4000-8000-000000000018','Home sentinel'), ('ec005c00-0000-4000-8000-000000000020','ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000015','ec005c00-0000-4000-8000-000000000018','Away sentinel');
insert into public.locations (id,organization_id,name,timezone)
values ('ec005c00-0000-4000-8000-000000000021','ec005c00-0000-4000-8000-000000000001','Venue sentinel','America/New_York');
insert into public.fields (id,organization_id,location_id,name)
values ('ec005c00-0000-4000-8000-000000000022','ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000021','Field sentinel');

insert into public.tournaments (id,organization_id,sport,name,starts_on,ends_on,timezone,created_by_profile_id) values
  ('ec005c00-0000-4000-8000-000000000025','ec005c00-0000-4000-8000-000000000001','baseball','Tournament sentinel','2026-01-01','2026-12-31','America/New_York','ec005c00-0000-4000-8000-000000000009'),
  ('ec005c00-0000-4000-8000-000000000032','ec005c00-0000-4000-8000-000000000001','baseball','Other tournament sentinel','2026-01-01','2026-12-31','America/New_York','ec005c00-0000-4000-8000-000000000009');
insert into public.tournament_divisions(id,organization_id,tournament_id,name) values ('ec005c00-0000-4000-8000-000000000026','ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000025','Division sentinel');
insert into public.tournament_pools(id,organization_id,tournament_id,division_id,name) values ('ec005c00-0000-4000-8000-000000000027','ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000025','ec005c00-0000-4000-8000-000000000026','Pool sentinel');
insert into public.tournament_teams(id,organization_id,tournament_id,division_id,name) values
  ('ec005c00-0000-4000-8000-000000000028','ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000025','ec005c00-0000-4000-8000-000000000026','Tournament home sentinel'), ('ec005c00-0000-4000-8000-000000000029','ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000025','ec005c00-0000-4000-8000-000000000026','Tournament away sentinel');

insert into public.games (id,organization_id,game_domain,sport,season_id,league_id,division_id,home_team_id,away_team_id,
    tournament_id,tournament_division_id,tournament_home_team_id,tournament_away_team_id,
    location_id,field_id,game_date,game_time,timezone,home_team,away_team,level,game_type,notes,review,report,source_metadata,created_by_profile_id)
select fixture.id, 'ec005c00-0000-4000-8000-000000000001', fixture.domain,'baseball',
  case when fixture.domain='league' then 'ec005c00-0000-4000-8000-000000000015'::uuid end,
  case when fixture.domain='league' then 'ec005c00-0000-4000-8000-000000000017'::uuid end,
  case when fixture.domain='league' then 'ec005c00-0000-4000-8000-000000000018'::uuid end,
  case when fixture.domain='league' then 'ec005c00-0000-4000-8000-000000000019'::uuid end,
  case when fixture.domain='league' then 'ec005c00-0000-4000-8000-000000000020'::uuid end,
  case when fixture.domain='tournament' then 'ec005c00-0000-4000-8000-000000000025'::uuid end,
  case when fixture.domain='tournament' then 'ec005c00-0000-4000-8000-000000000026'::uuid end,
  case when fixture.domain='tournament' then 'ec005c00-0000-4000-8000-000000000028'::uuid end,
  case when fixture.domain='tournament' then 'ec005c00-0000-4000-8000-000000000029'::uuid end,
  'ec005c00-0000-4000-8000-000000000021','ec005c00-0000-4000-8000-000000000022',fixture.day,fixture.clock,'America/New_York','Home sentinel','Away sentinel','calendar-level',
  case when fixture.domain='league' then 'league' else 'pool_play' end,
  'notes sentinel','{"review":"sentinel"}','{"report":"sentinel"}','{"private":"sentinel"}','ec005c00-0000-4000-8000-000000000009'
from (values
  ('ec005c00-0000-4000-8000-000000000035'::uuid,'league',date '2026-03-08',time '02:30'),
  ('ec005c00-0000-4000-8000-000000000036','league',date '2026-03-09',time '09:30'),
  ('ec005c00-0000-4000-8000-000000000037','league',date '2026-03-10',time '09:30'),
  ('ec005c00-0000-4000-8000-000000000038','tournament',date '2026-11-01',time '01:30'),
  ('ec005c00-0000-4000-8000-000000000039','tournament',date '2026-11-02',time '09:30'),
  ('ec005c00-0000-4000-8000-000000000040','tournament',date '2026-11-03',time '09:30')
) fixture(id,domain,day,clock);

insert into public.league_schedule_proposals(id,organization_id,sport,season_id,league_id,division_id,name,status,created_by_profile_id,published_at) values
  ('ec005c00-0000-4000-8000-000000000023','ec005c00-0000-4000-8000-000000000001','baseball','ec005c00-0000-4000-8000-000000000015','ec005c00-0000-4000-8000-000000000017','ec005c00-0000-4000-8000-000000000018','Published league','published','ec005c00-0000-4000-8000-000000000009',now()),
  ('ec005c00-0000-4000-8000-000000000024','ec005c00-0000-4000-8000-000000000001','baseball','ec005c00-0000-4000-8000-000000000015','ec005c00-0000-4000-8000-000000000017','ec005c00-0000-4000-8000-000000000018','Draft league','draft','ec005c00-0000-4000-8000-000000000009',null);
insert into public.league_schedule_proposal_games(organization_id,proposal_id,ordinal,home_team_id,away_team_id,
  game_date,game_time,duration_minutes,location_id,field_id,published_game_id)
select 'ec005c00-0000-4000-8000-000000000001', links.proposal, links.ordinal, 'ec005c00-0000-4000-8000-000000000019','ec005c00-0000-4000-8000-000000000020', g.game_date,g.game_time,90,'ec005c00-0000-4000-8000-000000000021','ec005c00-0000-4000-8000-000000000022',g.id
from (values ('ec005c00-0000-4000-8000-000000000023'::uuid, 1, 'ec005c00-0000-4000-8000-000000000035'::uuid), ('ec005c00-0000-4000-8000-000000000023',2,'ec005c00-0000-4000-8000-000000000035'), ('ec005c00-0000-4000-8000-000000000024',1,'ec005c00-0000-4000-8000-000000000036')) links(proposal,ordinal,id)
join public.games g on g.id=links.id;

insert into public.tournament_schedule_proposals(id,organization_id,tournament_id,name,status,created_by_profile_id,published_at) values
  ('ec005c00-0000-4000-8000-000000000030','ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000025','Published pool','published','ec005c00-0000-4000-8000-000000000009',now()), ('ec005c00-0000-4000-8000-000000000031','ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000025','Draft pool','draft','ec005c00-0000-4000-8000-000000000009',null);
insert into public.tournament_schedule_proposal_games(organization_id,proposal_id,tournament_id,division_id,pool_id,ordinal,home_team_id,away_team_id,
  game_date,game_time,duration_minutes,location_id,field_id,published_game_id)
select 'ec005c00-0000-4000-8000-000000000001',links.proposal,'ec005c00-0000-4000-8000-000000000025','ec005c00-0000-4000-8000-000000000026','ec005c00-0000-4000-8000-000000000027',1,'ec005c00-0000-4000-8000-000000000028','ec005c00-0000-4000-8000-000000000029',g.game_date,g.game_time,90,'ec005c00-0000-4000-8000-000000000021','ec005c00-0000-4000-8000-000000000022',g.id
from (values ('ec005c00-0000-4000-8000-000000000030'::uuid,'ec005c00-0000-4000-8000-000000000038'::uuid),('ec005c00-0000-4000-8000-000000000031','ec005c00-0000-4000-8000-000000000040')) links(proposal,id) join public.games g on g.id=links.id;

insert into public.tournament_brackets(id,organization_id,tournament_id,division_id,name,bracket_size,standings_snapshot,seeding_rule,generation_key,generated_by_profile_id)
values ('ec005c00-0000-4000-8000-000000000033','ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000025','ec005c00-0000-4000-8000-000000000026','Bracket sentinel',4,'{}','fixture','fixture','ec005c00-0000-4000-8000-000000000009');
insert into public.tournament_bracket_rounds(id,organization_id,bracket_id,round_number,name)
values ('ec005c00-0000-4000-8000-000000000034','ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000033',1,'Round sentinel');
insert into public.tournament_bracket_games(organization_id,tournament_id,division_id,bracket_id,round_id,round_number,game_number,canonical_game_id)
values ('ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000025','ec005c00-0000-4000-8000-000000000026','ec005c00-0000-4000-8000-000000000033','ec005c00-0000-4000-8000-000000000034',1,1,'ec005c00-0000-4000-8000-000000000039'),
       ('ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000025','ec005c00-0000-4000-8000-000000000026','ec005c00-0000-4000-8000-000000000033','ec005c00-0000-4000-8000-000000000034',1,2,null),
       ('ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000032','ec005c00-0000-4000-8000-000000000026','ec005c00-0000-4000-8000-000000000033','ec005c00-0000-4000-8000-000000000034',1,3,'ec005c00-0000-4000-8000-000000000040');
insert into public.tournament_publications(organization_id,tournament_id,published,published_at,published_by_profile_id)
values ('ec005c00-0000-4000-8000-000000000001','ec005c00-0000-4000-8000-000000000025',true,now(),'ec005c00-0000-4000-8000-000000000009');

-- Invoker helpers keep each read under the same caller role as the RPC.
create function pg_temp.calendar_a() returns jsonb language sql as $$
  select public.get_authorized_shared_calendar('ec005c00-0000-4000-8000-000000000001')
$$;
create function pg_temp.domain(p_domain text) returns jsonb language sql as $$
  select item from jsonb_array_elements(pg_temp.calendar_a()->'sources') item where item->>'domain'=p_domain
$$;

-- Committed HTTP fixtures are obtained externally from this setup prefix only.
-- END FIXTURE SETUP

set local role authenticated;
set local request.jwt.claim.sub = 'ec005c00-0000-4000-8000-000000000003';
select (public.select_active_workspace('ec005c00-0000-4000-8000-000000000001')).organization_id as active_workspace;
select pg_temp.check_case('O01 entitled active admin', pg_temp.calendar_a()->>'workspaceId'='ec005c00-0000-4000-8000-000000000001'
  and jsonb_array_length(pg_temp.calendar_a()->'sources')=2);
select pg_temp.check_case('O02 foreign assertion', pg_temp.denied('ec005c00-0000-4000-8000-000000000002') and pg_temp.denied(null));
select (public.select_active_workspace('ec005c00-0000-4000-8000-000000000002')).organization_id as active_workspace;
select pg_temp.check_case('O03 switch', pg_temp.denied('ec005c00-0000-4000-8000-000000000001') and public.get_authorized_shared_calendar('ec005c00-0000-4000-8000-000000000002')->>'workspaceId'='ec005c00-0000-4000-8000-000000000002');
select (public.select_active_workspace('ec005c00-0000-4000-8000-000000000001')).organization_id as active_workspace;
reset role;

savepoint stale;
update public.organization_memberships set status='suspended', approved_at=null where auth_user_id='ec005c00-0000-4000-8000-000000000003' and organization_id='ec005c00-0000-4000-8000-000000000001';
-- The membership trigger clears active context. Insert a deliberately stale row
-- to exercise revalidation independently of that preventative trigger.
insert into public.user_workspace_contexts(auth_user_id,organization_id,membership_id)
select auth_user_id,organization_id,id from public.organization_memberships
where auth_user_id='ec005c00-0000-4000-8000-000000000003' and organization_id='ec005c00-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.check_case('O04 stale selected membership', pg_temp.denied('ec005c00-0000-4000-8000-000000000001') and pg_temp.denied('ec005c00-0000-4000-8000-000000000002'));
rollback to stale;

savepoint missing_role;
delete from public.organization_membership_roles
where organization_id='ec005c00-0000-4000-8000-000000000001'
  and membership_id=(select membership_id from public.user_workspace_contexts
    where auth_user_id='ec005c00-0000-4000-8000-000000000003');
set local role authenticated;
select pg_temp.check_case('O04 selected membership without matching role', pg_temp.denied('ec005c00-0000-4000-8000-000000000001'));
rollback to missing_role;

savepoint inactive_workspace;
update public.organizations set active=false where id='ec005c00-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.check_case('O04 inactive selected workspace', pg_temp.denied('ec005c00-0000-4000-8000-000000000001'));
rollback to inactive_workspace;

set local role authenticated;
set local request.jwt.claim.sub = 'ec005c00-0000-4000-8000-000000000007';
select pg_temp.check_case('O05 singleton fallback', jsonb_array_length(pg_temp.calendar_a()->'sources')=2);
set local request.jwt.claim.sub = 'ec005c00-0000-4000-8000-000000000008';
select pg_temp.check_case('O05 no memberships', pg_temp.denied('ec005c00-0000-4000-8000-000000000001'));
reset role;
savepoint ambiguous;
delete from public.user_workspace_contexts where auth_user_id='ec005c00-0000-4000-8000-000000000003';
set local role authenticated;
set local request.jwt.claim.sub = 'ec005c00-0000-4000-8000-000000000003';
select pg_temp.check_case('O05 multiple memberships', pg_temp.denied('ec005c00-0000-4000-8000-000000000001'));
rollback to ambiguous;

savepoint entitlement;
update public.organization_module_entitlements set expires_at=now() where organization_id='ec005c00-0000-4000-8000-000000000001' and module_code='tournament';
set local role authenticated;
set local request.jwt.claim.sub = 'ec005c00-0000-4000-8000-000000000003';
select pg_temp.check_case('O06 expired entitlement omitted', pg_temp.domain('tournament') is null and pg_temp.domain('league') is not null);
reset role;
update public.organization_module_entitlements set expires_at=null,effective_at=now()+interval '1 day'
where organization_id='ec005c00-0000-4000-8000-000000000001' and module_code='tournament';
set local role authenticated;
select pg_temp.check_case('O06 future entitlement omitted', pg_temp.domain('tournament') is null);
reset role;
update public.organization_module_entitlements set enabled=false where organization_id='ec005c00-0000-4000-8000-000000000001' and module_code='league';
set local role authenticated;
select pg_temp.check_case('O06 no effective entitlement', pg_temp.calendar_a()->'sources'='[]'::jsonb);
rollback to entitlement;

set local role authenticated;
set local request.jwt.claim.sub = 'ec005c00-0000-4000-8000-000000000004';
select pg_temp.check_case('O07 assigner denied', pg_temp.denied('ec005c00-0000-4000-8000-000000000001'));
set local request.jwt.claim.sub = 'ec005c00-0000-4000-8000-000000000005';
select pg_temp.check_case('O07 umpire denied', pg_temp.denied('ec005c00-0000-4000-8000-000000000001'));
set local request.jwt.claim.sub = 'ec005c00-0000-4000-8000-000000000006';
select pg_temp.check_case('O08 viewer cannot bypass RPC or legacy level restriction', pg_temp.denied('ec005c00-0000-4000-8000-000000000001')
  and not exists (select 1 from public.games where id='ec005c00-0000-4000-8000-000000000035'));
reset role;

insert into public.league_viewer_scopes(profile_id,organization_id,division_levels)
values ('ec005c00-0000-4000-8000-000000000012','ec005c00-0000-4000-8000-000000000001',array['calendar-level'])
on conflict (profile_id) do update set all_divisions=false,division_levels=excluded.division_levels;
set local role authenticated;
select pg_temp.check_case('O08 viewer with matching legacy scope still denied on RPC',
  pg_temp.denied('ec005c00-0000-4000-8000-000000000001')
  and exists (select 1 from public.games where id='ec005c00-0000-4000-8000-000000000035'));
reset role;

set local role anon;
set local request.jwt.claim.sub = '';
select pg_temp.check_case('O09 anonymous direct call', pg_temp.denied('ec005c00-0000-4000-8000-000000000001'));
reset role;
set local role service_role;
select pg_temp.check_case('O09 service role direct call', pg_temp.denied('ec005c00-0000-4000-8000-000000000001'));
reset role;
set local role authenticated;
select pg_temp.check_case('O09 authenticated SQL role without JWT', pg_temp.denied('ec005c00-0000-4000-8000-000000000001'));
reset role;

select pg_temp.check_case('O10 invoker ACL and search path', (
  select not p.prosecdef and p.provolatile='s' and p.proconfig=array['search_path=pg_catalog']
    and has_function_privilege('authenticated',p.oid,'execute')
    and not has_function_privilege('anon',p.oid,'execute')
    and not has_function_privilege('service_role',p.oid,'execute')
    and not exists (select 1 from aclexplode(p.proacl) acl where acl.grantee=0 and acl.privilege_type='EXECUTE')
  from pg_proc p where p.oid='public.get_authorized_shared_calendar(uuid)'::regprocedure
));

set local role authenticated;
set local request.jwt.claim.sub = 'ec005c00-0000-4000-8000-000000000003';
select pg_temp.check_case('O11 only published canonical League record once',
  jsonb_array_length(pg_temp.domain('league')->'records')=1
  and pg_temp.domain('league')#>>'{records,0,sourceRecordId}'='ec005c00-0000-4000-8000-000000000035');
select pg_temp.check_case('O12 published pool and bracket only',
  jsonb_path_query_array(pg_temp.domain('tournament'), '$.records[*].sourceRecordId')=jsonb_build_array('ec005c00-0000-4000-8000-000000000038'::uuid,'ec005c00-0000-4000-8000-000000000039'::uuid));
reset role;

savepoint unpublished;
update public.tournament_publications set published=false where tournament_id='ec005c00-0000-4000-8000-000000000025';
set local role authenticated;
select pg_temp.check_case('O13 withdrawn publication', pg_temp.domain('tournament')->>'state'='empty');
reset role;
delete from public.tournament_publications where tournament_id='ec005c00-0000-4000-8000-000000000025';
set local role authenticated;
select pg_temp.check_case('O13 missing publication', pg_temp.domain('tournament')->>'state'='empty');
rollback to unpublished;

set local role authenticated;
select pg_temp.check_case('O14 originating response exact allowlist', (
  select count(*)=3 and bool_and((select array_agg(k order by k) from jsonb_object_keys(record) k)
    =array['gameDate','gameTime','sourceDomain','sourceRecordId','sourceRecordType','status','title','venueTimeZone','workspaceId'])
    and bool_and(record->>'title'=case record->>'sourceDomain' when 'league' then 'League game' else 'Tournament game' end)
  from jsonb_array_elements(pg_temp.calendar_a()->'sources') source
  cross join lateral jsonb_array_elements(source->'records') record
) and not pg_temp.calendar_a()::text like '%sentinel%');
select pg_temp.check_case('O15 canonical timing', pg_temp.domain('league')#>>'{records,0,gameDate}'='2026-03-08'
  and pg_temp.domain('league')#>>'{records,0,gameTime}'='02:30:00'
  and pg_temp.domain('league')#>>'{records,0,venueTimeZone}'='America/New_York');
reset role;

savepoint mismatch;
update public.games set timezone='Pacific/Auckland' where id='ec005c00-0000-4000-8000-000000000039';
set local role authenticated;
select pg_temp.check_case('O16 bracket stamp and venue mismatch', pg_temp.domain('tournament')='{"domain":"tournament","state":"unavailable"}');
rollback to mismatch;

savepoint invalid_clock;
update public.games set game_time='02:30:00.123456' where id='ec005c00-0000-4000-8000-000000000035';
set local role authenticated;
select pg_temp.check_case('O17 lossy local precision', pg_temp.domain('league')->>'state'='unavailable');
rollback to invalid_clock;

savepoint invalid_date;
update public.games set game_date='infinity' where id='ec005c00-0000-4000-8000-000000000035';
set local role authenticated;
select pg_temp.check_case('O17 non-finite date', pg_temp.domain('league')->>'state'='unavailable');
rollback to invalid_date;
set local role authenticated;
select pg_temp.check_case('O17 civil DST gap and fold retained',
  pg_temp.domain('league')#>>'{records,0,gameTime}'='02:30:00'
  and pg_temp.domain('tournament')#>>'{records,0,gameDate}'='2026-11-01'
  and pg_temp.domain('tournament')#>>'{records,0,gameTime}'='01:30:00');
reset role;

savepoint lifecycle;
update public.games set lifecycle_status='cancelled',location_id=null,field_id=null where id='ec005c00-0000-4000-8000-000000000038';
update public.games set lifecycle_status='postponed' where id='ec005c00-0000-4000-8000-000000000035';
update public.games set lifecycle_status='submitted' where id='ec005c00-0000-4000-8000-000000000039';
set local role authenticated;
select pg_temp.check_case('O18 authoritative lifecycle allowlist',
  pg_temp.domain('league')#>>'{records,0,status}'='postponed'
  and pg_temp.domain('tournament')#>>'{records,0,status}'='cancelled'
  and jsonb_array_length(pg_temp.domain('tournament')->'records')=1);
reset role;
update public.games set timezone='Pacific/Auckland' where id='ec005c00-0000-4000-8000-000000000038';
set local role authenticated;
select pg_temp.check_case('O18 cancelled pool game requires compatible publication venue evidence',
  pg_temp.domain('tournament')='{"domain":"tournament","state":"unavailable"}');
rollback to lifecycle;

savepoint empty_unavailable;
update public.league_schedule_proposals set status='draft',published_at=null where id='ec005c00-0000-4000-8000-000000000023';
set local role authenticated;
select pg_temp.check_case('O19 complete empty', pg_temp.domain('league')='{"domain":"league","state":"empty"}');
reset role;
update public.league_schedule_proposals set status='published',published_at=now() where id='ec005c00-0000-4000-8000-000000000023';
update public.games set timezone='Unknown/Zone' where id='ec005c00-0000-4000-8000-000000000035';
set local role authenticated;
select pg_temp.check_case('O19 unavailable domain is atomic and independent',
  pg_temp.domain('league')='{"domain":"league","state":"unavailable"}' and pg_temp.domain('tournament')->>'state'='ready');
rollback to empty_unavailable;

create function pg_temp.preservation_snapshot() returns jsonb language sql as $$
  select jsonb_build_array(
    (select jsonb_agg(to_jsonb(r) order by id) from public.games r),
    (select jsonb_agg(to_jsonb(r) order by id) from public.league_schedule_proposals r),
    (select jsonb_agg(to_jsonb(r) order by id) from public.tournament_schedule_proposals r),
    (select jsonb_agg(to_jsonb(r) order by tournament_id) from public.tournament_publications r),
    (select jsonb_agg(to_jsonb(r) order by id) from public.field_reservations r),
    (select jsonb_agg(to_jsonb(r) order by id) from public.game_assignments r),
    (select jsonb_agg(to_jsonb(r) order by id) from public.assignment_claims r),
    (select jsonb_agg(to_jsonb(r) order by id) from public.availability r),
    (select jsonb_agg(to_jsonb(r) order by id) from public.notifications r),
    (select jsonb_agg(to_jsonb(r) order by id) from public.communication_deliveries r),
    (select jsonb_agg(to_jsonb(r) order by id) from public.workspace_audit_events r)
  )
$$;
select pg_temp.preservation_snapshot() as before_read \gset
set local role authenticated;
select pg_temp.check_case('O20 legacy read and alternate tenant denial',
  (select notes='notes sentinel' from public.games where id='ec005c00-0000-4000-8000-000000000035') and pg_temp.denied('ec005c00-0000-4000-8000-000000000002'));
select pg_temp.calendar_a() is not null as calendar_read_ran;
reset role;
select pg_temp.check_case('O20 no source or downstream state change', pg_temp.preservation_snapshot()=:'before_read'::jsonb);
set local role authenticated;
update public.games set notes='legacy write control' where id='ec005c00-0000-4000-8000-000000000035';
select pg_temp.check_case('O20 existing administrator write policy', (select notes='legacy write control' from public.games where id='ec005c00-0000-4000-8000-000000000035'));
reset role;
rollback;
