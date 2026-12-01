begin;

-- Repair installations that already applied a bulk booking function which
-- required the campaign to have a particular pre-activation state.
do $migration$
declare
  function_sql text;
  legacy_step constant text := $legacy$  perform public.voxx_campaign_state(request_id,'approve');$legacy$;
  guarded_clause constant text := $guarded$ and state='Review';$guarded$;
  guarded_error constant text := $guarded$The new bulk campaign was not in Review state, so it could not be activated$guarded$;
  repaired_step constant text := $repaired$  -- This RPC already verifies the actor is an admin.
  update public.voxx_campaigns set state='Active'
    where id=request_id and owner_id=actor_id;
  if not found then
    raise exception 'The new bulk campaign row could not be found for activation';
  end if;$repaired$;
begin
  function_sql := pg_get_functiondef('public.voxx_admin_bulk_booking(jsonb,text)'::regprocedure);
  if position('The new bulk campaign row could not be found for activation' in function_sql) > 0 then
    return;
  elsif position(legacy_step in function_sql) > 0 then
    function_sql := replace(function_sql, legacy_step, repaired_step);
  elsif position(guarded_clause in function_sql) > 0 and position(guarded_error in function_sql) > 0 then
    function_sql := replace(function_sql, guarded_clause, ';');
    function_sql := replace(function_sql, guarded_error,
      'The new bulk campaign row could not be found for activation');
  else
    raise exception 'Could not identify the bulk campaign activation step; no function was changed';
  end if;
  execute function_sql;
end
$migration$;

commit;
