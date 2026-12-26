import { BookingError } from '../i18n/errors';
import { DateTime } from 'luxon';

export function workingDay(date: DateTime, weekdays: number[], direction: 1 | -1 = 1) {
  for (let offset = 0; offset < 7; offset++) {
    const candidate = date.plus({ days: offset * direction });
    if (weekdays.includes(candidate.weekday)) return candidate;
  }
  throw new Error('Invalid office calendar.');
}

export function getDateLabel(date: DateTime, today: DateTime) {
  if (date.hasSame(today, 'day')) return 'today';
  if (date.hasSame(today.plus({ days: 1 }), 'day')) return 'tomorrow';
  return '';
}

export function bookingInstant(date: string, time: string, zone: string) {
  const local = DateTime.fromISO(date + 'T' + time, { zone });
  if (!local.isValid || (time !== '24:00' && local.toFormat('HH:mm') !== time)) {
    throw new BookingError('time');
  }
  return local.toUTC().toISO();
}
