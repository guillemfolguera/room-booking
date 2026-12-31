alter table public.clients
  add column registration_email text,
  add column deleted_at timestamptz,
  alter column auth_user_id drop not null,
  add constraint clients_account_state check (
    (auth_user_id is not null and deleted_at is null)
    or (auth_user_id is null and deleted_at is not null and status = 'archived')
  );

-- Existing companies can only be backfilled with their current Auth address.
update public.clients c set registration_email = u.email
from auth.users u where u.id = c.auth_user_id;

-- Both password and OAuth onboarding create the company after authentication.
create function private.capture_registration_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select email into strict new.registration_email from auth.users where id = new.auth_user_id;
  return new;
end;
$$;
revoke all on function private.capture_registration_email() from public, anon, authenticated;
create trigger capture_registration_email before insert on public.clients
for each row execute function private.capture_registration_email();

-- Only the account closure RPC may archive a company from the app.
revoke update (status) on public.clients from authenticated;

create function public.delete_my_account(p_client_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  account_id uuid := auth.uid();
begin
  update public.clients
  set status = 'archived', deleted_at = now(), auth_user_id = null,
      booking_token = default
  where id = p_client_id and auth_user_id = account_id and status = 'active';
  if not found then
    raise exception 'Active company unavailable' using errcode = '42501';
  end if;

  -- Auth cascades to identities and sessions. Any failure rolls back the archive.
  delete from auth.users where id = account_id;
  if not found then
    raise exception 'Account unavailable';
  end if;
end;
$$;
revoke all on function public.delete_my_account(uuid) from public, anon, authenticated;
grant execute on function public.delete_my_account(uuid) to authenticated;
