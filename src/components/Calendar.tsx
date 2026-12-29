import { useTranslation } from 'react-i18next';
import { BookingError, ErrorKey } from '../i18n/errors';
import React, { useState, useEffect, useLayoutEffect } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { DateTime } from 'luxon';
import { Booking, BookingInput, CalendarData } from '../types/booking';
import { generateTimeSlots, timeToMinutes, minutesToTime, formatTimeLabel } from '../utils/timeUtils';
import { workingDay, getDateLabel } from '../utils/dateUtils';
import { BookingModal } from './BookingModal';
import { BookingDetailsModal } from './BookingDetailsModal';
import { Toast } from './Toast';

// A multiple of four keeps row boundaries on whole device pixels at 125% zoom.
const SLOT_HEIGHT_PX = 16;

const HOUR_CELL_CLASS =
  'px-1 min-w-20 md:min-w-28 text-xs text-gray-600 bg-gray-50 [border-bottom-style:hidden] md:[border-bottom-style:none] md:border-r md:border-gray-200 text-center align-middle sticky left-0 z-20 md:relative md:z-auto';

// Paint inside the sticky cell to keep booking chips underneath it on mobile.
const StickyHourCellBackground = () => (
  <div
    aria-hidden="true"
    className="absolute -left-4 right-0 inset-y-0 -z-10 bg-gray-50 border-r border-gray-200 border-b border-gray-300 md:hidden"
  />
);

// Height of the little "now" time badge that rides on the current-time line.
// Needed as a number (not just a CSS line-height) so the badge can be pulled
// up by half its height to sit centred on that line - see the indicator below.
const TIME_BADGE_HEIGHT_PX = 16;

const CHIP_RADIUS_PX = 10;

const TRANSPARENT_DRAG_IMAGE = (() => {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  return canvas;
})();

// How far the hour column's backdrop reaches past its own left edge. Anything
// beyond the scroll container's edge is clipped away, so this is free; it only
// has to be comfortably more than any offset the sticky box might pick up.
const HOUR_COLUMN_OVERHANG_PX = 240;

const StickyHourColumnBackdrop: React.FC = () => {
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    const measure = () => {
      const table = document.querySelector<HTMLTableElement>('table');
      const cell = document.querySelector<HTMLElement>('td.sticky');
      if (!table || !cell) return;
      setBox({ width: cell.getBoundingClientRect().width, height: table.offsetHeight });
    };

    measure();
    window.addEventListener('resize', measure);

    const observer = new MutationObserver(measure);
    const container = document.querySelector('.h-full.overflow-auto');
    if (container) observer.observe(container, { childList: true, subtree: true });

    return () => {
      window.removeEventListener('resize', measure);
      observer.disconnect();
    };
  }, []);

  if (!box) return null;

  return (
    // h-0 so the band takes no room in the flow and can't push the table down;
    // the painted box hangs out of it.
    <div className="sticky left-0 z-20 h-0 md:hidden">
      <div
        aria-hidden="true"
        className="absolute top-0 bg-gray-50"
        style={{
          left: `-${HOUR_COLUMN_OVERHANG_PX}px`,
          width: `${box.width + HOUR_COLUMN_OVERHANG_PX}px`,
          height: `${box.height}px`,
        }}
      />
    </div>
  );
};

