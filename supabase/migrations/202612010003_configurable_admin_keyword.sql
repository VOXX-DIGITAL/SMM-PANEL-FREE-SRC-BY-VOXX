begin;

create extension if not exists pgcrypto with schema extensions;

create table if not exists voxx_private.admin_booking_settings (
  singleton boolean primary key default true check (singleton),
  keyword_hash text not null,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
revoke all on voxx_private.admin_booking_settings from public, anon, authenticated, service_role;

create or replace function public.voxx_set_admin_booking_keyword(new_keyword text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.voxx_admin() then
    raise insufficient_privilege;
  end if;
  if new_keyword is null or octet_length(trim(new_keyword)) not between 12 and 72 then
    raise exception 'Choose a keyword between 12 and 72 bytes';
  end if;

  insert into voxx_private.admin_booking_settings(singleton,keyword_hash,updated_by,updated_at)
    values(true,extensions.crypt(trim(new_keyword),extensions.gen_salt('bf')),auth.uid(),now())
  on conflict(singleton) do update set
    keyword_hash=excluded.keyword_hash,
    updated_by=excluded.updated_by,
    updated_at=excluded.updated_at;
end;
$$;
revoke all on function public.voxx_set_admin_booking_keyword(text) from public,anon,authenticated;
grant execute on function public.voxx_set_admin_booking_keyword(text) to authenticated;

create or replace function public.voxx_admin_booking(kind text, booking jsonb, keyword text)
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
  result uuid;
  service bigint;
  target text;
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
  if kind is null or kind not in ('single','fixed','smart') then
    raise exception 'Unknown booking mode';
  end if;

  request_id := (case when kind='smart' then booking->>'seed' else booking->>'token' end)::uuid;
  service := (booking->>'service_number')::bigint;
  target := booking->>'target_url';
  if request_id is null or target is null then
    raise exception 'Missing booking details';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(actor_id::text,0));
  select * into saved from voxx_private.admin_bookings where token=request_id;
  if found then
    if saved.actor=actor_id and saved.kind=kind and saved.booking=booking then
      return saved.result_id;
    end if;
    raise exception 'Booking key conflict';
  end if;
  if exists(select 1 from public.voxx_orders where owner_id=actor_id and request_key=request_id)
     or exists(select 1 from public.voxx_campaigns where id=request_id) then
    raise exception 'Booking key already used';
  end if;

  case kind
    when 'single' then
      result := public.voxx_request_order(service,target,(booking->>'units')::bigint,request_id,(booking->>'expected_total')::numeric);
    when 'fixed' then
      result := public.voxx_schedule(service,target,(booking->>'units')::bigint,request_id,
        (booking->>'expected_total')::numeric,(booking->>'start_at')::timestamptz,
        (booking->>'minutes')::int,(booking->>'runs')::int,(booking->>'expected_fee')::numeric);
    when 'smart' then
      result := public.voxx_book_paced_editable(service,(booking->>'total_units')::bigint,booking->>'pace',
        (booking->>'requested_minutes')::int,request_id,(booking->>'quantity_variation')::int,
        (booking->>'time_variation')::int,target,(booking->>'start_time')::timestamptz,booking->'accepted');
  end case;

  if kind='single' then
    update public.voxx_orders set wallet_waived=true,due_at=now()
      where id=result and owner_id=actor_id;
  else
    update public.voxx_orders set wallet_waived=true
      where campaign_id=result and owner_id=actor_id;
    update public.voxx_campaigns set wallet_waived=true where id=result;
    perform public.voxx_campaign_state(result,'approve');
  end if;

  insert into voxx_private.admin_bookings(token,actor,kind,booking,result_id)
    values(request_id,actor_id,kind,booking,result);
  return result;
end;
$$;
revoke all on function public.voxx_admin_booking(text,jsonb,text) from public,anon,authenticated;
grant execute on function public.voxx_admin_booking(text,jsonb,text) to authenticated;

commit;
