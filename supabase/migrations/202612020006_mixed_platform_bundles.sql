begin;

-- Bundles can now combine any eligible live catalogue services, even when
-- they belong to different social platforms. The existing category mapping
-- remains supported for older single-platform bundle records.
create or replace function voxx_private.bundle_services(platform_name text, configured jsonb)
returns table(service_id bigint, quantity bigint, name text)
language plpgsql stable set search_path = ''
as $$
begin
  return query
  select s.id, part.quantity, s.name
  from jsonb_to_recordset(configured) as part(service_id bigint, quantity bigint)
  join voxx_private.services s
    on s.id = part.service_id
   and s.source = 'live'
   and s.present
   and s.visible
   and s.kind = 'Default'
  where part.quantity > 0
    and (
      platform_name = 'mixed'
      or exists (
        select 1
        from public.voxx_bundle_categories c
        where c.category = s.category
          and c.platform = platform_name
      )
    );
end;
$$;

commit;
