begin;

-- Bundle templates and their quote/booking endpoints are an administrator tool.
drop policy if exists bundles_read on public.voxx_bundles;
create policy bundles_read on public.voxx_bundles
  for select to authenticated using (public.voxx_admin());

create or replace function public.voxx_bundle_quote(bundle uuid, pace text, minutes int, seed uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare entry public.voxx_bundles; part record; plan jsonb; parts jsonb := '[]'; total numeric := 0; duration int := 0;
begin
  if auth.uid() is null or not public.voxx_admin() then raise insufficient_privilege; end if;
  if seed is null or pace is null or pace not in ('slow','medium','custom') then
    raise exception 'Choose a valid bundle pace.';
  end if;
  select * into strict entry from public.voxx_bundles where id = bundle;
  for part in select * from voxx_private.bundle_services(entry.platform, entry.components) order by service_id loop
    plan := public.voxx_paced_quote(part.service_id, part.quantity, pace, minutes,
      md5(seed::text || '/' || part.service_id)::uuid);
    parts := parts || jsonb_build_array(jsonb_build_object(
      'service_id', part.service_id, 'quantity', part.quantity, 'name', part.name, 'plan', plan));
    total := total + (plan->>'total')::numeric;
    duration := greatest(duration, (plan->>'duration')::int);
  end loop;
  if jsonb_array_length(parts) <> jsonb_array_length(entry.components) then
    raise exception 'A bundle service is no longer available on this platform.';
  end if;
  return jsonb_build_object('name', entry.name, 'platform', entry.platform, 'pace', pace, 'minutes', minutes, 'parts', parts, 'total', total, 'duration', duration);
end;
$$;

create or replace function public.voxx_book_bundle(bundle uuid, seed uuid, target_url text, start_time timestamptz, accepted jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare customer uuid := auth.uid(); previous voxx_private.bundle_bookings; current_quote jsonb; part jsonb; child uuid;
begin
  if customer is null or not public.voxx_admin() then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(customer::text, 0));
  select * into previous from voxx_private.bundle_bookings where id = seed;
  if found then
    if (previous.owner_id, previous.bundle_id, previous.target, previous.start_at, previous.quote)
       is not distinct from (customer, bundle, target_url, start_time, accepted) then return seed; end if;
    raise exception 'Bundle booking ID already used.';
  end if;

  perform 1 from voxx_private.settings where singleton for share;
  perform 1 from public.voxx_bundles where id = bundle for share;
  perform 1 from public.voxx_bundle_categories c
    join public.voxx_bundles b on b.platform = c.platform where b.id = bundle for share of c;
  current_quote := public.voxx_bundle_quote(bundle, accepted->>'pace', (accepted->>'minutes')::int, seed);
  if current_quote is distinct from accepted then raise exception 'Bundle quote changed. Refresh it and try again.'; end if;
  insert into voxx_private.bundle_bookings values (seed, customer, bundle, target_url, start_time, current_quote);

  for part in select value from jsonb_array_elements(current_quote->'parts') loop
    child := md5(seed::text || '/' || (part->>'service_id'))::uuid;
    if exists (select 1 from public.voxx_campaigns where id = child) then
      raise exception 'Bundle component booking ID already used.';
    end if;
    perform public.voxx_book_paced(
      (part->>'service_id')::bigint, (part->>'quantity')::bigint, current_quote->>'pace',
      (current_quote->>'minutes')::int, child,
      target_url, start_time, part->'plan');
    update public.voxx_campaigns set bundle_booking_id = seed where id = child;
  end loop;
  return seed;
end;
$$;

revoke all on function public.voxx_bundle_quote(uuid,text,int,uuid),
  public.voxx_book_bundle(uuid,uuid,text,timestamptz,jsonb) from public, anon, authenticated;
grant execute on function public.voxx_bundle_quote(uuid,text,int,uuid),
  public.voxx_book_bundle(uuid,uuid,text,timestamptz,jsonb) to authenticated;

commit;
