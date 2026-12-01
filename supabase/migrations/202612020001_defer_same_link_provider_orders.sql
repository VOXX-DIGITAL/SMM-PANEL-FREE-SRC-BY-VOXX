begin;

-- SMMXPERT rejects a second active order for the same service/link. Defer
-- these rows instead of retrying immediately or sending them to reconciliation.
create or replace function voxx_private.paced_due(
  o public.voxx_orders,
  c public.voxx_campaigns,
  r public.voxx_schedule_rules
)
returns boolean
language sql stable set search_path = ''
as $$
  select c.state = 'Active'
    and o.due_at <= now()
    and c.runs <= r.max_runs
    and (
      case when c.pacing_quote is null then
        c.minutes between r.min_minutes and r.max_minutes
      else
        (o.gap_minutes = 0 or o.gap_minutes between r.min_minutes and r.max_minutes)
        and exists (
          select 1 from public.voxx_pacing p
          where p.service_id = c.service_id
            and p.enabled
            and o.quantity between p.batch_min and p.batch_max
            and (c.pacing_quote->>'duration')::int <= p.max_duration
            and c.units::numeric * 60 <= least(p.medium_hourly, p.provider_capacity)::numeric
              * (c.pacing_quote->>'duration')::int
        )
      end
    )
    and not exists (
      select 1
      from public.voxx_orders x
      where x.campaign_id = c.id
        and x.id <> o.id
        and (
          (x.due_at < o.due_at and x.state = 'Awaiting review')
          or x.state = 'Submitting'
          or (x.state = 'Needs reconciliation' and not o.wallet_waived)
        )
    )
    and not exists (
      select 1
      from public.voxx_orders active_order
      where active_order.id <> o.id
        and active_order.service_id = o.service_id
        and active_order.target = o.target
        and active_order.state = 'Submitted'
        and lower(coalesce(active_order.provider_status, ''))
          not in ('completed', 'partial', 'canceled', 'cancelled', 'failed')
    );
$$;

-- A confirmed cancellation skips the remaining gap. Make the next queued
-- batch due immediately; successful orders still respect their planned due_at.
create or replace function voxx_private.advance_bulk_after_cancel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.state is distinct from 'Closed'
     and new.state = 'Closed'
     and lower(coalesce(new.provider_status, '')) in ('canceled', 'cancelled')
     and new.campaign_id is not null then
    update public.voxx_orders next_order
       set due_at = now(),
           provider_status = case
             when next_order.provider_status = 'Waiting for previous provider order' then null
             else next_order.provider_status
           end,
           updated_at = now()
     where next_order.id = (
       select queued.id
       from public.voxx_orders queued
       where queued.campaign_id = new.campaign_id
         and queued.id <> new.id
         and queued.state = 'Awaiting review'
       order by queued.due_at, queued.id
       limit 1
     );
  end if;
  return new;
end;
$$;

drop trigger if exists voxx_advance_bulk_after_cancel on public.voxx_orders;
create trigger voxx_advance_bulk_after_cancel
after update of state, provider_status on public.voxx_orders
for each row execute function voxx_private.advance_bulk_after_cancel();

revoke all on function voxx_private.advance_bulk_after_cancel()
  from public, anon, authenticated;

-- Earlier versions recorded explicit provider rejections as reconciliation.
-- They had no provider order ID, so safely return authorized admin bulk rows
-- to the queue; active same-link orders remain blocked until provider status
-- confirms they have reached a terminal state.
update public.voxx_orders
set state = 'Awaiting review',
    provider_status = 'Waiting for previous provider order',
    updated_at = now()
where state = 'Needs reconciliation'
  and submission_rejected
  and wallet_waived
  and campaign_id is not null;

revoke all on function voxx_private.paced_due(public.voxx_orders, public.voxx_campaigns, public.voxx_schedule_rules)
  from public, anon, authenticated;
grant execute on function voxx_private.paced_due(public.voxx_orders, public.voxx_campaigns, public.voxx_schedule_rules)
  to service_role;

commit;
