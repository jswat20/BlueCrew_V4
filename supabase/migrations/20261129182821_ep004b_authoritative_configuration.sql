-- EP-004B: authoritative configuration persistence and commands.
-- Additive only. This migration defines no customer policy key or value.

create table public.platform_configuration_key_definitions (
  configuration_key text primary key check (configuration_key = btrim(configuration_key) and configuration_key <> ''),
  owner_domain text not null check (owner_domain = btrim(owner_domain) and owner_domain <> ''),
  allowed_scopes text[] not null check (
    cardinality(allowed_scopes) > 0
    and allowed_scopes <@ array['workspace','product','competition','division','resource']::text[]
  ),
  value_schema jsonb not null default '{}'::jsonb check (jsonb_typeof(value_schema) = 'object'),
  immutable boolean not null default false,
  impact_class text not null check (impact_class in ('informational','consequential')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.organization_configuration_change_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  client_request_id uuid not null,
  configuration_key text not null references public.platform_configuration_key_definitions(configuration_key) on delete restrict,
  scope_type text not null check (scope_type in ('workspace','product','competition','division','resource')),
  scope_id text not null check (btrim(scope_id) <> ''),
  owner_record_type text not null check (btrim(owner_record_type) <> ''),
  proposed_value jsonb,
  is_clear boolean not null default false,
  purpose text not null check (btrim(purpose) <> ''),
  impact jsonb not null check (jsonb_typeof(impact) = 'object' and impact <> '{}'::jsonb),
  ownership jsonb not null check (jsonb_typeof(ownership) = 'object' and ownership <> '{}'::jsonb),
  expected_version bigint not null check (expected_version >= 0),
  preview_hash text not null check (preview_hash ~ '^[a-f0-9]{32}$'),
  status text not null default 'pending' check (status in ('pending','confirmed','expired','cancelled')),
  expires_at timestamptz not null,
  requested_by_auth_user_id uuid not null references auth.users(id) on delete restrict,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, client_request_id),
  unique (organization_id, id),
  check ((is_clear and proposed_value is null) or (not is_clear and proposed_value is not null)),
  check ((status = 'confirmed') = (confirmed_at is not null))
);

create table public.organization_configuration_revisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  configuration_key text not null references public.platform_configuration_key_definitions(configuration_key) on delete restrict,
  scope_type text not null check (scope_type in ('workspace','product','competition','division','resource')),
  scope_id text not null check (btrim(scope_id) <> ''),
  owner_record_type text not null check (btrim(owner_record_type) <> ''),
  version bigint not null check (version > 0),
  value jsonb,
  is_clear boolean not null default false,
  change_request_id uuid not null,
  purpose text not null check (btrim(purpose) <> ''),
  impact jsonb not null check (jsonb_typeof(impact) = 'object' and impact <> '{}'::jsonb),
  ownership jsonb not null check (jsonb_typeof(ownership) = 'object' and ownership <> '{}'::jsonb),
  confirmed_by_auth_user_id uuid not null references auth.users(id) on delete restrict,
  confirmed_at timestamptz not null default now(),
  unique (organization_id, configuration_key, scope_type, scope_id, version),
  unique (organization_id, change_request_id),
  unique (organization_id, id),
  foreign key (organization_id, change_request_id)
    references public.organization_configuration_change_requests(organization_id, id) on delete restrict,
  check ((is_clear and value is null) or (not is_clear and value is not null))
);

alter table public.organization_configuration_change_requests
  add column confirmed_revision_id uuid,
  add foreign key (organization_id, confirmed_revision_id)
    references public.organization_configuration_revisions(organization_id, id) on delete restrict;

create index organization_configuration_requests_stream_idx
  on public.organization_configuration_change_requests
  (organization_id, configuration_key, scope_type, scope_id, created_at desc);
create index organization_configuration_revisions_current_idx
  on public.organization_configuration_revisions
  (organization_id, configuration_key, scope_type, scope_id, version desc);
create index organization_configuration_revisions_request_idx
  on public.organization_configuration_revisions(change_request_id);

create trigger platform_configuration_key_definitions_set_updated_at
before update on public.platform_configuration_key_definitions
for each row execute function public.set_updated_at();

create trigger organization_configuration_change_requests_set_updated_at
before update on public.organization_configuration_change_requests
for each row execute function public.set_updated_at();

