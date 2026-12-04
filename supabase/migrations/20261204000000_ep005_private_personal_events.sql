-- The migration role cannot delegate privileges on platform-owned auth objects.
-- This no-argument bridge exposes only the current verified JWT subject to the executor.
create role personal_calendar_executor nologin noinherit nobypassrls;
grant usage on schema private, public to personal_calendar_executor;
grant execute on function public.current_organization_id(), public.current_profile_id() to personal_calendar_executor;

create function private.personal_calendar_subject()
returns uuid
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$ select auth.uid() $$;

revoke all on function private.personal_calendar_subject() from public, anon, authenticated, service_role;
grant execute on function private.personal_calendar_subject() to personal_calendar_executor;

create table private.personal_calendar_events (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  organization_id uuid not null,
  creator_id uuid not null,
  revision integer not null default 1 check (revision > 0),
  visibility text not null default 'private' check (visibility = 'private'),
  title text not null check (char_length(title) <= 160 and title ~ '[^[:space:]]'),
  location text check (char_length(location) <= 240),
  notes text check (char_length(notes) <= 4000),
  kind text not null,
  start_date date not null check (start_date between date '1900-01-01' and date '2199-12-31'),
  end_date date not null check (end_date between date '1900-01-01' and date '2199-12-31'),
  start_clock time,
  end_clock time,
  zone text,
  start_offset integer,
  end_offset integer,
  start_instant timestamptz,
  end_instant timestamptz,
  civil_end_exclusive date generated always as (
    case when kind = 'all_day' then end_date
      else greatest(start_date + 1, end_date + (end_clock <> time '00:00:00')::integer)
    end
  ) stored,
  check (end_date - start_date between 0 and 366),
  constraint personal_calendar_timing_branch check (
    (kind = 'all_day' and end_date > start_date
      and start_clock is null and end_clock is null and zone is null
      and start_offset is null and end_offset is null and start_instant is null and end_instant is null)
    or
    (kind = 'timed' and start_clock is not null and end_clock is not null
      and start_clock < time '24:00:00' and end_clock < time '24:00:00'
      and zone is not null and start_offset is not null and end_offset is not null
      and start_offset between -86399 and 86399 and end_offset between -86399 and 86399
      and start_instant is not null and end_instant is not null and end_instant > start_instant
      and start_instant = ((start_date + start_clock) at time zone 'UTC') - start_offset * interval '1 second'
      and end_instant = ((end_date + end_clock) at time zone 'UTC') - end_offset * interval '1 second')
  )
);

create index personal_calendar_owner_window_idx on private.personal_calendar_events
  (organization_id, creator_id, start_date, civil_end_exclusive);
alter table private.personal_calendar_events enable row level security;
alter table private.personal_calendar_events force row level security;
revoke all on table private.personal_calendar_events from public, anon, authenticated, service_role;
grant select, insert, update, delete on table private.personal_calendar_events to personal_calendar_executor;

create policy personal_calendar_executor_owner on private.personal_calendar_events
  for all to personal_calendar_executor
  using (
    organization_id = (select public.current_organization_id())
    and creator_id = (select private.personal_calendar_subject())
    and (select public.current_profile_id()) is not null
  )
  with check (
    organization_id = (select public.current_organization_id())
    and creator_id = (select private.personal_calendar_subject())
    and (select public.current_profile_id()) is not null
  );

create function private.personal_calendar_has_keys(value jsonb, required text[])
returns boolean
language sql immutable
set search_path = pg_catalog, pg_temp
as $$
  select case when jsonb_typeof(value) = 'object' then
    value ?& required and (select count(*) from jsonb_object_keys(value)) = cardinality(required)
  else false end
$$;

