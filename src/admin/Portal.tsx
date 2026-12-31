import { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { useTranslation } from 'react-i18next';
import { AdminLayout } from './AdminLayout';
import { AccessHeader } from './AccessHeader';
import { Auth } from './Auth';
import { EmailSent } from './EmailSent';
import { Company, db, loadCompany, passwordChangedToastKey } from './model';
import { Toast } from '../components/Toast';
import { hasPasswordLogin } from '../lib/supabase';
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
  const [confirmationEmail, setConfirmationEmail] = useState('');
  const [passwordChanged, setPasswordChanged] = useState(() => sessionStorage.getItem(passwordChangedToastKey) === 'true');
  const dismissPasswordChanged = useCallback(() => setPasswordChanged(false), []);
  useEffect(() => {
    sessionStorage.removeItem(passwordChangedToastKey);
  }, []);
  const section = route === '#/contact' ? 'contact' : route === '#/account' ? 'account' : 'office';
  const [share, setShare] = useState(false);
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((_event, session) => {
      setUser(previous => {
        const current = session?.user;
        if (!current) return null;
        if (previous?.id === current.id && previous.email === current.email &&
          hasPasswordLogin(previous) === hasPasswordLogin(current)) return previous;
        return current;
      });
    });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    setShare(false);
    setFailed(false);
    setCompany(undefined);
    if (!user) return;
    const controller = new AbortController();
    void loadCompany(user, controller.signal).then(result => {
      if (!controller.signal.aborted) setCompany(result);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [user, attempt]);

  const language = company?.language_code ?? navigator.language.split('-')[0];
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    void i18n.changeLanguage(language).then(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, [i18n, language]);

  useEffect(() => {
    if (user && section === 'office' && route !== '#/admin') location.replace('#/admin');
  }, [user, section, route]);

  const active = company?.status === 'active' && user;

  if (!ready) return null;
  const passwordToast = <Toast message={passwordChanged && user && (company !== undefined || failed)
    ? t('admin.passwordChanged') : null} onDismiss={dismissPasswordChanged} />;
  const access = route === '#/forgot' ? 'forgot' : 'login';
  function showConfirmation(email: string) {
    setConfirmationEmail(email);
    location.hash = '/register/thanks';
  }
  function done() {
    history.replaceState(null, '', location.pathname);
    retry(n => n + 1);
    location.hash = '/admin';
  }
  async function logout() {
    const result = await db.auth.signOut({ scope: 'local' });
    if (result.error) { setFailed(true); return; }
    history.replaceState(null, '', location.pathname);
    location.hash = '/login';
  }
  if (active && !failed) return (
    <>
      <AdminLayout key={company.id} section={section} onShareCalendar={() => setShare(true)} onLogout={logout}>
        <Office company={company} saved={setCompany} hidden={section !== 'office'}
          share={share} closeShare={() => setShare(false)} onOfficeSaved={() => setShare(true)} />
        <AccountSettings company={company} saved={setCompany} email={user.email ?? ''}
          canChangePassword={hasPasswordLogin(user)} hidden={section !== 'account'} />
        <Support clientId={company.id} email={user.email ?? ''} hidden={section !== 'contact'} />
      </AdminLayout>
      {passwordToast}
    </>
  );
  return <div className="portal">
    <AccessHeader href={user ? '#/admin' : '#/login'} onLogout={user ? logout : undefined} />
    <main className={user ? 'dashboard' : 'access'}>
      {failed ? <p role="alert">{t('admin.failed')} <button className="link" onClick={() => retry(attempt+1)}>{t('common.retry')}</button></p>
        : user === undefined ? null
        : !user && route === '#/register/thanks' ? <EmailSent message={confirmationEmail
          ? t('admin.confirm', { email: confirmationEmail }) : t('admin.confirmInbox')} />
        : !user && route === '#/register' ? <Auth key="register" mode="register" done={done}
          onConfirmationRequired={showConfirmation} />
        : !user ? <Auth key={access} mode={access} done={done} />
        : company === undefined ? <p role="status">{t('admin.loading')}</p>
        : !company ? <Auth key="finish" mode="finish" done={done} />
        : <p role="alert">{t('admin.inactive')}</p>}
    </main>
    {passwordToast}
  </div>;
}
