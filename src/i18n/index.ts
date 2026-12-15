import { create } from 'zustand'
import { zh } from './zh'

/** The languages the interface can be shown in. */
export type Locale = 'en' | 'zh'

export const LOCALES: { id: Locale; name: string }[] = [
  { id: 'en', name: 'English' },
  { id: 'zh', name: '简体中文' },
]

const STORAGE_KEY = 'mindroot.locale'

function initialLocale(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'en' || saved === 'zh') return saved
    // First start: follow the browser language, so a Chinese system opens in Chinese.
    if (typeof navigator !== 'undefined' && /^zh/i.test(navigator.language || '')) return 'zh'
  } catch {
    /* no storage (private window): English is the safe default */
  }
  return 'en'
}

interface LocaleState {
  locale: Locale
}

export const useLocale = create<LocaleState>(() => ({ locale: initialLocale() }))

export function getLocale(): Locale {
  return useLocale.getState().locale
}

export function setLocale(locale: Locale) {
  useLocale.setState({ locale })
  try {
    localStorage.setItem(STORAGE_KEY, locale)
  } catch {
    /* the choice still applies for this session */
  }
  if (typeof document !== 'undefined') document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en'
}

// Apply the language on load so `lang` matches the text from the first frame.
if (typeof document !== 'undefined') {
  document.documentElement.lang = useLocale.getState().locale === 'zh' ? 'zh-CN' : 'en'
}

function interpolate(text: string, values?: Record<string, string | number>): string {
  if (!values) return text
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => (values[key] !== undefined ? String(values[key]) : whole))
}

/**
 * Translate an English source string. The English text itself is the key, so a missing translation
 * quietly falls back to English and the code stays readable. `{name}` placeholders are filled
 * from `values`.
 */
export function t(key: string, values?: Record<string, string | number>): string {
  const text = getLocale() === 'zh' ? (zh[key] ?? key) : key
  return interpolate(text, values)
}

/** For components: re-renders when the language changes, then returns `t`. */
export function useT(): typeof t {
  useLocale((s) => s.locale)
  return t
}
