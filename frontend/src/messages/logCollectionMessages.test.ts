/**
 * The firewall log collection of a cluster (micro-segmentation: the Proxmox
 * API or a forwarder on the nodes): every label exists in the locales MOAVI
 * serves (ko, en; see i18n/config), with the same placeholders as the English one.
 */
import { describe, expect, it } from 'vitest'

import en from './en.json'
import ko from './ko.json'

const locales: Record<string, any> = { en, ko }

function get(messages: any, path: string): unknown {
  return path.split('.').reduce((node, key) => (node ? node[key] : undefined), messages)
}

/** Every leaf under a key, as dotted paths. */
function leaves(node: unknown, prefix: string): string[] {
  if (typeof node === 'string') return [prefix]
  if (!node || typeof node !== 'object') return []

  return Object.entries(node).flatMap(([key, value]) => leaves(value, `${prefix}.${key}`))
}

/** The names of the placeholders of a message, plural arguments included. */
function placeholders(message: string): string[] {
  return [...new Set([...message.matchAll(/\{(\w+)[,}]/g)].map(m => m[1]))].sort()
}

const roots = [
  'settings.connectionTabLogs',
  'settings.logCollection',
  'settings.connectionUsage.titles.logForwarders',
  'settings.sshCommands.profiles.logForwarder',
  'microsegPilot.banner.logNodeForwarder',
  'microsegPilot.banner.logNodeIdle',
  'microsegPilot.banner.logNodeSilent',
  'microsegPilot.banner.logNodeSilentNever',
  'microsegPilot.banner.logNodeNotInstalled',
  'microsegPilot.banner.logNodeChanged',
  'microsegPilot.banner.logForwarder',
  'microsegPilot.banner.logForwarderTrouble',
  'microsegPilot.preflight.checks.log_collection',
  'microsegPilot.preflight.openLogSettings',
  'microsegPilot.observation.dialog.node',
]

const keys = roots.flatMap(root => leaves(get(en, root), root))

describe('Firewall log collection i18n parity across the served locales', () => {
  it('has labels to compare', () => {
    expect(keys.length).toBeGreaterThan(100)
  })

  for (const [locale, messages] of Object.entries(locales)) {
    it(`${locale} declares every label, with the placeholders of the English one`, () => {
      const missing = keys.filter(key => typeof get(messages, key) !== 'string' || get(messages, key) === '')

      expect(missing).toEqual([])
      const different = keys.filter(key => placeholders(get(messages, key) as string).join() !== placeholders(get(en, key) as string).join())

      expect(different).toEqual([])
    })

    it(`${locale} declares no label the English one does not`, () => {
      const extra = roots.flatMap(root => leaves(get(messages, root), root)).filter(key => !keys.includes(key))

      expect(extra).toEqual([])
    })

    it(`${locale} uses no em-dash`, () => {
      expect(keys.filter(key => (get(messages, key) as string).includes('—'))).toEqual([])
    })
  }
})
