begin;

-- Permit saved bundle configurations to contain up to ten service components.
alter table public.voxx_bundles
  drop constraint if exists voxx_bundles_components_check;
alter table public.voxx_bundles
  add constraint voxx_bundles_components_check
  check (jsonb_typeof(components) = 'array' and jsonb_array_length(components) between 2 and 10);

-- The synchronized batch booking endpoint enforces the same service limit.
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
  shared_min bigint;
  shared_max bigint;
  name text := nullif(trim(booking->>'name'), '');
  target text := booking->>'target_url';
  quote jsonb;
begin
  if actor_id is null or not public.voxx_admin() then raise insufficient_privilege; end if;
  request_id := (booking->>'token')::uuid;
  if request_id is null or target is null or jsonb_typeof(booking->'services') is distinct from 'array'
     or jsonb_typeof(booking->'orders') is distinct from 'array' then
    raise exception 'Bundle needs a request token, target, selected services, and batches.';
  end if;
  if jsonb_array_length(booking->'services') not between 2 and 10 then
    raise exception 'Select between 2 and 10 services for one bundle.';
  end if;
  if jsonb_array_length(booking->'orders') not between 2 and 240 then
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
  if cardinality(service_ids) <> (select count(distinct x) from unnest(service_ids) x) then
    raise exception 'Choose each service only once.';
  end if;
  select max(greatest(s.minimum, p.batch_min)), min(least(s.maximum, p.batch_max))
    into shared_min, shared_max
  from unnest(service_ids) chosen(id)
  join voxx_private.services s on s.id=chosen.id and s.source='live' and s.present and s.visible and s.kind='Default'
  join public.voxx_pacing p on p.service_id=s.id and p.enabled;
  if shared_min is null or shared_max is null or shared_min > shared_max then
    raise exception 'Selected services do not share a valid provider and enabled batch quantity range.';
  end if;
  if (booking->>'quantity_min')::bigint < shared_min or (booking->>'quantity_max')::bigint > shared_max
     or (booking->>'quantity_max')::bigint < (booking->>'quantity_min')::bigint then
    raise exception 'Bundle quantity range must fit every selected service. Shared allowed range: %–%.', shared_min, shared_max;
  end if;

  -- Each service receives its own campaign, while the batch offsets and
  -- quantities are shared and dispatched concurrently by the Redis worker.
  foreach service_id in array service_ids loop
    child_token := md5(request_id::text || '/service/' || service_id::text)::uuid;
    child_campaign := public.voxx_admin_bulk_booking(jsonb_build_object(
      'token', child_token,
      'service_number', service_id,
      'target_url', target,
      'quantity_min', (booking->>'quantity_min')::bigint,
      'quantity_max', (booking->>'quantity_max')::bigint,
      'gap_min', (booking->>'gap_min')::integer,
      'gap_max', (booking->>'gap_max')::integer,
      'orders', booking->'orders'
    ), keyword);
    campaign_ids := array_append(campaign_ids, child_campaign);
    select jsonb_build_object(
      'service_id', s.id,
      'name', s.name,
      'quantity', (select coalesce(sum((batch.value->>'quantity')::bigint), 0) from jsonb_array_elements(booking->'orders') batch(value)),
      'plan', jsonb_build_object('batches', booking->'orders')
    ) into part from voxx_private.services s where s.id=service_id and s.source='live';
    parts := parts || jsonb_build_array(part);
  end loop;

  quote := jsonb_build_object(
    'name', coalesce(name, 'Admin service bundle'),
    'platform', 'mixed',
    'pace', 'Synchronized bundle batches',
    'duration', ((booking->'orders'->(jsonb_array_length(booking->'orders')-1)->>'offset')::integer),
    'parts', parts
  );
  insert into voxx_private.bundle_bookings(id, owner_id, bundle_id, target, start_at, quote)
    values(request_id, actor_id, request_id, target, now() + interval '1 minute', quote);
  update public.voxx_campaigns set bundle_booking_id=request_id where id=any(campaign_ids);
  insert into voxx_private.admin_bookings(token,actor,kind,booking,result_id)
    values(request_id,actor_id,'admin_bundle',booking,request_id);
  return jsonb_build_object('bundle_id',request_id, 'campaign_ids', to_jsonb(campaign_ids));
end;
$$;

revoke all on function public.voxx_admin_bundle_booking(jsonb,text) from public, anon;
grant execute on function public.voxx_admin_bundle_booking(jsonb,text) to authenticated;

commit;