create or replace function private.protect_platform_configuration_revision()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception using errcode = '55000', message = 'configuration_revisions_are_append_only';
end;
$$;

create trigger organization_configuration_revisions_append_only
before update or delete on public.organization_configuration_revisions
for each row execute function private.protect_platform_configuration_revision();

alter table public.platform_configuration_key_definitions enable row level security;
alter table public.organization_configuration_change_requests enable row level security;
alter table public.organization_configuration_revisions enable row level security;

create policy platform_configuration_key_definitions_select_member
on public.platform_configuration_key_definitions for select to authenticated
using ((select public.is_approved_account()));

create policy organization_configuration_requests_select_admin
on public.organization_configuration_change_requests for select to authenticated
using (
  organization_id = (select public.current_organization_id())
  and (select public.is_administrator())
);

create policy organization_configuration_requests_insert_admin
on public.organization_configuration_change_requests for insert to authenticated
with check (
  organization_id = (select public.current_organization_id())
  and requested_by_auth_user_id = (select auth.uid())
  and (select public.is_administrator())
);

create policy organization_configuration_requests_update_admin
on public.organization_configuration_change_requests for update to authenticated
using (
  organization_id = (select public.current_organization_id())
  and (select public.is_administrator())
)
with check (
  organization_id = (select public.current_organization_id())
  and requested_by_auth_user_id = (select auth.uid())
  and (select public.is_administrator())
);

create policy organization_configuration_revisions_select_member
on public.organization_configuration_revisions for select to authenticated
using (
  organization_id = (select public.current_organization_id())
  and (select public.is_approved_account())
);

create policy organization_configuration_revisions_insert_admin
on public.organization_configuration_revisions for insert to authenticated
with check (
  organization_id = (select public.current_organization_id())
  and confirmed_by_auth_user_id = (select auth.uid())
  and (select public.is_administrator())
);

create policy organization_configuration_revisions_update_admin
on public.organization_configuration_revisions for update to authenticated
using (
  organization_id = (select public.current_organization_id())
  and (select public.is_administrator())
)
with check (
  organization_id = (select public.current_organization_id())
  and confirmed_by_auth_user_id = (select auth.uid())
  and (select public.is_administrator())
);

revoke all on public.platform_configuration_key_definitions,
  public.organization_configuration_change_requests,
  public.organization_configuration_revisions from public, anon, authenticated;
grant select on public.platform_configuration_key_definitions to authenticated;
grant select on public.organization_configuration_change_requests to authenticated;
grant select on public.organization_configuration_revisions to authenticated;

create or replace function private.platform_configuration_scope_is_owned(
  p_organization_id uuid,
  p_scope_type text,
  p_scope_id text,
  p_owner_record_type text
)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
begin
  if p_scope_type = 'workspace' then
    return p_owner_record_type = 'organization' and p_scope_id = p_organization_id::text;
  end if;
  if p_scope_type = 'product' then
    return p_owner_record_type = 'product'
      and p_scope_id in ('league','officials','tournament','facility');
  end if;
  begin
    v_id := p_scope_id::uuid;
  exception when invalid_text_representation then
    return false;
  end;
  if p_scope_type = 'competition' and p_owner_record_type = 'league' then
    return exists (select 1 from public.leagues where id = v_id and organization_id = p_organization_id);
  elsif p_scope_type = 'competition' and p_owner_record_type = 'tournament' then
    return exists (select 1 from public.tournaments where id = v_id and organization_id = p_organization_id);
  elsif p_scope_type = 'competition' and p_owner_record_type = 'facility' then
    return exists (select 1 from public.locations where id = v_id and organization_id = p_organization_id);
  elsif p_scope_type = 'division' and p_owner_record_type = 'league_division' then
    return exists (select 1 from public.divisions where id = v_id and organization_id = p_organization_id);
  elsif p_scope_type = 'division' and p_owner_record_type = 'tournament_division' then
    return exists (select 1 from public.tournament_divisions where id = v_id and organization_id = p_organization_id);
  elsif p_scope_type = 'resource' and p_owner_record_type = 'facility_resource' then
    return exists (select 1 from public.fields where id = v_id and organization_id = p_organization_id);
  end if;
  return false;
end;
$$;

