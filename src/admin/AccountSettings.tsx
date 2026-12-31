import { FormEvent, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { columns, Company, db, fields, focusInvalidField, logos, logoUrl } from './model';
import { CompanyProfileFields } from './CompanyProfileFields';
import { AccountAccess } from './AccountAccess';
import { Logo } from './Logo';
import { SettingsSection } from './SettingsSection';

export function AccountSettings({ company, saved, email, canChangePassword, hidden }: {
  company: Company;
  saved: (company: Company) => void;
  email: string;
  canChangePassword: boolean;
  hidden: boolean;
}) {
  const { t } = useTranslation();
  const [profile, setProfile] = useState(() => fields(company));
  const [languageValid, setLanguageValid] = useState(false);
  const [file, setFile] = useState<Blob | null>();
  const [local, setLocal] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'stale' | 'failed'>();
  const [showCompanyError, setShowCompanyError] = useState(false);
  const dirty = profile.company_name !== company.company_name || profile.language_code !== company.language_code ||
    Boolean(file) || (file === null && Boolean(company.logo_path));
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setLocal(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const preview = file ? local : file === undefined && company.logo_path ? logoUrl(company.logo_path) : undefined;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !dirty || !languageValid) return;
    setError(undefined);
    if (!profile.company_name.trim()) {
      setShowCompanyError(true);
      focusInvalidField(event.currentTarget);
      return;
    }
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
        setError(result.error ? 'failed' : 'stale');
        return;
      }
      saved(result.data);
      setFile(undefined);
      setProfile(fields(result.data));
      if (company.logo_path && company.logo_path !== path) await logos.remove([company.logo_path]);
    } catch { setError('failed'); }
    finally { setBusy(false); }
  }

  function cancelChanges() {
    setFile(undefined);
    setProfile(fields(company));
    setError(undefined);
    setShowCompanyError(false);
  }

  return <SettingsSection form="account-form" hidden={hidden} dirty={dirty} busy={busy}
    saveDisabled={!languageValid} error={error && t(`admin.${error}`)} onCancel={cancelChanges}>
    <div className="panel space-y-5">
      <form id="account-form" noValidate onSubmit={submit}>
        <fieldset disabled={busy} className="grid gap-5 md:grid-cols-2">
          <div className="space-y-4">
            <CompanyProfileFields languageFirst value={profile} onLanguageValidity={setLanguageValid}
              companyError={showCompanyError ? t('admin.companyRequired') : undefined}
              change={s => {
                setProfile(s);
                setError(undefined);
                if (s.company_name.trim()) setShowCompanyError(false);
              }} />
            <dl>
              <dt className="text-sm font-medium text-gray-700">{t('admin.email')}</dt>
              <dd className="mt-1.5 flex min-h-11 items-center rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-gray-700">
                {email}
              </dd>
            </dl>
          </div>
          <div className="flex flex-col gap-1.5">
            <p className="text-sm font-medium text-gray-700">{t('admin.logo')}</p>
            <Logo preview={preview} change={blob => { setError(undefined); setFile(blob); }} />
          </div>
        </fieldset>
      </form>
      <AccountAccess key={email} email={email} clientId={company.id} canChangePassword={canChangePassword} />
    </div>
  </SettingsSection>;
}
