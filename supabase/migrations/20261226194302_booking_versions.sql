-- Keep the timestamp strictly increasing, including updates in the same transaction.
create function private.touch_booking_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end;
$$;

create or replace trigger touch_bookings before update on public.bookings
for each row execute function private.touch_booking_version();

-- All calendar updates must go through the version-checked RPCs.
revoke update (room_id, user_name, meeting_name, starts_at, ends_at, status)
  on public.bookings from authenticated;
drop function public.save_booking(text, uuid, text, timestamptz, timestamptz, text, uuid);
drop function public.archive_booking(text, uuid);

create function public.save_booking(p_token text, p_room_id uuid, p_user_name text,
  p_starts_at timestamptz, p_ends_at timestamptz, p_meeting_name text default null,
  p_booking_id uuid default null, p_expected_updated_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  company_id uuid := private.link_client(p_token);
  saved_id uuid;
begin
  if p_booking_id is null and p_expected_updated_at is not null then
    raise exception 'Missing booking ID' using errcode = '22023';
  end if;
  if p_booking_id is null then
    insert into public.bookings (client_id, room_id, user_name, meeting_name, starts_at, ends_at)
    values (company_id, p_room_id, p_user_name, p_meeting_name, p_starts_at, p_ends_at)
    returning id into saved_id;
  else
    update public.bookings b set room_id = p_room_id, user_name = p_user_name,
      meeting_name = p_meeting_name, starts_at = p_starts_at, ends_at = p_ends_at
    where b.id = p_booking_id and b.client_id = company_id and b.status = 'active'
      and b.updated_at = p_expected_updated_at
      and exists (select from public.rooms where id = b.room_id and status = 'active' for share)
    returning b.id into saved_id;
    if not found then
      raise exception 'Booking changed or unavailable' using errcode = 'PT409';
    end if;
  end if;
  return saved_id;
end;
$$;

create function public.archive_booking(p_token text, p_booking_id uuid, p_expected_updated_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  company_id uuid := private.link_client(p_token);
begin
  update public.bookings b set status = 'archived'
  where b.id = p_booking_id and b.client_id = company_id and b.status = 'active'
    and b.updated_at = p_expected_updated_at
    and exists (select from public.rooms where id = b.room_id and status = 'active' for share);
  if not found then
    raise exception 'Booking changed or unavailable' using errcode = 'PT409';
  end if;
end;
$$;

revoke execute on function public.save_booking, public.archive_booking from public;
grant execute on function public.save_booking, public.archive_booking to anon, authenticated;
