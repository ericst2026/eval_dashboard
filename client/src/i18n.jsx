/**
 * UI languages: English (source) and Japanese.
 *
 *   const { t, lang, setLang } = useI18n();
 *   t('Evaluations')                      -> "評価" in Japanese
 *   t('{n} datasets', { n: 3 })           -> placeholders in {braces}
 *
 * Keys are the English texts themselves, so untranslated strings simply show in English.
 * Translations live in i18n/ja/*.js (merged by i18n/ja.js); `node scripts/i18n-check.mjs` lists missing ones. The choice is stored per browser (localStorage) and sent to the
 * AI analysis so it answers in the same language.
 */
import { createContext, Fragment, isValidElement, useContext, useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import 'dayjs/locale/ja';
import ja from './i18n/ja.js';

const DICTS = { en: {}, ja };
export const LANGUAGES = [{ value: 'en', label: 'English' }, { value: 'ja', label: '日本語' }];

const I18nContext = createContext({ lang: 'en', setLang: () => {}, t: (s) => s });

function initialLang() {
  try {
    const saved = localStorage.getItem('eval-dashboard-lang');
    if (saved === 'en' || saved === 'ja') return saved;
  } catch { /* storage blocked */ }
  return (navigator.language || '').toLowerCase().startsWith('ja') ? 'ja' : 'en';
}

/**
 * Translate `key` and fill its {placeholders}. When a placeholder value is a React element
 * (t('Open the {page} page.', { page: <Link to="/x">{t('Test suites')}</Link> })) the result is a
 * fragment, so links and markup can sit inside a translated sentence in any word order.
 */
export function translate(lang, key, vars) {
  const s = (DICTS[lang] && DICTS[lang][key]) || key;
  if (!vars) return s;
  if (!Object.values(vars).some(isValidElement)) return s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
  const parts = s.split(/\{(\w+)\}/g); // odd indexes are placeholder names
  return parts.map((p, i) => (i % 2 === 0 ? p : <Fragment key={i}>{vars[p] !== undefined ? vars[p] : `{${p}}`}</Fragment>));
}

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(initialLang);
  useEffect(() => {
    dayjs.locale(lang === 'ja' ? 'ja' : 'en');
    document.documentElement.lang = lang;
  }, [lang]);
  const value = useMemo(() => ({
    lang,
    setLang: (l) => { setLangState(l); try { localStorage.setItem('eval-dashboard-lang', l); } catch { /* ignore */ } },
    t: (key, vars) => translate(lang, key, vars),
  }), [lang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);

/**
 * Marks a text for translation where no t() is available (module-level constants such as menu items
 * or option lists). Returns the text unchanged; translate it with t(value) when rendering.
 * scripts/i18n-check.mjs collects tk('...') keys the same way as t('...').
 */
export const tk = (s) => s;
