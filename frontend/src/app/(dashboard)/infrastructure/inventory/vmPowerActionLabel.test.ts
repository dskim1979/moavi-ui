import { describe, expect, it } from 'vitest'

import { vmPowerActionLabel, vmPowerActionLabelKey } from './vmPowerActionLabel'

describe('vmPowerActionLabelKey', () => {
  it('uses the context-menu labels', () => {
    expect(vmPowerActionLabelKey('stop')).toBe('audit.actions.stop')
    expect(vmPowerActionLabelKey('suspend')).toBe('inventory.pause')
    expect(vmPowerActionLabelKey('shutdown')).toBe('inventoryPage.shutdownClean')
  })

  it('names a paused guest\'s start as a resume', () => {
    expect(vmPowerActionLabelKey('start', 'paused')).toBe('vmActions.resume')
    expect(vmPowerActionLabelKey('start', 'stopped')).toBe('audit.actions.start')
  })

  it('falls back to the action for an unknown one', () => {
    const t = (k: string) => `T:${k}`
    expect(vmPowerActionLabel(t, 'reboot')).toBe('T:inventory.reboot')
    expect(vmPowerActionLabel(t, 'migrate')).toBe('migrate')
  })
})
