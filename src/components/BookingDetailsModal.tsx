import { useTranslation } from 'react-i18next';
import { BookingError, ErrorKey } from '../i18n/errors';
import React, { useState } from 'react';
import { X, Archive, Pencil } from 'lucide-react';
import { Booking } from '../types/booking';

interface BookingDetailsModalProps {
  onClose: () => void;
  roomName: string;
  booking: Booking;
  onArchive: (booking: Booking) => Promise<void>;
  onEdit: (booking: Booking) => void;
}

export const BookingDetailsModal: React.FC<BookingDetailsModalProps> = ({
  onClose,
  booking,
  roomName,
  onArchive,
  onEdit
}) => {
  const { t } = useTranslation();
  const [error, setError] = useState<ErrorKey>();
  const [archiving, setArchiving] = useState(false);

  const handleArchive = async () => {
    if (!window.confirm(t('booking.confirm'))) {
      return;
    }
    setError(undefined);
    setArchiving(true);
    try {
      await onArchive(booking);
      onClose();
    } catch (err) {
      setError(err instanceof BookingError ? err.key : 'archive');
    } finally {
      setArchiving(false);
    }
  };

  const handleEdit = () => {
    onEdit(booking);
    onClose();
  };
  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-2 sm:p-4">
      <div className="bg-white rounded-lg shadow-xl max-w-md w-full p-4 sm:p-6">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-base sm:text-lg font-semibold text-gray-900">{t('booking.details')}</h2>
          <button
            aria-label={t('common.close')}
            disabled={archiving}
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 transition-colors"
          >
            <X size={18} className="sm:w-5 sm:h-5" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <span className="text-sm font-medium text-gray-500">{t('booking.name')}</span>
            <p className="text-gray-900">{booking.userName}</p>
          </div>

          {booking.meetingName && (
            <div>
              <span className="text-sm font-medium text-gray-500">{t('booking.meeting')}</span>
              <p className="text-gray-900">{booking.meetingName}</p>
            </div>
          )}

          <div>
            <span className="text-sm font-medium text-gray-500">{t('booking.room')}</span>
            <p className="text-gray-900">{roomName}</p>
          </div>

          <div>
            <span className="text-sm font-medium text-gray-500">{t('calendar.time')}</span>
            <p className="text-gray-900">{booking.startTime} - {booking.endTime}</p>
          </div>
        </div>

        {error && (
          <div className="text-red-600 text-sm bg-red-50 p-2 sm:p-3 rounded-md mt-4">
            {t(`errors.${error}`)}
          </div>
        )}

        <div className="flex flex-wrap gap-3 pt-6">
          <button
            onClick={onClose}
            disabled={archiving}
            className="px-3 sm:px-4 py-2 text-gray-700 bg-gray-100 rounded-md hover:bg-gray-200 transition-colors text-sm sm:text-base disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {t('common.close')}
          </button>
          <button
            onClick={handleEdit}
            disabled={archiving}
           className="px-3 sm:px-4 py-2 text-white rounded-md hover:opacity-80 transition-colors flex items-center justify-center gap-1 sm:gap-2 text-sm sm:text-base disabled:opacity-50 disabled:cursor-not-allowed"
           style={{ backgroundColor: '#0033CC' }}
          >
            <Pencil size={14} className="sm:w-4 sm:h-4" />
            {t('common.edit')}
          </button>
          <button
            onClick={handleArchive}
            disabled={archiving}
            className="px-3 sm:px-4 py-2 bg-red-600 text-white rounded-md hover:bg-red-700 transition-colors flex items-center justify-center gap-1 sm:gap-2 text-sm sm:text-base disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Archive size={14} className="sm:w-4 sm:h-4" />
            {t(archiving ? 'booking.cancelling' : 'booking.cancel')}
          </button>
        </div>
      </div>
    </div>
  );
};
