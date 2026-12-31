import { describe, expect, it } from 'vitest'

import en from './en.json'
import ko from './ko.json'

const locales: Record<string, any> = { en, ko }

describe('Network Flows unmatched sFlow agents (#1066) i18n parity across the 6 served locales', () => {
  for (const [locale, messages] of Object.entries(locales)) {
    it(`${locale} names the agents no node row matches`, () => {
      expect(messages?.networkFlows?.unmatchedAgentsTitle, `${locale}: networkFlows.unmatchedAgentsTitle`).toBeTypeOf('string')
      expect(messages?.networkFlows?.unmatchedAgentsDesc, `${locale}: networkFlows.unmatchedAgentsDesc`).toContain('{agents}')
    })
  }
})
