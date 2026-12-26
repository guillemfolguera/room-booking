import { BookingError, ErrorKey } from '../i18n/errors';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DateTime } from 'luxon';
import { supabase } from '../lib/supabase';
import { Booking, BookingInput, CalendarData, Office, RoomInfo } from '../types/booking';
import { bookingInstant } from '../utils/dateUtils';

interface CalendarResponse {
  calendar_topic: string;
  office: Office;
  rooms: RoomInfo[];
  bookings: {
    id: string;
    updated_at: string;
    room_id: string;
    user_name: string;
    meeting_name: string | null;
    starts_at: string;
    ends_at: string;
  }[];
}

function readCalendar({ office, rooms, bookings }: CalendarResponse): CalendarData {
  const zone = office.timezone;
  if (!DateTime.now().setZone(zone).isValid || !office.working_days.length) {
    throw new Error('Invalid office settings.');
  }
  return {
    office,
    rooms,
    bookings: bookings.map(row => {
      const start = DateTime.fromISO(row.starts_at, { zone });
      const end = DateTime.fromISO(row.ends_at, { zone });
      return {
        id: row.id,
        updatedAt: row.updated_at,
        room: row.room_id,
        userName: row.user_name,
        meetingName: row.meeting_name ?? undefined,
        date: start.toFormat('yyyy-MM-dd'),
        startTime: start.toFormat('HH:mm'),
        endTime: end.hasSame(start, 'day') ? end.toFormat('HH:mm') : '24:00',
      };
    }),
  };
}

export function useBookings(token: string) {
  const [calendar, setCalendar] = useState<CalendarData & { topic: string }>();
  const [disconnected, setDisconnected] = useState(false);
  const topic = calendar?.topic;
  const [error, setError] = useState<ErrorKey>();
  const request = useRef<AbortController>();

  const refresh = useCallback(async () => {
    if (!supabase || !token) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    // Include a day on either side until we know the office time zone.
    const today = DateTime.utc().startOf('day');
    try {
      const result = await supabase.rpc('get_calendar', {
        p_token: token,
        p_from: today.minus({ days: 8 }).toISO(),
        p_until: today.plus({ days: 16 }).toISO(),
      }).abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      if (result.error?.code === '42501') {
        setCalendar(undefined);
        setError('link');
        return;
      }
      if (result.error) throw result.error;
      const response: CalendarResponse = result.data;
      setCalendar({ ...readCalendar(response), topic: response.calendar_topic });
      setError(undefined);
    } catch {
      if (!controller.signal.aborted) setError('refresh');
    } finally {
      if (request.current === controller) request.current = undefined;
    }
  }, [token]);

  useEffect(() => {
    if (!token || !supabase) return;
    const refreshVisible = () => {
      if (!document.hidden) void refresh();
    };
    void refresh();
    window.addEventListener('online', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      request.current?.abort();
      window.removeEventListener('online', refreshVisible);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [refresh, token]);

  useEffect(() => {
    const client = supabase;
    if (!client || !topic) return;
    let active = true;
    const channel = client.channel(topic, { config: { private: true } });
    channel.on('broadcast', { event: 'calendar_changed' }, () => {
      if (active) void refresh();
    }).subscribe(status => {
      if (!active) return;
      setDisconnected(status !== 'SUBSCRIBED');
      // Close the gap between the initial read and joining, including reconnects.
      if (status === 'SUBSCRIBED') void refresh();
    });

    return () => {
      active = false;
      void client.removeChannel(channel);
    };
  }, [topic, refresh]);

  // Advance the query window at office midnight even on a quiet calendar.
  const timezone = calendar?.office.timezone;
  useEffect(() => {
    if (!timezone) return;
    let timer: number;
    function scheduleMidnight() {
      const now = DateTime.now().setZone(timezone);
      const next = now.plus({ days: 1 }).startOf('day');
      timer = window.setTimeout(() => {
        void refresh();
        scheduleMidnight();
      }, next.toMillis() - now.toMillis() + 100);
    }
    scheduleMidnight();
    return () => clearTimeout(timer);
  }, [timezone, refresh]);

  async function saveBooking(booking: BookingInput, original?: Booking) {
    if (!supabase || !calendar) throw new BookingError('unavailable');
    const zone = calendar.office.timezone;
    const { error } = await supabase.rpc('save_booking', {
      p_token: token,
      p_booking_id: original?.id ?? null,
      p_expected_updated_at: original?.updatedAt ?? null,
      p_room_id: booking.room,
      p_user_name: booking.userName,
      p_meeting_name: booking.meetingName ?? null,
      p_starts_at: bookingInstant(booking.date, booking.startTime, zone),
      p_ends_at: bookingInstant(booking.date, booking.endTime, zone),
    });
    await refresh();
    if (error?.code === 'PT409') throw new BookingError('changed');
    if (error?.code === '23P01') throw new BookingError('overlap');
    if (error) throw new BookingError('save');
  }

  async function archiveBooking(booking: Booking) {
    if (!supabase) throw new BookingError('unavailable');
    const { error } = await supabase.rpc('archive_booking', {
      p_token: token,
      p_booking_id: booking.id,
      p_expected_updated_at: booking.updatedAt,
    });
    await refresh();
    if (error?.code === 'PT409') throw new BookingError('changed');
    if (error) throw new BookingError('archive');
  }

  return { calendar, error, disconnected, refresh, saveBooking, archiveBooking };
}
