begin;

create or replace function public.voxx_paced_quote_editable(service_number bigint,total_units bigint,pace text,requested_minutes int,seed uuid,quantity_variation int,time_variation int)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare cfg public.voxx_pacing; limits public.voxx_schedule_rules; item voxx_private.services;
 batch_low bigint;batch_high bigint; hourly int; desired numeric; span int; n int; batches bigint[]; gaps bigint[];
 observed_speed numeric; sample_count int; speed_limit numeric; elapsed int:=0; amount numeric; subtotal numeric:=0; allocated_units bigint:=0; rate numeric; fee numeric; fast_fee numeric:=0; plan jsonb:='[]';markup_value numeric;qty_jitter int;time_jitter int;
begin
 if auth.uid() is null then raise insufficient_privilege;end if;
 select * into cfg from public.voxx_pacing where service_id=service_number and enabled;
 if not found then raise exception 'Paced scheduling is disabled';end if;
 qty_jitter:=coalesce(quantity_variation,cfg.qty_variation);time_jitter:=coalesce(time_variation,cfg.time_variation);
 if qty_jitter not between 0 and cfg.qty_variation or time_jitter not between 0 and cfg.time_variation then raise exception 'Jitter exceeds the service policy';end if;
 select * into strict limits from public.voxx_schedule_rules where service_id=service_number;
 select markup into strict markup_value from voxx_private.settings where source='live';
 select * into strict item from voxx_private.services where source='live' and id=service_number and visible and present and kind='Default';
 if pace is null or pace not in ('slow','medium','fast','custom') or total_units is null or total_units not between 2 and 9007199254740991 or seed is null then raise exception 'Invalid quote request';end if;
 batch_low:=greatest(cfg.batch_min,item.minimum,1);batch_high:=least(cfg.batch_max,item.maximum);
 hourly:=case when pace='slow' then cfg.slow_hourly when pace='fast' then cfg.medium_hourly else floor((cfg.slow_hourly::numeric+cfg.medium_hourly)/2)::int end;
 select count(*),percentile_cont(0.5) within group(order by seen.rate) into sample_count,observed_speed from (
 select o.quantity*3600.0/extract(epoch from e.observed_at-o.dispatched_at) as rate from public.voxx_orders o
 join lateral (select min(ev.observed_at) as observed_at from public.voxx_order_events ev where ev.order_id=o.id and ev.stage='completed' and not ev.legacy) e on true
 where o.service_id=service_number and o.dispatched_at>now()-interval '30 days' and e.observed_at>o.dispatched_at
 order by e.observed_at desc limit 32) seen;
 speed_limit:=least(cfg.medium_hourly,coalesce(cfg.provider_capacity,cfg.medium_hourly),case when sample_count>=3 then greatest(1,floor(observed_speed)) else cfg.medium_hourly end);
 hourly:=least(hourly,speed_limit);
 desired:=case when pace='custom' then requested_minutes else ceil(total_units::numeric*60/hourly) end;
 if desired is null or desired<=0 then raise exception 'Choose a duration in minutes';end if;
 -- Find a feasible run count and the closest allowed duration. The fastest allowed
 -- average is the medium rate. A custom duration must be honored exactly.
 with bounds as (
  select k,greatest((k-1)::bigint*limits.min_minutes,ceil(total_units::numeric*60/speed_limit)) as shortest,
   least((k-1)::bigint*limits.max_minutes,cfg.max_duration) as longest
  from generate_series(2,limits.max_runs) k where total_units between k*batch_low and k*batch_high
 ), options as (
  select k,greatest(shortest,least(desired,longest)) as duration from bounds where shortest<=longest and desired<=longest and (pace<>'custom' or desired between shortest and longest)
 )
 select k,duration::int into n,span from options order by abs(duration-desired),abs(duration/(k-1)-cfg.target_gap),k limit 1;
 if not found then raise exception 'No schedule fits this quantity and duration within service limits';end if;
 batches:=voxx_private.split_budget(total_units,n,batch_low,batch_high,qty_jitter,seed||'/units');
 gaps:=voxx_private.split_budget(span,n-1,limits.min_minutes,limits.max_minutes,time_jitter,seed||'/minutes');
 rate:=voxx_private.retail(item,markup_value,auth.uid());
 for i in 1..n loop
  if i>1 then elapsed:=elapsed+gaps[i-1];end if;
  allocated_units:=allocated_units+batches[i];
  amount:=round(rate*allocated_units/1000,2)-subtotal;
  subtotal:=subtotal+amount;
  plan:=plan||jsonb_build_array(jsonb_build_object('offset',elapsed,'quantity',batches[i],'amount',amount));
 end loop;
 -- Charge once when the actual schedule exceeds the effective Slow target.
 if pace='fast' and span<ceil(total_units::numeric*60/least(cfg.slow_hourly,speed_limit)) then
  fast_fee:=cfg.fast_pace_fee;
 end if;
 fee:=limits.fee_inr+fast_fee;
 return jsonb_build_object('samples',sample_count,'capacity',cfg.provider_capacity,'pace',pace,'duration',span,'quantity',total_units,'hourly',round(total_units::numeric*60/span,2),'rate',rate,'subtotal',subtotal,'baseFee',limits.fee_inr,'hourFee',0,'fastFee',fast_fee,'fee',fee,'total',subtotal+fee,'batches',plan,'qtyVariation',qty_jitter,'timeVariation',time_jitter,'maxQtyVariation',cfg.qty_variation,'maxTimeVariation',cfg.time_variation);
