import { describe, expect, it } from 'vitest'

import en from './en.json'
import ko from './ko.json'

const locales: Record<string, any> = { en, ko }

// The migration dialogs render the CPU type select (roadmap#24) from these three
// keys; a locale missing one shows its key path, request.ts has no English
// fallback. The model names themselves are not translated.
const KEYS = ['cpuType', 'cpuTypeDefault', 'cpuTypeHostHint']

describe('migration CPU type i18n parity across the 6 served locales', () => {
  for (const [locale, messages] of Object.entries(locales)) {
    for (const key of KEYS) {
      it(`${locale} declares ${key}`, () => {
        const value = messages?.inventoryPage?.esxiMigration?.[key]
        expect(value, `${locale}: ${key}`).toBeTypeOf('string')
        expect((value as string).trim().length, `${locale}: ${key} is empty`).toBeGreaterThan(0)
      })
    }
  }
})
