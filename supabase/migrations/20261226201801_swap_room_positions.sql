-- Both positions must change in the same transaction. RLS limits rows to the administrator.
create function public.swap_room_positions(p_first uuid, p_second uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  affected integer;
begin
  perform id from public.rooms
    where id in (p_first, p_second) and status = 'active' order by id for update;
  update public.rooms r set position = other.position
    from public.rooms other
    where r.id in (p_first, p_second) and other.id in (p_first, p_second)
      and r.id <> other.id and r.client_id = other.client_id
      and r.status = 'active' and other.status = 'active';
  get diagnostics affected = row_count;
  if affected <> 2 then
    raise exception 'Rooms unavailable' using errcode = 'PT409';
  end if;
end;
$$;
revoke execute on function public.swap_room_positions(uuid, uuid) from public, anon;
grant execute on function public.swap_room_positions(uuid, uuid) to authenticated;
