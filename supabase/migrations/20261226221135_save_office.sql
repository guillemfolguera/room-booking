-- Apply the edited schedule and the explicit room changes in one transaction.
create function public.save_office(
  p_client_id uuid, p_expected_updated_at timestamptz, p_timezone text,
  p_opening_time time, p_closing_time time, p_working_days smallint[], p_changes jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  revision timestamptz;
  item record;
begin
  update public.clients set timezone = p_timezone, opening_time = p_opening_time,
    closing_time = p_closing_time, working_days = p_working_days
    where id = p_client_id and status = 'active' and updated_at = p_expected_updated_at
    returning updated_at into revision;
  if not found then
    raise exception 'Office changed or unavailable' using errcode = 'PT409';
  end if;

  for item in
    select * from jsonb_to_recordset(p_changes)
      as r(id uuid, updated_at timestamptz, name text, capacity integer,
           position integer, status public.record_status)
    order by (status = 'archived') desc, id
  loop
    if item.id is null then
      insert into public.rooms (client_id, name, capacity, position)
        values (p_client_id, btrim(item.name), item.capacity, item.position);
    else
      update public.rooms set name = btrim(item.name), capacity = item.capacity,
        position = item.position, status = item.status
        where id = item.id and client_id = p_client_id and status = 'active'
          and updated_at = item.updated_at;
      if not found then
        raise exception 'Room changed or unavailable' using errcode = 'PT409';
      end if;
    end if;
  end loop;

  return jsonb_build_object('updated_at', revision, 'rooms',
    (select coalesce(jsonb_agg(to_jsonb(r) order by r.position), '[]'::jsonb)
     from (select id, name, capacity, position, status, updated_at
           from public.rooms where client_id = p_client_id) r));
end;
$$;

revoke execute on function public.save_office from public, anon;
grant execute on function public.save_office to authenticated;
