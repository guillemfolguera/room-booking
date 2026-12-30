lock table public.support_requests in share row exclusive mode;
lock table private.support_email_outbox in access exclusive mode;

-- Close queued sends from the old batch workflow without dispatching them.
update private.support_email_outbox
set status = 'failed', updated_at = now()
where status = 'pending' and next_attempt_at is not null;

drop function public.claim_support_emails();
drop function public.finish_support_email(uuid, integer, text, text);
drop function private.request_support_email_delivery();
drop index private.support_email_outbox_pending_idx;
alter table private.support_email_outbox drop column next_attempt_at;

create or replace function private.notify_support_email_worker()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform net.http_post(
    url := rtrim(project.decrypted_secret, '/') || '/functions/v1/send-support-emails',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || worker.decrypted_secret
    ),
    body := jsonb_build_object('request_id', new.request_id),
    timeout_milliseconds := 20000
  )
  from vault.decrypted_secrets project
  cross join vault.decrypted_secrets worker
  where project.name = 'support_email_project_url'
    and worker.name = 'support_email_worker_secret';
  return new;
exception when others then
  update private.support_email_outbox
  set status = 'failed', updated_at = now()
  where request_id = new.request_id;
  raise warning 'Support email notification could not be dispatched (%)', sqlstate;
  return new;
end;
$$;

create function public.claim_support_email(p_request_id uuid)
returns table (request_id uuid, kind text, language_code text, reply_to text,
               subject text, message text, claimed_at timestamptz)
language sql
security definer
set search_path = ''
as $$
  with claimed as (
    update private.support_email_outbox q
    set attempts = 1, updated_at = clock_timestamp()
    where q.request_id = p_request_id and q.attempts = 0 and q.status = 'pending'
    returning q.*
  )
  select c.request_id, case when c.email is null then 'internal' else 'shared' end,
         c.language_code, c.email, r.subject, r.message, c.updated_at
  from claimed c
  join public.support_requests r on r.id = c.request_id;
$$;

create function public.finish_support_email(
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
  where q.request_id = p_request_id and q.attempts = 1;
$$;

revoke all on function public.claim_support_email(uuid) from public, anon, authenticated;
revoke all on function public.finish_support_email(uuid, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.claim_support_email(uuid) to service_role;
grant execute on function public.finish_support_email(uuid, timestamptz, text, text) to service_role;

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
    and lower(q.email) = lower(trim(p_email))
    and (q.request_id = p_delivery_id
         or (p_delivery_id is null and btrim(q.provider_message_id, '<>') = nullif(btrim(p_message_id, '<>'), '')))
    and ((q.status = 'failed' and q.provider_message_id is null and q.attempts > 0)
         or (event.event_at, array_position(array['pending','delivered','failed'], event.status))
          > (date_trunc('second', q.updated_at), array_position(array['pending','delivered','failed'], q.status)));
$$;
