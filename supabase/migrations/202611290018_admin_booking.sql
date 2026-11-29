begin;
alter table public.voxx_orders add column wallet_waived boolean not null default false;
alter table public.voxx_campaigns add column wallet_waived boolean not null default false;

-- Only this transaction can authorize a waiver, and only for a new booking.
create table voxx_private.admin_bookings (
  token uuid primary key,
  actor uuid not null references auth.users,
  kind text not null,
  booking jsonb not null,
  result_id uuid not null,
  authorized_at timestamptz not null default now()
);
revoke all on voxx_private.admin_bookings from public,anon,authenticated;

create function public.voxx_admin_booking(kind text, booking jsonb, keyword text)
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
    when 'smart' then result := public.voxx_book_paced(service,(booking->>'total_units')::bigint,booking->>'pace',
      (booking->>'requested_minutes')::int,request_id,target,(booking->>'start_time')::timestamptz,booking->'accepted');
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

-- Paid orders keep the existing settlement, ledger and refund logic.
alter function public.voxx_claim_order(uuid) rename to voxx_claim_paid;
revoke all on function public.voxx_claim_paid(uuid) from public,anon,authenticated,service_role;
create function public.voxx_claim_order(order_id uuid) returns setof public.voxx_orders
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.voxx_orders where id=order_id and wallet_waived) then
    return query select * from public.voxx_claim_unfunded(order_id);
  else
    return query select * from public.voxx_claim_paid(order_id);
  end if;
end $$;
revoke all on function public.voxx_claim_order(uuid) from public,anon,authenticated;
grant execute on function public.voxx_claim_order(uuid) to service_role;

create or replace function public.voxx_due() returns table(id uuid) language sql stable security definer set search_path='' as $$
 select o.id from public.voxx_orders o
 join voxx_private.services s on s.id=o.service_id and s.source='live' and s.present and s.visible and s.kind='Default' and s.name=o.service_name and o.quantity between s.minimum and s.maximum
 left join public.voxx_campaigns c on c.id=o.campaign_id
 left join public.voxx_schedule_rules r on r.service_id=c.service_id
 where o.state='Awaiting review' and o.due_at<=now() and
   ((o.campaign_id is null and o.wallet_waived) or (c.id is not null and r.service_id is not null and voxx_private.paced_due(o,c,r)))
 order by o.due_at,o.id limit 30
$$;
commit;
