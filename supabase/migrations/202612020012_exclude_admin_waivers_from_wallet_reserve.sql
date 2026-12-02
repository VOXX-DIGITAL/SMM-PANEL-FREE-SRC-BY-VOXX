begin;

-- Admin keyword-authorized orders are deliberately wallet-waived. Do not
-- reserve customer wallet funds for those rows during the deferred booking
-- check; paid customer bookings remain covered by the same calculation.
create or replace function voxx_private.reserved_order_paise(customer uuid)
returns numeric
language sql stable
set search_path = ''
as $$
  with pending as (
    select total_inr, campaign_id
    from public.voxx_orders
    where owner_id = customer
      and automatic_release
      and not wallet_waived
      and state = 'Awaiting review'
  )
  select coalesce((select sum(round(total_inr * 100)) from pending), 0)
       + coalesce((
           select sum(round(c.fee_inr * 100))
           from public.voxx_campaigns c
           where c.id in (select campaign_id from pending)
             and not exists (
               select 1 from public.voxx_ledger l where l.reference = 'fee/' || c.id
             )
         ), 0);
$$;

revoke all on function voxx_private.reserved_order_paise(uuid) from public, anon, authenticated;
grant execute on function voxx_private.reserved_order_paise(uuid) to service_role;

commit;
