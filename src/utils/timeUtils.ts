export const timeToMinutes = (time: string): number => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

export const minutesToTime = (minutes: number): string => {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}`;
};

export function generateTimeSlots(opening: number, closing: number) {
  const slots = [];
  for (let start = opening; start < closing; start += 15) {
    slots.push({ time: minutesToTime(start), minute: start % 60 });
  }
  return slots;
}

export const formatTimeLabel = (time: string): string => {
  const [hourStr, minuteStr] = time.split(':');
  const hour = parseInt(hourStr, 10);
  return minuteStr === '00' ? `${hour}h` : `${hour}:${minuteStr}h`;
};
