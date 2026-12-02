-- BR-001: local verification compatibility prerequisite.
-- Never apply to a linked or hosted database.
-- Functional reference:
-- https://supabase.com/docs/guides/database/postgres/event-triggers
-- Functional compatibility implementation, not a recovered
-- byte-identical copy of the historical hosted function.

begin;

do $guard$
begin
  if pg_catalog.to_regprocedure('public.rls_auto_enable()') is not null then
    raise exception 'BR001 unexpected existing RLS automation function';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_event_trigger
    where evtname = 'ensure_rls'
  ) then
    raise exception 'BR001 unexpected existing RLS event trigger';
  end if;
end;
$guard$;

create function public.rls_auto_enable()
returns event_trigger
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  command record;
  relation record;
begin
  for command in
    select *
    from pg_catalog.pg_event_trigger_ddl_commands()
  loop
    if command.classid = 'pg_catalog.pg_class'::regclass
       and command.command_tag in (
         'CREATE TABLE',
         'CREATE TABLE AS',
         'SELECT INTO'
       )
    then
      select n.nspname, c.relname, c.relkind
      into relation
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n
        on n.oid = c.relnamespace
      where c.oid = command.objid;

      if found
         and relation.nspname = 'public'
         and relation.relkind in ('r', 'p')
      then
        execute pg_catalog.format(
          'alter table %I.%I enable row level security',
          relation.nspname,
          relation.relname
        );
      end if;
    end if;
  end loop;
end;
$function$;

revoke all on function public.rls_auto_enable()
from public, anon, authenticated, service_role;

create event trigger ensure_rls
on ddl_command_end
when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
execute function public.rls_auto_enable();

commit;
