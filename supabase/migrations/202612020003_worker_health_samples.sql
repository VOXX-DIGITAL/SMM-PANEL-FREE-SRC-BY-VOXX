begin;

create table public.voxx_worker_queue_samples (
  id bigint generated always as identity primary key,
  sampled_at timestamptz not null default clock_timestamp(),
  due_dispatches integer not null check (due_dispatches >= 0),
  in_progress integer not null check (in_progress >= 0),
  needs_review integer not null check (needs_review >= 0),
  scheduled integer not null check (scheduled >= 0)
);

create index voxx_worker_queue_samples_recent
  on public.voxx_worker_queue_samples (sampled_at desc, id desc);

alter table public.voxx_worker_queue_samples enable row level security;
revoke all on public.voxx_worker_queue_samples from public, anon, authenticated;
grant select on public.voxx_worker_queue_samples to authenticated;
grant select, insert, delete on public.voxx_worker_queue_samples to service_role;
create policy worker_queue_samples_admin_read
  on public.voxx_worker_queue_samples for select to authenticated
  using (public.voxx_admin());

-- Seed the graph with a real snapshot as soon as this migration is applied.
insert into public.voxx_worker_queue_samples
  (due_dispatches, in_progress, needs_review, scheduled)
select
  (select count(*)::integer from public.voxx_orders
    where campaign_id is not null and state = 'Awaiting review' and due_at <= now()),
  (select count(*)::integer from public.voxx_orders
    where campaign_id is not null and state = 'Submitted'),
  (select count(*)::integer from public.voxx_orders
    where campaign_id is not null and state in ('Submitting', 'Needs reconciliation')),
  (select count(*)::integer from public.voxx_orders
    where campaign_id is not null and state = 'Awaiting review' and due_at > now());

commit;
