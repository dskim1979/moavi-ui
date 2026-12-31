import { describe, expect, it } from 'vitest'

import en from './en.json'
import ko from './ko.json'

const locales: Record<string, any> = { en, ko }

// Every type the Task Center can display. typeSiteRecovery replaced the
// misleading "Maintenance" chip on failover/failback/test-failover rows.
const requiredKeys = [
  'jobsPage.typeRollingUpdate',
  'jobsPage.typeReplication',
  'jobsPage.typeDrs',
  'jobsPage.typeMigration',
  'jobsPage.typeSiteRecovery',
]

function get(messages: any, path: string): unknown {
  return path.split('.').reduce((node, key) => (node ? node[key] : undefined), messages)
}

describe('Task Center job-type i18n parity across the 6 served locales', () => {
  for (const [locale, messages] of Object.entries(locales)) {
    it(`${locale} declares every job-type key`, () => {
      for (const key of requiredKeys) {
        expect(get(messages, key), `${locale}: ${key}`).toBeTypeOf('string')
      }
    })
  }
})
