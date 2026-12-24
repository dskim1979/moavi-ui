import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/migration/crossClusterMigrate', () => ({ crossClusterMigrate: vi.fn() }))
vi.mock('@/lib/tasks/taskViewer', () => ({ openTaskViewer: vi.fn() }))

import { powerConfirmLabel } from './useVmActions'

const t = (key: string) => key

describe('powerConfirmLabel', () => {
  it('titles the clean shutdown and the forced stop with their own menu labels', () => {
    expect(powerConfirmLabel(t, 'shutdown').title).toBe('inventoryPage.shutdownClean')
    expect(powerConfirmLabel(t, 'stop').title).toBe('audit.actions.stop')
    expect(powerConfirmLabel(t, 'reboot').title).toBe('inventory.reboot')
    expect(powerConfirmLabel(t, 'suspend').title).toBe('inventory.pause')
  })

  it('explains each action in translated words, never "ACPI shutdown"', () => {
    expect(powerConfirmLabel(t, 'shutdown').message).toBe('vmActions.confirmShutdownBody')
    expect(powerConfirmLabel(t, 'stop').message).toBe('bulkPower.stopWarning')
    expect(powerConfirmLabel(t, 'reboot').message).toBe('vmActions.confirmRebootBody')
    expect(powerConfirmLabel(t, 'suspend').message).toBe('vmActions.confirmSuspendBody')
  })
})
