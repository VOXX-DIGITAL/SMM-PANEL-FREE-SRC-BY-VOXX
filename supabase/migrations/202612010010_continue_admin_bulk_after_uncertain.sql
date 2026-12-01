begin;

-- An ambiguous child must never be resubmitted automatically. For an
-- administrator-authorized bulk campaign, however, it should not freeze all
-- later distinct children forever. Keep the in-flight lock, and honor the
-- configured gap from the latest known submission/uncertain attempt.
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
          or x.dispatched_at > now() - make_interval(mins => coalesce(o.gap_minutes, c.minutes))
          or (
            o.wallet_waived
            and x.state = 'Needs reconciliation'
            and greatest(coalesce(x.dispatched_at, '-infinity'::timestamptz), x.updated_at)
              > now() - make_interval(mins => coalesce(o.gap_minutes, c.minutes))
          )
        )
    );
$$;

revoke all on function voxx_private.paced_due(public.voxx_orders, public.voxx_campaigns, public.voxx_schedule_rules)
  from public, anon, authenticated;
grant execute on function voxx_private.paced_due(public.voxx_orders, public.voxx_campaigns, public.voxx_schedule_rules)
  to service_role;

commit;
