\set ON_ERROR_STOP on
begin;

-- Verify the SQL boundary independently of the application projection.
do $$
declare
  v_table regclass;
begin
  foreach v_table in array array[
    'public.field_availability_rules'::regclass,
    'public.field_closures'::regclass,
    'public.field_reservations'::regclass
  ] loop
    if not (select relrowsecurity from pg_class where oid = v_table)
      or has_table_privilege('authenticated', v_table, 'SELECT, INSERT, UPDATE, DELETE')
      or has_any_column_privilege('authenticated', v_table, 'INSERT, UPDATE')
      or has_any_column_privilege('anon', v_table, 'SELECT')
      or not has_any_column_privilege('authenticated', v_table, 'SELECT')
      or has_column_privilege('authenticated', v_table, 'created_by_profile_id', 'SELECT')
    then
      raise exception 'Unexpected effective access on %', v_table;
    end if;
  end loop;

  if has_column_privilege('authenticated', 'public.field_reservations', 'notes', 'SELECT')
    or has_function_privilege('anon', 'public.get_field_reservation_edit_note(uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.get_field_reservation_edit_note(uuid)', 'EXECUTE')
    or has_table_privilege('facility_reservation_note_executor', 'public.field_reservations', 'SELECT, INSERT, UPDATE, DELETE')
    or has_any_column_privilege('facility_reservation_note_executor', 'public.field_reservations', 'INSERT, UPDATE')
    or pg_has_role('authenticated', 'facility_reservation_note_executor', 'MEMBER')
    or (select rolcanlogin or rolbypassrls or rolinherit from pg_roles where rolname = 'facility_reservation_note_executor')
  then
    raise exception 'Unexpected management-note authority';
  end if;
end
$$;

-- Verify both existing mutation identities retain their exact result and grants.
do $$
declare
  v_function regprocedure;
  v_source text;
begin
  foreach v_function in array array[
    'public.save_field_reservation(uuid,uuid,text,text,timestamptz,timestamptz,uuid,text)'::regprocedure,
    'public.cancel_field_reservation(uuid)'::regprocedure
  ] loop
    select prosrc into strict v_source from pg_proc where oid = v_function;
    if not has_function_privilege('authenticated', v_function, 'EXECUTE')
      or has_function_privilege('anon', v_function, 'EXECUTE')
      or pg_get_function_result(v_function) <> 'field_reservations'
      or position('if private.calendar_preference_subject() is null then' in v_source) = 0
      or position('if private.calendar_preference_subject() is null then' in v_source)
        >= position('if not public.is_administrator()' in v_source)
    then
      raise exception 'Unexpected reservation mutation admission for %', v_function;
    end if;
  end loop;
end
$$;

rollback;
