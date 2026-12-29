import { FormEvent, useEffect, useState } from 'react';
import { Building2, CircleUserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { baseUrl, columns, Company, db, fields, logos, logoUrl } from './model';
import { CompanyProfileFields } from './CompanyProfileFields';
import { Logo } from './Logo';
import { Office } from './Office';
import type { AdminSection } from './AdminLayout';

export function Configuration({ company, saved, email, section, onOfficeSaved, share, closeShare }: {
  section: AdminSection; share: boolean; onOfficeSaved: () => void; closeShare: () => void;
  company: Company; saved: (c: Company) => void; email: string;
}) {
  const { t } = useTranslation();
  const [profile, setProfile] = useState(() => fields(company));
  const [languageValid, setLanguageValid] = useState(false);
  const [file, setFile] = useState<Blob | null>();
  const [local, setLocal] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<'stale' | 'companyRequired' | 'saved' | 'failed'>();
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setLocal(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const preview = file ? local : file === undefined && company.logo_path ? logoUrl(company.logo_path) : undefined;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !languageValid) return;
    if (!profile.company_name.trim()) return setNotice('companyRequired');
    setNotice(undefined);
    setBusy(true);
    let path = file === null ? null : company.logo_path;
    try {
      if (file) {
        path = company.id + '/' + crypto.randomUUID() + '.png';
        const upload = await logos.upload(path, file, { contentType: 'image/png' });
        if (upload.error) throw upload.error;
      }
      const result = await db.from('clients').update({ company_name: profile.company_name.trim(), language_code: profile.language_code, logo_path: path })
        .eq('id', company.id).eq('updated_at', company.updated_at).select(columns).maybeSingle();
      if (result.error || !result.data) {
        if (file && path && result.status > 0) await logos.remove([path]);
        setNotice(result.error ? 'failed' : 'stale');
        return;
      }
      saved(result.data);
      setFile(undefined);
      setProfile(fields(result.data));
      setNotice('saved');
      if (company.logo_path && company.logo_path !== path) await logos.remove([company.logo_path]);
    } catch { setNotice('failed'); }
    finally { setBusy(false); }
  }
  return <>
    <Office company={company} hidden={section !== 'office'} share={share} closeShare={closeShare}
      saved={saved} onOfficeSaved={onOfficeSaved} />
    <div hidden={section !== 'account'}>
    <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr] items-start">
      <form className="panel" onSubmit={submit} onChange={() => setNotice(undefined)}>
        <fieldset disabled={busy} className="space-y-5">
          <h2><Building2 />{t('admin.companyProfile')}</h2>
          <Logo preview={preview} change={blob => { setNotice(undefined); setFile(blob); }} />
          <CompanyProfileFields value={profile} onLanguageValidity={setLanguageValid}
            change={s => { setProfile(s); setNotice(undefined); }} />
          {notice && <p role={notice === 'saved' ? 'status' : 'alert'}>{t(`admin.${notice}`)}</p>}
          <div className="flex justify-end gap-3 border-t pt-5">
            <button type="button" className="btn" onClick={() => {
              setFile(undefined); setProfile(fields(company)); setNotice(undefined);
            }}>{t('common.cancel')}</button>
            <button className="btn primary" disabled={!languageValid}>{t(busy ? 'common.saving' : 'common.save')}</button>
          </div>
        </fieldset>
      </form>
      <div className="space-y-5 min-w-0">

        <Account email={email} />
      </div>
    </div>
    </div>
  </>;
}

function Account({ email }: { email: string }) {
  const { t } = useTranslation();
  const [address, setAddress] = useState(email);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<'failed' | 'verify' | 'saved'>();
  const changingEmail = address.trim() !== email;
  async function update(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await db.auth.updateUser(changingEmail ? { email: address.trim() } : { password }, { emailRedirectTo: baseUrl });
      setNotice(result.error ? 'failed' : changingEmail ? 'verify' : 'saved');
      if (!result.error) { setPassword(''); setAddress(email); }
    } finally { setBusy(false); }
  }
  return <form className="panel space-y-4" onSubmit={update} onChange={() => setNotice(undefined)}>
    <h2><CircleUserRound />{t('admin.account')}</h2>
    <label>{t('admin.email')}<input type="email" autoComplete="email" required disabled={busy || !!password} value={address} onChange={e => setAddress(e.target.value)}/></label>
    <label>{t('admin.reset')}<input type="password" autoComplete="new-password" minLength={8} disabled={busy || changingEmail} value={password}
      placeholder={t('admin.weak')} onChange={e => setPassword(e.target.value)}/></label>
    {notice && <p role={notice === 'failed' ? 'alert' : 'status'}>{t(`admin.${notice}`)}</p>}
    <button className="btn" disabled={busy || (!changingEmail && !password)}>{t(busy ? 'common.saving' : 'common.save')}</button>
  </form>;
}
