begin;

create or replace function public.voxx_resolve_order(
  order_id uuid,
  upstream_id text,
  confirmed_absent boolean
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.voxx_orders;
  debit public.voxx_ledger;
  fee public.voxx_ledger;
begin
  if not public.voxx_admin() then raise insufficient_privilege; end if;
  select * into strict o from public.voxx_orders
    where id=order_id
      and (state='Needs reconciliation' or (state='Submitting' and updated_at<now()-interval '15 minutes'))
    for update;
  perform pg_advisory_xact_lock(hashtextextended(o.owner_id::text,0));

  if confirmed_absent and upstream_id is null then
    select * into debit from public.voxx_ledger where reference='order/'||o.id;
    if found then
      insert into public.voxx_ledger(owner_id,reference,paise,mode)
        values(o.owner_id,'reversal/'||o.id,-debit.paise,'live');
    end if;
    update public.voxx_orders set state='Voided',updated_at=now() where id=o.id;

    -- A verified missing admin bulk child should not cancel its other scheduled
    -- children. Paid campaigns retain the existing full-campaign cancellation.
    if o.campaign_id is not null and not o.wallet_waived then
      update public.voxx_campaigns set state='Canceled' where id=o.campaign_id;
      update public.voxx_orders set state='Canceled'
        where campaign_id=o.campaign_id and state='Awaiting review';
      if not exists(select 1 from public.voxx_orders
          where campaign_id=o.campaign_id and state not in ('Voided','Canceled')) then
        select * into fee from public.voxx_ledger where reference='fee/'||o.campaign_id;
        if found then
          insert into public.voxx_ledger(owner_id,reference,paise,mode)
            values(o.owner_id,'fee-reversal/'||o.campaign_id,-fee.paise,'live')
            on conflict(reference) do nothing;
        end if;
      end if;
    end if;
  elsif not confirmed_absent and upstream_id ~ '^[1-9][0-9]*$' then
    update public.voxx_orders set provider_id=upstream_id,state='Submitted',
      updated_at=now(),dispatched_at=coalesce(dispatched_at,now()) where id=o.id;
  else
    raise exception 'Confirm provider outcome';
  end if;
end;
$$;

revoke all on function public.voxx_resolve_order(uuid,text,boolean) from public,anon;
grant execute on function public.voxx_resolve_order(uuid,text,boolean) to authenticated;

commit;
