import { describe, expect, it } from 'vitest'

import en from './en.json'
import ko from './ko.json'

const locales: Record<string, any> = { en, ko }
const keys = ['cephExporterPort', 'cephExporterPortHelper', 'errorCephExporterPortInvalid']

describe('ceph exporter port messages', () => {
  for (const [name, messages] of Object.entries(locales)) {
    it(`${name} has the three settings strings, no em-dash`, () => {
      for (const k of keys) {
        const v = messages.settings[k]
        expect(typeof v, k).toBe('string')
        expect(v.length, k).toBeGreaterThan(5)
        expect(v, k).not.toContain('—')
      }
    })
  }
})
