import i18n from 'i18next';
import resourcesToBackend from 'i18next-resources-to-backend';
import { initReactI18next } from 'react-i18next';
import english from './locales/en.json';

declare module 'i18next' {
  interface CustomTypeOptions {
    resources: { translation: typeof english };
  }
}

const translations = import.meta.glob(['./locales/*.json', '!./locales/en.json'], { import: 'default' });
const bundledLanguages = ['en', ...Object.keys(translations).map(path => path.split('/').pop()!.split('.')[0])];

i18n.on('languageChanged', () => {
  const language = i18n.resolvedLanguage ?? 'en';
  document.documentElement.lang = language;
  document.documentElement.dir = i18n.dir(language);
  document.title = i18n.t('meta.title');
  document.querySelectorAll<HTMLMetaElement>('meta[name="description"], meta[property="og:description"], meta[name="twitter:description"]')
    .forEach(element => { element.content = i18n.t('meta.description'); });
  document.querySelectorAll<HTMLMetaElement>('meta[property="og:title"], meta[name="twitter:title"]')
    .forEach(element => { element.content = document.title; });
});

export const ready = i18n
  .use(initReactI18next)
  .use(resourcesToBackend((language: string) => translations[`./locales/${language}.json`]()))
  .init({
    lng: 'en',
    supportedLngs: bundledLanguages,
    fallbackLng: 'en',
    resources: { en: { translation: english } },
    partialBundledLanguages: true,
    interpolation: { escapeValue: false },
  });
