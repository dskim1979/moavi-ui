import { describe, it, expect, vi, beforeEach } from 'vitest'

let cookieLocale: string | undefined
let acceptLanguage: string | undefined

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'NEXT_LOCALE' && cookieLocale !== undefined ? { value: cookieLocale } : undefined,
  }),
  headers: async () => ({
    get: (name: string) =>
      name.toLowerCase() === 'accept-language' && acceptLanguage !== undefined ? acceptLanguage : null,
  }),
}))

import {
  normalizeLocale,
  localeToLanguageName,
  languageInstruction,
  jsonLanguageInstruction,
  getRequestLocale,
  normalizeTimeZone,
} from './locale'

beforeEach(() => {
  cookieLocale = undefined
  acceptLanguage = undefined
})

describe('normalizeLocale', () => {
  it('keeps every supported locale as-is', () => {
    // MOAVI ships ko and en only (i18n/config).
    for (const loc of ['ko', 'en']) {
      expect(normalizeLocale(loc)).toBe(loc)
    }
  })

  it('falls back to the default locale "ko" for unsupported, empty or missing values', () => {
    // `it` (the Italian customer of #686) has no catalogue: the default locale, not a crash.
    // The upstream locales MOAVI does not ship degrade the same way.
    expect(normalizeLocale('it')).toBe('ko')
    expect(normalizeLocale('fr')).toBe('ko')
    expect(normalizeLocale('zh')).toBe('ko')
    expect(normalizeLocale('')).toBe('ko')
    expect(normalizeLocale(undefined)).toBe('ko')
    expect(normalizeLocale(null)).toBe('ko')
  })
})

describe('localeToLanguageName', () => {
  it('maps the supported locales to an English language name', () => {
    expect(localeToLanguageName('en')).toBe('English')
    expect(localeToLanguageName('ko')).toBe('Korean')
  })

  it('falls back to Korean (the default locale) for an unknown locale', () => {
    expect(localeToLanguageName('it')).toBe('Korean')
    expect(localeToLanguageName(undefined)).toBe('Korean')
  })
})

describe('languageInstruction', () => {
  it('names the target language', () => {
    expect(languageInstruction('en')).toContain('English')
    expect(languageInstruction('ko')).toContain('Korean')
  })

  it('states that it overrides the language of the surrounding prompt', () => {
    // The chat prompts are authored in fr/en; without this clause a German
    // user reading an English prompt gets an English answer (#686).
    expect(languageInstruction('es')).toMatch(/overrides any other language/i)
  })

  it('is itself written in English for every locale', () => {
    for (const loc of ['fr', 'en', 'de', 'zh-CN', 'ko', 'es', 'it']) {
      expect(languageInstruction(loc)).toMatch(/^LANGUAGE: your entire answer MUST be written in /)
    }
  })

  it('falls back to Korean (the default locale) for an unknown locale', () => {
    expect(languageInstruction('it')).toContain('Korean')
  })
})

describe('jsonLanguageInstruction', () => {
  it('translates values only and keeps the keys in English', () => {
    const instruction = jsonLanguageInstruction('ko')

    expect(instruction).toMatch(/keep every JSON key/i)
    expect(instruction).toMatch(/in English/)
    expect(instruction).toMatch(/value in Korean/)
  })

  it('falls back to Korean (the default locale) for an unknown locale', () => {
    expect(jsonLanguageInstruction('it')).toMatch(/value in Korean/)
  })
})

// Resolution order mirrors src/i18n/request.ts, which decides the language
// of the UI the answer is displayed in. The two must not disagree: a German
// UI served from Accept-Language with an English AI answer is exactly the
// symptom #686 is about.
describe('getRequestLocale', () => {
  it('prefers the NEXT_LOCALE cookie', async () => {
    cookieLocale = 'ko'
    acceptLanguage = 'de-DE,de;q=0.9'

    await expect(getRequestLocale()).resolves.toBe('ko')
  })

  it('falls back to Accept-Language when the cookie is missing', async () => {
    acceptLanguage = 'en-US,en;q=0.9,ko;q=0.8'

    await expect(getRequestLocale()).resolves.toBe('en')
  })

  it('falls back to Accept-Language when the cookie holds an unsupported locale', async () => {
    cookieLocale = 'it'
    acceptLanguage = 'en-GB,en;q=0.9'

    await expect(getRequestLocale()).resolves.toBe('en')
  })

  it('matches a regional tag on its two-letter prefix', async () => {
    acceptLanguage = 'ko-KR,ko;q=0.9'

    await expect(getRequestLocale()).resolves.toBe('ko')
  })

  it('skips languages MOAVI does not ship', async () => {
    acceptLanguage = 'it-IT,it;q=0.9,fr;q=0.8,en;q=0.7'

    await expect(getRequestLocale()).resolves.toBe('en')
  })

  it('falls back to Korean (the default locale) when nothing matches', async () => {
    acceptLanguage = 'it-IT,it;q=0.9'

    await expect(getRequestLocale()).resolves.toBe('ko')
  })

  it('falls back to Korean (the default locale) with neither cookie nor header', async () => {
    await expect(getRequestLocale()).resolves.toBe('ko')
  })
})

describe('normalizeTimeZone', () => {
  it('keeps a zone the runtime knows', () => {
    expect(normalizeTimeZone('Europe/Paris')).toBe('Europe/Paris')
    expect(normalizeTimeZone('UTC')).toBe('UTC')
  })

  it('drops anything else, the value comes from the request body', () => {
    expect(normalizeTimeZone('Mars/Olympus')).toBeUndefined()
    expect(normalizeTimeZone('Europe/Paris; DROP')).toBeUndefined()
    expect(normalizeTimeZone('x'.repeat(65))).toBeUndefined()
    expect(normalizeTimeZone(42)).toBeUndefined()
    expect(normalizeTimeZone(undefined)).toBeUndefined()
  })
})
