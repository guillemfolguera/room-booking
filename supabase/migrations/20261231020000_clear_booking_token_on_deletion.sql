alter table public.clients alter column booking_token drop not null;

update public.clients set booking_token = null where deleted_at is not null;

alter table public.clients add constraint clients_booking_token_lifecycle
  check ((deleted_at is null) = (booking_token is not null));

create or replace function public.delete_my_account(p_client_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  account_id uuid := auth.uid();
begin
  update public.clients
  set status = 'archived', deleted_at = now(), auth_user_id = null,
      booking_token = null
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
