-- Keep legacy deliveries independently retryable with their original recipients.
alter table private.support_email_outbox
  drop constraint support_email_outbox_kind_check,
  drop constraint support_email_outbox_check,
  add constraint support_email_outbox_kind_check check (kind in ('internal', 'receipt', 'shared')),
  add constraint support_email_outbox_recipient_check check (kind = 'internal' or reply_to is not null);

create or replace function private.enqueue_support_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.support_email_outbox (delivery_id, request_id, kind, reply_to, language_code)
  select new.id, new.id,
         case when u.email_confirmed_at is not null and nullif(trim(u.email), '') is not null
              then 'shared' else 'internal' end,
         u.email, c.language_code
  from public.clients c
  left join auth.users u on u.id = c.auth_user_id
  where c.id = new.client_id;
  return new;
end;
$$;

drop trigger notify_support_email_worker on private.support_email_outbox;
create trigger notify_support_email_worker
after insert on private.support_email_outbox
for each row execute function private.notify_support_email_worker();
