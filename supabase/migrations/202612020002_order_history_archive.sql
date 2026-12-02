begin;

alter table public.voxx_orders
  add column hidden_from_history boolean not null default false;

create function public.voxx_archive_order(order_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  selected public.voxx_orders;
begin
  if auth.uid() is null then raise insufficient_privilege; end if;

  select * into selected
  from public.voxx_orders
  where id = order_id and owner_id = auth.uid()
  for update;

  if not found then raise exception 'Order not found in your history'; end if;
  if selected.state not in ('Closed', 'Voided')
     or (selected.state = 'Closed' and lower(coalesce(selected.provider_status, ''))
       not in ('completed', 'partial', 'canceled', 'cancelled', 'failed')) then
    raise exception 'Only completed, cancelled, failed, or voided orders can be removed from history';
  end if;

  update public.voxx_orders
    set hidden_from_history = true, updated_at = now()
    where id = order_id;
  return true;
end
$$;

revoke all on function public.voxx_archive_order(uuid) from public, anon;
grant execute on function public.voxx_archive_order(uuid) to authenticated;

commit;
