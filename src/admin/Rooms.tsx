import { FieldError } from '../components/FieldError';
import { Modal } from '../components/Modal';
import { useEffect, useId, useRef, useState } from 'react';
import { closestCenter, DndContext, DragEndEvent, KeyboardSensor, Modifier, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { DoorOpen, GripVertical, Minus, Plus, Trash } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MAX_ACTIVE_ROOMS } from './model';
import { blankRoom, MAX_ROOM_CAPACITY, MIN_ROOM_CAPACITY, Room, RoomErrors, roomNameKey } from './roomDraft';

type RoomEdit = Partial<Pick<Room, 'name' | 'capacity'>>;
export type RoomDeletionError = 'deleteRoomFailed' | 'stale' | 'lastRoom';

const roomDragModifiers: Modifier[] = [({ transform, draggingNodeRect, containerNodeRect }) => {
  if (!draggingNodeRect || !containerNodeRect) return transform;
  const top = containerNodeRect.top - draggingNodeRect.top;
  const bottom = containerNodeRect.bottom - draggingNodeRect.bottom;
  return { ...transform, y: Math.min(Math.max(transform.y, top), bottom) };
}];

export function Rooms({ rooms, change, busy, original, submittedErrors, archive }: {
  rooms: Room[]; change: (rows: Room[]) => void; busy: boolean; original?: Room[];
  submittedErrors: ReadonlyMap<string, RoomErrors>;
  archive?: (room: Room) => Promise<RoomDeletionError | undefined>;
}) {
  const { t } = useTranslation();
  const [deleting, setDeleting] = useState<Room>();
  const [deletedName, setDeletedName] = useState<string>();
  const [addedId, setAddedId] = useState<string>();
  const addButton = useRef<HTMLButtonElement>(null);
  const active = rooms.filter(room => room.status === 'active');
  const savedActiveCount = original?.filter(room => room.status === 'active').length ?? 0;
  const atRoomLimit = active.length >= MAX_ACTIVE_ROOMS;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const sortable = !busy && active.length > 1;
  const roomIndex = (id: string | number) => active.findIndex(room => room.id === id);
  const lastRoom = (room: Room) => !!room.updated_at && savedActiveCount === 1;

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
    if (busy || lastRoom(room)) return;
    if (room.updated_at) {
      setDeletedName(undefined);
      setDeleting(original?.find(row => row.id === room.id) ?? room);
    }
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
    <h2><DoorOpen aria-hidden="true" />{t('admin.rooms')}</h2>
    <div className="room-list">
      {!active.length && <p className="hint">{t('admin.noRooms')}</p>}
      {!!active.length && <DndContext sensors={sensors} modifiers={roomDragModifiers} collisionDetection={closestCenter} onDragEnd={reorder}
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
                focus={room.id === addedId} errors={submittedErrors.get(room.id) ?? {}} lastRoom={lastRoom(room)}
                edit={patch => edit(room, patch)}
                remove={() => remove(room)} />)}
            </tbody>
          </table>
        </SortableContext>
      </DndContext>}
    </div>
    <button ref={addButton} type="button" className="btn add-room" disabled={busy || atRoomLimit} onClick={add}>
      <Plus aria-hidden="true" />{t('admin.add')}
    </button>
    {atRoomLimit && <p className="hint">{t('admin.roomLimit', { count: MAX_ACTIVE_ROOMS })}</p>}
    <div role="status" className="sr-only">{deletedName && t('admin.roomDeleted', { name: deletedName })}</div>
    {deleting && archive && <DeleteRoom room={deleting} busy={busy} close={() => setDeleting(undefined)} confirm={async () => {
      const error = await archive(deleting);
      if (error) return error;
      setDeletedName(deleting.name);
      setDeleting(undefined);
      requestAnimationFrame(() => addButton.current?.focus({ preventScroll: true }));
    }} />}
  </div>;
}

function RoomRow({ room, busy, sortable, lastRoom, edit, remove, focus, errors }: {
  room: Room; busy: boolean; sortable: boolean; lastRoom: boolean; focus: boolean;
  errors: RoomErrors; edit: (patch: RoomEdit) => void; remove: () => void;
}) {
  const { t } = useTranslation();
  const fieldId = useId();
  const [capacityEdited, setCapacityEdited] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focus) return;
    input.current?.focus({ preventScroll: true });
    input.current?.scrollIntoView({ block: 'nearest' });
  }, [focus]);
  const nameError = errors.name;
  const capacityError = errors.capacity && !capacityEdited && !room.updated_at && !room.capacity
    ? 'capacityRequired' : errors.capacity;
  const capacity = Math.trunc(Number(room.capacity) || 0);
  const capacityId = fieldId + '-capacity';
  const capacityErrorId = fieldId + '-capacity-error';
  const nameErrorId = fieldId + '-name-error';
  const nameLabel = t('admin.roomName');
  const decrease = t('admin.decreaseCapacity');
  const increase = t('admin.increaseCapacity');
  const action = t(room.updated_at ? 'admin.deleteRoom' : 'admin.removeRoom');
  const actionLabel = room.updated_at && room.name.trim() ? t('admin.deleteNamedRoom', { name: room.name.trim() }) : action;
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
        onChange={event => edit({ name: event.target.value })} />
      <FieldError id={nameErrorId} message={nameError && t(`admin.${nameError}`)} />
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
      <FieldError id={capacityErrorId} message={capacityError && t(`admin.${capacityError}`, { min: MIN_ROOM_CAPACITY, max: MAX_ROOM_CAPACITY })} />
    </td>
    <td><button type="button" disabled={busy || lastRoom} title={lastRoom ? t('admin.lastRoom') : action}
      className="icon room-remove" aria-label={actionLabel} onClick={remove}>
      <Trash strokeWidth={2.25} aria-hidden="true" />
    </button></td>
  </tr>;
}

function DeleteRoom({ room, busy, close, confirm }: {
  room: Room; busy: boolean; close: () => void; confirm: () => Promise<RoomDeletionError | undefined>;
}) {
  const { t } = useTranslation();
  const [error, setError] = useState<RoomDeletionError>();

  return <Modal title={t('admin.deleteRoom')} onClose={close} busy={busy} className="panel confirmation-modal">
    <div className="confirmation-content">
      <div className="confirmation-details space-y-4">
        <p>{t('admin.deleteRoomHint', { name: room.name })}</p>
        {error && <p role="alert">{t(`admin.${error}`)}</p>}
      </div>
      <div className="confirmation-actions">
        <button type="button" className="btn" autoFocus disabled={busy} onClick={close}>{t('common.cancel')}</button>
        <button type="button" className="btn danger" disabled={busy || error === 'stale' || error === 'lastRoom'} onClick={async () => {
          setError(undefined);
          const failure = await confirm();
          if (failure) setError(failure);
        }}>{t(busy ? 'admin.deletingRoom' : 'admin.deleteRoom')}</button>
      </div>
    </div>
  </Modal>;
}
