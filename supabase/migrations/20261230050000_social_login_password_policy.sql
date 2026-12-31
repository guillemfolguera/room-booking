-- A verified OAuth identity without a password uses its provider for recovery.
create function private.prevent_social_password()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if nullif(old.encrypted_password, '') is null
     and nullif(new.encrypted_password, '') is not null
     and (old.raw_app_meta_data->>'provider' in ('azure', 'google')
          or old.raw_app_meta_data->'providers' ?| array['azure', 'google']) then
    raise exception 'Password sign-in is unavailable for this account' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.prevent_social_password() from public, anon, authenticated;

create trigger prevent_social_password
before update of encrypted_password on auth.users
for each row execute function private.prevent_social_password();
