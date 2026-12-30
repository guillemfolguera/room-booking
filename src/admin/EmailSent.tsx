import { MailCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function EmailSent({ message }: { message: string }) {
  const { t } = useTranslation();
  return <section className="panel mx-auto max-w-md text-center space-y-4">
    <MailCheck size={42} className="mx-auto text-[var(--primary)]" aria-hidden="true" />
    <h1>{t('admin.inbox')}</h1>
    <p>{message}</p>
    <a className="link" href="#/login">{t('admin.login')}</a>
  </section>;
}
