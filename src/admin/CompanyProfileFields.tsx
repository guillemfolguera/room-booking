import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dropdown } from '../components/Dropdown';
import { FieldError } from '../components/FieldError';
import { db, Settings } from './model';

export function CompanyProfileFields({ value, change, onLanguageValidity, languageFirst = false, companyError }: {
  value: Settings; change: (s: Settings) => void; onLanguageValidity: (valid: boolean) => void;
  languageFirst?: boolean;
  companyError?: string;
}) {
  const { t } = useTranslation();
  const companyErrorId = useId();
  const [languages, setLanguages] = useState<{ code: string; native_name: string }[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void db.from('languages').select('code,native_name').order('native_name').abortSignal(controller.signal)
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setLanguages(data ?? []);
        setFailed(!data?.length);
      });
    return () => controller.abort();
  }, [attempt]);
  const hasSelectedLanguage = languages.some(language => language.code === value.language_code);
  useEffect(() => {
    onLanguageValidity(hasSelectedLanguage);
  }, [hasSelectedLanguage, onLanguageValidity]);

  const update = (patch: Partial<Settings>) => change({ ...value, ...patch });
  const companyName = <div>
    <label>{t('admin.company')}<input required maxLength={120} autoComplete="organization"
      aria-invalid={Boolean(companyError)} aria-describedby={companyError ? companyErrorId : undefined}
      value={value.company_name} onChange={e => update({ company_name: e.target.value })} /></label>
    <FieldError id={companyErrorId} message={companyError} />
  </div>;
  const language = <Dropdown label={t('admin.language')} required value={value.language_code} placeholder={t('admin.choose')}
    options={languages.map(item => ({ value: item.code, label: item.native_name, searchTerms: [item.code] }))}
    search={{ label: t('admin.languageSearch'), empty: t('admin.languageNoResults') }}
    onChange={language_code => update({ language_code })} />;
  return <>
    {languageFirst ? <>{language}{companyName}</> : <>{companyName}{language}</>}
    {failed && <button className="link" type="button" onClick={() => retry(attempt+1)}>{t('admin.failed')} · {t('common.retry')}</button>}
  </>;
}
