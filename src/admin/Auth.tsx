import { FormEvent, useState } from 'react';
import { ArrowRight, Eye, EyeOff, MailCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { baseUrl, db, fields, profile } from './model';
import { CompanyProfileFields } from './CompanyProfileFields';

type Mode = 'login' | 'register' | 'forgot' | 'reset' | 'finish';

export function Auth({ mode, done }: { mode: Mode; done: () => void }) {
  const { t, i18n } = useTranslation();
  const [office, setOffice] = useState(() => ({ ...fields(), language_code: i18n.resolvedLanguage ?? 'en' }));
  const [languageValid, setLanguageValid] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const creating = mode === 'register' || mode === 'finish';
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || (creating && !languageValid)) return;
    if (creating && !office.company_name.trim()) return setError(t('admin.companyRequired'));
    setBusy(true);
    setError('');
    try {
      const credentials = { email: email.trim(), password };
      if (mode === 'finish') {
        const result = await db.from('clients').insert(profile(office));
        if (result.error) throw result.error;
        done();
      } else if (mode === 'register') {
        const { data, error } = await db.auth.signUp({ ...credentials, options: {
          data: { office: profile(office) }, emailRedirectTo: baseUrl,
        } });
        if (error) throw error;
        if (!data.session) setSent(true);
      } else if (mode === 'login') {
        const { error } = await db.auth.signInWithPassword(credentials);
        if (error) throw error;
      } else if (mode === 'forgot') {
        const { error } = await db.auth.resetPasswordForEmail(credentials.email, { redirectTo: baseUrl + '?recovery=1' });
        if (error) throw error;
        setSent(true);
      } else {
        const { error } = await db.auth.updateUser({ password });
        if (error) throw error;
        done();
      }
    } catch (reason) {
      const code = (reason as { code?: string }).code;
      setError(t(code === 'invalid_credentials' ? 'admin.credentials' : code === 'email_not_confirmed' ? 'admin.unconfirmed'
        : code === 'weak_password' ? 'admin.weak' : code === 'user_already_exists' ? 'admin.exists'
        : code === 'over_email_send_rate_limit' ? 'admin.rate' : 'admin.failed'));
    } finally { setBusy(false); }
  }
  if (sent) return <div className="panel mx-auto max-w-md text-center space-y-4">
    <MailCheck size={42} className="mx-auto text-[var(--primary)]" /><h1>{t('admin.inbox')}</h1>
    <p>{t(mode === 'forgot' ? 'admin.resetSent' : 'admin.confirm', { email })}</p>
    <a className="link" href="#/login">{t('admin.login')}</a>
  </div>;
  return <section className={creating ? 'panel max-w-xl mx-auto' : 'panel auth-card'}>
    {!creating && <div className="office-art" aria-hidden="true" />}
    <form className="space-y-5" onSubmit={submit}>
      <div><h1>{t(`admin.${mode}`)}</h1>
        <p className="hint mt-1">{t(creating ? 'admin.setup' : mode === 'forgot' ? 'admin.recover' : mode === 'reset' ? 'admin.weak' : 'admin.welcome')}</p>
      </div>
      {mode !== 'reset' && mode !== 'finish' && <label>{t('admin.email')}
        <input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} />
      </label>}
      {mode !== 'forgot' && mode !== 'finish' && <div>
        <label htmlFor="password">{t('admin.password')}</label>
        <div className="relative">
          <input id="password" className="!pr-12" required minLength={mode === 'login' ? 1 : 8}
            placeholder={mode === 'login' ? '' : t('admin.weak')} type={show ? 'text' : 'password'}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} />
          <button type="button" className="icon absolute right-1 top-1" aria-label={t('admin.show')} aria-pressed={show} onClick={() => setShow(!show)}>
            {show ? <EyeOff /> : <Eye />}
          </button>
        </div>
      </div>}
      {mode === 'login' && <a className="link block text-right" href="#/forgot">{t('admin.forgot')}</a>}
      {creating && <CompanyProfileFields value={office} change={setOffice} onLanguageValidity={setLanguageValid} />}
      {error && <p role="alert">{error}</p>}
      <button className="btn primary w-full" disabled={busy || (creating && !languageValid)}>{t(busy ? 'common.saving' : mode === 'forgot' ? 'admin.send' : `admin.${mode}`)} <ArrowRight /></button>
      {mode !== 'reset' && mode !== 'finish' && <div className="text-center hint">
        {mode !== 'forgot' && t(creating ? 'admin.already' : 'admin.new')} <a className="link" href={mode === 'login' ? '#/register' : '#/login'}>
          {t(mode === 'login' ? 'admin.register' : 'admin.login')}
        </a>
      </div>}
    </form>
  </section>;
}
