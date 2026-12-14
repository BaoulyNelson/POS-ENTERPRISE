import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { fr } from './locales/fr';
import { ht } from './locales/ht';
import { es } from './locales/es';
import { en } from './locales/en';
import type { SupportedLanguage } from '@/src/types/domain';

const STORAGE_KEY = 'pos_enterprise_lang';

function getInitialLanguage(): SupportedLanguage {
  try {
    const saved = localStorage.getItem(STORAGE_KEY) as SupportedLanguage | null;
    if (saved && ['fr', 'ht', 'es', 'en'].includes(saved)) {
      return saved;
    }
  } catch {
    // ignore storage access issues
  }
  return 'fr';
}

const initialLang = getInitialLanguage();
if (typeof document !== 'undefined') {
  document.documentElement.lang = initialLang;
}

i18n.use(initReactI18next).init({
  resources: {
    fr: { translation: fr },
    ht: { translation: ht },
    es: { translation: es },
    en: { translation: en },
  },
  lng: initialLang,
  fallbackLng: 'fr',
  interpolation: {
    escapeValue: false,
  },
});

export function setAppLanguage(lang: SupportedLanguage) {
  i18n.changeLanguage(lang);
  try {
    localStorage.setItem(STORAGE_KEY, lang);
    document.documentElement.lang = lang;
  } catch {
    // ignore
  }
}

export default i18n;