create or replace function private.prepare_platform_configuration_change(
  p_client_request_id uuid,
  p_configuration_key text,
  p_scope_type text,
  p_scope_id text,
  p_owner_record_type text,
  p_proposed_value jsonb,
  p_is_clear boolean,
  p_purpose text,
  p_impact jsonb,
  p_ownership jsonb,
  p_expected_version bigint,
  p_expires_at timestamptz
)
returns public.organization_configuration_change_requests
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_org uuid := public.current_organization_id();
  v_definition public.platform_configuration_key_definitions%rowtype;
  v_current_version bigint;
  v_preview_hash text;
  v_existing public.organization_configuration_change_requests%rowtype;
  v_request public.organization_configuration_change_requests%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '42501', message = 'authentication_required';
  end if;
  if v_org is null or not public.is_administrator() then
    raise exception using errcode = '42501', message = 'configuration_administrator_required';
  end if;
  if p_client_request_id is null then
    raise exception using errcode = '22023', message = 'configuration_client_request_id_required';
  end if;
  select * into v_definition
  from public.platform_configuration_key_definitions
  where configuration_key = p_configuration_key and active;
  if not found then
    raise exception using errcode = '22023', message = 'configuration_key_unknown';
  end if;
  if v_definition.immutable then
    raise exception using errcode = '42501', message = 'configuration_key_immutable';
  end if;
  if not (p_scope_type = any(v_definition.allowed_scopes))
    or not private.platform_configuration_scope_is_owned(v_org, p_scope_type, p_scope_id, p_owner_record_type) then
    raise exception using errcode = '42501', message = 'configuration_scope_not_authorized';
  end if;
  if (coalesce(p_is_clear, false) and p_proposed_value is not null)
    or (not coalesce(p_is_clear, false) and p_proposed_value is null) then
    raise exception using errcode = '22023', message = 'configuration_value_or_clear_required';
  end if;
  if btrim(coalesce(p_purpose, '')) = ''
    or jsonb_typeof(p_impact) is distinct from 'object' or p_impact = '{}'::jsonb
    or jsonb_typeof(p_ownership) is distinct from 'object' or p_ownership = '{}'::jsonb then
    raise exception using errcode = '22023', message = 'configuration_purpose_impact_ownership_required';
  end if;
  if p_expected_version is null or p_expected_version < 0 then
    raise exception using errcode = '22023', message = 'configuration_expected_version_required';
  end if;
  if p_expires_at is null or p_expires_at <= now() then
    raise exception using errcode = '22023', message = 'configuration_future_expiry_required';
  end if;
  select coalesce(max(version), 0) into v_current_version
  from public.organization_configuration_revisions
  where organization_id = v_org and configuration_key = p_configuration_key
    and scope_type = p_scope_type and scope_id = p_scope_id;
  if v_current_version <> p_expected_version then
    raise exception using errcode = '40001', message = 'configuration_stale_version';
  end if;
  v_preview_hash := md5(concat_ws('|', v_org::text, p_configuration_key, p_scope_type,
    p_scope_id, p_owner_record_type, coalesce(p_proposed_value::text, '<clear>'),
    coalesce(p_is_clear, false)::text, btrim(p_purpose), p_impact::text,
    p_ownership::text, p_expected_version::text));

  select * into v_existing
  from public.organization_configuration_change_requests
  where organization_id = v_org and client_request_id = p_client_request_id;
  if found then
    if v_existing.configuration_key is distinct from p_configuration_key
      or v_existing.scope_type is distinct from p_scope_type
      or v_existing.scope_id is distinct from p_scope_id
      or v_existing.preview_hash is distinct from v_preview_hash then
      raise exception using errcode = '23505', message = 'configuration_client_request_conflict';
    end if;
    return v_existing;
  end if;

  insert into public.organization_configuration_change_requests (
    organization_id, client_request_id, configuration_key, scope_type, scope_id,
    owner_record_type, proposed_value, is_clear, purpose, impact, ownership,
    expected_version, preview_hash, expires_at, requested_by_auth_user_id
  ) values (
    v_org, p_client_request_id, p_configuration_key, p_scope_type, p_scope_id,
    p_owner_record_type, p_proposed_value, coalesce(p_is_clear, false), btrim(p_purpose),
    p_impact, p_ownership, p_expected_version, v_preview_hash, p_expires_at, (select auth.uid())
  ) returning * into v_request;
  return v_request;
