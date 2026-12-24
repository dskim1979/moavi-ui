import { describe, expect, it } from 'vitest'

import { filterSnapshotNameInput, snapshotCreateErrorMessage, snapshotNameError } from './snapshotName'

const t = (key: string, values?: Record<string, string | number>) => (values ? `${key}(${JSON.stringify(values)})` : key)

describe('snapshotNameError', () => {
  it('accepts what PVE accepts', () => {
    for (const name of ['ab', 'before-upgrade', 'Snap_2026', 'a'.repeat(40)]) expect(snapshotNameError(name)).toBeNull()
    expect(snapshotNameError('')).toBeNull()
  })

  it('refuses a leading digit or dash, one character, more than 40 and other characters', () => {
    for (const name of ['1snap', '-snap', '_snap', 'a', 'a'.repeat(41), 'my snap', 'snap.1']) expect(snapshotNameError(name)).toBe('shape')
  })

  it('refuses the reserved "current"', () => {
    expect(snapshotNameError('current')).toBe('reserved')
    expect(snapshotNameError('Current')).toBe('reserved')
  })
})

describe('filterSnapshotNameInput', () => {
  it('drops characters PVE refuses and caps at 40', () => {
    expect(filterSnapshotNameInput('my snap!.1')).toBe('mysnap1')
    expect(filterSnapshotNameInput('a'.repeat(50))).toHaveLength(40)
  })
})

describe('snapshotCreateErrorMessage', () => {
  it('translates the known server codes', () => {
    expect(snapshotCreateErrorMessage(t, { error: 'Quota exceeded', code: 'QUOTA_EXCEEDED' }, 'web-01', 409)).toBe('inventory.snapshotQuotaExceeded')
    expect(snapshotCreateErrorMessage(t, { error: 'x', code: 'SNAPSHOT_NAME_INVALID' }, 'web-01', 400)).toBe('inventory.snapshotNameInvalid')
  })

  it('puts an unknown server text after a lead-in naming the guest', () => {
    expect(snapshotCreateErrorMessage(t, { error: 'boom' }, 'web-01', 500)).toBe('inventory.snapshotCreateFailed({"name":"web-01"}): boom')
    expect(snapshotCreateErrorMessage(t, {}, 'web-01', 502)).toBe('inventory.snapshotCreateFailed({"name":"web-01"}): HTTP 502')
  })
})
