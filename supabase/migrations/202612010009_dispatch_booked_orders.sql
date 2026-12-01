begin;

-- Customer visibility/name is a catalogue purchase control. It can change
-- after an admin bulk campaign was booked, so do not strand those authorized
-- wallet-waived rows. Paid-order catalogue checks remain unchanged.
create or replace function public.voxx_due()
returns table(id uuid)
language sql stable security definer set search_path = ''
as $$
  select o.id
  from public.voxx_orders o
  join voxx_private.services s
    on s.id = o.service_id
   and s.source = 'live'
   and s.present
   and s.kind = 'Default'
   and o.quantity between s.minimum and s.maximum
   and (o.wallet_waived or (s.visible and s.name = o.service_name))
  left join public.voxx_campaigns c on c.id = o.campaign_id
  left join public.voxx_schedule_rules r on r.service_id = c.service_id
  where o.state = 'Awaiting review'
    and o.due_at <= now()
    and (
      (o.campaign_id is null and o.wallet_waived)
      or (
        c.id is not null
        and r.service_id is not null
        and voxx_private.paced_due(o, c, r)
      )
    )
  order by o.due_at, o.id
  limit 30;
$$;

-- Dedicated claim path for admin-authorized wallet-waived orders only.
create or replace function public.voxx_claim_admin_order(order_id uuid)
returns setof public.voxx_orders
language plpgsql security definer set search_path = ''
as $$
declare
  c public.voxx_campaigns;
  o public.voxx_orders;
  r public.voxx_schedule_rules;
begin
  select * into o from public.voxx_orders where id = order_id;
  if not found or not o.wallet_waived or o.state <> 'Awaiting review' then return; end if;

  if o.campaign_id is not null then
    select * into c from public.voxx_campaigns where id = o.campaign_id for update;
    if not found then return; end if;
    select * into o from public.voxx_orders where id = order_id;
    select * into r from public.voxx_schedule_rules where service_id = o.service_id for share;
    if not found or voxx_private.paced_due(o, c, r) is not true then return; end if;
  elsif o.due_at is null or o.due_at > now() then
    return;
  end if;

  return query
    update public.voxx_orders target
       set state = 'Submitting', updated_at = now()
      from voxx_private.services s, voxx_private.settings cfg
     where target.id = order_id
       and target.state = 'Awaiting review'
       and target.wallet_waived
       and cfg.source = 'live'
       and s.source = cfg.source
       and s.id = target.service_id
       and s.present
       and s.kind = 'Default'
       and target.quantity between s.minimum and s.maximum
    returning target.*;
end;
$$;

-- Keep the established paid-order function and its ledger checks untouched.
create or replace function public.voxx_claim_order(order_id uuid)
returns setof public.voxx_orders
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (
    select 1 from public.voxx_orders where id = order_id and wallet_waived
  ) then
    return query select * from public.voxx_claim_admin_order(order_id);
  else
    return query select * from public.voxx_claim_paid(order_id);
  end if;
end;
$$;

revoke all on function public.voxx_due() from public, anon, authenticated;
grant execute on function public.voxx_due() to service_role;
revoke all on function public.voxx_claim_admin_order(uuid) from public, anon, authenticated;
grant execute on function public.voxx_claim_admin_order(uuid) to service_role;
revoke all on function public.voxx_claim_order(uuid) from public, anon, authenticated;
grant execute on function public.voxx_claim_order(uuid) to service_role;

commit;