create function private.personal_calendar_date(value jsonb)
returns date
language plpgsql stable
set search_path = pg_catalog, pg_temp
as $$
declare parsed date;
begin
  if jsonb_typeof(value) is distinct from 'string' or value #>> '{}' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    return null;
  end if;
  parsed := (value #>> '{}')::date;
  if parsed between date '1900-01-01' and date '2199-12-31'
      and to_char(parsed, 'YYYY-MM-DD') = value #>> '{}' then
    return parsed;
  end if;
  return null;
exception when invalid_datetime_format or datetime_field_overflow then
  return null;
end;
$$;

create function private.personal_calendar_parse_event(value jsonb)
returns private.personal_calendar_events
language plpgsql stable
set search_path = pg_catalog, pg_temp
as $$
declare
  event private.personal_calendar_events;
  timing jsonb := value -> 'timing';
begin
  if not private.personal_calendar_has_keys(value, array['title','location','notes','timing'])
    or jsonb_typeof(value -> 'title') <> 'string'
    or jsonb_typeof(value -> 'location') not in ('string','null')
    or jsonb_typeof(value -> 'notes') not in ('string','null') then
    return null;
  end if;
  event.title := value ->> 'title';
  event.location := value ->> 'location';
  event.notes := value ->> 'notes';
  if event.title !~ '[^[:space:]]' or char_length(event.title) > 160
    or char_length(event.location) > 240 or char_length(event.notes) > 4000 then
    return null;
  end if;
  event.kind := timing ->> 'kind';
  event.start_date := private.personal_calendar_date(timing -> 'startDate');
  if event.kind = 'all_day' and private.personal_calendar_has_keys(timing, array['kind','startDate','endDateExclusive']) then
    event.end_date := private.personal_calendar_date(timing -> 'endDateExclusive');
    if event.end_date <= event.start_date then return null; end if;
  elsif event.kind = 'timed' and private.personal_calendar_has_keys(timing,
    array['kind','startDate','startTime','endDate','endTime','timeZone','startOffsetSeconds','endOffsetSeconds']) then
    event.end_date := private.personal_calendar_date(timing -> 'endDate');
    if event.start_date is null or event.end_date is null
      or jsonb_typeof(timing -> 'startTime') <> 'string' or jsonb_typeof(timing -> 'endTime') <> 'string'
      or timing ->> 'startTime' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$'
      or timing ->> 'endTime' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$'
      or jsonb_typeof(timing -> 'startOffsetSeconds') <> 'number'
      or jsonb_typeof(timing -> 'endOffsetSeconds') <> 'number'
      or timing ->> 'startOffsetSeconds' !~ '^-?[0-9]{1,5}$'
      or timing ->> 'endOffsetSeconds' !~ '^-?[0-9]{1,5}$'
      or jsonb_typeof(timing -> 'timeZone') <> 'string' then
      return null;
    end if;
    event.start_clock := (timing ->> 'startTime')::time;
    event.end_clock := (timing ->> 'endTime')::time;
    event.zone := timing ->> 'timeZone';
    event.start_offset := (timing ->> 'startOffsetSeconds')::integer;
    event.end_offset := (timing ->> 'endOffsetSeconds')::integer;
    if event.start_offset not between -86399 and 86399 or event.end_offset not between -86399 and 86399
      or (event.zone <> 'UTC' and (event.zone !~ '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)+$'
        or event.zone ~ '^(posix|right)/'))
      or not exists (select from pg_timezone_names where name = event.zone collate "C") then
      return null;
    end if;
    event.start_instant := ((event.start_date + event.start_clock) at time zone 'UTC')
      - event.start_offset * interval '1 second';
    event.end_instant := ((event.end_date + event.end_clock) at time zone 'UTC')
      - event.end_offset * interval '1 second';
    if (event.start_instant at time zone event.zone) <> event.start_date + event.start_clock
      or (event.end_instant at time zone event.zone) <> event.end_date + event.end_clock
      or event.end_instant <= event.start_instant then
      return null;
    end if;
  else
    return null;
  end if;
  if event.start_date is null or event.end_date is null or event.end_date - event.start_date not between 0 and 366 then
    return null;
  end if;
  return event;
end;
$$;

create function private.personal_calendar_record(event private.personal_calendar_events)
returns jsonb
language sql stable
set search_path = pg_catalog, pg_temp
as $$
  select jsonb_build_object(
    'id', event.id, 'revision', event.revision, 'visibility', event.visibility,
    'title', event.title, 'location', event.location, 'notes', event.notes,
    'timing', case when event.kind = 'all_day' then jsonb_build_object(
      'kind', event.kind, 'startDate', to_char(event.start_date, 'YYYY-MM-DD'),
      'endDateExclusive', to_char(event.end_date, 'YYYY-MM-DD')
    ) else jsonb_build_object(
      'kind', event.kind, 'startDate', to_char(event.start_date, 'YYYY-MM-DD'),
      'endDate', to_char(event.end_date, 'YYYY-MM-DD'),
      'startTime', event.start_clock::text, 'endTime', event.end_clock::text,
      'timeZone', event.zone, 'startOffsetSeconds', event.start_offset, 'endOffsetSeconds', event.end_offset,
      'startInstant', to_char(event.start_instant at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'endInstant', to_char(event.end_instant at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) end
  )
$$;

-- All four guarded entry points share this invoker implementation.
create function private.personal_calendar_execute(operation text, request jsonb)
returns jsonb
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  invalid_input constant jsonb := '{"ok":false,"code":"invalid_input"}';
  denied constant jsonb := '{"ok":false,"code":"denied"}';
  conflict constant jsonb := '{"ok":false,"code":"revision_conflict"}';
  uuid_shape constant text := '^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$';
  request_keys text[];
  workspace uuid := public.current_organization_id();
  creator uuid := private.personal_calendar_subject();
  event_id uuid;
  previous_revision integer;
  event private.personal_calendar_events;
  window_start date;
  window_end date;
  data jsonb;
begin
  if creator is null or workspace is null or public.current_profile_id() is null then
    return denied;
  end if;
  request_keys := case operation
    when 'create' then array['expectedWorkspaceId','event']
    when 'list' then array['expectedWorkspaceId','startDate','endDateExclusive']
    when 'update' then array['expectedWorkspaceId','id','expectedRevision','event']
    when 'delete' then array['expectedWorkspaceId','id','expectedRevision']
  end;
  if request_keys is null or not private.personal_calendar_has_keys(request, request_keys)
    or jsonb_typeof(request -> 'expectedWorkspaceId') <> 'string'
    or request ->> 'expectedWorkspaceId' !~ uuid_shape then
    return invalid_input;
  end if;
  if workspace <> (request ->> 'expectedWorkspaceId')::uuid then
    return denied;
  end if;

  if operation = 'list' then
    window_start := private.personal_calendar_date(request -> 'startDate');
    window_end := private.personal_calendar_date(request -> 'endDateExclusive');
    if window_start is null or window_end is null or window_end - window_start not between 1 and 93 then
      return invalid_input;
    end if;
    select coalesce(jsonb_agg(private.personal_calendar_record(m.event)
      order by m.start_date, m.all_day desc, m.start_instant, m.id), '[]'::jsonb)
    into data
    from (
      select e as event, e.start_date, e.kind = 'all_day' as all_day, e.start_instant, e.id
      from private.personal_calendar_events e
      where e.organization_id = workspace and e.creator_id = creator
        and e.start_date < window_end and e.civil_end_exclusive > window_start
      order by e.start_date, all_day desc, e.start_instant, e.id
      limit 201
    ) m;
    if jsonb_array_length(data) > 200 then
      return '{"ok":false,"code":"window_too_dense"}';
    end if;
    return jsonb_build_object('ok', true, 'data', data);
  end if;

  if operation in ('create', 'update') then
    event := private.personal_calendar_parse_event(request -> 'event');
    if event.start_date is null then return invalid_input; end if;
  end if;
  if operation = 'create' then
    insert into private.personal_calendar_events
      (organization_id, creator_id, title, location, notes, kind, start_date, end_date,
        start_clock, end_clock, zone, start_offset, end_offset, start_instant, end_instant)
    values (workspace, creator, event.title, event.location, event.notes, event.kind,
      event.start_date, event.end_date, event.start_clock, event.end_clock, event.zone,
      event.start_offset, event.end_offset, event.start_instant, event.end_instant)
    returning * into event;
    return jsonb_build_object('ok', true, 'data', private.personal_calendar_record(event));
  end if;

  if jsonb_typeof(request -> 'id') <> 'string' or request ->> 'id' !~ uuid_shape
    or jsonb_typeof(request -> 'expectedRevision') <> 'number'
    or request ->> 'expectedRevision' !~ '^[1-9][0-9]{0,9}$' then
    return invalid_input;
  end if;
  if (request ->> 'expectedRevision')::numeric > 2147483647 then
    return invalid_input;
  end if;
  event_id := (request ->> 'id')::uuid;
  select e.revision into previous_revision
  from private.personal_calendar_events e
  where e.id = event_id and e.organization_id = workspace and e.creator_id = creator
  for update;
  if not found then return '{"ok":false,"code":"not_found"}'; end if;
  if previous_revision <> (request ->> 'expectedRevision')::integer then return conflict; end if;

  if operation = 'delete' then
    delete from private.personal_calendar_events e
    where e.id = event_id and e.organization_id = workspace and e.creator_id = creator;
    return jsonb_build_object('ok', true, 'data', jsonb_build_object('id', event_id));
  end if;
  if previous_revision = 2147483647 then return conflict; end if;
  update private.personal_calendar_events e
  set revision = previous_revision + 1, title = event.title, location = event.location,
    notes = event.notes, kind = event.kind, start_date = event.start_date, end_date = event.end_date,
    start_clock = event.start_clock, end_clock = event.end_clock, zone = event.zone,
    start_offset = event.start_offset, end_offset = event.end_offset,
    start_instant = event.start_instant, end_instant = event.end_instant
  where e.id = event_id and e.organization_id = workspace and e.creator_id = creator
  returning * into event;
  return jsonb_build_object('ok', true, 'data', private.personal_calendar_record(event));
end;
$$;

revoke all on function private.personal_calendar_has_keys(jsonb,text[]),
  private.personal_calendar_date(jsonb), private.personal_calendar_parse_event(jsonb),
  private.personal_calendar_record(private.personal_calendar_events),
  private.personal_calendar_execute(text,jsonb) from public, anon, authenticated, service_role;
grant execute on function private.personal_calendar_has_keys(jsonb,text[]),
  private.personal_calendar_date(jsonb), private.personal_calendar_parse_event(jsonb),
  private.personal_calendar_record(private.personal_calendar_events),
  private.personal_calendar_execute(text,jsonb) to personal_calendar_executor;

-- Transfer only the guarded operations to the restricted executor.
grant personal_calendar_executor to current_user with set true;
grant create on schema private to personal_calendar_executor;

create function private.personal_calendar_create(p_request jsonb)
returns jsonb
language sql security definer
set search_path = pg_catalog, pg_temp
as $$ select private.personal_calendar_execute('create', p_request) $$;

alter function private.personal_calendar_create(jsonb) owner to personal_calendar_executor;
revoke all on function private.personal_calendar_create(jsonb) from public, anon, authenticated, service_role;
grant execute on function private.personal_calendar_create(jsonb) to authenticated;

create function public.personal_calendar_create(p_request jsonb)
returns jsonb
language sql security invoker
set search_path = pg_catalog, pg_temp
as $$ select private.personal_calendar_create(p_request) $$;

revoke all on function public.personal_calendar_create(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.personal_calendar_create(jsonb) to authenticated;

create function private.personal_calendar_list(p_request jsonb)
returns jsonb
language sql security definer
set search_path = pg_catalog, pg_temp
as $$ select private.personal_calendar_execute('list', p_request) $$;

alter function private.personal_calendar_list(jsonb) owner to personal_calendar_executor;
revoke all on function private.personal_calendar_list(jsonb) from public, anon, authenticated, service_role;
grant execute on function private.personal_calendar_list(jsonb) to authenticated;

create function public.personal_calendar_list(p_request jsonb)
returns jsonb
language sql security invoker
set search_path = pg_catalog, pg_temp
as $$ select private.personal_calendar_list(p_request) $$;

revoke all on function public.personal_calendar_list(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.personal_calendar_list(jsonb) to authenticated;

create function private.personal_calendar_update(p_request jsonb)
returns jsonb
language sql security definer
set search_path = pg_catalog, pg_temp
as $$ select private.personal_calendar_execute('update', p_request) $$;

alter function private.personal_calendar_update(jsonb) owner to personal_calendar_executor;
revoke all on function private.personal_calendar_update(jsonb) from public, anon, authenticated, service_role;
grant execute on function private.personal_calendar_update(jsonb) to authenticated;

create function public.personal_calendar_update(p_request jsonb)
returns jsonb
language sql security invoker
set search_path = pg_catalog, pg_temp
as $$ select private.personal_calendar_update(p_request) $$;

revoke all on function public.personal_calendar_update(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.personal_calendar_update(jsonb) to authenticated;

create function private.personal_calendar_delete(p_request jsonb)
returns jsonb
language sql security definer
set search_path = pg_catalog, pg_temp
as $$ select private.personal_calendar_execute('delete', p_request) $$;

alter function private.personal_calendar_delete(jsonb) owner to personal_calendar_executor;
revoke all on function private.personal_calendar_delete(jsonb) from public, anon, authenticated, service_role;
grant execute on function private.personal_calendar_delete(jsonb) to authenticated;

create function public.personal_calendar_delete(p_request jsonb)
returns jsonb
language sql security invoker
set search_path = pg_catalog, pg_temp
as $$ select private.personal_calendar_delete(p_request) $$;

revoke all on function public.personal_calendar_delete(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.personal_calendar_delete(jsonb) to authenticated;

revoke create on schema private from personal_calendar_executor;
revoke personal_calendar_executor from current_user;
