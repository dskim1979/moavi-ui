import { describe, expect, it } from 'vitest'

import en from './en.json'
import ko from './ko.json'

// ui#1332: the bulk migration limits of a connection and the caption of the bulk dialog.
const locales: Record<string, any> = { en, ko }
const settingsKeys = [
  'migrationLimits', 'migrationLimitsTargetInfo', 'migrationLimitsSourceInfo', 'migrationMaxParallel',
  'migrationMaxPerNode', 'migrationMaxPerSourceHost', 'migrationLimitsTargetCaption', 'migrationLimitsSourceCaption',
  'migrationSyncIntervalTitle', 'migrationSyncIntervalInfo', 'migrationSyncInterval', 'migrationSyncIntervalCaption',
]

describe('bulk migration limit messages', () => {
  for (const [name, messages] of Object.entries(locales)) {
    it(`${name} has every string, no em-dash, and the dialog caption keeps its placeholders`, () => {
      for (const k of settingsKeys) {
        const v = messages.settings[k]
        expect(typeof v, k).toBe('string')
        expect(v.length, k).toBeGreaterThan(3)
        expect(v, k).not.toContain('—')
      }
      for (const k of ['syncInterval', 'syncIntervalTooltip', 'bulkCutover', 'bulkCutoverTitle', 'bulkCutoverBody', 'bulkCutoverProjected', 'bulkCutoverConfirm', 'bulkCutoverSkipped']) {
        const v = messages.inventoryPage.esxiMigration[k]
        expect(typeof v, k).toBe('string')
        expect(v, k).not.toContain('—')
      }
      const caption = messages.inventoryPage.esxiMigration.bulkConcurrencyLimits
      expect(caption).toContain('{perNode}')
      expect(caption).toContain('{cluster}')
      expect(caption).not.toContain('—')
    })
  }
})
