import { Modal } from '../components/Modal';
import { useEffect, useId, useRef, useState } from 'react';
import { closestCenter, DndContext, DragEndEvent, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Minus, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { db, MAX_ACTIVE_ROOMS } from './model';
import { blankRoom, MAX_ROOM_CAPACITY, MIN_ROOM_CAPACITY, Room, RoomErrors, roomNameKey, validateRooms } from './roomDraft';

type RoomEdit = Partial<Pick<Room, 'name' | 'capacity'>>;

export function Rooms({ rooms, change, busy, keepOne, original, validatedRooms }: {
  rooms: Room[]; change: (rows: Room[]) => void; busy: boolean; keepOne: boolean; original?: Room[];
  validatedRooms: string[];
}) {
  const { t } = useTranslation();
  const [archiving, setArchiving] = useState<Room>();
  const [addedId, setAddedId] = useState<string>();
  const active = rooms.filter(room => room.status === 'active');
  const errors = validateRooms(rooms, original);
  const atRoomLimit = active.length >= MAX_ACTIVE_ROOMS;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const sortable = !busy && active.length > 1;
  const roomIndex = (id: string | number) => active.findIndex(room => room.id === id);

  function reorder({ active: dragged, over }: DragEndEvent) {
    if (!sortable || !over || dragged.id === over.id) return;
    const from = roomIndex(dragged.id);
    const to = roomIndex(over.id);
    if (from < 0 || to < 0) return;
    // Reuse the active slots so archived rooms keep their existing positions.
    const reordered = arrayMove(active, from, to).map((room, index) => ({ ...room, position: active[index].position }));
    change([...reordered, ...rooms.filter(room => room.status !== 'active')].sort((a, b) => a.position - b.position));
  }

  function add() {
    if (busy || atRoomLimit) return;
    const room = blankRoom((rooms.at(-1)?.position ?? -1) + 1);
    setAddedId(room.id);
    change([...rooms, room]);
  }

  function remove(room: Room) {
    if (busy || (keepOne && active.length === 1)) return;
    if (room.updated_at) setArchiving(original?.find(row => row.id === room.id) ?? room);
    else change(rooms.filter(row => row.id !== room.id));
  }

  function edit(room: Room, patch: RoomEdit) {
    const updated = { ...room, ...patch };
    const name = roomNameKey(updated.name);
    if (name !== roomNameKey(room.name)) {
      const saved = original?.find(row => row.id === room.id);
      updated.nameEditOrder = saved && roomNameKey(saved.name) === name
        ? undefined
        : Math.max(0, ...rooms.map(row => row.nameEditOrder ?? 0)) + 1;
    }
    change(rooms.map(row => row.id === room.id ? updated : row));
  }

  return <div className="room-editor space-y-3">
    {!active.length && <p className="hint">{t('admin.noRooms')}</p>}
    {!!active.length && <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={reorder}
      accessibility={{
        screenReaderInstructions: { draggable: t('admin.reorderHelp') },
        announcements: {
          onDragStart: ({ active: item }) => t('admin.reorderStart', { position: roomIndex(item.id) + 1 }),
          onDragOver: ({ over }) => over ? t('admin.reorderPosition', { position: roomIndex(over.id) + 1 }) : undefined,
          onDragEnd: ({ over }) => over ? t('admin.reorderEnd', { position: roomIndex(over.id) + 1 }) : t('admin.reorderCancel'),
          onDragCancel: () => t('admin.reorderCancel'),
        },
      }}>
      <SortableContext items={active.map(room => room.id)} strategy={verticalListSortingStrategy}>
        <table className="room-table" aria-label={t('admin.rooms')}>
          <colgroup><col className="room-handle-col" /><col /><col className="room-capacity-col" /><col className="room-actions-col" /></colgroup>
          <thead><tr>
            <th scope="col"><span className="sr-only">{t('admin.roomOrder')}</span></th>
            <th scope="col">{t('admin.roomName')}</th>
            <th scope="col">{t('admin.capacity')}</th>
            <th scope="col"><span className="sr-only">{t('admin.roomActions')}</span></th>
          </tr></thead>
          <tbody>
            {active.map(room => <RoomRow key={room.id} room={room} busy={busy} sortable={sortable}
              focus={room.id === addedId} errors={errors.get(room.id)!} lastRoom={keepOne && active.length === 1}
              validated={validatedRooms.includes(room.id)}
              edit={patch => edit(room, patch)}
              remove={() => remove(room)} />)}
          </tbody>
        </table>
      </SortableContext>
    </DndContext>}
    <button type="button" className="btn add-room" disabled={busy || atRoomLimit} onClick={add}>
      <Plus aria-hidden="true" />{t('admin.add')}
    </button>
    {atRoomLimit && <p className="hint">{t('admin.roomLimit', { count: MAX_ACTIVE_ROOMS })}</p>}
    {archiving && <ArchiveRoom room={archiving} close={() => setArchiving(undefined)} confirm={() => {
      change(rooms.map(row => row.id === archiving.id ? { ...archiving, position: row.position, status: 'archived' } : row));
      setArchiving(undefined);
    }} />}
  </div>;
}

function RoomRow({ room, busy, sortable, lastRoom, edit, remove, focus, errors, validated }: {
  room: Room; busy: boolean; sortable: boolean; lastRoom: boolean; focus: boolean; validated: boolean;
  errors: RoomErrors; edit: (patch: RoomEdit) => void; remove: () => void;
}) {
  const { t } = useTranslation();
  const fieldId = useId();
  const [nameEdited, setNameEdited] = useState(false);
  const [capacityEdited, setCapacityEdited] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focus) return;
    input.current?.focus({ preventScroll: true });
    input.current?.scrollIntoView({ block: 'nearest' });
  }, [focus]);
  const nameError = validated || nameEdited || room.updated_at || room.name ? errors.name : undefined;
  const capacityError = capacityEdited || room.updated_at || room.capacity
    ? errors.capacity
    : validated ? 'capacityRequired' : undefined;
  const capacity = Math.trunc(Number(room.capacity) || 0);
  const capacityId = fieldId + '-capacity';
  const capacityErrorId = fieldId + '-capacity-error';
  const nameErrorId = fieldId + '-name-error';
  const nameLabel = t('admin.roomName');
  const decrease = t('admin.decreaseCapacity');
  const increase = t('admin.increaseCapacity');
  const action = t(room.updated_at ? 'admin.archive' : 'admin.removeRoom');
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: room.id, disabled: { draggable: !sortable, droppable: !sortable } });

  function adjustCapacity(delta: number) {
    const next = Math.min(MAX_ROOM_CAPACITY, Math.max(MIN_ROOM_CAPACITY, capacity + delta));
    edit({ capacity: String(next) });
  }

  return <tr ref={setNodeRef} data-dragging={isDragging}
    style={{ transform: CSS.Translate.toString(transform && { ...transform, x: 0 }), transition }}>
    <td>
      <button ref={setActivatorNodeRef} type="button" className="icon room-handle" {...attributes} {...listeners}
        disabled={!sortable} aria-label={t('admin.reorderRoom', { name: room.name })}>
        <GripVertical aria-hidden="true" />
      </button>
    </td>
    <th scope="row" aria-label={room.name}>
      <input ref={input} required disabled={busy} maxLength={100} value={room.name}
        aria-label={nameLabel} placeholder={room.updated_at ? undefined : nameLabel}
        aria-invalid={!!nameError} aria-describedby={nameError ? nameErrorId : undefined}
        onChange={event => {
          setNameEdited(true);
          edit({ name: event.target.value });
        }} />
      {nameError && <p role="alert" id={nameErrorId}>{t(`admin.${nameError}`)}</p>}
    </th>
    <td>
      <div className="room-capacity">
        <button type="button" className="icon" disabled={busy || capacity <= MIN_ROOM_CAPACITY}
          aria-label={decrease} aria-controls={capacityId} title={decrease} onClick={() => adjustCapacity(-1)}>
          <Minus aria-hidden="true" />
        </button>
        <input id={capacityId} required disabled={busy} inputMode="numeric" value={room.capacity}
          aria-label={t('admin.capacity')} aria-invalid={!!capacityError}
          aria-describedby={capacityError ? capacityErrorId : undefined}
          onChange={event => {
            setCapacityEdited(true);
            edit({ capacity: event.target.value });
          }} />
        <button type="button" className="icon" disabled={busy || capacity >= MAX_ROOM_CAPACITY}
          aria-label={increase} aria-controls={capacityId} title={increase} onClick={() => adjustCapacity(1)}>
          <Plus aria-hidden="true" />
        </button>
      </div>
      {capacityError && <p role="alert" id={capacityErrorId}>
        {t(`admin.${capacityError}`, { min: MIN_ROOM_CAPACITY, max: MAX_ROOM_CAPACITY })}
      </p>}
    </td>
    <td><button type="button" disabled={busy || lastRoom} title={lastRoom ? t('admin.lastRoom') : action}
      className="icon text-red-600" aria-label={action} onClick={remove}><Trash2 aria-hidden="true" /></button></td>
  </tr>;
}

