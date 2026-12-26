import { useTranslation } from 'react-i18next';
import { BookingError, ErrorKey } from '../i18n/errors';
import React, { useState, useEffect } from 'react';
import { X } from 'lucide-react';
import { Booking, BookingInput, RoomInfo } from '../types/booking';
import { timeToMinutes, minutesToTime, generateTimeSlots } from '../utils/timeUtils';
import { Dropdown } from './Dropdown';

interface BookingModalProps {
  onClose: () => void;
  onSave: (booking: BookingInput) => Promise<void>;
  opening: number;
  closing: number;
  initialData: {
    room: string;
    time: string;
    date: string;
  };
  rooms: RoomInfo[];
  hasConflict: (date: string, room: string, startTime: string, endTime: string, excludeId?: string) => boolean;
  staleEdit: boolean;
  editingBooking?: Booking | null;
}

export const BookingModal: React.FC<BookingModalProps> = ({
  onClose,
  onSave,
  initialData,
  rooms,
  opening,
  closing,
  hasConflict,
  staleEdit,
  editingBooking
}) => {
  const { t, i18n } = useTranslation();
  const [userName, setUserName] = useState(editingBooking?.userName ?? '');
  const [meetingName, setMeetingName] = useState(editingBooking?.meetingName ?? '');
  const [room, setRoom] = useState(initialData.room);
  const [startTime, setStartTime] = useState(initialData.time);
  const [endTime, setEndTime] = useState(editingBooking?.endTime ?? minutesToTime(Math.min(timeToMinutes(initialData.time) + 30, closing)));
  const [error, setError] = useState<ErrorKey>();
  const [saving, setSaving] = useState(false);

  const startSlots = generateTimeSlots(opening, closing);
  const allTimeSlots = [...startSlots, { time: minutesToTime(closing) }];

  // Keep the end time valid whenever the start time changes (e.g. picking a
  // later start time used to leave an end time before it, which made the
  // "end time" dropdown appear empty and the form impossible to submit).
  useEffect(() => {
    const startMinutes = timeToMinutes(startTime);
    const endMinutes = timeToMinutes(endTime);
    if (endMinutes <= startMinutes) {
      setEndTime(minutesToTime(Math.min(startMinutes + 30, closing)));
    }
  }, [startTime, endTime, closing]);

  const getEndTimeOptions = () => {
    const start = timeToMinutes(startTime);
    return allTimeSlots
      .map(({ time }) => ({ time, duration: timeToMinutes(time) - start }))
      .filter(({ time, duration }) => duration > 0 &&
        (duration <= 60 || duration % 30 === 0 || time === endTime));
  };

  const formatDuration = (minutes: number) => {
    const unit = minutes < 60 ? 'minute' : 'hour';
    const value = minutes < 60 ? minutes : minutes / 60;
    return new Intl.NumberFormat(i18n.resolvedLanguage, { style: 'unit', unit }).format(value);
  };

  const handleSave = async () => {
    setError(undefined);

    if (!userName.trim()) {
      setError('name');
      return;
    }

    const startMinutes = timeToMinutes(startTime);
    const endMinutes = timeToMinutes(endTime);

    if (endMinutes <= startMinutes) {
      setError('order');
      return;
    }

    if (startMinutes < opening || endMinutes > closing) {
      setError('hours');
      return;
    }

    const dateToUse = editingBooking ? editingBooking.date : initialData.date;
    const excludeId = editingBooking ? editingBooking.id : undefined;

    if (hasConflict(dateToUse, room, startTime, endTime, excludeId)) {
      setError('overlap');
      return;
    }

    setSaving(true);
    try {
      await onSave({
        room,
        userName: userName.trim(),
        meetingName: meetingName.trim() || undefined,
        startTime,
        endTime,
        date: dateToUse
      });
      onClose();
    } catch (error) {
      setError(error instanceof BookingError ? error.key : 'save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-2 sm:p-4">
      <div className="bg-white rounded-lg shadow-xl max-w-md w-full p-4 sm:p-6 max-h-screen overflow-y-auto">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-base sm:text-lg font-semibold text-gray-900">
            {t(editingBooking ? 'booking.edit' : 'booking.new')}
          </h2>
          <button
            aria-label={t('common.close')}
            disabled={saving}
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 transition-colors"
          >
            <X size={18} className="sm:w-5 sm:h-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              {t('booking.yourName')}
            </label>
            <input
              type="text"
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              placeholder={t('booking.yourName')}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm sm:text-base"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              {t('booking.optionalMeeting')}
            </label>
            <input
              type="text"
              value={meetingName}
              onChange={(e) => setMeetingName(e.target.value)}
              placeholder={t('booking.example')}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm sm:text-base"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {t('booking.start')}
              </label>
              <Dropdown
                label={t('booking.start')}
                value={startTime}
                onChange={setStartTime}
                options={startSlots
                  .map(slot => ({ value: slot.time, label: slot.time }))}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {t('booking.end')}
              </label>
              <Dropdown
                label={t('booking.end')}
                value={endTime}
                onChange={setEndTime}
                options={getEndTimeOptions().map(option => ({
                  value: option.time,
                  label: `${option.time} (${formatDuration(option.duration)})`
                }))}
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              {t('booking.room')}
            </label>
            <Dropdown
              label={t('booking.room')}
              value={room}
              onChange={setRoom}
              options={rooms.map(({ id, name, capacity }) => ({ value: id, label: `${name} (${t('calendar.capacity', { count: capacity })})` }))}
            />
          </div>

          {staleEdit && !saving && (
            <p role="alert" className="text-sm text-red-700">
              {t('errors.stale')}
            </p>
          )}
          {error && !staleEdit && (
            <div className="text-red-600 text-sm bg-red-50 p-2 sm:p-3 rounded-md">
              {t(`errors.${error}`)}
            </div>
          )}

          <div className="flex gap-3 pt-4">
            <button
              onClick={onClose}
              disabled={saving}
              className="flex-1 px-3 sm:px-4 py-2 text-gray-700 bg-gray-100 rounded-md hover:bg-gray-200 transition-colors text-sm sm:text-base disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {t('common.cancel')}
            </button>
            <button
              onClick={handleSave}
              disabled={saving || staleEdit}
             className="flex-1 px-3 sm:px-4 py-2 text-white rounded-md hover:opacity-80 transition-colors text-sm sm:text-base disabled:opacity-50 disabled:cursor-not-allowed"
             style={{ backgroundColor: '#0033CC' }}
            >
              {t(saving ? 'common.saving' : 'common.save')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
