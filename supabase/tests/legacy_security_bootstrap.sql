begin;

create extension if not exists pgtap with schema extensions;

set local search_path = public, extensions, pg_catalog;

select plan(12);

select ok(
  to_regprocedure('public.rls_auto_enable()') is not null,
  'BR001 prerequisite exists'
);

select ok(
  exists (
    select 1 from pg_event_trigger
    where evtname = 'ensure_rls'
      and evtenabled in ('O', 'A')
      and evtfoid = to_regprocedure('public.rls_auto_enable()')
  ),
  'Automatic RLS event trigger is enabled'
);

select ok(
  not has_function_privilege(
    'anon', 'public.rls_auto_enable()', 'EXECUTE'
  ),
  'Anonymous execution denied'
);

select ok(
  not has_function_privilege(
    'authenticated', 'public.rls_auto_enable()', 'EXECUTE'
  ),
  'Authenticated execution denied'
);

select ok(
  not has_function_privilege(
    'service_role', 'public.rls_auto_enable()', 'EXECUTE'
  ),
  'Service role direct execution denied'
);

create table public.br001_rls_probe (id integer);

select ok(
  (
    select relrowsecurity
    from pg_class
    where oid = 'public.br001_rls_probe'::regclass
  ),
  'New public table receives automatic RLS'
);

drop table public.br001_rls_probe;

select ok(
  not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and not c.relrowsecurity
      and not exists (
        select 1
        from pg_depend d
        where d.classid = 'pg_class'::regclass
          and d.objid = c.oid
          and d.deptype = 'e'
      )
  ),
  'All non-extension public tables have RLS'
);

select ok(
  has_function_privilege(
    'anon', 'public.get_public_tournament(uuid)', 'EXECUTE'
  ),
  'Public tournament exception preserved'
);

select ok(
  not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and p.oid <> 'public.get_public_tournament(uuid)'::regprocedure
      and has_function_privilege('anon', p.oid, 'EXECUTE')
  ),
  'No unexpected anonymous definer execution'
);

select ok(
  not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'private'
      and c.relname in (
        'staging_auth_email_capture_keys',
        'staging_auth_email_captures',
        'staging_auth_email_operators',
        'staging_email_captures'
      )
      and (
        has_table_privilege('anon', c.oid, 'SELECT')
        or has_table_privilege('authenticated', c.oid, 'SELECT')
        or has_table_privilege('anon', c.oid, 'INSERT')
        or has_table_privilege('authenticated', c.oid, 'INSERT')
        or has_table_privilege('anon', c.oid, 'UPDATE')
        or has_table_privilege('authenticated', c.oid, 'UPDATE')
        or has_table_privilege('anon', c.oid, 'DELETE')
        or has_table_privilege('authenticated', c.oid, 'DELETE')
      )
  ),
  'Private staging tables deny direct client access'
);

select ok(
  not exists (
    select 1
    from vault.decrypted_secrets
    where name in (
      'slate_communication_worker_url',
      'slate_communication_worker_secret'
    )
  ),
  'No external communication worker credentials'
);

select ok(
  not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    cross join lateral aclexplode(
      coalesce(p.proacl, acldefault('f', p.proowner))
    ) a
    where n.nspname = 'public'
      and p.prosecdef
      and a.grantee = 0
      and a.privilege_type = 'EXECUTE'
  ),
  'No inherited PUBLIC definer execution'
);

select * from finish();

rollback;
