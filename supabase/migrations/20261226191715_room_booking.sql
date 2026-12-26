create extension if not exists pgcrypto with schema extensions;
create extension if not exists btree_gist with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create type public.record_status as enum ('active', 'archived');

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique default auth.uid() references auth.users(id),
  company_name text not null check (btrim(company_name) <> ''),
  logo_path text,
  opening_time time not null,
  closing_time time not null,
  working_days smallint[] not null,
  timezone text not null,
  booking_token text not null unique default encode(extensions.gen_random_bytes(32), 'hex'),
  status public.record_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (opening_time < closing_time),
  check (logo_path is null or logo_path like id::text || '/%'),
  check (array_ndims(working_days) = 1 and cardinality(working_days) between 1 and 7
    and working_days <@ array[1,2,3,4,5,6,7]::smallint[])
);

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id),
  name text not null check (btrim(name) <> ''),
  capacity integer not null check (capacity > 0),
  position integer not null check (position >= 0),
  status public.record_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, id),
  unique (client_id, position) deferrable initially deferred
);

create unique index active_room_name on public.rooms (client_id, lower(btrim(name)))
  where status = 'active';

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id),
  room_id uuid not null,
  user_name text not null check (btrim(user_name) <> ''),
  meeting_name text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status public.record_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (client_id, room_id) references public.rooms(client_id, id),
  check (isfinite(starts_at) and isfinite(ends_at) and starts_at < ends_at),
  constraint bookings_no_overlap exclude using gist (
    room_id with =, tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status = 'active')
);

create index bookings_calendar on public.bookings (client_id, starts_at);
create index bookings_room on public.bookings (client_id, room_id);

create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger touch_clients before update on public.clients
for each row execute function private.touch_updated_at();
create trigger touch_rooms before update on public.rooms
for each row execute function private.touch_updated_at();
create trigger touch_bookings before update on public.bookings
for each row execute function private.touch_updated_at();

create function private.check_office() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown office time zone' using errcode = '23514';
  end if;
  if cardinality(new.working_days) <> (select count(distinct day_number) from unnest(new.working_days) day_number) then
    raise exception 'Working days must be distinct' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger validate_office before insert or update of timezone, working_days on public.clients
for each row execute function private.check_office();

create function private.check_booking() returns trigger
language plpgsql set search_path = '' as $$
declare
  office public.clients;
  local_start timestamp;
  local_end timestamp;
begin
  if new.status = 'archived' then
    return new;
  end if;
  select * into office from public.clients where id = new.client_id and status = 'active' for share;
  if not found then
    raise exception 'Inactive or missing client' using errcode = '23514';
  end if;
  perform 1 from public.rooms where id = new.room_id and client_id = new.client_id
    and status = 'active' for share;
  if not found then
    raise exception 'Room unavailable' using errcode = '23514';
  end if;
  local_start := new.starts_at at time zone office.timezone;
  local_end := new.ends_at at time zone office.timezone;
  if not (extract(isodow from local_start) = any(office.working_days))
    or local_start < local_start::date + office.opening_time
    or local_end > local_start::date + office.closing_time then
    raise exception 'Outside office hours' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger validate_booking before insert or update on public.bookings
for each row execute function private.check_booking();

alter table public.clients enable row level security;
alter table public.rooms enable row level security;
alter table public.bookings enable row level security;
revoke all on public.clients, public.rooms, public.bookings from public, anon, authenticated;

-- The authenticated account creates its own office after email registration.
grant select on public.clients, public.rooms, public.bookings to authenticated;
grant insert (company_name, opening_time, closing_time, working_days, timezone)
  on public.clients to authenticated;
grant update (company_name, logo_path, opening_time, closing_time, working_days, timezone, status)
  on public.clients to authenticated;
grant insert (client_id, name, capacity, position), update (name, capacity, position, status)
  on public.rooms to authenticated;
grant insert (client_id, room_id, user_name, meeting_name, starts_at, ends_at),
  update (room_id, user_name, meeting_name, starts_at, ends_at, status)
  on public.bookings to authenticated;

create policy manage_own_client on public.clients for all to authenticated
  using (auth_user_id = (select auth.uid()))
  with check (auth_user_id = (select auth.uid()));

create policy manage_own_rooms on public.rooms for all to authenticated
  using (client_id in (select id from public.clients where auth_user_id = (select auth.uid()) and status = 'active'));
create policy manage_own_bookings on public.bookings for all to authenticated
  using (client_id in (select id from public.clients where auth_user_id = (select auth.uid()) and status = 'active'));

-- Guests supply the link token in the RPC request body. Only active data is visible.
create function private.link_client(p_token text) returns uuid
language plpgsql set search_path = '' as $$
declare
  company_id uuid;
begin
  select id into company_id from public.clients
    where booking_token = p_token and status = 'active' for share;
  if not found then
    raise exception 'Invalid booking link' using errcode = '42501';
  end if;
  return company_id;
end;
$$;

create function public.get_calendar(p_token text, p_from timestamptz, p_until timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  company_id uuid := private.link_client(p_token);
begin
  if p_from is null or p_until is null or p_from >= p_until then
    raise exception 'Invalid date range' using errcode = '22023';
  end if;
  return jsonb_build_object(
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

create function public.save_booking(p_token text, p_room_id uuid, p_user_name text,
  p_starts_at timestamptz, p_ends_at timestamptz, p_meeting_name text default null,
  p_booking_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  company_id uuid := private.link_client(p_token);
  saved_id uuid;
begin
  if p_booking_id is null then
    insert into public.bookings (client_id, room_id, user_name, meeting_name, starts_at, ends_at)
    values (company_id, p_room_id, p_user_name, p_meeting_name, p_starts_at, p_ends_at)
    returning id into saved_id;
  else
    update public.bookings b set room_id = p_room_id, user_name = p_user_name,
      meeting_name = p_meeting_name, starts_at = p_starts_at, ends_at = p_ends_at
    where b.id = p_booking_id and b.client_id = company_id and b.status = 'active'
      and exists (select from public.rooms where id = b.room_id and status = 'active' for share)
    returning b.id into saved_id;
    if not found then
      raise exception 'Booking unavailable' using errcode = '42501';
    end if;
  end if;
  return saved_id;
end;
$$;

create function public.archive_booking(p_token text, p_booking_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  company_id uuid := private.link_client(p_token);
begin
  update public.bookings b set status = 'archived'
  where b.id = p_booking_id and b.client_id = company_id and b.status = 'active'
    and exists (select from public.rooms where id = b.room_id and status = 'active' for share);
  if not found then
    raise exception 'Booking unavailable' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.get_calendar, public.save_booking, public.archive_booking from public;
grant execute on function public.get_calendar, public.save_booking, public.archive_booking to anon, authenticated;

alter publication supabase_realtime add table public.bookings;

-- Logos can appear on the booking page. Only the owning admin can upload or replace one.
insert into storage.buckets (id, name, public, allowed_mime_types)
values ('company-logos', 'company-logos', true, array['image/png','image/jpeg','image/webp']);

create policy manage_company_logos on storage.objects for all to authenticated
  using (bucket_id = 'company-logos' and (storage.foldername(name))[1] in
    (select id::text from public.clients where auth_user_id = (select auth.uid()) and status = 'active'));
