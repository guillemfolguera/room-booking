create table public.languages (
  code text primary key check (code ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  native_name text not null check (btrim(native_name) <> ''),
  status public.record_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger languages_updated_at before update on public.languages
for each row execute function private.touch_updated_at();

alter table public.languages enable row level security;
revoke all on public.languages from public, anon, authenticated;
grant select (code, native_name, status) on public.languages to anon, authenticated;
create policy read_active_languages on public.languages
for select to anon, authenticated using (status = 'active');

insert into public.languages (code, native_name) values
  ('en', 'English'),
  ('ca', 'Català'),
  ('es', 'Español');

alter table public.clients rename column language to language_code;
alter table public.clients
  drop constraint clients_language_check,
  add constraint clients_language_code_fkey foreign key (language_code)
    references public.languages (code);

create index clients_language_code_idx on public.clients (language_code);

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
      'timezone', timezone, 'language_code', language_code) from public.clients where id = company_id),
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
