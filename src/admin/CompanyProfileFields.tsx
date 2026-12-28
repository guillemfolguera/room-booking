import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dropdown } from '../components/Dropdown';
import { db, Settings } from './model';

export function CompanyProfileFields({ value, change, onLanguageValidity }: {
  value: Settings; change: (s: Settings) => void; onLanguageValidity: (valid: boolean) => void;
}) {
  const { t } = useTranslation();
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
  return <>
    <label>{t('admin.company')}<input required maxLength={120} autoComplete="organization" value={value.company_name}
      onChange={e => update({ company_name: e.target.value })} /></label>

      <Dropdown label={t('admin.language')} required
        value={value.language_code} placeholder={t('admin.choose')}
        options={languages.map(language => ({ value: language.code, label: language.native_name }))}
        onChange={language_code => update({ language_code })} />
    {failed && <button className="link" type="button" onClick={() => retry(attempt+1)}>{t('admin.failed')} · {t('common.retry')}</button>}
  </>;
}
