/**
 * The Micro-segmentation tab (microsegPilot namespace) must exist in the
 * served locales (ko, en), with the same keys and the same ICU placeholders, and every
 * error code the API client can raise must have a message.
 */

import { describe, expect, it } from 'vitest'

import { KNOWN_CODES } from '@/lib/microseg/api'

import en from './en.json'
import ko from './ko.json'

// MOAVI serves ko and en only (i18n/config); the other upstream files are not shipped to users.
const locales: Record<string, any> = { en, ko }

// Every code the client maps to a message of its own, and the fallback.
const ERROR_CODES = [...KNOWN_CODES, 'generic']

function flatten(node: unknown, prefix = ''): Record<string, string> {
  if (typeof node === 'string') return { [prefix]: node }
  if (!node || typeof node !== 'object') return {}
  return Object.entries(node).reduce<Record<string, string>>(
    (acc, [key, value]) => Object.assign(acc, flatten(value, prefix ? `${prefix}.${key}` : key)),
    {},
  )
}

const placeholders = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\s*[,}]/g)].map(m => m[1]))].sort().join(',')

const reference = flatten(en.microsegPilot)

describe('microsegPilot i18n parity across the served locales', () => {
  it('declares the namespace in English', () => {
    expect(Object.keys(reference).length).toBeGreaterThan(40)
  })

  for (const [locale, messages] of Object.entries(locales)) {
    const flat = flatten(messages.microsegPilot)

    it(`${locale} has every English key and no other`, () => {
      expect(Object.keys(flat).sort()).toEqual(Object.keys(reference).sort())
    })

    it(`${locale} has no empty string and the same placeholders as English`, () => {
      for (const [key, value] of Object.entries(flat)) {
        expect(value.trim(), `${locale}: ${key}`).not.toBe('')
        expect(placeholders(value), `${locale}: ${key}`).toBe(placeholders(reference[key]))
      }
    })

    it(`${locale} has a message for every error code`, () => {
      for (const code of ERROR_CODES) {
        expect(flat[`errors.${code}`], `${locale}: errors.${code}`).toBeTypeOf('string')
      }
    })
  }

  it('is translated, not copied from English', () => {
    // Proper nouns and words that are the same in a language (Plan, Zones, Type, Page, Observation, Direction, Destination...) may coincide:
    // each locale has its own ceiling, set just above what it legitimately shares.
    // de shares 14 words with English today (Name, Zone, Status, Plan, Gateway...): room for two more.
    // fr shares one more since the count of exceptions on a link of the map ("# exception", "# exceptions"): the same word in both languages.
    // And one more with the count of exceptions of a revision in the history ("{counts}, # exception(s)"), for the same reason.
    // And one more with the "Services" column of the table of the exceptions of a zone: the same word in both languages.
    // And one more with the "Cluster" filter of the observed flows of a shared policy: the same word in both languages
    // (in German too).
    // And one more with the "Cluster" line of the exception dialog of a shared policy, for the same reason (German too).
    // And four more with the constellation rendering and the filter of the map: "Constellation", the headings "Zones" and
    // "Clusters" of its list, and "{name}, zone" read out for a zone option, the same words in both languages.
    // And one more with the "Volume" figure of the tooltip of an edge of the map (sFlow): the same word in both languages.
    // And one more with the "Service" column of the observed flows of that tooltip, for the same reason.
    const ceilings: Record<string, number> = { ko: 3 }
    for (const [locale, ceiling] of Object.entries(ceilings)) {
      const flat = flatten(locales[locale].microsegPilot)
      // The names of the gateway services (DNS, NTP, Ping) are protocol names, the same everywhere.
      const same = Object.keys(reference).filter(key => !key.startsWith('policy.zoneDialog.gatewayServices.') && flat[key] === reference[key])
      expect(same.length, `${locale}: ${same.join(', ')}`).toBeLessThanOrEqual(ceiling)
    }
  })

  it('words the state rows, the Outbound section and the tooltips of the zone dialog as agreed in English', () => {
    const wanted: Record<string, Record<string, string>> = {
      en: {
        egressSection: 'Outbound',
        inboundSection: 'Inbound',
        'inboundStates.disabled': 'Disabled',
        'inboundStates.observe': 'Observing',
        'inboundStates.enforce': 'Blocking',
        'outboundStates.off': 'Not controlled',
        'outboundStates.observe': 'Observing',
        'outboundStates.enforce': 'Blocking',
        egressFilter: 'Filter outbound traffic to:',
        egressLocal: 'Local network',
        egressAll: 'Local network and Internet',
        egressAllWarning: 'IP filtering only: a service behind a domain name can change address.',
      },
    }
    for (const [locale, keys] of Object.entries(wanted)) {
      const flat = flatten(locales[locale].microsegPilot)
      for (const [key, text] of Object.entries(keys)) expect(flat[`policy.zoneDialog.${key}`], `${locale}: ${key}`).toBe(text)
    }
  })
})
