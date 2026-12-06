create role calendar_preference_executor nologin noinherit nobypassrls;
grant usage on schema private, public to calendar_preference_executor;
grant execute on function public.current_organization_id(), public.current_profile_id()
  to calendar_preference_executor;

create function private.calendar_preference_subject()
returns uuid
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  select id from auth.users
  where id = (select auth.uid())
    and deleted_at is null
    and (banned_until is null or banned_until <= statement_timestamp())
$$;

revoke all on function private.calendar_preference_subject() from public, anon, authenticated, service_role;
grant execute on function private.calendar_preference_subject() to calendar_preference_executor;

create table private.calendar_presentation_preferences (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  last_view text check (last_view in ('month', 'week', 'day', 'agenda')),
  week_start_override smallint check (week_start_override between 0 and 6),
  revision integer not null default 1 check (revision > 0),
  primary key (organization_id, owner_user_id)
);

create index calendar_presentation_preferences_owner_idx
  on private.calendar_presentation_preferences (owner_user_id);

alter table private.calendar_presentation_preferences enable row level security;
alter table private.calendar_presentation_preferences force row level security;
revoke all on table private.calendar_presentation_preferences from public, anon, authenticated, service_role;
grant select, insert on private.calendar_presentation_preferences to calendar_preference_executor;
grant update (last_view, week_start_override, revision)
  on private.calendar_presentation_preferences to calendar_preference_executor;

create policy calendar_preferences_eligible_owner on private.calendar_presentation_preferences
  for all to calendar_preference_executor
  using (
    organization_id = (select public.current_organization_id())
    and owner_user_id = (select private.calendar_preference_subject())
    and (select public.current_profile_id()) is not null
  )
  with check (
    organization_id = (select public.current_organization_id())
    and owner_user_id = (select private.calendar_preference_subject())
    and (select public.current_profile_id()) is not null
  );

create function private.calendar_preference_request(workspace_id uuid, writing boolean, change jsonb)
returns jsonb
language plpgsql security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  actor uuid := private.calendar_preference_subject();
  saved private.calendar_presentation_preferences%rowtype;
  outcome text;
  field text;
  value jsonb;
  expected numeric;
  weekday numeric;
begin
  if actor is null or workspace_id is null
    or workspace_id is distinct from public.current_organization_id()
    or public.current_profile_id() is null then
    outcome := 'denied';
  elsif not writing then
    select * into saved from private.calendar_presentation_preferences
      where organization_id = workspace_id and owner_user_id = actor;
    outcome := case when found then 'ok' else 'absent' end;
  else
    if jsonb_typeof(change) = 'object'
      and change ?& array['field', 'value', 'expectedRevision']
      and (select count(*) from jsonb_object_keys(change)) = 3
      and jsonb_typeof(change->'expectedRevision') = 'number' then
      field := change->>'field';
      value := change->'value';
      expected := (change->>'expectedRevision')::numeric;
      if jsonb_typeof(value) = 'number' then
        weekday := (value #>> '{}')::numeric;
      end if;
    end if;
    if expected is null or expected < 0 or expected > 2147483647 or expected <> trunc(expected)
      or not coalesce(
        (field = 'lastView' and jsonb_typeof(value) = 'string'
          and value #>> '{}' in ('month', 'week', 'day', 'agenda'))
        or (field = 'weekStart' and (value = 'null'::jsonb
          or (weekday between 0 and 6 and weekday = trunc(weekday)))), false) then
      outcome := 'invalid_request';
    elsif expected = 0 then
      insert into private.calendar_presentation_preferences (
        organization_id, owner_user_id, last_view, week_start_override
      ) values (
        workspace_id, actor, case when field = 'lastView' then value #>> '{}' end,
        case when field = 'weekStart' then weekday::smallint end
      ) on conflict (organization_id, owner_user_id) do nothing
      returning * into saved;
      outcome := case when found then 'ok' else 'revision_conflict' end;
    else
      update private.calendar_presentation_preferences
      set last_view = case when field = 'lastView' then value #>> '{}' else last_view end,
        week_start_override = case when field = 'weekStart' then weekday::smallint else week_start_override end,
        revision = revision + 1
      where organization_id = workspace_id and owner_user_id = actor
        and revision = expected::integer and revision < 2147483647
      returning * into saved;
      outcome := case when found then 'ok' else 'revision_conflict' end;
    end if;
  end if;
  return jsonb_build_object('ok', outcome in ('ok', 'absent'), 'status', outcome,
    'preference', case when outcome = 'ok' then jsonb_build_object(
      'view', saved.last_view, 'week_start_override', saved.week_start_override, 'revision', saved.revision
    ) end);
end
$$;

revoke all on function private.calendar_preference_request(uuid, boolean, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function private.calendar_preference_request(uuid, boolean, jsonb)
  to calendar_preference_executor;

grant calendar_preference_executor to current_user with set true;
grant create on schema private to calendar_preference_executor;

create function private.get_calendar_presentation_preferences(p_workspace_id uuid)
returns jsonb
language sql security definer
set search_path = pg_catalog, pg_temp
as $$ select private.calendar_preference_request(p_workspace_id, false, null) $$;
alter function private.get_calendar_presentation_preferences(uuid) owner to calendar_preference_executor;

create function private.set_calendar_presentation_preferences(p_workspace_id uuid, p_change jsonb)
returns jsonb
language sql security definer
set search_path = pg_catalog, pg_temp
as $$ select private.calendar_preference_request(p_workspace_id, true, p_change) $$;
alter function private.set_calendar_presentation_preferences(uuid, jsonb) owner to calendar_preference_executor;

revoke all on function private.get_calendar_presentation_preferences(uuid),
  private.set_calendar_presentation_preferences(uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function private.get_calendar_presentation_preferences(uuid),
  private.set_calendar_presentation_preferences(uuid, jsonb) to authenticated;

revoke create on schema private from calendar_preference_executor;
revoke calendar_preference_executor from current_user;

create function public.get_calendar_presentation_preferences(p_workspace_id uuid)
returns jsonb
language sql security invoker
set search_path = pg_catalog, pg_temp
as $$ select private.get_calendar_presentation_preferences(p_workspace_id) $$;

create function public.set_calendar_presentation_preferences(p_workspace_id uuid, p_change jsonb)
returns jsonb
language sql security invoker
set search_path = pg_catalog, pg_temp
as $$ select private.set_calendar_presentation_preferences(p_workspace_id, p_change) $$;

revoke all on function public.get_calendar_presentation_preferences(uuid),
  public.set_calendar_presentation_preferences(uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.get_calendar_presentation_preferences(uuid),
  public.set_calendar_presentation_preferences(uuid, jsonb) to authenticated;
