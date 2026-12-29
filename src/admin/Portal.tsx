import { useEffect, useState } from 'react';
import { CalendarDays, LogOut } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { useTranslation } from 'react-i18next';
import { AdminLayout } from './AdminLayout';
import { Auth } from './Auth';
import { Company, db, loadCompany } from './model';
import { AccountSettings } from './AccountSettings';
import { Support } from './Support';
import { Office } from './Office';
import './portal.css';

export default function Portal({ route }: { route: string }) {
  const { t, i18n } = useTranslation();
  const [user, setUser] = useState<User | null>();
  const [company, setCompany] = useState<Company | null>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [reset, setReset] = useState(() => new URLSearchParams(location.search).has('recovery') ||
    new URLSearchParams(location.hash.slice(1)).get('type') === 'recovery');
  const section = route === '#/contact' ? 'contact' : route === '#/account' ? 'account' : 'office';
  const [share, setShare] = useState(false);
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setReset(true);
      setUser(prev => prev?.id === session?.user.id && prev?.email === session?.user.email && prev ? prev : session?.user ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    setShare(false);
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
    if (user && !reset && section === 'office' && route !== '#/admin') location.replace('#/admin');
  }, [user, reset, section, route]);

  const active = company?.status === 'active' && user && !reset;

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
  if (active && !failed) return (
    <AdminLayout key={company.id} section={section} onShareCalendar={() => setShare(true)} onLogout={logout}>
      <Office company={company} saved={setCompany} hidden={section !== 'office'}
        share={share} closeShare={() => setShare(false)} onOfficeSaved={() => setShare(true)} />
      <AccountSettings company={company} saved={setCompany} email={user.email ?? ''} hidden={section !== 'account'} />
      <Support clientId={company.id} email={user.email ?? ''} hidden={section !== 'contact'} />
    </AdminLayout>
  );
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