const CurrentTimeIndicator: React.FC<{ currentDate: DateTime }> = ({ currentDate }) => {
  const [currentTime, setCurrentTime] = useState(() => DateTime.now());
  const [lineWidth, setLineWidth] = useState('100%');
  const [topPosition, setTopPosition] = useState<number | null>(null);
  // The line's rendered thickness, snapped (like topPosition) to a whole
  // DEVICE pixel - see the snapping comment in updatePosition below for why
  // a whole CSS pixel isn't actually enough on a scaled display.
  const [lineHeight, setLineHeight] = useState(2);

  useEffect(() => {
    const updateTime = () => {
      setCurrentTime(DateTime.now());
    };

    // Update immediately
    updateTime();

    const now = new Date();
    const msUntilNextMinute = 60000 - (now.getSeconds() * 1000 + now.getMilliseconds());

    let interval: ReturnType<typeof setInterval> | undefined;
    const timeout = setTimeout(() => {
      updateTime();
      interval = setInterval(updateTime, 60000);
    }, msUntilNextMinute);

    return () => {
      clearTimeout(timeout);
      if (interval) clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const updatePosition = () => {
      const container = document.querySelector<HTMLElement>('.h-full.overflow-auto');
      const table = document.querySelector<HTMLTableElement>('table');
      if (!container || !table) return;

      setLineWidth(`${table.scrollWidth}px`);

      const localTime = currentTime.setZone(currentDate.zone);
      const hour = localTime.hour;
      const minute = localTime.minute;
      const bucketMinute = Math.floor(minute / 15) * 15;
      const bucketTime = `${hour.toString().padStart(2, '0')}:${bucketMinute.toString().padStart(2, '0')}`;
      const row = table.querySelector<HTMLElement>(`tr[data-time="${bucketTime}"]`);
      if (!row) {
        setTopPosition(null);
        return;
      }

      const containerRect = container.getBoundingClientRect();
      const rowRect = row.getBoundingClientRect();
      const rowTopInContent = rowRect.top - containerRect.top + container.scrollTop;
      const fraction = (minute - bucketMinute) / 15;
      const rawTop = rowTopInContent + fraction * rowRect.height;

      const dpr = window.devicePixelRatio || 1;
      setTopPosition(Math.round(rawTop * dpr) / dpr);
      setLineHeight(Math.max(1, Math.round(2 * dpr)) / dpr);
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);

    const observer = new MutationObserver(updatePosition);
    const tableContainer = document.querySelector('.h-full.overflow-auto');
    if (tableContainer) {
      observer.observe(tableContainer, { childList: true, subtree: true });
    }

    return () => {
      window.removeEventListener('resize', updatePosition);
      observer.disconnect();
    };
  }, [currentTime, currentDate]);

  // Only show indicator if we're viewing today
  const isToday = currentTime.setZone(currentDate.zone).hasSame(currentDate, 'day');

  if (!isToday || topPosition === null) return null;

  return (
    <div
      className="absolute z-30 pointer-events-none"
      style={{
        top: `${topPosition}px`,
        transform: 'translateY(-50%)',
        height: `${lineHeight}px`,
        width: lineWidth,
        backgroundColor: 'var(--mint)',
        boxShadow: '0 0 2px rgb(var(--mint-rgb) / 0.5)'
      }}
    >
      {/* Small time indicator on the left - same green as the today/tomorrow
          badge. `sticky left-0` parks it against the left edge of the visible
          area while the grid is scrolled sideways (the same trick the Time
          column's cells use), instead of sliding out of view with the content
          as an absolutely positioned badge did. Sticky only works on an
          in-flow box, so it's a block with a fit-content width, and the
          vertical centring on the line is done with a negative margin rather
          than a `top` offset - `top` on a sticky element would make it stick
          vertically too. */}
      <div
        className="sticky left-0 w-fit text-xs rounded"
        style={{
          marginTop: `${(lineHeight - TIME_BADGE_HEIGHT_PX) / 2}px`,
          backgroundColor: 'var(--mint)',
          color: 'var(--primary)',
          fontSize: '10px',
          lineHeight: `${TIME_BADGE_HEIGHT_PX}px`,
          paddingLeft: '8px',
          paddingRight: '8px'
        }}
      >
        {currentTime.setZone(currentDate.zone).toFormat('HH:mm')}
      </div>
    </div>
  );
};

interface CalendarProps extends CalendarData {
  saveBooking: (booking: BookingInput, original?: Booking) => Promise<void>;
  archiveBooking: (booking: Booking) => Promise<void>;
}

export const Calendar = ({ office, rooms, bookings, saveBooking, archiveBooking }: CalendarProps) => {
  const { t, i18n } = useTranslation();
  const { timezone, working_days: weekdays } = office;
  const opening = Math.ceil(timeToMinutes(office.opening_time) / 15) * 15;
  const closing = Math.floor(timeToMinutes(office.closing_time) / 15) * 15;
  const [today, setToday] = useState(() => DateTime.now().setZone(timezone).startOf('day'));
  const [currentDate, setCurrentDate] = useState(() => workingDay(today, weekdays));
  const [selectedSlot, setSelectedSlot] = useState<{
    room: string;
    time: string;
    date: string;
  } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedBooking = bookings.find(booking => booking.id === selectedId);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const latestBooking = editingBooking && bookings.find(item => item.id === editingBooking.id);
  const staleEdit = !!editingBooking && latestBooking?.updatedAt !== editingBooking.updatedAt;
  const [draggedBooking, setDraggedBooking] = useState<Booking | null>(null);
  const [dragGrabOffsetMin, setDragGrabOffsetMin] = useState(0);
  const [dragOverSlot, setDragOverSlot] = useState<{room: string; time: string} | null>(null);
  const [saveError, setSaveError] = useState<ErrorKey>();
  const [toastMessage, setToastMessage] = useState<'updated' | 'created' | 'cancelled' | null>(null);

  const timeSlots = generateTimeSlots(opening, closing);
  const dateLabel = getDateLabel(currentDate, today);
  const previous = workingDay(currentDate.minus({ days: 1 }), weekdays, -1);
  const next = workingDay(currentDate.plus({ days: 1 }), weekdays);
  const isAtMinDate = previous < today.minus({ days: 7 });
  const isAtMaxDate = next > today.plus({ days: 14 });
  const dateStr = currentDate.toFormat('yyyy-MM-dd');
  const dailyBookings = bookings.filter(booking => booking.date === dateStr);
  const visibleSlots = new Map<string, Booking>();
  for (const booking of dailyBookings) {
    const start = Math.max(opening, timeToMinutes(booking.startTime));
    const end = Math.min(closing, timeToMinutes(booking.endTime));
    for (let minute = Math.floor(start / 15) * 15; minute < end; minute += 15) {
      visibleSlots.set(booking.room + ':' + minutesToTime(minute), booking);
    }
  }

  const bookingAt = (room: string, time: string) =>
    visibleSlots.get(room + ':' + time);

  const hasConflict = (date: string, room: string, start: string, end: string, exclude?: string) =>
    bookings.some(item => item.id !== exclude && item.date === date && item.room === room &&
      item.startTime < end && item.endTime > start);

  useEffect(() => {
    const followClock = () => {
      const now = DateTime.now().setZone(timezone).startOf('day');
      if (now.equals(today)) return;
      setToday(now);
      setCurrentDate(current => current.equals(today) || current < now.minus({ days: 7 })
        ? workingDay(now, weekdays) : current);
    };
    const timer = setInterval(followClock, 60000);
    document.addEventListener('visibilitychange', followClock);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', followClock);
    };
  }, [today, timezone, weekdays]);

  useLayoutEffect(() => {
    const container = document.querySelector<HTMLElement>('.h-full.overflow-auto');
    const table = document.querySelector<HTMLTableElement>('table');
    if (!container || !table) return;

    const now = DateTime.now().setZone(timezone);
    if (!currentDate.hasSame(now, 'day')) {
      container.scrollTop = 0;
      return;
    }

    const targetTime = minutesToTime(Math.min(closing - 15, Math.max(opening, (now.hour - 2) * 60)));
    const row = table.querySelector<HTMLElement>(`tr[data-time="${targetTime}"]`);
    if (!row) return;

    const containerRect = container.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    container.scrollTop = rowRect.top - containerRect.top + container.scrollTop;
  }, [currentDate, timezone, opening, closing]);

  const handleSlotClick = (room: string, time: string, date: string) => {
    // Don't open the modal while dragging
    if (draggedBooking) return;

    const booking = bookingAt(room, time);

    if (booking) {
      setSelectedId(booking.id);
    } else {
      setSelectedSlot({ room, time, date });
      setEditingBooking(null);
    }
  };

  const handleDragStart = (e: React.DragEvent, booking: Booking) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const grabbedSlot = Math.max(0, Math.floor((e.clientY - rect.top) / SLOT_HEIGHT_PX));
    setDragGrabOffsetMin(grabbedSlot * 15);
    setDraggedBooking(booking);
    e.dataTransfer.effectAllowed = 'move';
    // Hide the native drag ghost so the booking isn't shown twice (see
    // TRANSPARENT_DRAG_IMAGE) - the in-grid preview is the feedback instead.
    if (TRANSPARENT_DRAG_IMAGE) {
      e.dataTransfer.setDragImage(TRANSPARENT_DRAG_IMAGE, 0, 0);
    }
  };

  const handleDragEnd = () => {
    setDraggedBooking(null);
    setDragOverSlot(null);
  };

  const slotTimeFromPointer = (e: React.DragEvent, startTime: string, rowsSpanned: number) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const slotIndex = Math.min(
      Math.max(Math.floor((e.clientY - rect.top) / SLOT_HEIGHT_PX), 0),
      rowsSpanned - 1
    );
    return minutesToTime(timeToMinutes(startTime) + slotIndex * 15);
  };

  // Where the dragged booking would start if dropped with the pointer over
  // `pointerTime` - i.e. the pointer's slot minus wherever inside the booking
  // it was grabbed, clamped to the start of the day.
  const targetStartMinutes = (pointerTime: string) =>
    Math.max(timeToMinutes(pointerTime) - dragGrabOffsetMin, opening);

  const updateDropTarget = (e: React.DragEvent, room: string, pointerTime: string) => {
    e.preventDefault();

    if (!draggedBooking) return;

    const duration = timeToMinutes(draggedBooking.endTime) - timeToMinutes(draggedBooking.startTime);
    const newStartMinutes = targetStartMinutes(pointerTime);
    const newEndMinutes = newStartMinutes + duration;
    const newStartTime = minutesToTime(newStartMinutes);

    const fits =
      newEndMinutes <= closing &&
      !hasConflict(dateStr, room, newStartTime, minutesToTime(newEndMinutes), draggedBooking.id);

    if (!fits) {
      e.dataTransfer.dropEffect = 'none';
      setDragOverSlot(null);
      return;
    }

    e.dataTransfer.dropEffect = 'move';
    setDragOverSlot({ room, time: newStartTime });
  };

  const handleCalendarDragLeave = (e: React.DragEvent) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const outside =
      e.clientX < rect.left || e.clientX > rect.right ||
      e.clientY < rect.top || e.clientY > rect.bottom;
    if (outside) setDragOverSlot(null);
  };

  const handleDrop = async (e: React.DragEvent, room: string, pointerTime: string) => {
    e.preventDefault();

    if (!draggedBooking) return;
    setSaveError(undefined);
    const booking = draggedBooking;
    const newStartMinutes = targetStartMinutes(pointerTime);
    setDraggedBooking(null);
    setDragOverSlot(null);

    const duration = timeToMinutes(booking.endTime) - timeToMinutes(booking.startTime);
    const newStartTime = minutesToTime(newStartMinutes);
    const newEndMinutes = newStartMinutes + duration;

    if (newEndMinutes > closing) {
      setSaveError('hours');
      return;
    }
    const newEndTime = minutesToTime(newEndMinutes);

    // Check for conflicts (excluding the booking being moved)
    if (hasConflict(dateStr, room, newStartTime, newEndTime, booking.id)) {
      setSaveError('overlap');
      return;
    }

    try {
      await saveBooking({
        ...booking,
        room,
        startTime: newStartTime,
        endTime: newEndTime
      }, booking);
    } catch (error) {
      setSaveError(error instanceof BookingError ? error.key : 'move');
    }
  };

  const handleSaveBooking = async (bookingData: BookingInput) => {
    setSaveError(undefined);
    await saveBooking(bookingData, editingBooking ?? undefined);
    setToastMessage(editingBooking ? 'updated' : 'created');
  };

  const handleArchiveBooking = async (booking: Booking) => {
    await archiveBooking(booking);
    setToastMessage('cancelled');
  };

  const handleEditBooking = (booking: Booking) => {
    setEditingBooking(booking);
    setSelectedSlot({ room: booking.room, time: booking.startTime, date: booking.date });
  };

  const handlePreviousDay = () => {
    if (isAtMinDate) return;
    setCurrentDate(previous);
  };

  const handleNextDay = () => {
    if (isAtMaxDate) return;
    setCurrentDate(next);
  };

  // The drop preview covers the booking's whole duration, not just its first
  // slot, so you can see exactly the block of time it would take up.
  const dropPreviewRange = (room: string) => {
    if (!dragOverSlot || !draggedBooking || dragOverSlot.room !== room) return null;
    const start = timeToMinutes(dragOverSlot.time);
    const duration = timeToMinutes(draggedBooking.endTime) - timeToMinutes(draggedBooking.startTime);
    return { start, end: start + duration };
  };

  // The preview is drawn piece by piece (one per table cell it covers), so only
  // the outermost corners get rounded - otherwise every 15-min piece would look
  // like its own separate pill instead of one continuous block.
  const previewCorners = (range: { start: number; end: number }, fromMin: number, toMin: number) => {
    const top = fromMin <= range.start ? CHIP_RADIUS_PX : 0;
    const bottom = toMin >= range.end ? CHIP_RADIUS_PX : 0;
    return `${top}px ${top}px ${bottom}px ${bottom}px`;
  };

  return (
    <div className="gap-4 flex flex-col flex-1 min-h-0">
      {saveError && (
        <div className="shrink-0 bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded mb-4">
          {t(`errors.${saveError}`)}
          <button
            aria-label={t('common.close')}
            onClick={() => setSaveError(undefined)}
            className="ml-2 text-red-500 hover:text-red-700"
          >
            ✕
          </button>
        </div>
      )}
      {/* Day selector */}
      <div className="shrink-0 flex items-center justify-center gap-2 sm:gap-4 py-2 sm:py-4">
        <button
          aria-label={t('calendar.previous')}
          onClick={handlePreviousDay}
          disabled={isAtMinDate}
          className="p-1 sm:p-2 rounded-full transition-colors disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent hover:bg-gray-100"
        >
          <ChevronLeft size={16} className="text-gray-600 sm:w-5 sm:h-5" />
        </button>
        <h2 className="flex flex-wrap justify-center items-center gap-1 sm:gap-3 w-full max-w-sm text-center text-sm sm:text-base md:text-lg font-medium text-gray-900">
          <span>{currentDate.setLocale(i18n.resolvedLanguage ?? 'en').toLocaleString(DateTime.DATE_HUGE)}</span>
          {dateLabel && (
            <span className="px-2 py-0.5 rounded-full text-xs bg-[var(--mint)] text-[var(--primary)]">
              {t(dateLabel === 'today' ? 'calendar.today' : 'calendar.tomorrow')}
            </span>
          )}
        </h2>
        <button
          aria-label={t('calendar.next')}
          onClick={handleNextDay}
          disabled={isAtMaxDate}
          className="p-1 sm:p-2 rounded-full transition-colors disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent hover:bg-gray-100"
        >
          <ChevronRight size={16} className="text-gray-600 sm:w-5 sm:h-5" />
        </button>
      </div>

      {/* Calendar */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden flex-1 min-h-0">
        <div
          className="h-full overflow-auto relative"
          style={{ scrollbarGutter: 'stable', transform: 'translateZ(0)' }}
          onDragLeave={handleCalendarDragLeave}
        >
          <CurrentTimeIndicator currentDate={currentDate} />
          <StickyHourColumnBackdrop />
          <table className="w-full border-collapse md:table-fixed" style={{ minWidth: `${80 + rooms.length * 140}px` }}>
            <colgroup>
              <col className="w-20 md:w-28" />
              {rooms.map(room => (
                <col key={room.id} className="w-36 md:w-auto" />
              ))}
            </colgroup>

            <thead className="sticky top-0 z-30 bg-gray-50 border-b border-gray-200 shadow-sm">
              <tr>
                <th className="px-2 py-3 text-sm font-medium text-gray-600 border-r border-gray-200 text-center bg-gray-50 sticky left-0 z-40 md:static md:z-30">
                  {t('calendar.time')}
                </th>
                {rooms.map((room, index) => (
                  <th key={room.id} className={`px-3 py-3 text-sm font-medium text-gray-900 text-center bg-gray-50 ${index < rooms.length - 1 ? 'border-r border-gray-200' : ''}`}>
                    {room.name}
                    <div className="text-xs font-normal text-gray-500 mt-0">{t('calendar.capacity', { count: room.capacity })}</div>
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {(() => {
                // Ensure we're using the correct local date

                return timeSlots.map((slot, slotIndex) => {
                  // Show hour label only for the first slot of each hour (minute === 0) and span 2 rows (30 minutes)
                  const showHourLabel = slot.minute === 0 || slotIndex === 0;
                  const hourLabel = formatTimeLabel(slot.time);
                  const hourRows = Math.min((60 - slot.minute) / 15, timeSlots.length - slotIndex);

                  const isBeforeHourBoundary = slot.minute === 45 && slotIndex < timeSlots.length - 1;
                  const borderClass = isBeforeHourBoundary ? 'border-b border-gray-300' : '';

                  return (
                    <tr key={slot.time} data-time={slot.time} className={borderClass} style={{ height: `${SLOT_HEIGHT_PX}px` }}>
                      {showHourLabel && (
                        <td
                          className={HOUR_CELL_CLASS}
                          style={{ height: `${SLOT_HEIGHT_PX * hourRows}px` }}
                          rowSpan={hourRows}
                        >
                          <StickyHourCellBackground />
                          {/* Kept in the hour's top half, where it sat when the
                              cell only spanned the first half hour, so it still
                              reads alongside its own hour line rather than
                              drifting to the middle of the block. */}
                          <span
                            className="absolute inset-x-0 top-0 flex items-center justify-center"
                            style={{ height: `${SLOT_HEIGHT_PX * 2}px` }}
                          >
                            {hourLabel}
                          </span>
                        </td>
                      )}
                      {rooms.map(({ id: room, name }, roomIndex) => {
                        const preview = dropPreviewRange(room);
                        const slotMinutes = timeToMinutes(slot.time);
                        const isHighlighted =
                          !!preview && slotMinutes >= preview.start && slotMinutes < preview.end;

                        const booking = bookingAt(room, slot.time);

                        // If there's a booking starting at this exact time, render the booking cell
                        if (booking && (slotIndex === 0 || bookingAt(room, timeSlots[slotIndex - 1].time) !== booking)) {
                          const startMinutes = timeToMinutes(booking.startTime);
                          const endMinutes = timeToMinutes(booking.endTime);
                          const durationMinutes = endMinutes - startMinutes;
                          const rowsSpanned = Math.ceil((Math.min(closing, endMinutes) - slotMinutes) / 15);

                          const bookingHeightPx = rowsSpanned * SLOT_HEIGHT_PX;

                          // Meeting name takes priority over the person's name; only show
                          // the name when no meeting name was given.
                          const title = booking.meetingName || booking.userName;
                          // A 15-minute booking only has room for one line: title + start
                          // time. Anything longer shows the full range on its own line
                          // below the title (à la Google Calendar).
                          const isShort = durationMinutes <= 15;
                          const isDragging = draggedBooking?.id === booking.id;
                          const endsOnHour = booking.endTime.endsWith(':00');

                          // The part (if any) of the drop preview that falls inside this
                          // cell, so a drop onto the rows this cell spans over can still be
                          // previewed - those rows have no <td> of their own to highlight.
                          const previewFrom = preview ? Math.max(preview.start, startMinutes) : 0;
                          const previewTo = preview ? Math.min(preview.end, endMinutes) : 0;
                          const previewBand = preview && previewTo > previewFrom
                            ? {
                                top: ((previewFrom - startMinutes) / 15) * SLOT_HEIGHT_PX,
                                height: ((previewTo - previewFrom) / 15) * SLOT_HEIGHT_PX,
                                borderRadius: previewCorners(preview, previewFrom, previewTo)
                              }
                            : null;

                          return (
                            <td
                              key={room}
                              rowSpan={rowsSpanned}
                              className={`text-white hover:opacity-80 cursor-pointer transition-colors text-xs text-center font-medium relative overflow-hidden p-0 ${roomIndex < rooms.length - 1 ? 'border-r border-gray-200' : ''}`}
                              style={{
                                height: `${bookingHeightPx}px`,
                                ...(isDragging ? { opacity: 0.5 } : {})
                              }}
                              draggable
                              onDragStart={(e) => handleDragStart(e, booking)}
                              onDragEnd={handleDragEnd}
                              onDragEnter={(e) => updateDropTarget(e, room, slotTimeFromPointer(e, slot.time, rowsSpanned))}
                              onDragOver={(e) => updateDropTarget(e, room, slotTimeFromPointer(e, slot.time, rowsSpanned))}
                              onDrop={(e) => handleDrop(e, room, slotTimeFromPointer(e, slot.time, rowsSpanned))}
                              onClick={() => handleSlotClick(room, slot.time, dateStr)}
                              title={`${booking.userName}${booking.meetingName ? ' - ' + booking.meetingName : ''} (${booking.startTime}-${booking.endTime})`}
                            >
                              {/* The chip stops short of the cell's bottom edge so a
                                  hairline gap shows between back-to-back bookings - 2px
                                  normally, 1px when this booking ends exactly on the hour
                                  (see `endsOnHour` above), so every gap reads as the same
                                  width once the hour-line border is added in. The cell
                                  itself is left transparent (no bg-white) rather than
                                  painted white, so that gap doesn't render as an opaque
                                  white patch when the native drag "ghost" image overlaps
                                  other content while dragging. Being absolutely positioned,
                                  shrinking the chip cannot affect the row height. */}
                              {/* `booking-chip-enter` scales the chip up as it appears (see
                                  index.css). A CSS animation only starts when the element
                                  enters the DOM or when the class is first put on it, so what
                                  gets animated depends entirely on how React reconciles this
                                  div - hence the key.

                                  Without it, this div is matched by position: the row is keyed
                                  by time and the cell by room, both fixed, so React would reuse
                                  the very same DOM node when one booking replaces another in
                                  the same slot (changing day, mainly). The class was already
                                  there, nothing would change, and those bookings - only the
                                  ones whose slot happened to be taken on both days - would
                                  appear without animating while every other one animated.

                                  Keying by booking id ties the element's identity to the
                                  booking itself: a different booking is a different element, so
                                  it mounts and animates. The same booking staying put keeps its
                                  node, which is what stops the chips from re-animating on every
                                  unrelated re-render (hovering, or dragging another booking
                                  across the grid). */}
                              <div
                                key={booking.id}
                                className={`booking-chip-enter absolute inset-x-0 top-0 ${endsOnHour ? 'bottom-px' : 'bottom-[2px]'} flex flex-col items-center justify-center overflow-hidden px-2`}
                                style={{ backgroundColor: 'var(--primary)', borderRadius: `${CHIP_RADIUS_PX}px` }}
                              >
                                {isShort ? (
                                  <div className="truncate whitespace-nowrap overflow-hidden text-ellipsis text-xs leading-tight max-w-full">
                                    <span className="font-bold">{title}</span>
                                    <span className="font-normal">, {formatTimeLabel(booking.startTime)}</span>
                                  </div>
                                ) : (
                                  <>
                                    <div className="truncate whitespace-nowrap overflow-hidden text-ellipsis text-xs font-bold leading-tight max-w-full">
                                      {title}
                                    </div>
                                    <div className="truncate whitespace-nowrap overflow-hidden text-ellipsis text-xs font-normal leading-tight max-w-full">
                                      {formatTimeLabel(booking.startTime)} - {formatTimeLabel(booking.endTime)}
                                    </div>
                                  </>
                                )}
                              </div>
                              {previewBand && (
                                <div
                                  className="absolute inset-x-0 pointer-events-none"
                                  style={{
                                    top: `${previewBand.top}px`,
                                    height: `${previewBand.height}px`,
                                    backgroundColor: 'rgba(255, 255, 255, 0.45)',
                                    borderRadius: previewBand.borderRadius
                                  }}
                                ></div>
                              )}
                            </td>
                          );
                        }

                        // If this slot is occupied by a booking but it's not the start time, skip rendering (covered by rowSpan)
                        if (booking) {
                          return null;
                        }

                        return (
                          <td
                            key={room}
                            className={`cursor-pointer text-xs text-center overflow-hidden relative ${roomIndex < rooms.length - 1 ? 'border-r border-gray-200' : ''}`}
                            style={{ height: `${SLOT_HEIGHT_PX}px` }}
                            onDragEnter={(e) => updateDropTarget(e, room, slot.time)}
                            onDragOver={(e) => updateDropTarget(e, room, slot.time)}
                            onDrop={(e) => handleDrop(e, room, slot.time)}
                            onClick={() => handleSlotClick(room, slot.time, dateStr)}
                            title={`${name} - ${slot.time}`}
                          >
                            {/* Absolutely positioned (not h-full) because a percentage
                                height inside a table cell doesn't resolve reliably - it
                                came out short, leaving visible gaps between the pieces of
                                a multi-slot drop preview. inset-0 fills the cell exactly,
                                so consecutive pieces join into one continuous block.
                                Deliberately NO colour transition: the drop preview is
                                drawn piece by piece and only its outer corners are
                                rounded, so a cell leaving the preview would keep its
                                fading colour while its corners had already snapped back
                                to fully rounded - which flashed the block up as separate
                                pills for the length of the transition. */}
                            <div
                              className={`absolute inset-0 ${isHighlighted ? 'bg-blue-100' : 'hover:bg-gray-50'}`}
                              style={{
                                borderRadius: isHighlighted && preview
                                  ? previewCorners(preview, slotMinutes, slotMinutes + 15)
                                  : `${CHIP_RADIUS_PX}px`
                              }}
                            ></div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                });
              })()}
            </tbody>
          </table>
        </div>
      </div>

      {selectedSlot && (
        <BookingModal
          onClose={() => {
            setSelectedSlot(null);
            setEditingBooking(null);
          }}
          onSave={handleSaveBooking}
          initialData={selectedSlot}
          rooms={rooms}
          opening={opening}
          closing={closing}
          hasConflict={hasConflict}
          editingBooking={editingBooking}
          staleEdit={staleEdit}
        />
      )}

      {selectedBooking && (
        <BookingDetailsModal
          onClose={() => setSelectedId(null)}
          booking={selectedBooking}
          roomName={rooms.find(room => room.id === selectedBooking.room)?.name ?? ''}
          onArchive={handleArchiveBooking}
          onEdit={handleEditBooking}
        />
      )}

      <Toast message={toastMessage && t(`booking.${toastMessage}`)} onDismiss={() => setToastMessage(null)} />
    </div>
  );
};
