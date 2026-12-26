-- A separate random capability lets guests receive change signals without putting
-- the booking link or any reservation data in Realtime messages.
alter table public.clients add column calendar_topic text not null unique
  default 'calendar:' || encode(extensions.gen_random_bytes(32), 'hex');

create function private.rotate_calendar_topic() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.calendar_topic := 'calendar:' || encode(extensions.gen_random_bytes(32), 'hex');
  return new;
end;
$$;

create trigger rotate_calendar_topic before update of booking_token, status on public.clients
for each row when (old.booking_token is distinct from new.booking_token or old.status <> new.status)
execute function private.rotate_calendar_topic();

create function private.can_receive_calendar() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.clients
    where calendar_topic = realtime.topic() and status = 'active'
  );
$$;

revoke all on function private.can_receive_calendar() from public;
grant execute on function private.can_receive_calendar() to anon, authenticated;

create policy receive_calendar_changes on realtime.messages
for select to anon, authenticated
using (extension = 'broadcast' and topic = (select realtime.topic())
       and (select private.can_receive_calendar()));

create function private.notify_calendar() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  channel_name text;
begin
  if tg_table_name = 'clients' then
    -- Invalidate the previous link on rotation or archive.
    channel_name := old.calendar_topic;
  else
    select calendar_topic into channel_name from public.clients
    where id = coalesce(new.client_id, old.client_id) and status = 'active';
  end if;
  if channel_name is not null then
    perform realtime.send('{}'::jsonb, 'calendar_changed', channel_name, true);
  end if;
  return null;
end;
$$;

create trigger notify_booking after insert or update or delete on public.bookings
for each row execute function private.notify_calendar();
create trigger notify_room after insert or update or delete on public.rooms
for each row execute function private.notify_calendar();
create trigger notify_office after update or delete on public.clients
for each row execute function private.notify_calendar();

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
      'timezone', timezone) from public.clients where id = company_id),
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