end;
$$;

create or replace function private.confirm_platform_configuration_change(
  p_change_request_id uuid,
  p_preview_hash text
)
returns public.organization_configuration_revisions
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_org uuid := public.current_organization_id();
  v_request public.organization_configuration_change_requests%rowtype;
  v_definition public.platform_configuration_key_definitions%rowtype;
  v_current_version bigint;
  v_revision public.organization_configuration_revisions%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '42501', message = 'authentication_required';
  end if;
  if v_org is null or not public.is_administrator() then
    raise exception using errcode = '42501', message = 'configuration_administrator_required';
  end if;
  select * into v_request
  from public.organization_configuration_change_requests
  where id = p_change_request_id and organization_id = v_org
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'configuration_request_not_authorized';
  end if;
  -- Validate confirmation evidence before any idempotent replay.
  if v_request.preview_hash is distinct from p_preview_hash then
    raise exception using errcode = '22023', message = 'configuration_preview_hash_mismatch';
  end if;

  if v_request.status = 'confirmed' then
    select * into v_revision from public.organization_configuration_revisions
    where id = v_request.confirmed_revision_id and organization_id = v_org;
    return v_revision;
  end if;
  if v_request.status <> 'pending' or v_request.expires_at <= now() then
    if v_request.status = 'pending' then
      update public.organization_configuration_change_requests
      set status = 'expired' where id = v_request.id;
    end if;
    raise exception using errcode = '55000', message = 'configuration_request_not_confirmable';
  end if;

  -- Revalidate the authoritative definition before a new revision.
  -- Hold a shared row lock until the confirmation transaction ends.
  select * into v_definition
  from public.platform_configuration_key_definitions
  where configuration_key = v_request.configuration_key
    and active
  for share;

  if not found then
    raise exception using errcode = '22023', message = 'configuration_key_unknown';
  end if;

  if v_definition.immutable then
    raise exception using errcode = '42501', message = 'configuration_key_immutable';
  end if;

  if not (v_request.scope_type = any(v_definition.allowed_scopes)) then
    raise exception using errcode = '42501', message = 'configuration_scope_not_authorized';
  end if;

  if not private.platform_configuration_scope_is_owned(
    v_org, v_request.scope_type, v_request.scope_id, v_request.owner_record_type
  ) then
    raise exception using errcode = '42501', message = 'configuration_scope_not_authorized';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(concat_ws('|', v_org::text,
    v_request.configuration_key, v_request.scope_type, v_request.scope_id), 0));
  select coalesce(max(version), 0) into v_current_version
  from public.organization_configuration_revisions
  where organization_id = v_org and configuration_key = v_request.configuration_key
    and scope_type = v_request.scope_type and scope_id = v_request.scope_id;
  if v_current_version <> v_request.expected_version then
    raise exception using errcode = '40001', message = 'configuration_stale_version';
  end if;

  insert into public.organization_configuration_revisions (
    organization_id, configuration_key, scope_type, scope_id, owner_record_type,
    version, value, is_clear, change_request_id, purpose, impact, ownership,
    confirmed_by_auth_user_id
  ) values (
    v_org, v_request.configuration_key, v_request.scope_type, v_request.scope_id,
    v_request.owner_record_type, v_current_version + 1, v_request.proposed_value,
    v_request.is_clear, v_request.id, v_request.purpose, v_request.impact,
    v_request.ownership, (select auth.uid())
  ) returning * into v_revision;

  update public.organization_configuration_change_requests
  set status = 'confirmed', confirmed_at = v_revision.confirmed_at,
      confirmed_revision_id = v_revision.id
  where id = v_request.id;

  insert into public.workspace_audit_events (
    organization_id, actor_auth_user_id, action, entity_type, entity_id, correlation_id, metadata
  ) values (
    v_org, (select auth.uid()),
    case when v_revision.is_clear then 'configuration.cleared' else 'configuration.set' end,
    'organization_configuration_revision', v_revision.id, v_request.client_request_id,
    jsonb_build_object(
      'configuration_key', v_revision.configuration_key,
      'scope_type', v_revision.scope_type,
      'scope_id', v_revision.scope_id,
      'version', v_revision.version,
      'request_id', v_request.id,
      'purpose', v_revision.purpose,
      'impact_hash', md5(v_revision.impact::text),
      'preview_hash', v_request.preview_hash,
      'is_clear', v_revision.is_clear
    )
  );
  return v_revision;