function ArchiveRoom({ room, close, confirm }: { room: Room; close: () => void; confirm: () => void }) {
  const { t } = useTranslation();
  const [count, setCount] = useState<number | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void db.from('bookings').select('id', { count: 'exact', head: true })
      .eq('room_id', room.id).eq('status', 'active').gt('starts_at', new Date().toISOString())
      .abortSignal(controller.signal).then(result => {
        if (!controller.signal.aborted) setCount(result.error ? null : result.count);
      });
    return () => controller.abort();
  }, [room.id, attempt]);

  return <Modal title={t('admin.archive')} onClose={close} className="panel space-y-4 w-[min(94vw,420px)]">
    <div className="space-y-4">
      <p>{t('admin.archiveHint', { name: room.name })}</p>
      {count === null ? <p role="alert">{t('admin.bookingCountFailed')}{' '}
        <button type="button" className="link" onClick={() => { setCount(undefined); retry(attempt + 1); }}>{t('common.retry')}</button>
      </p> : <p aria-live="polite">{count === undefined ? t('admin.loading') : t('admin.futureBookings', { count })}</p>}
      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" className="btn" onClick={close}>{t('common.cancel')}</button>
        <button type="button" className="btn danger" disabled={count == null} onClick={confirm}>{t('admin.archive')}</button>
      </div>
    </div>
  </Modal>;
}
