import { ReactNode, useId, useLayoutEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  busy?: boolean;
  closeOnBackdrop?: boolean;
  heading?: 'h1' | 'h2';
  focusHeading?: boolean;
}

export function Modal({ title, onClose, children, className = '', busy = false,
  closeOnBackdrop = false, heading: Heading = 'h2', focusHeading = false }: ModalProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    headingRef.current?.setAttribute('autofocus', '');
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return <dialog ref={ref} aria-labelledby={titleId}
    className={`m-auto max-h-[94dvh] rounded-lg bg-white backdrop:bg-black/50 ${className}`}
    onCancel={event => {
      event.preventDefault();
      if (!busy) onClose();
    }}
    onClick={event => {
      if (!closeOnBackdrop || busy || event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom) onClose();
    }}>
    <header className="flex items-center justify-between gap-2">
      <Heading ref={focusHeading ? headingRef : undefined} id={titleId} tabIndex={focusHeading ? -1 : undefined}
        className={`text-base sm:text-lg font-semibold text-gray-900${focusHeading ? ' focus:!outline-none' : ''}`}>{title}</Heading>
      <button type="button" className="icon p-2 rounded-md hover:bg-gray-100"
        disabled={busy} aria-label={t('common.close')} onClick={onClose}><X size={18} aria-hidden="true" /></button>
    </header>
    {children}
  </dialog>;
}
