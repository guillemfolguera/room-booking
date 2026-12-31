begin;
-- Run inside a transaction and roll back all fixtures.
do $$
declare
  first_id uuid := gen_random_uuid();
  second_id uuid := gen_random_uuid();
  company_id uuid;
  old_token text;
  original text := first_id::text || '@example.invalid';
begin
  if has_function_privilege('anon', 'public.delete_my_account(uuid)', 'execute')
    or has_column_privilege('authenticated','public.clients','registration_email','UPDATE,INSERT')
    or has_column_privilege('authenticated','public.clients','deleted_at','UPDATE,INSERT')
    or has_column_privilege('authenticated','public.clients','status','UPDATE') then
    raise exception 'Unexpected permissions';
  end if;
  insert into auth.users(id,email,email_confirmed_at) values(first_id,original,now());
  perform set_config('request.jwt.claim.sub',first_id::text,true);
  set local role authenticated;
  insert into public.clients(company_name,language_code) values('History test','en')
    returning id,booking_token into company_id,old_token;
  reset role;
  insert into public.rooms(client_id,name,capacity,position) values(company_id,'Room',2,0);
  update public.clients set timezone = 'UTC', working_days = array[1,2,3,4,5],
    opening_time = '09:00', closing_time = '17:00' where id = company_id;
  perform public.get_calendar(old_token, now(), now() + interval '1 day');
  begin
    update public.clients set booking_token = null where id = company_id;
    raise exception 'Active company accepted a null token';
  exception when check_violation then null;
  end;
  update auth.users set email = 'changed-' || original where id = first_id;
  perform set_config('request.jwt.claim.sub',second_id::text,true);
  set local role authenticated;
  begin
    perform public.delete_my_account(company_id);
    raise exception 'Cross-company deletion succeeded';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',first_id::text,true);
  perform public.delete_my_account(company_id);
  if exists(select from public.clients where id = company_id) then
    raise exception 'Deleted account still has access';
  end if;
  reset role;
  if exists(select from auth.users where id = first_id)
    or not exists(select from public.clients where id = company_id and status = 'archived'
      and deleted_at is not null and auth_user_id is null and booking_token is null
      and registration_email = original)
    or not exists(select from public.rooms where client_id = company_id) then
    raise exception 'History check failed';
  end if;
  begin
    update public.clients set booking_token = old_token where id = company_id;
    raise exception 'Deleted company accepted a token';
  exception when check_violation then null;
  end;
  insert into auth.users(id,email,email_confirmed_at) values(second_id,original,now());
  perform set_config('request.jwt.claim.sub',second_id::text,true);
  set local role authenticated;
  insert into public.clients(company_name,language_code) values('History test','en');
  if (select count(*) from public.clients) <> 1
    or not exists(select from public.clients where id <> company_id and registration_email = original
      and status = 'active' and deleted_at is null and booking_token <> old_token)
    or exists(select from public.rooms where client_id = company_id) then
    raise exception 'Re-registration isolation failed';
  end if;
  begin
    perform public.get_calendar(old_token, now(), now() + interval '1 day');
    raise exception 'Old link still works';
  exception when insufficient_privilege then null;
  end;
  reset role;
end;
$$;
rollback;
