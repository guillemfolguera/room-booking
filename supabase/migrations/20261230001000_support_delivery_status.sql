create table private.support_email_delivery_status (
  delivery_id uuid references private.support_email_outbox(delivery_id) on delete cascade,
  recipient text check (recipient in ('customer', 'support')),
  status text not null check (status in ('delivered', 'deferred', 'soft_bounce', 'hard_bounce', 'blocked', 'invalid_email')),
  event_at timestamptz not null,
  reason text,
  primary key (delivery_id, recipient)
);

alter table private.support_email_delivery_status enable row level security;
revoke all on private.support_email_delivery_status from public, anon, authenticated;

create index support_email_outbox_message_idx
on private.support_email_outbox (btrim(provider_message_id, '<>'));

create function public.record_support_delivery(
  p_delivery_id uuid, p_message_id text, p_email text, p_inbox text,
  p_status text, p_timestamp bigint, p_reason text
)
returns void
language sql
security definer
set search_path = ''
as $$
  with matched as (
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
  select delivery_id, recipient, p_status, to_timestamp(p_timestamp),
         case when p_status <> 'delivered' then left(p_reason, 500) end
  from matched where recipient is not null
  on conflict (delivery_id, recipient) do update
  set status = excluded.status, event_at = excluded.event_at, reason = excluded.reason
  where (excluded.event_at, array_position(array['deferred','soft_bounce','delivered','blocked','invalid_email','hard_bounce'], excluded.status))
      > (current_status.event_at, array_position(array['deferred','soft_bounce','delivered','blocked','invalid_email','hard_bounce'], current_status.status));
$$;

revoke all on function public.record_support_delivery(uuid,text,text,text,text,bigint,text) from public, anon, authenticated;
grant execute on function public.record_support_delivery(uuid,text,text,text,text,bigint,text) to service_role;
