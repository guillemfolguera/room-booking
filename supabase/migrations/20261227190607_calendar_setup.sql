alter table public.clients
  alter column timezone drop not null,
  alter column opening_time drop not null,
  alter column closing_time drop not null,
  alter column working_days drop not null,
  add constraint clients_schedule_complete check (
    num_nonnulls(timezone, opening_time, closing_time, working_days) in (0, 4)
  );

-- Archiving goes through save_office so concurrent changes serialize on the client row.
revoke update (status) on public.rooms from authenticated;

create or replace function private.check_office() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if old.timezone is not null and new.timezone is null then
      raise exception 'Office schedule cannot be cleared' using errcode = '23514';
    end if;
  end if;
  if new.timezone is null then return new; end if;
  if not exists (select from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown office time zone' using errcode = '23514';
  end if;
  if cardinality(new.working_days) <> (select count(distinct day_number) from unnest(new.working_days) day_number) then
    raise exception 'Working days must be distinct' using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace function private.check_booking() returns trigger
language plpgsql set search_path = '' as $$
declare
  office public.clients;
  local_start timestamp;
  local_end timestamp;
begin
  if new.status = 'archived' then
    return new;
  end if;
  select * into office from public.clients where id = new.client_id and status = 'active' and timezone is not null for share;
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

create or replace function private.link_client(p_token text) returns uuid
language plpgsql set search_path = '' as $$
declare
  company_id uuid;
begin
  select id into company_id from public.clients
    where booking_token = p_token and status = 'active' and timezone is not null for share;
  if not found then
    raise exception 'Invalid booking link' using errcode = '42501';
  end if;
  if not exists (select from public.rooms where client_id = company_id and status = 'active') then
    raise exception 'Invalid booking link' using errcode = '42501';
  end if;
  return company_id;
end;
$$;

create or replace function public.save_office(
  p_client_id uuid, p_expected_updated_at timestamptz, p_timezone text,
  p_opening_time time, p_closing_time time, p_working_days smallint[], p_changes jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  revision timestamptz;
  item record;
  had_rooms boolean;
begin
  update public.clients set timezone = p_timezone, opening_time = p_opening_time,
    closing_time = p_closing_time, working_days = p_working_days
    where id = p_client_id and auth_user_id = (select auth.uid()) and status = 'active' and updated_at = p_expected_updated_at
    returning updated_at into revision;
  if not found then
    raise exception 'Office changed or unavailable' using errcode = 'PT409';
  end if;

  select exists (select from public.rooms where client_id = p_client_id and status = 'active') into had_rooms;

  for item in
    select * from jsonb_to_recordset(p_changes)
      as r(id uuid, updated_at timestamptz, name text, capacity integer,
           position integer, status public.record_status)
    order by (status = 'archived') desc, id
  loop
    if item.id is null then
      insert into public.rooms (client_id, name, capacity, position)
        values (p_client_id, btrim(item.name), item.capacity, item.position);
    else
      update public.rooms set name = btrim(item.name), capacity = item.capacity,
        position = item.position, status = item.status
        where id = item.id and client_id = p_client_id and status = 'active'
          and updated_at = item.updated_at;
      if not found then
        raise exception 'Room changed or unavailable' using errcode = 'PT409';
      end if;
    end if;
  end loop;

  if had_rooms and not exists (select from public.rooms where client_id = p_client_id and status = 'active') then
    raise exception 'Keep at least one active room' using errcode = 'PT422';
  end if;

  return jsonb_build_object('updated_at', revision, 'rooms',
    (select coalesce(jsonb_agg(to_jsonb(r) order by r.position), '[]'::jsonb)
     from (select id, name, capacity, position, status, updated_at
           from public.rooms where client_id = p_client_id) r));
end;
$$;
