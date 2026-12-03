// src/i18n/config.ts
export const allLocales = ['fr', 'en', 'de', 'zh-CN', 'ko', 'es'] as const
export type Locale = (typeof allLocales)[number]
// MOAVI: 화면에서 고를 수 있는 언어는 한국어·영어만
export const locales: readonly Locale[] = ['ko', 'en']

export const defaultLocale: Locale = 'ko'

// MOAVI 리브랜드 가드 — 아래 언어 파일(src/messages/*.json)은 아직 포크 원본의
// "ProxCenter" 문구가 그대로 남아 있습니다. 라이선스 체크인을 proxcenter.io 로
// 안내하고 /opt/proxcenter 등 옛 경로를 가리키는 문구까지 포함됩니다.
// 이 언어를 사용자에게 열려면(위 `locales` 에 추가하려면) 먼저 해당 json 을
// MOAVI 기준으로 리브랜드해야 합니다. 리브랜드를 마치면 이 집합에서 빼세요.
// (한국어·영어는 이미 리브랜드 완료되어 여기에 없습니다.)
const UNREBRANDED_LOCALES: readonly Locale[] = ['fr', 'de', 'zh-CN', 'es']

const leaked = locales.filter(loc => UNREBRANDED_LOCALES.includes(loc))
if (leaked.length > 0) {
  throw new Error(
    `[i18n] 리브랜드되지 않은 언어가 활성 목록에 있습니다: ${leaked.join(', ')}. ` +
      `src/messages/ 의 해당 파일에서 ProxCenter 문구(특히 proxcenter.io, /opt/proxcenter)를 ` +
      `MOAVI 로 교체한 뒤 src/i18n/config.ts 의 UNREBRANDED_LOCALES 에서 제거하세요.`,
  )
}

// Labels for each locale
export const localeNames: Record<Locale, string> = {
  fr: 'Français',
  en: 'English',
  de: 'Deutsch',
  'zh-CN': '简体中文',
  ko: '한국어',
  es: 'Español',
}

// Flag emojis for each locale. Kept for any consumer that wants raw text;
// most UI should prefer `<CountryFlag code={localeCountryCodes[loc]} />`
// because Chrome/Edge on Windows can't render flag emojis natively.
export const localeFlags: Record<Locale, string> = {
  fr: '🇫🇷',
  en: '🇬🇧',
  de: '🇩🇪',
  'zh-CN': '🇨🇳',
  ko: '🇰🇷',
  es: '🇪🇸',
}

// ISO-3166-1 alpha-2 country codes per locale, used by the <CountryFlag>
// image component (cross-OS / cross-browser flag rendering).
export const localeCountryCodes: Record<Locale, string> = {
  fr: 'FR',
  en: 'GB',
  de: 'DE',
  'zh-CN': 'CN',
  ko: 'KR',
  es: 'ES',
}
