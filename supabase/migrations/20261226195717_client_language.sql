alter table public.clients
  add column language text not null default 'en'
  constraint clients_language_check check (language in ('en', 'ca', 'es'));

grant insert (language), update (language) on public.clients to authenticated;

create or replace function public.get_calendar(p_token text, p_from timestamptz, p_until timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  company_id uuid := private.link_client(p_token);
begin
  if p_from is null or p_until is null or p_from >= p_until then
    raise exception 'Invalid date range' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'calendar_topic', (select calendar_topic from public.clients where id = company_id),
    'office', (select jsonb_build_object('company_name', company_name, 'logo_path', logo_path,
      'opening_time', opening_time, 'closing_time', closing_time, 'working_days', working_days,
      'timezone', timezone, 'language', language) from public.clients where id = company_id),
    'rooms', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name,
      'capacity', capacity, 'position', position) order by position), '[]'::jsonb)
      from public.rooms where client_id = company_id and status = 'active'),
    'bookings', (select coalesce(jsonb_agg(to_jsonb(b) order by b.starts_at), '[]'::jsonb)
      from public.bookings b join public.rooms r on r.id = b.room_id
      where b.client_id = company_id and b.status = 'active' and r.status = 'active'
        and b.starts_at < p_until and b.ends_at > p_from)
  );
end;
$$;
