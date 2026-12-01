begin;

-- Admin-only tool for creating several separate orders under one paced campaign.
-- Each submitted quantity remains a full provider order; the worker sends them
-- one at a time at their stored due_at times.
create or replace function public.voxx_admin_bulk_booking(booking jsonb, keyword text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  request_id uuid;
  saved voxx_private.admin_bookings;
  configured_hash text;
  item voxx_private.services;
  rule public.voxx_schedule_rules;
  cfg public.voxx_pacing;
  service_number bigint;
  target text;
  quantity_min bigint;
  quantity_max bigint;
  gap_min integer;
  gap_max integer;
  run_count integer;
  start_time timestamptz := now() + interval '1 minute';
  batch jsonb;
  quantity bigint;
  offset_minutes integer;
  previous_offset integer := 0;
  gap integer;
  total_units bigint := 0;
  rate numeric;
  amount numeric;
  service_total numeric := 0;
  accepted_batches jsonb := '[]'::jsonb;
  campaign_total numeric;
  duration_minutes integer;
  capacity_limit numeric;
  required_hourly numeric;
  result uuid;
  idx integer := 0;
  order_id uuid;
begin
  if actor_id is null or not public.voxx_admin() then
    raise insufficient_privilege;
  end if;

  select keyword_hash into configured_hash
    from voxx_private.admin_booking_settings where singleton=true;
  if not found or keyword is null
     or extensions.crypt(trim(keyword),configured_hash) is distinct from configured_hash then
    raise exception 'The admin payment-bypass keyword is incorrect or has not been set';
  end if;

  request_id := (booking->>'token')::uuid;
  service_number := (booking->>'service_number')::bigint;
  target := booking->>'target_url';
  quantity_min := (booking->>'quantity_min')::bigint;
  quantity_max := (booking->>'quantity_max')::bigint;
  gap_min := (booking->>'gap_min')::integer;
  gap_max := (booking->>'gap_max')::integer;
  if request_id is null or service_number is null or target is null
     or target !~ '^https://[^/@[:space:]]+(/[^[:space:]]*)?$' or length(target)>2048 then
    raise exception 'Bulk order is missing a valid service, target, or request token';
  end if;
  if jsonb_typeof(booking->'orders') is distinct from 'array' then
    raise exception 'Bulk order plan is missing';
  end if;
  run_count := jsonb_array_length(booking->'orders');
  if run_count < 2 or run_count > 240 then
    raise exception 'Bulk order must contain between 2 and 240 separate orders';
  end if;
  if quantity_min is null or quantity_max is null or quantity_min < 1 or quantity_max < quantity_min
     or gap_min is null or gap_max is null then
    raise exception 'Invalid quantity range';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(actor_id::text,0));
  select * into saved from voxx_private.admin_bookings where token=request_id;
  if found then
    if saved.actor=actor_id and saved.kind='bulk' and saved.booking=booking then
      return saved.result_id;
    end if;
    raise exception 'Bulk booking token conflict';
  end if;
  if exists(select 1 from public.voxx_orders where owner_id=actor_id and request_key=request_id)
     or exists(select 1 from public.voxx_campaigns where id=request_id) then
    raise exception 'Bulk booking token already used';
  end if;

  select * into strict rule from public.voxx_schedule_rules
    where service_id=service_number for share;
  select * into strict cfg from public.voxx_pacing
    where service_id=service_number and enabled for share;
  select * into strict item from voxx_private.services
    where source='live' and id=service_number and kind='Default' and present and visible for share;
  if quantity_min < item.minimum or quantity_max > item.maximum then
    raise exception 'Selected quantities are outside the provider service limits';
  end if;
  if quantity_max < cfg.batch_min or quantity_min > cfg.batch_max then
    raise exception 'Selected quantities are outside the configured Drip Feed batch limits';
  end if;
  if run_count > rule.max_runs then
    raise exception 'Order count exceeds this service’s Drip Feed run limit';
  end if;
  if gap_min < rule.min_minutes or gap_max > rule.max_minutes or gap_max < gap_min then
    raise exception 'Randomized gaps are outside this service’s approved timing limits';
  end if;
  rate := voxx_private.retail(item,(select markup from voxx_private.settings where source='live'),actor_id);

  for batch in select value from jsonb_array_elements(booking->'orders') loop
    if jsonb_typeof(batch->'quantity') is distinct from 'number'
       or jsonb_typeof(batch->'offset') is distinct from 'number' then
      raise exception 'Each bulk order needs a quantity and send offset';
    end if;
    quantity := (batch->>'quantity')::bigint;
    offset_minutes := (batch->>'offset')::integer;
    if quantity not between quantity_min and quantity_max
       or quantity not between item.minimum and item.maximum then
      raise exception 'A batch quantity is outside the selected or provider limits';
    end if;
    if idx=0 then
      if offset_minutes<>0 then raise exception 'The first bulk order must start at offset zero'; end if;
    else
      gap := offset_minutes-previous_offset;
      if gap < gap_min or gap > gap_max then
        raise exception 'A randomized gap is outside the approved timing limits';
      end if;
    end if;
    amount := round(rate*quantity/1000,2);
    total_units := total_units+quantity;
    service_total := service_total+amount;
    accepted_batches := accepted_batches || jsonb_build_array(jsonb_build_object(
      'offset',offset_minutes,'quantity',quantity,'amount',amount
    ));
    previous_offset := offset_minutes;
    idx := idx+1;
  end loop;

  duration_minutes := previous_offset;
  if duration_minutes > cfg.max_duration then
    raise exception 'Bulk order plan is longer than the service Drip Feed duration limit';
  end if;
  capacity_limit := least(cfg.medium_hourly,coalesce(cfg.provider_capacity,cfg.medium_hourly));
  required_hourly := case when duration_minutes > 0 then round(total_units::numeric*60/duration_minutes,2) else null end;
  if duration_minutes <= 0 or total_units::numeric*60 > capacity_limit*duration_minutes then
    raise exception 'Bulk plan requires % units/hour; this service limit is % units/hour over % minutes. Increase the gaps, lower quantities, or reduce the number of orders.',
      coalesce(required_hourly::text,'undefined'),capacity_limit,duration_minutes;
  end if;
  campaign_total := service_total+rule.fee_inr;
  insert into public.voxx_campaigns(id,owner_id,service_id,units,runs,start_at,minutes,fee_inr,pacing_quote)
    values(request_id,actor_id,service_number,total_units,run_count,start_time,gap_min,rule.fee_inr,
      jsonb_build_object('pace','Bulk orders','duration',duration_minutes,'quantity',total_units,
        'rate',rate,'subtotal',service_total,'baseFee',rule.fee_inr,'hourFee',0,
        'fee',rule.fee_inr,'total',campaign_total,'batches',accepted_batches));

  idx := 0;
  previous_offset := 0;
  for batch in select value from jsonb_array_elements(accepted_batches) loop
    quantity := (batch->>'quantity')::bigint;
    offset_minutes := (batch->>'offset')::integer;
    amount := (batch->>'amount')::numeric;
    order_id := voxx_private.create_order_part(actor_id,service_number,target,quantity,
      gen_random_uuid(),amount,request_id);
    update public.voxx_orders set campaign_id=request_id,
      gap_minutes=case when idx=0 then 0 else offset_minutes-previous_offset end,
      due_at=start_time+make_interval(mins=>offset_minutes)
      where id=order_id;
    previous_offset := offset_minutes;
    idx := idx+1;
  end loop;

  update public.voxx_orders set wallet_waived=true where campaign_id=request_id and owner_id=actor_id;
  update public.voxx_campaigns set wallet_waived=true where id=request_id;
  -- This RPC has already verified the actor is an admin. Activate only the
  -- Review campaign created above; avoid re-entering the generic transition
  -- function, whose separate role/state gate can reject this transaction.
  update public.voxx_campaigns set state='Active'
    where id=request_id and owner_id=actor_id and state='Review';
  if not found then
    raise exception 'The new bulk campaign was not in Review state, so it could not be activated';
  end if;
  insert into voxx_private.admin_bookings(token,actor,kind,booking,result_id)
    values(request_id,actor_id,'bulk',booking,request_id);
  return request_id;
end;
$$;

revoke all on function public.voxx_admin_bulk_booking(jsonb,text) from public,anon;
grant execute on function public.voxx_admin_bulk_booking(jsonb,text) to authenticated;

commit;
