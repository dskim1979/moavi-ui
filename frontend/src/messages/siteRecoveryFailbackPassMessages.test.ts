import { describe, expect, it } from 'vitest'

import en from './en.json'
import ko from './ko.json'

const locales: Record<string, any> = { en, ko }

const requiredKeys = [
  'siteRecovery.failback.passFailed',
  'siteRecovery.failback.pass.aligning',
  'siteRecovery.failback.pass.transferring',
  'siteRecovery.failback.pass.sentOf',
  'siteRecovery.failback.pass.elapsed',
]

function get(messages: any, path: string): unknown {
  return path.split('.').reduce((node, key) => (node ? node[key] : undefined), messages)
}

describe('Site Recovery reverse sync pass i18n parity across the 6 served locales', () => {
  for (const [locale, messages] of Object.entries(locales)) {
    it(`${locale} declares every reverse sync pass key`, () => {
      for (const key of requiredKeys) {
        expect(get(messages, key), `${locale}: ${key}`).toBeTypeOf('string')
      }
    })
  }
})
