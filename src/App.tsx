import { useTranslation } from 'react-i18next';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Calendar } from './components/Calendar';
import { useBookings } from './hooks/useBookings';
import { isPasswordRecoveryPage, supabase } from './lib/supabase';

const Portal = lazy(() => import('./admin/Portal'));
const PasswordRecovery = lazy(() => import('./admin/PasswordRecovery'));

function bookingToken() {
  return window.location.hash.match(/^#\/book\/([a-f0-9]{64})$/)?.[1] ?? '';
}

function BookingPage({ token }: { token: string }) {
  const { t, i18n } = useTranslation();
  const [languageReady, setLanguageReady] = useState(false);
  const { calendar, error, disconnected, refresh, saveBooking, archiveBooking } = useBookings(token);

  const loading = Boolean(token && supabase && !calendar && !error);
  const language = calendar?.office.language_code ?? 'en';

  useEffect(() => {
    if (loading) return;
    let active = true;
    void i18n.loadLanguages(language).then(async () => {
      if (!active) return;
      await i18n.changeLanguage(language);
      if (active) setLanguageReady(true);
    });
    return () => { active = false; };
  }, [language, i18n, loading]);

  if (!languageReady) return <p role="status">{t('calendar.loading')}</p>;

  return (
    <>
      <h1 className="mb-4 md:mb-8 text-[15px] sm:text-[17px] md:text-xl font-semibold text-gray-900">
        {calendar?.office.logo_path && <img className="inline-block h-9 w-9 object-contain mr-3 rounded" src={supabase?.storage.from('company-logos').getPublicUrl(calendar.office.logo_path).data.publicUrl} alt={calendar.office.company_name} />}
        {t('meta.title')}
      </h1>
      {!supabase && <p role="alert">{t('errors.config')}</p>}
      {supabase && !token && <p>{t('calendar.link')}</p>}
      {loading && <p role="status">{t('calendar.loading')}</p>}
      {calendar && disconnected && (
        <p role="status" className="mb-3 text-amber-800">{t('calendar.reconnecting')}</p>
      )}
      {error && (
        <p role="alert" className="mb-3 text-red-700">
          {t(`errors.${error}`)} <button className="underline" onClick={refresh}>{t('common.retry')}</button>
        </p>
      )}
      {calendar && (calendar.rooms.length ? (
        <Calendar
          key={calendar.office.timezone + calendar.office.working_days.join(',')}
          {...calendar}
          saveBooking={saveBooking}
          archiveBooking={archiveBooking}
        />
      ) : <p>{t('calendar.empty')}</p>)}
    </>
  );
}

export default function App() {
  const { t } = useTranslation();
  const [route, setRoute] = useState(window.location.hash);
  const token = bookingToken();
  useEffect(() => {
    const navigate = () => setRoute(window.location.hash);
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  if (isPasswordRecoveryPage || !route.startsWith('#/book/')) {
    if (!supabase) return <p role="alert">{t('errors.config')}</p>;
    if (isPasswordRecoveryPage) return <Suspense fallback={null}><PasswordRecovery /></Suspense>;
    return <Suspense fallback={null}><Portal route={route} /></Suspense>;
  }

  return (
    <main className="h-screen page-gradient pt-2 pb-[17px] px-2 md:pt-8 md:px-4 overflow-hidden">
      <div className="max-w-[1400px] mx-auto h-full flex flex-col">
        <BookingPage key={token} token={token} />
      </div>
    </main>
  );
}
