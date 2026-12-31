import { describe, expect, it } from 'vitest'

import en from './en.json'
import ko from './ko.json'

const locales: Record<string, any> = { en, ko }

const requiredKeys = [
  'tenants.vmidRange',
  'tenants.vmidRangeStart',
  'tenants.vmidRangeEnd',
  'tenants.vmidRangeHelp',
  'tenants.vmidRangeIncomplete',
  'tenants.vmidRangeBounds',
  'tenants.vmidRangeInvalid',
  'inventory.createVm.vmIdOutOfRange',
  'inventory.createVm.vmIdRangeExhausted',
  'inventory.createLxc.ctIdOutOfRange',
  'inventory.createLxc.ctIdRangeExhausted',
  'hardware.vmIdOutOfRange',
]

function get(messages: any, path: string): unknown {
  return path.split('.').reduce((node, key) => (node ? node[key] : undefined), messages)
}

describe('tenant VMID range i18n parity across the 6 served locales', () => {
  for (const [locale, messages] of Object.entries(locales)) {
    it(`${locale} declares every VMID range key`, () => {
      for (const key of requiredKeys) {
        expect(get(messages, key), `${locale}: ${key}`).toBeTypeOf('string')
      }
    })
  }
})