end;
$$;

create or replace function public.get_platform_configuration_layers(p_configuration_key text)
returns table (
  configuration_key text, scope_type text, scope_id text, owner_record_type text,
  value jsonb, version bigint, revision_id uuid, confirmed_at timestamptz
)
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  with latest as (
    select distinct on (r.scope_type, r.scope_id)
      r.configuration_key, r.scope_type, r.scope_id, r.owner_record_type,
      r.value, r.version, r.id, r.confirmed_at, r.is_clear
    from public.organization_configuration_revisions r
    where r.organization_id = public.current_organization_id()
      and r.configuration_key = p_configuration_key
    order by r.scope_type, r.scope_id, r.version desc
  )
  select l.configuration_key, l.scope_type, l.scope_id, l.owner_record_type,
    l.value, l.version, l.id, l.confirmed_at
  from latest l where not l.is_clear
  order by case l.scope_type when 'workspace' then 0 when 'product' then 1
    when 'competition' then 1 when 'division' then 2 when 'resource' then 2 end,
    l.scope_type, l.scope_id
$$;

create or replace function public.get_platform_configuration_history(p_configuration_key text)
returns setof public.organization_configuration_revisions
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  select r.* from public.organization_configuration_revisions r
  where r.organization_id = public.current_organization_id()
    and r.configuration_key = p_configuration_key
    and public.is_administrator()
  order by r.confirmed_at desc, r.version desc
$$;

create or replace function public.prepare_platform_configuration_change(
  p_client_request_id uuid, p_configuration_key text, p_scope_type text,
  p_scope_id text, p_owner_record_type text, p_proposed_value jsonb,
  p_is_clear boolean, p_purpose text, p_impact jsonb, p_ownership jsonb,
  p_expected_version bigint, p_expires_at timestamptz
)
returns public.organization_configuration_change_requests
language sql
security invoker
set search_path = pg_catalog, private
as $$
  select private.prepare_platform_configuration_change(
    p_client_request_id, p_configuration_key, p_scope_type, p_scope_id,
    p_owner_record_type, p_proposed_value, p_is_clear, p_purpose, p_impact,
    p_ownership, p_expected_version, p_expires_at
  )
$$;

create or replace function public.confirm_platform_configuration_change(
  p_change_request_id uuid,
  p_preview_hash text
)
returns public.organization_configuration_revisions
language sql
security invoker
set search_path = pg_catalog, private
as $$
  select private.confirm_platform_configuration_change(p_change_request_id, p_preview_hash)
$$;

-- The privileged command functions call this lookup under their owner role.
revoke all on function private.platform_configuration_scope_is_owned(uuid,text,text,text)
  from public, anon, authenticated, service_role;
revoke all on function private.prepare_platform_configuration_change(uuid,text,text,text,text,jsonb,boolean,text,jsonb,jsonb,bigint,timestamptz) from public, anon;
revoke all on function private.confirm_platform_configuration_change(uuid,text) from public, anon;
grant execute on function private.prepare_platform_configuration_change(uuid,text,text,text,text,jsonb,boolean,text,jsonb,jsonb,bigint,timestamptz) to authenticated, service_role;
grant execute on function private.confirm_platform_configuration_change(uuid,text) to authenticated, service_role;

revoke all on function public.get_platform_configuration_layers(text) from public, anon;
revoke all on function public.get_platform_configuration_history(text) from public, anon;
revoke all on function public.prepare_platform_configuration_change(uuid,text,text,text,text,jsonb,boolean,text,jsonb,jsonb,bigint,timestamptz) from public, anon;
revoke all on function public.confirm_platform_configuration_change(uuid,text) from public, anon;
grant execute on function public.get_platform_configuration_layers(text) to authenticated, service_role;
grant execute on function public.get_platform_configuration_history(text) to authenticated, service_role;
grant execute on function public.prepare_platform_configuration_change(uuid,text,text,text,text,jsonb,boolean,text,jsonb,jsonb,bigint,timestamptz) to authenticated, service_role;
grant execute on function public.confirm_platform_configuration_change(uuid,text) to authenticated, service_role;
