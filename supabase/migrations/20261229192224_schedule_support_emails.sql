create extension if not exists pg_cron;
create extension if not exists pg_net;

create function private.request_support_email_delivery()
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from private.support_email_outbox q
    where q.sent_at is null and q.attempts < 5 and q.next_attempt_at <= now()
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

create function private.notify_support_email_worker()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.request_support_email_delivery();
  return new;
exception when others then
  -- Keep the ticket and its outbox row available for the scheduled retry.
  raise warning 'Support email notification could not be dispatched (%)', sqlstate;
  return new;
end;
$$;

revoke all on function private.request_support_email_delivery() from public, anon, authenticated;
revoke all on function private.notify_support_email_worker() from public, anon, authenticated;

create trigger notify_support_email_worker
after insert on private.support_email_outbox
for each row execute function private.notify_support_email_worker();

select cron.schedule('send-support-emails', '*/5 * * * *',
  'select private.request_support_email_delivery()');
