-- The existing private subject check only returns the caller's own active Auth ID.
-- Direct read policies use it to reject inactive identities with residual profiles.
grant execute on function private.calendar_preference_subject() to authenticated;

-- Preserve existing permissive write policies and intersect them for direct reads.
grant select (field_id, active, day_of_week, starts_at_local, ends_at_local, effective_from, effective_until)
  on public.field_availability_rules to authenticated;
grant select (field_id, active, starts_at, ends_at)
  on public.field_closures to authenticated;
grant select (id, field_id, reservation_type, status, title, starts_at, ends_at)
  on public.field_reservations to authenticated;

create policy ep014_availability_read_boundary on public.field_availability_rules
  as restrictive for select to authenticated using (
    organization_id = (select public.current_organization_id())
    and (select private.calendar_preference_subject()) is not null
    and (select public.is_approved_account())
    and (select public.is_administrator())
    and (select private.workspace_can_manage_reservations(public.current_organization_id()))
  );
create policy ep014_closure_read_boundary on public.field_closures
  as restrictive for select to authenticated using (
    organization_id = (select public.current_organization_id())
    and (select private.calendar_preference_subject()) is not null
    and (select public.is_approved_account())
    and (select public.is_administrator())
    and (select private.workspace_can_manage_reservations(public.current_organization_id()))
  );
create policy ep014_reservation_read_boundary on public.field_reservations
  as restrictive for select to authenticated using (
    organization_id = (select public.current_organization_id())
    and (select private.calendar_preference_subject()) is not null
    and (select public.is_approved_account())
    and (select public.is_administrator())
    and (select private.workspace_can_manage_reservations(public.current_organization_id()))
  );

-- Composite foreign keys bind every reservation to its workspace resource and
-- every resource to its workspace Facility, including inactive catalog records.
create role facility_reservation_note_executor nologin noinherit nobypassrls;
grant usage on schema private, public to facility_reservation_note_executor;
grant execute on function public.current_organization_id(), public.current_account_role(), private.workspace_can_manage_reservations(uuid),
  private.calendar_preference_subject() to facility_reservation_note_executor;
grant select (id, organization_id, status, notes)
  on public.field_reservations to facility_reservation_note_executor;

create policy ep014_reservation_edit_note on public.field_reservations
  for select to facility_reservation_note_executor using (
    organization_id = (select public.current_organization_id())
    and status = 'active'
    and (select private.calendar_preference_subject()) is not null
    and (select public.current_account_role()) = 'administrator'
    and (select private.workspace_can_manage_reservations(public.current_organization_id()))
  );

grant facility_reservation_note_executor to current_user with set true;
grant create on schema private to facility_reservation_note_executor;

create function private.get_field_reservation_edit_note(p_reservation_id uuid)
returns text
language plpgsql stable security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_notes text;
begin
  select reservation.notes into v_notes
  from public.field_reservations reservation
  where reservation.id = p_reservation_id;

  if not found then
    raise exception using errcode = '42501', message = 'reservation_edit_note_denied';
  end if;

  return v_notes;
end
$$;

alter function private.get_field_reservation_edit_note(uuid) owner to facility_reservation_note_executor;
revoke all on function private.get_field_reservation_edit_note(uuid) from public, anon, authenticated, service_role;
grant execute on function private.get_field_reservation_edit_note(uuid) to authenticated;
revoke create on schema private from facility_reservation_note_executor;
revoke facility_reservation_note_executor from current_user;

create function public.get_field_reservation_edit_note(p_reservation_id uuid)
returns text
language sql stable security invoker
set search_path = pg_catalog, pg_temp
as $$ select private.get_field_reservation_edit_note(p_reservation_id) $$;

revoke all on function public.get_field_reservation_edit_note(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_field_reservation_edit_note(uuid) to authenticated;

-- Keep the existing mutation signatures, ACLs and bodies. Reject inactive Auth
-- subjects before either SECURITY DEFINER operation accesses reservation data.
create or replace function public.save_field_reservation(
  p_reservation_id uuid, p_field_id uuid, p_reservation_type text, p_title text,
  p_starts_at timestamptz, p_ends_at timestamptz, p_game_id uuid default null, p_notes text default ''
) returns public.field_reservations
language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_row public.field_reservations%rowtype; v_org uuid := public.current_organization_id();
begin
  if private.calendar_preference_subject() is null then
    raise exception using errcode = '42501', message = 'reservation_mutation_denied';
  end if;
  if not public.is_administrator() then raise exception using message = 'administrator_required'; end if;
  if p_reservation_id is null then
    insert into public.field_reservations(organization_id,field_id,game_id,reservation_type,title,starts_at,ends_at,notes,created_by_profile_id)
    values(v_org,p_field_id,p_game_id,p_reservation_type,btrim(p_title),p_starts_at,p_ends_at,btrim(coalesce(p_notes,'')),public.current_profile_id())
    returning * into v_row;
  else
    update public.field_reservations set field_id=p_field_id, game_id=p_game_id, reservation_type=p_reservation_type,
      title=btrim(p_title), starts_at=p_starts_at, ends_at=p_ends_at, notes=btrim(coalesce(p_notes,'')), updated_at=now()
    where id=p_reservation_id and organization_id=v_org and status='active' returning * into v_row;
    if v_row.id is null then raise exception using message = 'active_reservation_not_found'; end if;
  end if;
  return v_row;
exception when exclusion_violation then
  raise exception using message = 'reservation_conflict';
end; $$;

create or replace function public.cancel_field_reservation(p_reservation_id uuid)
returns public.field_reservations
language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_row public.field_reservations%rowtype;
begin
  if private.calendar_preference_subject() is null then
    raise exception using errcode = '42501', message = 'reservation_mutation_denied';
  end if;
  if not public.is_administrator() then raise exception using message = 'administrator_required'; end if;
  update public.field_reservations set status='cancelled',cancelled_at=now(),cancelled_by_profile_id=public.current_profile_id(),updated_at=now()
  where id=p_reservation_id and organization_id=public.current_organization_id() and status='active' returning * into v_row;
  if v_row.id is null then raise exception using message = 'active_reservation_not_found'; end if;
  return v_row;
end; $$;
