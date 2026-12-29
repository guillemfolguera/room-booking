alter table private.support_email_outbox
  add column delivery_id uuid,
  add column kind text not null default 'internal' check (kind in ('internal', 'receipt')),
  add column language_code text;

-- Preserve the Brevo idempotency keys of existing notifications.
update private.support_email_outbox set delivery_id = request_id;
alter table private.support_email_outbox
  drop constraint support_email_outbox_pkey,
  add primary key (delivery_id),
  add unique (request_id, kind),
  add check (kind <> 'receipt' or reply_to is not null);

-- One webhook after the entire insert, even when both deliveries are queued.
drop trigger notify_support_email_worker on private.support_email_outbox;
create trigger notify_support_email_worker
after insert on private.support_email_outbox
for each row when (new.kind = 'internal')
execute function private.notify_support_email_worker();

create or replace function private.enqueue_support_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.support_email_outbox (delivery_id, request_id, kind, reply_to, language_code)
  select case when d.kind = 'internal' then new.id else gen_random_uuid() end,
         new.id, d.kind, u.email, c.language_code
  from public.clients c
  left join auth.users u on u.id = c.auth_user_id
  cross join (values ('internal'), ('receipt')) d(kind)
  where c.id = new.client_id
    and (d.kind = 'internal' or (u.email_confirmed_at is not null and nullif(u.email, '') is not null));
  return new;
end;
$$;

drop function public.claim_support_emails();
create function public.claim_support_emails()
returns table (delivery_id uuid, request_id uuid, kind text, language_code text,
               attempt integer, reply_to text, subject text, message text)
language sql
security definer
set search_path = ''
as $$
  with pending as (
    select q.delivery_id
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
    where q.delivery_id = pending.delivery_id
    returning q.*
  )
  select c.delivery_id, c.request_id, c.kind, c.language_code,
         c.attempts, c.reply_to, r.subject, r.message
  from claimed c
  join public.support_requests r on r.id = c.request_id;
$$;

-- Keep the original argument name for in-flight internal notifications.
create or replace function public.finish_support_email(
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
  where q.delivery_id = p_request_id and q.attempts = p_attempt and q.sent_at is null;
$$;

revoke all on function public.claim_support_emails() from public, anon, authenticated;
grant execute on function public.claim_support_emails() to service_role;
