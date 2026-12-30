lock table public.support_requests in share row exclusive mode;
lock table private.support_email_outbox, private.support_email_delivery_status in access exclusive mode;

-- The shared workflow uses the ticket UUID as its Brevo idempotency key.
-- Abort if legacy split receipts need to be reconciled before consolidation.
do $$
begin
  if exists (select from private.support_email_outbox where delivery_id <> request_id) then
    raise exception 'Separate historical receipts must be reconciled before consolidating the outbox';
  end if;
end;
$$;

alter table private.support_email_outbox
  rename column reply_to to email;

alter table private.support_email_outbox
  alter column next_attempt_at drop not null,
  add column status text not null default 'pending'
    check (status in ('pending', 'delivered', 'failed')),
  add column updated_at timestamptz not null default now();

update private.support_email_outbox q
set email = case when q.kind = 'shared' then q.email end,
    status = coalesce(s.status, case
      when q.sent_at is null and q.attempts >= 5 and q.next_attempt_at <= now() then 'failed'
      else 'pending'
    end),
    updated_at = coalesce(s.event_at, q.sent_at, r.created_at),
    next_attempt_at = case when q.sent_at is null and s.status is null
      and (q.attempts < 5 or q.next_attempt_at > now()) then q.next_attempt_at end
from public.support_requests r
left join private.support_email_delivery_status s
  on s.delivery_id = r.id and s.recipient = 'customer'
where q.request_id = r.id;

drop table private.support_email_delivery_status;
drop index private.support_email_outbox_pending_idx;

alter table private.support_email_outbox
  drop constraint support_email_outbox_pkey,
  drop column delivery_id,
  drop column kind,
  drop column sent_at,
  drop column last_error,
  add primary key (request_id);

create index support_email_outbox_pending_idx
on private.support_email_outbox (next_attempt_at, request_id)
where status = 'pending' and next_attempt_at is not null;

create or replace function private.enqueue_support_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.support_email_outbox (request_id, email, language_code)
  select new.id, case when u.email_confirmed_at is not null then nullif(trim(u.email), '') end,
         c.language_code
  from public.clients c
  left join auth.users u on u.id = c.auth_user_id
  where c.id = new.client_id;
  return new;
end;
$$;

create or replace function private.request_support_email_delivery()
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from private.support_email_outbox q
    where q.status = 'pending' and q.next_attempt_at <= now()
  ) then
    return;
  end if;

  perform net.http_post(
    url := rtrim(project.decrypted_secret, '/') || '/functions/v1/send-support-emails',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || worker.decrypted_secret
    ),
    timeout_milliseconds := 20000
  )
  from vault.decrypted_secrets project
  cross join vault.decrypted_secrets worker
  where project.name = 'support_email_project_url'
    and worker.name = 'support_email_worker_secret';
end;
$$;

-- Keep the existing RPC shape for deployed workers.
create or replace function public.claim_support_emails()
returns table (delivery_id uuid, request_id uuid, kind text, language_code text,
               attempt integer, reply_to text, subject text, message text)
language sql
security definer
set search_path = ''
as $$
  with pending as (
    select q.request_id
    from private.support_email_outbox q
    where q.status = 'pending' and q.next_attempt_at <= now()
    order by q.next_attempt_at, q.request_id
    limit 10
    for update skip locked
  ), claimed as (
    update private.support_email_outbox q
    set attempts = least(q.attempts + 1, 5),
        status = case when q.attempts >= 5 then 'failed' else 'pending' end,
        updated_at = now(),
        next_attempt_at = case when q.attempts < 5 then now() + interval '2 minutes' end
    from pending
    where q.request_id = pending.request_id
    returning q.*
  )
  select c.request_id, c.request_id, case when c.email is null then 'internal' else 'shared' end,
         c.language_code, c.attempts, c.email, r.subject, r.message
  from claimed c
  join public.support_requests r on r.id = c.request_id
  where c.status = 'pending';
$$;

create or replace function public.finish_support_email(
  p_request_id uuid, p_attempt integer, p_message_id text, p_error text
)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.support_email_outbox q
  set provider_message_id = coalesce(q.provider_message_id, p_message_id),
      status = case when q.next_attempt_at is not null and p_error is not null
                     and q.attempts >= 5 then 'failed' else q.status end,
      next_attempt_at = case when q.next_attempt_at is not null and p_error is not null
                              and q.attempts < 5 then now() + (q.attempts * interval '1 minute') end
  where q.request_id = p_request_id and q.attempts = p_attempt;
$$;

create or replace function public.record_support_delivery(
  p_delivery_id uuid, p_message_id text, p_email text, p_inbox text,
  p_status text, p_timestamp bigint, p_reason text
)
returns void
language sql
security definer
set search_path = ''
as $$
  with event as (
    select case p_status
      when 'deferred' then 'pending'
      when 'delivered' then 'delivered'
      when 'soft_bounce' then 'failed'
      when 'hard_bounce' then 'failed'
      when 'blocked' then 'failed'
      when 'invalid_email' then 'failed'
    end as status, to_timestamp(p_timestamp) as event_at
  )
  update private.support_email_outbox q
  set status = event.status,
      updated_at = event.event_at,
      next_attempt_at = null,
      provider_message_id = coalesce(q.provider_message_id, nullif(p_message_id, ''))
  from event
  where event.status is not null
    and lower(q.email) = lower(trim(p_email))
    and (q.request_id = p_delivery_id
         or (p_delivery_id is null and btrim(q.provider_message_id, '<>') = nullif(btrim(p_message_id, '<>'), '')))
    and (q.next_attempt_at is not null
         or (event.event_at, array_position(array['pending','delivered','failed'], event.status))
          > (date_trunc('second', q.updated_at), array_position(array['pending','delivered','failed'], q.status)));
$$;
