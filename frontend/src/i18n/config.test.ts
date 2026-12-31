import { describe, it, expect } from 'vitest'
import { allLocales, locales, localeNames, localeFlags, localeCountryCodes, defaultLocale } from './config'

describe('i18n config', () => {
  it('includes Korean and English locales', () => {
    expect(locales).toContain('ko')
    expect(locales).toContain('en')
  })

  // MOAVI: 화면 언어는 한국어·영어만 (다른 언어 파일은 지움)
  it('offers Korean and English only', () => {
    expect([...allLocales]).toEqual(['ko', 'en'])
    expect([...locales]).toEqual(['ko', 'en'])
  })

  it('has names for all locales', () => {
    for (const loc of locales) {
      expect(localeNames[loc]).toBeTruthy()
    }
    expect(localeNames.ko).toBe('한국어')
    expect(localeNames.en).toBe('English')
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
    expect(localeCountryCodes.en).toBe('GB')
  })

  it('default locale is ko', () => {
    expect(defaultLocale).toBe('ko')
  })
})
