begin;

-- Admin bundle batches now carry an independent quantity for every service.
-- Each service still goes through the existing single-service bulk booking
-- function, which checks its provider min/max, pacing range, capacity, keyword,
-- and creates its own campaign and provider orders.
create or replace function public.voxx_admin_bundle_booking(booking jsonb, keyword text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  request_id uuid;
  saved voxx_private.admin_bookings;
  child_token uuid;
  child_campaign uuid;
  service_id bigint;
  service_ids bigint[] := array[]::bigint[];
  campaign_ids uuid[] := array[]::uuid[];
  parts jsonb := '[]'::jsonb;
  part jsonb;
  order_plan jsonb;
  target_units bigint;
  batch_min bigint;
  batch_max bigint;
  actual_units bigint;
  run_count integer;
  name text := nullif(trim(booking->>'name'), '');
  target text := booking->>'target_url';
  quote jsonb;
begin
  if actor_id is null or not public.voxx_admin() then raise insufficient_privilege; end if;
  request_id := (booking->>'token')::uuid;
  if request_id is null or target is null
     or jsonb_typeof(booking->'services') is distinct from 'array'
     or jsonb_typeof(booking->'orders') is distinct from 'array' then
    raise exception 'Bundle needs a request token, target, selected services, and batches.';
  end if;
  if jsonb_array_length(booking->'services') not between 2 and 10 then
    raise exception 'Select between 2 and 10 services for one bundle.';
  end if;
  run_count := jsonb_array_length(booking->'orders');
  if run_count not between 2 and 240 then
    raise exception 'A bundle needs between 2 and 240 synchronized batches.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(actor_id::text, 0));
  select * into saved from voxx_private.admin_bookings where token=request_id;
  if found then
    if saved.actor <> actor_id or saved.kind <> 'admin_bundle' or saved.booking <> booking then
      raise exception 'Bundle request token conflict.';
    end if;
    select coalesce(jsonb_agg(c.id order by c.service_id), '[]'::jsonb)
      into parts from public.voxx_campaigns c where c.bundle_booking_id=request_id;
    return jsonb_build_object('bundle_id', request_id, 'campaign_ids', parts);
  end if;

  if exists(select 1 from public.voxx_campaigns where id=request_id)
     or exists(select 1 from voxx_private.bundle_bookings where id=request_id) then
    raise exception 'Bundle request token already used.';
  end if;

  select array_agg((item.value->>'service_id')::bigint order by (item.value->>'service_id')::bigint)
    into service_ids from jsonb_array_elements(booking->'services') item(value);
  if cardinality(service_ids) <> jsonb_array_length(booking->'services')
     or cardinality(service_ids) <> (select count(distinct x) from unnest(service_ids) x) then
    raise exception 'Choose each service only once and include its own target total.';
  end if;

  foreach service_id in array service_ids loop
    select (item.value->>'quantity')::bigint into target_units
    from jsonb_array_elements(booking->'services') item(value)
    where (item.value->>'service_id')::bigint=service_id;
    if target_units is null or target_units < 1 then
      raise exception 'Set a positive total quantity for every selected service.';
    end if;

    select greatest(s.minimum,p.batch_min), least(s.maximum,p.batch_max)
      into batch_min,batch_max
    from voxx_private.services s
    join public.voxx_pacing p on p.service_id=s.id and p.enabled
    where s.id=service_id and s.source='live' and s.present and s.visible and s.kind='Default';
    if batch_min is null or batch_max is null or batch_min>batch_max then
      raise exception 'Service % has no valid provider and enabled batch range.',service_id;
    end if;

    select jsonb_agg(jsonb_build_object(
      'offset', batch.value->'offset',
      'quantity', batch.value->'quantities'->(service_id::text)
    ) order by batch.ordinality)
      into order_plan
    from jsonb_array_elements(booking->'orders') with ordinality batch(value,ordinality);
    if jsonb_array_length(order_plan)<>run_count or exists(
      select 1 from jsonb_array_elements(order_plan) item(value)
      where jsonb_typeof(item.value->'quantity') is distinct from 'number'
         or jsonb_typeof(item.value->'offset') is distinct from 'number'
         or (item.value->>'quantity')::numeric <> trunc((item.value->>'quantity')::numeric)
         or (item.value->>'offset')::numeric <> trunc((item.value->>'offset')::numeric)
    ) then
      raise exception 'Every scheduled batch must include a quantity for each selected service.';
    end if;
    select coalesce(sum((item.value->>'quantity')::bigint),0)
      into actual_units from jsonb_array_elements(order_plan) item(value);
    if actual_units<>target_units then
      raise exception 'Service % plan totals % units, but its requested total is %.',service_id,actual_units,target_units;
    end if;

    child_token := md5(request_id::text || '/service/' || service_id::text)::uuid;
    child_campaign := public.voxx_admin_bulk_booking(jsonb_build_object(
      'token',child_token,
      'service_number',service_id,
      'target_url',target,
      'quantity_min',batch_min,
      'quantity_max',batch_max,
      'gap_min',(booking->>'gap_min')::integer,
      'gap_max',(booking->>'gap_max')::integer,
      'orders',order_plan
    ),keyword);
    campaign_ids := array_append(campaign_ids,child_campaign);

    select jsonb_build_object(
      'service_id',s.id,
      'name',s.name,
      'quantity',actual_units,
      'plan',jsonb_build_object('batches',order_plan)
    ) into part from voxx_private.services s where s.id=service_id and s.source='live';
    parts := parts || jsonb_build_array(part);
  end loop;

  quote := jsonb_build_object(
    'name',coalesce(name,'Admin service bundle'),
    'platform','mixed',
    'pace','Independent service quantities',
    'duration',((booking->'orders'->(run_count-1)->>'offset')::integer),
    'parts',parts
  );
  insert into voxx_private.bundle_bookings(id,owner_id,bundle_id,target,start_at,quote)
    values(request_id,actor_id,request_id,target,now()+interval '1 minute',quote);
  update public.voxx_campaigns set bundle_booking_id=request_id where id=any(campaign_ids);
  insert into voxx_private.admin_bookings(token,actor,kind,booking,result_id)
    values(request_id,actor_id,'admin_bundle',booking,request_id);
  return jsonb_build_object('bundle_id',request_id,'campaign_ids',to_jsonb(campaign_ids));
end;
$$;

revoke all on function public.voxx_admin_bundle_booking(jsonb,text) from public,anon;
grant execute on function public.voxx_admin_bundle_booking(jsonb,text) to authenticated;

commit;
