import { describe, expect, it } from 'vitest'

import en from './en.json'
import ko from './ko.json'

// Copy rate cap of warm migrations: the fields, the live change dialog and the setting of a source connection.
const locales: Record<string, any> = { en, ko }
const keys = [
  'button', 'label', 'unlimited', 'unit', 'help', 'sharedHelp', 'schedule', 'from', 'to', 'timeZone', 'offHours',
  'dialogTitle', 'dialogTitleBatch', 'dialogBody', 'dialogBodyBatch', 'inForce', 'perHostNote', 'remove', 'apply',
  'perHostTitle', 'perHostInfo', 'perHost', 'perHostCaption',
]
const placeholders: Record<string, string> = { timeZone: '{tz}', inForce: '{rate}', perHostNote: '{rate}' }

describe('copy rate messages', () => {
  for (const [name, messages] of Object.entries(locales)) {
    it(`${name} has every string, no em-dash, and keeps the placeholders`, () => {
      for (const k of keys) {
        const v = messages.copyRate?.[k]
        expect(typeof v, k).toBe('string')
        expect(v.length, k).toBeGreaterThan(0)
        expect(v, k).not.toContain('—')
        if (placeholders[k]) expect(v, k).toContain(placeholders[k])
      }
    })
  }
})
