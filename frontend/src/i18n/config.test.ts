import { describe, it, expect } from 'vitest'
import { locales, localeNames, localeFlags, localeCountryCodes, defaultLocale } from './config'

describe('i18n config', () => {
  it('includes Korean and English locales', () => {
    expect(locales).toContain('ko')
    expect(locales).toContain('en')
  })

  // MOAVI 리브랜드 가드: 아직 ProxCenter 문구가 남은 언어는 활성 목록에 없어야 한다.
  // (해당 json 리브랜드 후 config.ts 의 UNREBRANDED_LOCALES 에서 빼면 여기도 통과)
  it('does not expose un-rebranded locales to users', () => {
    for (const loc of ['fr', 'de', 'zh-CN', 'es'] as const) {
      expect(locales).not.toContain(loc)
    }
  })

  it('has names for all locales', () => {
    for (const loc of locales) {
      expect(localeNames[loc]).toBeTruthy()
    }
    expect(localeNames.ko).toBe('한국어')
    expect(localeNames.es).toBe('Español')
  })

  it('has flags for all locales', () => {
    for (const loc of locales) {
      expect(localeFlags[loc]).toBeTruthy()
    }
  })

  it('has country codes for all locales', () => {
    for (const loc of locales) {
      expect(localeCountryCodes[loc]).toBeTruthy()
    }
    expect(localeCountryCodes.ko).toBe('KR')
    expect(localeCountryCodes.es).toBe('ES')
  })

  it('default locale is ko', () => {
    expect(defaultLocale).toBe('ko')
  })
})
