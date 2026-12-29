import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CircleUserRound, HelpCircle, LayoutGrid, Link2, LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export type AdminSection = 'office' | 'account' | 'contact';

interface AdminLayoutProps {
  section: AdminSection;
  onShareCalendar: () => void;
  onLogout: () => void;
  children: ReactNode;
}

export function AdminLayout({ section, onShareCalendar, onLogout, children }: AdminLayoutProps) {
  const { t } = useTranslation();
  const sidebar = useRef<HTMLElement>(null);
  const workspaceHeader = useRef<HTMLElement>(null);
  const [sidebarDismissed, setSidebarDismissed] = useState(false);

  useLayoutEffect(() => {
    const previousRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    return () => { window.history.scrollRestoration = previousRestoration; };
  }, []);

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [section]);

  useEffect(() => {
    function dismiss(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || workspaceHeader.current?.parentElement?.querySelector('dialog[open]')) return;
      if (sidebar.current?.matches(':hover, :has(:focus-visible)')) setSidebarDismissed(true);
    }
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, []);

  useLayoutEffect(() => {
    const header = workspaceHeader.current;
    const workspace = header?.parentElement;
    if (!header || !workspace) return;

    const measure = () => {
      workspace.style.setProperty('--workspace-header-height', `${header.getBoundingClientRect().height}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  return <div className="portal workspace page-gradient">
    <aside className="sidebar" ref={sidebar} data-dismissed={sidebarDismissed}
      onPointerEnter={() => setSidebarDismissed(false)}
      onFocus={() => setSidebarDismissed(false)}>
      <nav>
        <a aria-current={section === 'office' ? 'page' : undefined} aria-label={t('admin.office')} href="#/admin">
          <LayoutGrid aria-hidden="true" /><span aria-hidden="true">{t('admin.office')}</span>
        </a>
        <a aria-current={section === 'account' ? 'page' : undefined} aria-label={t('admin.profile')} href="#/account">
          <CircleUserRound aria-hidden="true" /><span aria-hidden="true">{t('admin.profile')}</span>
        </a>
        <a aria-current={section === 'contact' ? 'page' : undefined} aria-label={t('admin.contact')} href="#/contact">
          <HelpCircle aria-hidden="true" /><span aria-hidden="true">{t('admin.contact')}</span>
        </a>
      </nav>
      <button type="button" className="signout" aria-label={t('admin.logout')} onClick={onLogout}>
        <LogOut aria-hidden="true" /><span aria-hidden="true">{t('admin.logout')}</span>
      </button>
    </aside>
    <header className="workspace-header" ref={workspaceHeader}>
      <div>
        <h1>{t(section === 'contact' ? 'admin.supportRequests' : section === 'account' ? 'admin.accountSettings' : 'admin.officeSettings')}</h1>
        <button type="button" className="btn primary" onClick={onShareCalendar} aria-haspopup="dialog">
          <Link2 aria-hidden="true" />{t('admin.shareTab')}
        </button>
      </div>
    </header>
    <main className="dashboard grid grid-cols-1 content-start gap-5">
      {children}
    </main>
  </div>;
}
