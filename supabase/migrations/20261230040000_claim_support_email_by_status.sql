lock table private.support_email_outbox in access exclusive mode;

alter table private.support_email_outbox
  drop constraint support_email_outbox_status_check,
  alter column status set default 'queued',
  add constraint support_email_outbox_status_check
    check (status in ('queued', 'pending', 'delivered', 'failed'));

update private.support_email_outbox
set status = 'queued'
where status = 'pending' and attempts = 0;

create or replace function public.claim_support_email(p_request_id uuid)
returns table (request_id uuid, kind text, language_code text, reply_to text,
               subject text, message text, claimed_at timestamptz)
language sql
security definer
set search_path = ''
as $$
  with claimed as (
    update private.support_email_outbox q
    set status = 'pending', updated_at = clock_timestamp()
    where q.request_id = p_request_id and q.status = 'queued'
    returning q.*
  )
  select c.request_id, case when c.email is null then 'internal' else 'shared' end,
         c.language_code, c.email, r.subject, r.message, c.updated_at
  from claimed c
  join public.support_requests r on r.id = c.request_id;
$$;

create or replace function public.finish_support_email(
  p_request_id uuid, p_claimed_at timestamptz, p_message_id text, p_error text
)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.support_email_outbox q
  set provider_message_id = coalesce(q.provider_message_id, p_message_id),
      status = case when q.updated_at = p_claimed_at and p_error is not null then 'failed' else q.status end,
      updated_at = case when q.updated_at = p_claimed_at and p_error is not null then now() else q.updated_at end
  where q.request_id = p_request_id and q.status <> 'queued';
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
      provider_message_id = coalesce(q.provider_message_id, nullif(p_message_id, ''))
  from event
  where event.status is not null
    and q.status <> 'queued'
    and lower(q.email) = lower(trim(p_email))
    and (q.request_id = p_delivery_id
         or (p_delivery_id is null and btrim(q.provider_message_id, '<>') = nullif(btrim(p_message_id, '<>'), '')))
    and ((q.status = 'failed' and q.provider_message_id is null)
         or (event.event_at, array_position(array['pending','delivered','failed'], event.status))
          > (date_trunc('second', q.updated_at), array_position(array['pending','delivered','failed'], q.status)));
$$;

alter table private.support_email_outbox drop column attempts;
