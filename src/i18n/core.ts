import { createInstance } from 'i18next';

import { platform } from '@/platform';

import ar from './ar.json';
import de from './de.json';
import en from './en.json';
import es from './es.json';
import fa from './fa.json';
import fr from './fr.json';
import hi from './hi.json';
import hu from './hu.json';
import it from './it.json';
import ja from './ja.json';
import ko from './ko.json';
import pl from './pl.json';
import ptBR from './pt-BR.json';
import ptPT from './pt-PT.json';
import ru from './ru.json';
import th from './th.json';
import tr from './tr.json';
import zh from './zh.json';
import zhHant from './zh-Hant.json';

const i18n = createInstance();

/** The languages the app ships translations for. */
export const LANGUAGES = [
  'en',
  'zh',
  'zh-Hant',
  'ar',
  'de',
  'es',
  'fa',
  'fr',
  'hi',
  'hu',
  'it',
  'ja',
  'ko',
  'pl',
  'pt-BR',
  'pt-PT',
  'ru',
  'th',
  'tr',
] as const;
export type Language = (typeof LANGUAGES)[number];

/** Native-script labels stay readable even before the current UI language changes. */
export const LANGUAGE_NAMES: Record<Language, string> = {
  en: 'English',
  zh: '简体中文',
  'zh-Hant': '繁體中文',
  ar: 'العربية',
  de: 'Deutsch',
  es: 'Español',
  fa: 'فارسی',
  fr: 'Français',
  hi: 'हिन्दी',
  hu: 'Magyar',
  it: 'Italiano',
  ja: '日本語',
  ko: '한국어',
  pl: 'Polski',
  'pt-BR': 'Português (Brasil)',
  'pt-PT': 'Português (Portugal)',
  ru: 'Русский',
  th: 'ไทย',
  tr: 'Türkçe',
};

export const TRANSLATIONS: Record<Language, object> = {
  en,
  zh,
  'zh-Hant': zhHant,
  ar,
  de,
  es,
  fa,
  fr,
  hi,
  hu,
  it,
  ja,
  ko,
  pl,
  'pt-BR': ptBR,
  'pt-PT': ptPT,
  ru,
  th,
  tr,
};

/** Resolve a BCP-47 OS locale to a shipped catalog. */
export function matchSupportedLanguage(locale: string | null | undefined): Language {
  const normalized = locale?.replace(/_/g, '-').toLowerCase() ?? 'en';
  const [base, ...subtags] = normalized.split('-');

  if (base === 'zh') {
    if (subtags.includes('hant')) return 'zh-Hant';
    if (subtags.includes('hans')) return 'zh';
    return subtags.some((subtag) => ['tw', 'hk', 'mo'].includes(subtag)) ? 'zh-Hant' : 'zh';
  }
  if (base === 'pt') return subtags.includes('br') ? 'pt-BR' : 'pt-PT';

  const language = LANGUAGES.find((candidate) => candidate === base);
  return language ?? 'en';
}

/** Map the OS locale to one of our supported languages, falling back to English. */
export function getSystemLanguage(): Language {
  return matchSupportedLanguage(platform.localization.preferredLanguageTag());
}

const designGalleryTranslations =
  process.env.EXPO_PUBLIC_APP_ENV === 'development'
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports
      (require('@/i18n/design-gallery') as typeof import('./design-gallery'))
        .designGalleryTranslations
    : undefined;

void i18n.init({
  resources: Object.fromEntries(
    LANGUAGES.map((language) => {
      const designGallery = designGalleryTranslations?.[language];
      return [
        language,
        {
          translation: designGallery
            ? { ...TRANSLATIONS[language], design_gallery: designGallery }
            : TRANSLATIONS[language],
        },
      ];
    }),
  ),
  // Start on the system language; the persisted preference (if any) is applied
  // at bootstrap by the language store before the first frame paints.
  lng: getSystemLanguage(),
  fallbackLng: 'en',
  supportedLngs: [...LANGUAGES],
  interpolation: { escapeValue: false },
  compatibilityJSON: 'v4',
});

export default i18n;
