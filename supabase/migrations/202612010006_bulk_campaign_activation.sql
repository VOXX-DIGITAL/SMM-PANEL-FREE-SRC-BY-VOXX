begin;

-- Replace the generic transition call inside the admin-only bulk booking RPC.
-- Its own admin gate has already succeeded at the start of this function.
do $migration$
declare
  function_sql text;
  old_step constant text := $old$  perform public.voxx_campaign_state(request_id,'approve');$old$;
  new_step constant text := $new$  -- Activate only the new Review campaign after the bulk RPC's admin check.
  update public.voxx_campaigns set state='Active'
    where id=request_id and owner_id=actor_id and state='Review';
  if not found then
    raise exception 'The new bulk campaign was not in Review state, so it could not be activated';
  end if;$new$;
begin
  function_sql := pg_get_functiondef('public.voxx_admin_bulk_booking(jsonb,text)'::regprocedure);
  if position(old_step in function_sql) = 0 then
    if position('The new bulk campaign was not in Review state' in function_sql) > 0 then
      return;
    end if;
    raise exception 'Expected bulk campaign approval step was not found; no function was changed';
  end if;
  function_sql := replace(function_sql, old_step, new_step);
  execute function_sql;
end
$migration$;

commit;
