create table public.support_requests (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id),
  subject text not null check (subject ~ '[^[:space:]]' and char_length(subject) <= 150),
  message text not null check (message ~ '[^[:space:]]' and char_length(message) <= 5000),
  created_at timestamptz not null default now()
);

alter table public.support_requests enable row level security;
revoke all on public.support_requests from public, anon, authenticated;
grant insert (client_id, subject, message) on public.support_requests to authenticated;

create policy "Administrators submit requests for their active company"
on public.support_requests for insert to authenticated
with check (exists (
  select 1 from public.clients c
  where c.id = client_id and c.auth_user_id = (select auth.uid()) and c.status = 'active'
));
