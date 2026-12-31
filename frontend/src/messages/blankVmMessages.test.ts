import { describe, expect, it } from 'vitest'

import en from './en.json'
import ko from './ko.json'

const locales: Record<string, any> = { en, ko }

const requiredKeys = [
  'vdc.blankVmsTitle',
  'vdc.allowBlankVms',
  'vdc.allowBlankVmsHint',
  'inventory.createVm.noBlankVmVdc',
  'inventory.createVm.noVdcNode',
  'myVdc.selectVdc',
]

function get(messages: any, path: string): unknown {
  return path.split('.').reduce((node, key) => (node ? node[key] : undefined), messages)
}

describe('vDC blank VM i18n parity across the 6 served locales (#1171)', () => {
  for (const [locale, messages] of Object.entries(locales)) {
    it(`${locale} declares every blank VM key`, () => {
      for (const key of requiredKeys) {
        expect(get(messages, key), `${locale}: ${key}`).toBeTypeOf('string')
      }
    })
  }
})
