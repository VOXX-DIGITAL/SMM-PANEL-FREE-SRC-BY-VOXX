begin;

-- The VOXX-COMP keyword now confirms a local-only admin preview. It must never
-- be able to create a wallet-waived order that can reach a live provider.
revoke all on function public.voxx_admin_booking(text, jsonb, text)
  from public, anon, authenticated;

create or replace function public.voxx_admin_booking(kind text, booking jsonb, keyword text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'Wallet-waived admin bookings are disabled. Use the local admin sandbox preview.';
end;
$$;

commit;
