import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { recoveryUser } from '../lib/supabase';
import { AccessHeader } from './AccessHeader';
import { Auth } from './Auth';
import { passwordChangedToastKey } from './model';
import './portal.css';

export default function PasswordRecovery() {
  const { t, i18n } = useTranslation();
  const [canReset, setCanReset] = useState<boolean>();

  useEffect(() => {
    let active = true;
    void recoveryUser.then(async user => {
      if (!active) return;
      const language = user?.user_metadata.office?.language_code ?? navigator.language.split('-')[0];
      await i18n.changeLanguage(language);
      if (active) setCanReset(Boolean(user));
    });
    return () => { active = false; };
  }, [i18n]);

  return <div className="portal">
    <AccessHeader href="/#/login" />
    <main className="access">
      {canReset ? <Auth mode="reset" done={() => {
        sessionStorage.setItem(passwordChangedToastKey, 'true');
        window.location.replace('/#/admin');
      }} />
        : <section className="panel mx-auto max-w-md space-y-4">
          <h1>{t('admin.changePassword')}</h1>
          {canReset === undefined ? <p role="status">{t('admin.loading')}</p>
            : <>
              <p role="alert">{t('admin.recoveryLinkInvalid')}</p>
              <a className="link" href="/#/forgot">{t('admin.forgot')}</a>
            </>}
        </section>}
    </main>
  </div>;
}
