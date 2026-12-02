begin;

-- A service may have only one valid provider order in a bundle. Those rows
-- use a zero-minute campaign duration and must still be eligible for the
-- initial dispatch. Keep the same provider-active-link and prior-order gates
-- used by multi-run campaigns.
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
            and (
              ((c.pacing_quote->>'duration')::int = 0 and c.runs = 1 and o.gap_minutes = 0)
              or c.units::numeric * 60 <= least(p.medium_hourly, coalesce(p.provider_capacity, p.medium_hourly))::numeric
                * (c.pacing_quote->>'duration')::int
            )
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
          or x.state = 'Needs reconciliation'
        )
    )
    and not exists (
      select 1
      from public.voxx_orders active_order
      where active_order.id <> o.id
        and active_order.service_id = o.service_id
        and active_order.target = o.target
        and (
          active_order.state in ('Submitting', 'Needs reconciliation')
          or (active_order.state = 'Submitted'
            and lower(coalesce(active_order.provider_status, ''))
              not in ('completed', 'partial', 'canceled', 'cancelled', 'failed'))
        )
    );
$$;

revoke all on function voxx_private.paced_due(public.voxx_orders, public.voxx_campaigns, public.voxx_schedule_rules)
  from public, anon, authenticated;
grant execute on function voxx_private.paced_due(public.voxx_orders, public.voxx_campaigns, public.voxx_schedule_rules)
  to service_role;

commit;
