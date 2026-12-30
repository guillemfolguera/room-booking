alter table private.support_email_delivery_status
  drop constraint support_email_delivery_status_status_check;

update private.support_email_delivery_status
set status = case status
  when 'deferred' then 'pending'
  when 'delivered' then 'delivered'
  else 'failed'
end
where status <> 'delivered';

alter table private.support_email_delivery_status
  add constraint support_email_delivery_status_status_check
  check (status in ('pending', 'delivered', 'failed'));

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
    end as status
  ), matched as (
    select q.delivery_id,
      case
        when q.kind in ('shared', 'receipt') and lower(trim(q.reply_to)) = lower(trim(p_email)) then 'customer'
        when q.kind in ('shared', 'internal') and lower(trim(p_inbox)) = lower(trim(p_email)) then 'support'
      end as recipient
    from private.support_email_outbox q
    where q.delivery_id = p_delivery_id
       or (p_delivery_id is null and btrim(q.provider_message_id, '<>') = nullif(btrim(p_message_id, '<>'), ''))
  )
  insert into private.support_email_delivery_status as current_status
    (delivery_id, recipient, status, event_at, reason)
  select delivery_id, recipient, event.status, to_timestamp(p_timestamp),
         case when event.status <> 'delivered' then left(p_reason, 500) end
  from matched cross join event
  where recipient is not null and event.status is not null
  on conflict (delivery_id, recipient) do update
  set status = excluded.status, event_at = excluded.event_at, reason = excluded.reason
  where (excluded.event_at, array_position(array['pending','delivered','failed'], excluded.status))
      > (current_status.event_at, array_position(array['pending','delivered','failed'], current_status.status));
$$;
