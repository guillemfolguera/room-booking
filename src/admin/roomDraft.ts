import type { RoomInfo } from '../types/booking';

type SavedRoom = RoomInfo & { position: number; status: string; updated_at: string };
export const MIN_ROOM_CAPACITY = 1;
export const MAX_ROOM_CAPACITY = 99;

export type Room = Omit<SavedRoom, 'capacity' | 'updated_at'> & {
  capacity: string;
  updated_at?: string;
  nameEditOrder?: number;
};

export function draftRooms(rooms: SavedRoom[]): Room[] {
  return rooms.map(room => ({ ...room, capacity: String(room.capacity) }));
}

export function blankRoom(position: number): Room {
  return { id: crypto.randomUUID(), name: '', capacity: '', status: 'active', position };
}

export function roomNameKey(name: string) {
  return name.trim().toLowerCase();
}

export type RoomErrors = {
  name?: 'roomNameRequired' | 'duplicateRoomName';
  capacity?: 'capacityMinimum' | 'capacityMaximum' | 'capacityInvalid';
};

function validateCapacity(value: string, savedValue?: string): RoomErrors['capacity'] {
  const capacity = Number(value);
  if (capacity < MIN_ROOM_CAPACITY) return 'capacityMinimum';
  // Let administrators keep a larger capacity saved before the editor limit was added.
  if (capacity > MAX_ROOM_CAPACITY && value !== savedValue) return 'capacityMaximum';
  if (!/^\d+$/.test(value)) return 'capacityInvalid';
}

export function validateRooms(rooms: Room[], original?: Room[], shown?: ReadonlyMap<string, RoomErrors>) {
  // Saved names get priority, followed by the order in which draft names were entered.
  const active = rooms.filter(room => room.status === 'active')
    .sort((a, b) => (a.nameEditOrder ?? 0) - (b.nameEditOrder ?? 0));
  const claimedNames = new Set<string>();
  const errors = new Map<string, RoomErrors>();

  for (const room of active) {
    const name = roomNameKey(room.name);
    const savedCapacity = original?.find(saved => saved.id === room.id)?.capacity;
    const previous = shown?.get(room.id);
    const nameError: RoomErrors['name'] = !name ? 'roomNameRequired' : claimedNames.has(name) ? 'duplicateRoomName' : undefined;
    const capacityError = validateCapacity(room.capacity, savedCapacity);
    const error = {
      name: !shown || previous?.name ? nameError : undefined,
      capacity: !shown || previous?.capacity ? capacityError : undefined,
    };
    if (error.name || error.capacity) errors.set(room.id, error);
    claimedNames.add(name);
  }
  return errors;
}
