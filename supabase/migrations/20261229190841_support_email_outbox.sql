create table private.support_email_outbox (
  request_id uuid primary key references public.support_requests(id) on delete cascade,
  reply_to text,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  sent_at timestamptz,
  provider_message_id text,
  last_error text
);

alter table private.support_email_outbox enable row level security;
revoke all on private.support_email_outbox from public, anon, authenticated;

create index support_email_outbox_pending_idx
on private.support_email_outbox (next_attempt_at, request_id)
where sent_at is null and attempts < 5;

create function private.enqueue_support_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.support_email_outbox (request_id, reply_to)
  select new.id, u.email
  from public.clients c
  left join auth.users u on u.id = c.auth_user_id
  where c.id = new.client_id;
  return new;
end;
$$;

revoke all on function private.enqueue_support_email() from public, anon, authenticated;

create trigger enqueue_support_email
after insert on public.support_requests
for each row execute function private.enqueue_support_email();

create function public.claim_support_emails()
returns table (request_id uuid, attempt integer, reply_to text, subject text, message text)
language sql
security definer
set search_path = ''
as $$
  with pending as (
    select q.request_id
    from private.support_email_outbox q
    where q.sent_at is null and q.attempts < 5 and q.next_attempt_at <= now()
    order by q.next_attempt_at, q.request_id
    limit 10
    for update skip locked
  ), claimed as (
    update private.support_email_outbox q
    set attempts = q.attempts + 1,
        next_attempt_at = now() + interval '2 minutes'
    from pending
    where q.request_id = pending.request_id
    returning q.request_id, q.attempts, q.reply_to
  )
  select c.request_id, c.attempts, c.reply_to, r.subject, r.message
  from claimed c
  join public.support_requests r on r.id = c.request_id;
$$;

create function public.finish_support_email(
  p_request_id uuid, p_attempt integer, p_message_id text, p_error text
)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.support_email_outbox q
  set sent_at = case when p_error is null then now() end,
      provider_message_id = p_message_id,
      last_error = p_error,
      next_attempt_at = now() + (q.attempts * interval '1 minute')
  where q.request_id = p_request_id and q.attempts = p_attempt and q.sent_at is null;
$$;

revoke all on function public.claim_support_emails() from public, anon, authenticated;
revoke all on function public.finish_support_email(uuid, integer, text, text) from public, anon, authenticated;
grant execute on function public.claim_support_emails() to service_role;
grant execute on function public.finish_support_email(uuid, integer, text, text) to service_role;
