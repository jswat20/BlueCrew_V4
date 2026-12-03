create function public.get_authorized_shared_calendar(p_workspace_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog
as $calendar$
declare
  active_workspace uuid;
  sources jsonb;
begin
  if auth.uid() is null or p_workspace_id is null then
    raise exception using errcode = '42501', message = 'calendar_access_denied';
  end if;

  active_workspace := public.current_organization_id();
  if active_workspace is distinct from p_workspace_id
    or public.current_profile_id() is null
    or public.current_account_role() is distinct from 'administrator'::public.account_role
  then
    raise exception using errcode = '42501', message = 'calendar_access_denied';
  end if;

  with entitled(domain, title) as materialized (
    select d.domain, d.title
    from (values ('league', 'League game'), ('tournament', 'Tournament game')) as d(domain, title)
    where private.organization_module_enabled(active_workspace, d.domain)
  ), eligible as (
    select g.id, g.game_domain, g.lifecycle_status, g.game_date, g.game_time, g.timezone, d.title,
      venue.timezone = g.timezone
        or (g.game_domain = 'tournament' and g.lifecycle_status in ('cancelled', 'postponed')
          and g.location_id is null and g.field_id is null
          and coalesce(pool_match.zone_matches, false)) as corroborated
    from entitled d
    join public.games g
      on g.organization_id = active_workspace and g.game_domain = d.domain
    left join public.locations venue
      on venue.organization_id = g.organization_id and venue.id = g.location_id
    left join lateral (
      select count(*) > 0 as published_link, bool_and(original.timezone = g.timezone and original.id is not null) as zone_matches
      from public.tournament_schedule_proposal_games child
      join public.tournament_schedule_proposals proposal
        on proposal.organization_id = child.organization_id and proposal.id = child.proposal_id
        and proposal.tournament_id = child.tournament_id and proposal.status = 'published'
      left join public.locations original
        on original.organization_id = child.organization_id and original.id = child.location_id
      where g.game_domain = 'tournament' and child.organization_id = g.organization_id
        and child.tournament_id = g.tournament_id and child.published_game_id = g.id
    ) pool_match on g.game_domain = 'tournament'
    where g.lifecycle_status in ('scheduled', 'completed', 'postponed', 'cancelled')
      and (
        (g.game_domain = 'league' and exists (
          select 1
          from public.league_schedule_proposal_games child
          join public.league_schedule_proposals proposal
            on proposal.organization_id = child.organization_id and proposal.id = child.proposal_id
          where child.organization_id = g.organization_id and child.published_game_id = g.id
            and proposal.status = 'published' and proposal.league_id = g.league_id
            and proposal.division_id = g.division_id and proposal.season_id = g.season_id
        ))
        or (g.game_domain = 'tournament' and exists (
          select 1 from public.tournament_publications publication
          where publication.organization_id = g.organization_id and publication.tournament_id = g.tournament_id
            and publication.published
        ) and (pool_match.published_link or exists (
          select 1
          from public.tournament_bracket_games child
          join public.tournament_brackets bracket
            on bracket.organization_id = child.organization_id and bracket.id = child.bracket_id
            and bracket.tournament_id = child.tournament_id
          where child.organization_id = g.organization_id and child.tournament_id = g.tournament_id
            and child.canonical_game_id = g.id
        )))
      )
  ), checked as (
    select eligible.*,
      (corroborated is true
        and game_date between date '0001-01-01' and date '9999-12-31'
        and game_time < time '24:00:00'
        and date_trunc('second', game_time::interval) = game_time::interval
        and (timezone = 'UTC' or (timezone like '%/%' and timezone !~ '^(posix|right)/'))
        and exists (select 1 from pg_catalog.pg_timezone_names zone where zone.name = eligible.timezone)
      ) is true as valid
    from eligible
  ), envelopes as (
    select d.domain,
      case
        when count(c.id) = 0 then jsonb_build_object('domain', d.domain, 'state', 'empty')
        when not bool_and(c.valid) then jsonb_build_object('domain', d.domain, 'state', 'unavailable')
        else jsonb_build_object('domain', d.domain, 'state', 'ready', 'records',
          jsonb_agg(jsonb_build_object(
            'workspaceId', active_workspace,
            'sourceDomain', d.domain,
            'sourceRecordType', 'game',
            'sourceRecordId', c.id,
            'status', c.lifecycle_status,
            'gameDate', to_char(c.game_date::timestamp, 'YYYY-MM-DD'),
            'gameTime', c.game_time::text,
            'venueTimeZone', c.timezone,
            'title', c.title
          ) order by c.game_date, c.game_time, c.id) filter (where c.valid))
      end as envelope
    from entitled d
    left join checked c on c.game_domain = d.domain
    group by d.domain
  )
  select coalesce(jsonb_agg(envelope order by domain), '[]'::jsonb)
    into sources from envelopes;

  return jsonb_build_object('workspaceId', active_workspace, 'sources', sources);
end;
$calendar$;

revoke execute on function public.get_authorized_shared_calendar(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_authorized_shared_calendar(uuid) to authenticated;
