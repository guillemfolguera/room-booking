import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

interface SaveBarProps {
  form: string;
  busy: boolean;
  error?: string;
  saveDisabled?: boolean;
  onCancel: () => void;
}

interface SettingsSectionProps extends SaveBarProps {
  dirty: boolean;
  hidden: boolean;
  children: ReactNode;
}

export function SettingsSection({ dirty, hidden, children, ...bar }: SettingsSectionProps) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  return <div className="settings-section" hidden={hidden}>
    {children}
    {dirty && !hidden && <SaveBar {...bar} />}
  </div>;
}

function SaveBar({ form, busy, error, saveDisabled, onCancel }: SaveBarProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const bar = ref.current;
    const content = bar?.parentElement;
    if (!bar || !content) return;

    const reserveSpace = () => {
      content.style.setProperty('--save-bar-height', `${bar.getBoundingClientRect().height}px`);
    };
    reserveSpace();
    const observer = new ResizeObserver(reserveSpace);
    observer.observe(bar, { box: 'border-box' });
    return () => {
      observer.disconnect();
      content.style.removeProperty('--save-bar-height');
    };
  }, []);

  return <div className="save-bar" ref={ref}>
    <div>
      {error ? <p role="alert">{error}</p> : <span>{t('admin.pending')}</span>}
      <button type="button" className="btn ml-auto" disabled={busy} onClick={onCancel}>{t('common.cancel')}</button>
      <button type="submit" className="btn primary" form={form} disabled={busy || saveDisabled}>
        {t(busy ? 'common.saving' : 'common.save')}
      </button>
    </div>
  </div>;
}
