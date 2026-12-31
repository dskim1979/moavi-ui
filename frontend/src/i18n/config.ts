// src/i18n/config.ts
export const allLocales = ['ko', 'en'] as const
export type Locale = (typeof allLocales)[number]
// MOAVI: 화면에서 고를 수 있는 언어는 한국어·영어만
export const locales: readonly Locale[] = ['ko', 'en']

export const defaultLocale: Locale = 'ko'

// Labels for each locale
export const localeNames: Record<Locale, string> = {
  en: 'English',
  ko: '한국어',
}

// Flag emojis for each locale. Kept for any consumer that wants raw text;
// most UI should prefer `<CountryFlag code={localeCountryCodes[loc]} />`
// because Chrome/Edge on Windows can't render flag emojis natively.
export const localeFlags: Record<Locale, string> = {
  en: '🇬🇧',
  ko: '🇰🇷',
}

// ISO-3166-1 alpha-2 country codes per locale, used by the <CountryFlag>
// image component (cross-OS / cross-browser flag rendering).
export const localeCountryCodes: Record<Locale, string> = {
  en: 'GB',
  ko: 'KR',
}
