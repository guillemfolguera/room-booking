import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Building2, CalendarDays, CircleUserRound, Link2, LogOut } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { useTranslation } from 'react-i18next';
import { Auth } from './Auth';
import { Company, db, loadCompany } from './model';
import { Configuration } from './Configuration';
import './portal.css';

export default function Portal({ route }: { route: string }) {
  const { t, i18n } = useTranslation();
  const [user, setUser] = useState<User | null>();
  const [company, setCompany] = useState<Company | null>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [reset, setReset] = useState(() => new URLSearchParams(location.search).has('recovery') ||
    new URLSearchParams(location.hash.slice(1)).get('type') === 'recovery');
  const account = route === '#/account';
  const [share, setShare] = useState(false);
  const sidebar = useRef<HTMLElement>(null);
  const workspaceHeader = useRef<HTMLElement>(null);
  const [sidebarDismissed, setSidebarDismissed] = useState(false);
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setReset(true);
      setUser(prev => prev?.id === session?.user.id && prev?.email === session?.user.email && prev ? prev : session?.user ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    setShare(false);
    setSidebarDismissed(false);
    setFailed(false);
    setCompany(undefined);
    if (!user || reset) return;
    const controller = new AbortController();
    void loadCompany(user, controller.signal).then(result => {
      if (!controller.signal.aborted) setCompany(result);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [user, attempt, reset]);

  const language = company?.language_code ?? navigator.language.split('-')[0];
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    void i18n.changeLanguage(language).then(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, [i18n, language]);

  useEffect(() => {
    if (user && !reset && !account && route !== '#/admin') location.replace('#/admin');
  }, [user, reset, account, route]);

  useEffect(() => {
    function dismiss(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('.workspace dialog[open]')) return;
      if (sidebar.current?.matches(':hover, :has(:focus-visible)')) setSidebarDismissed(true);
    }
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, []);

  const active = company?.status === 'active' && user && !reset;
  const workspaceVisible = Boolean(ready && active && !failed);
  useLayoutEffect(() => {
    if (!workspaceVisible) return;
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
  }, [workspaceVisible]);

  if (!ready) return null;
  const access = route === '#/register' ? 'register' : route === '#/forgot' ? 'forgot' : 'login';
  function done() {
    history.replaceState(null, '', location.pathname);
    setReset(false);
    retry(n => n + 1);
    location.hash = '/admin';
  }
  async function logout() {
    const result = await db.auth.signOut({ scope: 'local' });
    if (result.error) { setFailed(true); return; }
    history.replaceState(null, '', location.pathname);
    setReset(false);
    location.hash = '/login';
  }
  if (active && !failed) return <div className={account ? 'portal workspace page-gradient' : 'portal workspace page-gradient workspace-office'}>
    <aside className="sidebar" ref={sidebar} data-dismissed={sidebarDismissed}
      onPointerEnter={() => setSidebarDismissed(false)}
      onFocus={() => setSidebarDismissed(false)}>
      <nav>
        <a aria-current={!account ? 'page' : undefined} aria-label={t('admin.office')} href="#/admin">
          <Building2 aria-hidden="true" /><span aria-hidden="true">{t('admin.office')}</span>
        </a>
        <a aria-current={account ? 'page' : undefined} aria-label={t('admin.profile')} href="#/account">
          <CircleUserRound aria-hidden="true" /><span aria-hidden="true">{t('admin.profile')}</span>
        </a>
      </nav>
      <button type="button" className="signout" aria-label={t('admin.logout')} onClick={logout}>
        <LogOut aria-hidden="true" /><span aria-hidden="true">{t('admin.logout')}</span>
      </button>
    </aside>
    <header className="workspace-header" ref={workspaceHeader}>
      <div>
        <h1>{t(account ? 'admin.profile' : 'admin.officeSettings')}</h1>
        <button type="button" className="btn primary" onClick={() => setShare(true)} aria-haspopup="dialog">
          <Link2 aria-hidden="true" />{t('admin.shareTab')}
        </button>
      </div>
    </header>
    <main className="dashboard">
      <Configuration key={company.id} company={company} email={user.email ?? ''} saved={setCompany}
        account={account} share={share} closeShare={() => setShare(false)} onOfficeSaved={() => setShare(true)} />
    </main>
  </div>;
  return <div className="portal">
    <header className="bg-white border-b border-gray-200">
      <div className="mx-auto max-w-5xl px-4 sm:px-7 flex flex-wrap items-center gap-x-6">
        <a href={user ? '#/admin' : '#/login'} className="brand">
          <span><CalendarDays size={21}/></span>
          <strong className="truncate">{t('meta.title')}</strong>
        </a>
        {user && <button className="icon ml-auto" onClick={logout} title={t('admin.logout')} aria-label={t('admin.logout')}><LogOut /></button>}
      </div>
    </header>
    <main className={user && !reset ? 'dashboard' : 'access'}>
      {failed ? <p role="alert">{t('admin.failed')} <button className="link" onClick={() => retry(attempt+1)}>{t('common.retry')}</button></p>
        : user === undefined ? null
        : !user ? <Auth key={access} mode={access} done={done} />
        : reset ? <Auth key="reset" mode="reset" done={done} />
        : company === undefined ? <p role="status">{t('admin.loading')}</p>
        : !company ? <Auth key="finish" mode="finish" done={done} />
        : <p role="alert">{t('admin.inactive')}</p>}
    </main>
  </div>;
}