end $$;

create function public.voxx_book_paced_editable(service_number bigint,total_units bigint,pace text,requested_minutes int,seed uuid,quantity_variation int,time_variation int,target_url text,start_time timestamptz,accepted jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); existing public.voxx_campaigns; quote jsonb; batch jsonb; child uuid;delta int;previous_offset int:=0;minimum_gap int;
begin
 if uid is null then raise insufficient_privilege;end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select * into existing from public.voxx_campaigns where id=seed;
 if found then
  if existing.owner_id=uid and existing.service_id=service_number and existing.start_at=start_time and existing.pacing_quote=accepted and existing.units=total_units and existing.pacing_quote->>'pace'=pace and (pace<>'custom' or requested_minutes=(accepted->>'duration')::int)
   and exists(select 1 from public.voxx_orders o where o.campaign_id=seed and o.target=target_url) then return seed;end if;
  raise exception 'Request ID already used';end if;
 if start_time is null or start_time<now() then raise exception 'Choose a future start time';end if;
 perform 1 from public.voxx_pacing where service_id=service_number for share;
 select min_minutes into strict minimum_gap from public.voxx_schedule_rules where service_id=service_number for share;
 quote:=public.voxx_paced_quote_editable(service_number,total_units,pace,requested_minutes,seed,quantity_variation,time_variation);
 if quote is distinct from accepted then raise exception 'Schedule or price changed. Refresh your quote.';end if;
 insert into public.voxx_campaigns(id,owner_id,service_id,units,runs,start_at,minutes,fee_inr,pacing_quote)
 values(seed,uid,service_number,total_units,jsonb_array_length(quote->'batches'),start_time,minimum_gap,(quote->>'fee')::numeric,quote);
 for batch in select * from jsonb_array_elements(quote->'batches') loop
  child:=voxx_private.create_order_part(uid,service_number,target_url,(batch->>'quantity')::bigint,gen_random_uuid(),(batch->>'amount')::numeric,seed);
  delta:=(batch->>'offset')::int-previous_offset;previous_offset:=(batch->>'offset')::int;
  update public.voxx_orders set campaign_id=seed,gap_minutes=delta,due_at=start_time+make_interval(mins=>previous_offset) where id=child;
 end loop;
 return seed;
end $$;

revoke all on function public.voxx_paced_quote_editable(bigint,bigint,text,int,uuid,int,int),public.voxx_book_paced_editable(bigint,bigint,text,int,uuid,int,int,text,timestamptz,jsonb) from public,anon;

grant execute on function public.voxx_paced_quote_editable(bigint,bigint,text,int,uuid,int,int),public.voxx_book_paced_editable(bigint,bigint,text,int,uuid,int,int,text,timestamptz,jsonb) to authenticated;
create or replace function public.voxx_admin_booking(kind text, booking jsonb, keyword text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor_id uuid := auth.uid();
  request_id uuid;
  saved voxx_private.admin_bookings;
  result uuid;
  service bigint;
  target text;
begin
  if not public.voxx_admin() then raise insufficient_privilege; end if;
  if upper(trim(keyword)) is distinct from 'VOXX-COMP' then raise exception 'Enter VOXX-COMP to confirm the wallet waiver'; end if;
  if kind is null or kind not in ('single','fixed','smart') then raise exception 'Unknown booking mode'; end if;
  request_id := (case when kind='smart' then booking->>'seed' else booking->>'token' end)::uuid;
  service := (booking->>'service_number')::bigint;
  target := booking->>'target_url';
  if request_id is null or target is null then raise exception 'Missing booking details'; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor_id::text,0));
  select * into saved from voxx_private.admin_bookings where token=request_id;
  if found then
    if saved.actor=actor_id and saved.kind=kind and saved.booking=booking then return saved.result_id; end if;
    raise exception 'Booking key conflict';
  end if;
  if exists(select 1 from public.voxx_orders where owner_id=actor_id and request_key=request_id)
     or exists(select 1 from public.voxx_campaigns where id=request_id) then raise exception 'Booking key already used'; end if;
  case kind
    when 'single' then result := public.voxx_request_order(service,target,(booking->>'units')::bigint,request_id,(booking->>'expected_total')::numeric);
    when 'fixed' then result := public.voxx_schedule(service,target,(booking->>'units')::bigint,request_id,
      (booking->>'expected_total')::numeric,(booking->>'start_at')::timestamptz,(booking->>'minutes')::int,
      (booking->>'runs')::int,(booking->>'expected_fee')::numeric);
    when 'smart' then result := public.voxx_book_paced_editable(service,(booking->>'total_units')::bigint,booking->>'pace',
      (booking->>'requested_minutes')::int,request_id,(booking->>'quantity_variation')::int,(booking->>'time_variation')::int,target,(booking->>'start_time')::timestamptz,booking->'accepted');
  end case;
  if kind='single' then
    update public.voxx_orders set wallet_waived=true, due_at=now() where id=result and owner_id=actor_id;
  else
    update public.voxx_orders set wallet_waived=true where campaign_id=result and owner_id=actor_id;
    update public.voxx_campaigns set wallet_waived=true where id=result;
    perform public.voxx_campaign_state(result,'approve');
  end if;
  insert into voxx_private.admin_bookings(token,actor,kind,booking,result_id) values(request_id,actor_id,kind,booking,result);
  return result;
end $$;
revoke all on function public.voxx_admin_booking(text,jsonb,text) from public,anon;
grant execute on function public.voxx_admin_booking(text,jsonb,text) to authenticated;

commit;

