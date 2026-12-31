import { useTranslation } from 'react-i18next';
import { CalendarX2 } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Calendar } from './components/Calendar';
import { useBookings } from './hooks/useBookings';
import { isPasswordRecoveryPage, supabase } from './lib/supabase';

const Portal = lazy(() => import('./admin/Portal'));
const PasswordRecovery = lazy(() => import('./admin/PasswordRecovery'));

function bookingToken(path: string, hash: string) {
  // A missing token inside the calendar route still belongs to the calendar.
  if (path === '/calendar' || path.startsWith('/calendar/')) {
    return path.match(/^\/calendar\/([a-f0-9]{64})\/?$/)?.[1] ?? '';
  }
  if (path === '/' && (hash === '#/book' || hash.startsWith('#/book/'))) {
    return hash.match(/^#\/book\/([a-f0-9]{64})$/)?.[1] ?? '';
  }
  return null;
}

function BookingPage({ token }: { token: string }) {
  const { t, i18n } = useTranslation();
  const [languageReady, setLanguageReady] = useState(false);
  const { calendar, error, disconnected, refresh, saveBooking, archiveBooking } = useBookings(token);

  const loading = Boolean(token && supabase && !calendar && !error);
  const language = calendar?.office.language_code ?? navigator.language.split('-')[0];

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

  if (!token || error === 'link') {
    return <div className="flex h-full overflow-y-auto p-3">
      <section role="status" className="m-auto w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-9">
        <CalendarX2 size={44} strokeWidth={1.6} aria-hidden="true" className="mx-auto text-[var(--primary)]" />
        <p className="mt-4 text-sm font-semibold tracking-wider text-slate-500">{t('calendar.notFoundCode')}</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-gray-900">{t('calendar.notFoundTitle')}</h1>
        <p className="mt-3 text-base leading-6 text-slate-600">{t('calendar.notFoundHelp')}</p>
      </section>
    </div>;
  }

  return (
    <>
      <h1 className="mb-4 md:mb-8 text-[15px] sm:text-[17px] md:text-xl font-semibold text-gray-900">
        {calendar?.office.logo_path && <img className="inline-block h-9 w-9 object-contain mr-3 rounded" src={supabase?.storage.from('company-logos').getPublicUrl(calendar.office.logo_path).data.publicUrl} alt={calendar.office.company_name} />}
        {t('meta.title')}
      </h1>
      {!supabase && <p role="alert">{t('errors.config')}</p>}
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
  const token = bookingToken(window.location.pathname, route);
  useEffect(() => {
    const navigate = () => setRoute(window.location.hash);
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  if (token === null) {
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
