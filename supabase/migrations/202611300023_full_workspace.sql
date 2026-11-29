begin;

-- The mass endpoint reuses the same live service, price, target, limit, and
-- order validation as a normal VOXX booking. One invalid line rolls back all.
create function public.voxx_mass_order(lines jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare line jsonb; order_id uuid; service_number bigint; result jsonb:='[]'::jsonb;
begin
 if auth.uid() is null then raise insufficient_privilege; end if;
 if lines is null or jsonb_typeof(lines)<>'array' then
   raise exception 'Mass orders require an array of order lines';
 end if;
 if jsonb_array_length(lines)<1 or jsonb_array_length(lines)>20 then
   raise exception 'Mass orders require between 1 and 20 lines';
 end if;
 for line in select value from jsonb_array_elements(lines) loop
   service_number:=(line->>'service')::bigint;
   select public.voxx_request_order(
     service_number,
     line->>'target_url',
     (line->>'units')::bigint,
     (line->>'token')::uuid,
     (line->>'expected_total')::numeric
   ) into order_id;
   result:=result||jsonb_build_array(jsonb_build_object('id',order_id,'service',service_number));
 end loop;
 return result;
end $$;
revoke all on function public.voxx_mass_order(jsonb) from public,anon;
grant execute on function public.voxx_mass_order(jsonb) to authenticated;

-- Customer refill/cancel requests are owner-scoped and atomically claimed
-- before the provider worker processes them.
create function public.voxx_request_aftercare(order_id uuid,kind text)
returns text language plpgsql security definer set search_path='' as $$
declare upstream text;
begin
 if auth.uid() is null then raise insufficient_privilege; end if;
 if kind not in ('cancel','refill') then raise exception 'Unsupported aftercare request'; end if;
 update public.voxx_orders o set aftercare=kind||' requested'
 from voxx_private.services s
 where o.id=order_id
   and (o.owner_id=auth.uid() or public.voxx_admin())
   and o.provider_id is not null and o.aftercare is null
   and s.source='live' and s.id=o.service_id and s.present
   and ((kind='cancel' and s.cancel and o.state='Submitted')
     or (kind='refill' and s.refill and o.provider_status in ('Completed','Partial')))
 returning o.provider_id into upstream;
 if upstream is null then raise exception 'Order is not eligible for this request'; end if;
 return upstream;
end $$;
revoke all on function public.voxx_request_aftercare(uuid,text) from public,anon;
grant execute on function public.voxx_request_aftercare(uuid,text) to authenticated;

commit;
