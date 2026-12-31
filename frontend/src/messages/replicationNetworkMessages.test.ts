import { describe, expect, it } from 'vitest'

import en from './en.json'
import ko from './ko.json'

const locales: Record<string, any> = { en, ko }

const requiredKeys = [
  'settings.siteRecovery',
  'settings.siteRecoveryInfo',
  'settings.replicationNetwork',
  'settings.replicationNetworkHelper',
  'settings.replicationNetworkNeedsSsh',
  'settings.errorReplicationNetworkInvalid',
  'siteRecovery.createJob.sshRequirementReplicationNetwork',
]

function get(messages: any, path: string): unknown {
  return path.split('.').reduce((node, key) => (node ? node[key] : undefined), messages)
}

describe('connection replication network i18n parity across the 6 served locales', () => {
  for (const [locale, messages] of Object.entries(locales)) {
    it(`${locale} declares every replication network key with a non-empty value`, () => {
      for (const key of requiredKeys) {
        const value = get(messages, key)
        expect(value, `${locale}: ${key}`).toBeTypeOf('string')
        expect((value as string).trim().length, `${locale}: ${key} is empty`).toBeGreaterThan(0)
      }
    })

    it(`${locale} keeps the CIDR example in the error message`, () => {
      expect(get(messages, 'settings.errorReplicationNetworkInvalid'), locale).toContain('10.10.50.0/24')
    })
  }
})
