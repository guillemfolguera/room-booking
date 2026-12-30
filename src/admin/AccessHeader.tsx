import { CalendarDays, LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function AccessHeader({ href, onLogout }: { href: string; onLogout?: () => void }) {
  const { t } = useTranslation();
  return <header className="bg-white border-b border-gray-200">
    <div className="mx-auto max-w-5xl px-4 sm:px-7 flex flex-wrap items-center gap-x-6">
      <a href={href} className="brand">
        <span><CalendarDays size={21} /></span>
        <strong className="truncate">{t('meta.title')}</strong>
      </a>
      {onLogout && <button className="icon ml-auto" onClick={onLogout} title={t('admin.logout')}
        aria-label={t('admin.logout')}><LogOut /></button>}
    </div>
  </header>;
}
