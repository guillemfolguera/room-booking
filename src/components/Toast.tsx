import React, { useEffect } from 'react';

const TOAST_DURATION_MS = 3000;

interface ToastProps {
  message: string | null;
  onDismiss: () => void;
}

export const Toast: React.FC<ToastProps> = ({ message, onDismiss }) => {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onDismiss, TOAST_DURATION_MS);
    return () => clearTimeout(timer);
  }, [message, onDismiss]);

  if (!message) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-[10px] fixed inset-x-4 bottom-4 sm:inset-x-auto sm:right-4 sm:max-w-xs z-50 px-4 py-3 text-sm font-medium text-center sm:text-left shadow-lg toast-enter"
      style={{ backgroundColor: 'var(--mint)', color: 'var(--primary)' }}
    >
      {message}
    </div>
  );
};
