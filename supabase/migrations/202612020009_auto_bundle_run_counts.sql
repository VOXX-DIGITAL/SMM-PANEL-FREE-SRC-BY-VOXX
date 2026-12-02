begin;

-- Bundle totals are independent. The client may put different services into
-- each dispatch wave; the server validates and creates one campaign per
-- service, including a valid single-order campaign when only one run is needed.
create or replace function public.voxx_admin_bundle_booking(booking jsonb, keyword text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  request_id uuid;
  saved voxx_private.admin_bookings;
  child_token uuid;
  child_campaign uuid;
  current_service_id bigint;
  service_ids bigint[] := array[]::bigint[];
  campaign_ids uuid[] := array[]::uuid[];
  parts jsonb := '[]'::jsonb;
  part jsonb;
  order_plan jsonb;
  target_units bigint;
  actual_units bigint;
  batch_min bigint;
  batch_max bigint;
  run_count integer;
  service_runs integer;
  name text := nullif(trim(booking->>'name'), '');
  target text := booking->>'target_url';
  quote jsonb;
  rule public.voxx_schedule_rules;
  cfg public.voxx_pacing;
  item voxx_private.services;
  configured_hash text;
  quantity bigint;
  offset_minutes integer;
  rate numeric;
  amount numeric;
  campaign_total numeric;
  start_time timestamptz := now() + interval '1 minute';
  order_id uuid;
begin
  if actor_id is null or not public.voxx_admin() then raise insufficient_privilege; end if;
  request_id := (booking->>'token')::uuid;
  if request_id is null or target is null
     or target !~ '^https://[^/@[:space:]]+(/[^[:space:]]*)?$' or length(target)>2048
     or jsonb_typeof(booking->'services') is distinct from 'array'
     or jsonb_typeof(booking->'orders') is distinct from 'array' then
    raise exception 'Bundle needs a request token, valid target, selected services, and dispatch waves.';
  end if;
  run_count := jsonb_array_length(booking->'orders');
  if jsonb_array_length(booking->'services') not between 2 and 10 or run_count not between 1 and 240 then
    raise exception 'Select 2–10 services. The automatic plan must contain 1–240 dispatch waves.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(actor_id::text,0));
  select * into saved from voxx_private.admin_bookings where token=request_id;
  if found then
    if saved.actor<>actor_id or saved.kind<>'admin_bundle' or saved.booking<>booking then
      raise exception 'Bundle request token conflict.';
    end if;
    select coalesce(jsonb_agg(c.id order by c.service_id),'[]'::jsonb)
      into parts from public.voxx_campaigns c where c.bundle_booking_id=request_id;
    return jsonb_build_object('bundle_id',request_id,'campaign_ids',parts);
  end if;
  if exists(select 1 from public.voxx_campaigns where id=request_id)
     or exists(select 1 from voxx_private.bundle_bookings where id=request_id) then
    raise exception 'Bundle request token already used.';
  end if;

  select array_agg((entry.value->>'service_id')::bigint order by (entry.value->>'service_id')::bigint)
    into service_ids from jsonb_array_elements(booking->'services') entry(value);
  if cardinality(service_ids)<>jsonb_array_length(booking->'services')
     or cardinality(service_ids)<>(select count(distinct x) from unnest(service_ids) x) then
    raise exception 'Choose each service only once and include its own total quantity.';
  end if;

  foreach current_service_id in array service_ids loop
    select (entry.value->>'quantity')::bigint into target_units
      from jsonb_array_elements(booking->'services') entry(value)
      where (entry.value->>'service_id')::bigint=current_service_id;
    if target_units is null or target_units<1 then
      raise exception 'Set a positive target total for every selected service.';
    end if;

    select * into strict rule from public.voxx_schedule_rules schedule_rule where schedule_rule.service_id=current_service_id for share;
    select * into strict cfg from public.voxx_pacing pacing where pacing.service_id=current_service_id and pacing.enabled for share;
    select * into strict item from voxx_private.services
      where id=current_service_id and source='live' and present and visible and kind='Default' for share;
    batch_min:=greatest(item.minimum,cfg.batch_min);
    batch_max:=least(item.maximum,cfg.batch_max);
    if batch_min>batch_max then raise exception 'Service % has no valid enabled provider order range.',current_service_id; end if;

    select coalesce(jsonb_agg(jsonb_build_object(
      'offset',wave.value->'offset',
      'quantity',wave.value->'quantities'->(current_service_id::text)
    ) order by wave.ordinality),'[]'::jsonb)
      into order_plan
      from jsonb_array_elements(booking->'orders') with ordinality wave(value,ordinality)
      where (wave.value->'quantities') ? (current_service_id::text);
    service_runs:=jsonb_array_length(order_plan);
    if service_runs<1 or service_runs>rule.max_runs then
      raise exception 'Service % needs % orders; its configured limit is %.',current_service_id,service_runs,rule.max_runs;
    end if;
    if exists(select 1 from jsonb_array_elements(order_plan) planned(value)
      where jsonb_typeof(planned.value->'quantity') is distinct from 'number'
         or jsonb_typeof(planned.value->'offset') is distinct from 'number'
         or (planned.value->>'quantity')::numeric<>trunc((planned.value->>'quantity')::numeric)
         or (planned.value->>'offset')::numeric<>trunc((planned.value->>'offset')::numeric)) then
      raise exception 'Every order for service % needs whole-number units and a send offset.',current_service_id;
    end if;
    select coalesce(sum((planned.value->>'quantity')::bigint),0)
      into actual_units from jsonb_array_elements(order_plan) planned(value);
    if actual_units<>target_units then
      raise exception 'Service % dispatch plan totals % units, but requested total is %.',current_service_id,actual_units,target_units;
    end if;

    child_token:=md5(request_id::text||'/service/'||current_service_id::text)::uuid;
    if service_runs>1 then
      child_campaign:=public.voxx_admin_bulk_booking(jsonb_build_object(
        'token',child_token,'service_number',current_service_id,'target_url',target,
        'quantity_min',batch_min,'quantity_max',batch_max,
        'gap_min',(booking->>'gap_min')::integer,
        'gap_max',(booking->>'gap_max')::integer,
        'orders',order_plan
      ),keyword);
    else
      select keyword_hash into configured_hash from voxx_private.admin_booking_settings where singleton=true;
      if not found or keyword is null or extensions.crypt(trim(keyword),configured_hash) is distinct from configured_hash then
        raise exception 'The admin payment-bypass keyword is incorrect or has not been set';
      end if;
      if exists(select 1 from public.voxx_campaigns where id=child_token) then
        raise exception 'This service campaign token already exists; refresh the booking before retrying.';
      end if;
      quantity:=(order_plan->0->>'quantity')::bigint;
      offset_minutes:=(order_plan->0->>'offset')::integer;
      if offset_minutes<>0 or quantity<batch_min or quantity>batch_max then
        raise exception 'The single order for service % is outside its provider range.',current_service_id;
      end if;
      rate:=voxx_private.retail(item,(select markup from voxx_private.settings where source='live'),actor_id);
      amount:=round(rate*quantity/1000,2);
      campaign_total:=amount+rule.fee_inr;
      insert into public.voxx_campaigns(id,owner_id,service_id,units,runs,start_at,minutes,fee_inr,pacing_quote,state)
        values(child_token,actor_id,current_service_id,quantity,1,start_time,rule.min_minutes,rule.fee_inr,
          jsonb_build_object('pace','Admin bundle','duration',0,'quantity',quantity,'rate',rate,
            'subtotal',amount,'baseFee',rule.fee_inr,'hourFee',0,'fee',rule.fee_inr,
            'total',campaign_total,'batches',jsonb_build_array(jsonb_build_object('offset',0,'quantity',quantity,'amount',amount))),
          'Active');
      order_id:=voxx_private.create_order_part(actor_id,current_service_id,target,quantity,gen_random_uuid(),amount,child_token);
      update public.voxx_orders set campaign_id=child_token,gap_minutes=0,due_at=start_time,wallet_waived=true
        where id=order_id;
      update public.voxx_campaigns set wallet_waived=true where id=child_token;
      child_campaign:=child_token;
    end if;
    campaign_ids:=array_append(campaign_ids,child_campaign);

    select jsonb_build_object('service_id',s.id,'name',s.name,'quantity',actual_units,
      'plan',jsonb_build_object('batches',order_plan))
      into part from voxx_private.services s where s.id=current_service_id and s.source='live';
    parts:=parts||jsonb_build_array(part);
  end loop;

  quote:=jsonb_build_object('name',coalesce(name,'Admin service bundle'),'platform','mixed',
    'pace','Automatic per-service batches',
    'duration',((booking->'orders'->(run_count-1)->>'offset')::integer),'parts',parts);
  insert into voxx_private.bundle_bookings(id,owner_id,bundle_id,target,start_at,quote)
    values(request_id,actor_id,request_id,target,start_time,quote);
  update public.voxx_campaigns set bundle_booking_id=request_id where id=any(campaign_ids);
  insert into voxx_private.admin_bookings(token,actor,kind,booking,result_id)
    values(request_id,actor_id,'admin_bundle',booking,request_id);
  return jsonb_build_object('bundle_id',request_id,'campaign_ids',to_jsonb(campaign_ids));
end;
$$;

revoke all on function public.voxx_admin_bundle_booking(jsonb,text) from public,anon;
grant execute on function public.voxx_admin_bundle_booking(jsonb,text) to authenticated;

commit;
