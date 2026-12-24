import { describe, expect, it } from 'vitest'

import { kstDateTime, kstDayKey, kstStartOfDay } from './kst'

describe('KST helpers', () => {
  it('puts 16:00 UTC on the next KST day', () => {
    expect(kstDayKey('2026-12-23T14:59:59Z')).toBe('2026-12-23')
    expect(kstDayKey('2026-12-23T15:00:00Z')).toBe('2026-12-24')
  })

  it('starts the KST day at 15:00 UTC the day before', () => {
    expect(new Date(kstStartOfDay('2026-12-24T03:00:00Z')).toISOString()).toBe('2026-12-23T15:00:00.000Z')
  })

  it('prints KST wall time', () => {
    expect(kstDateTime('2026-12-23T15:04:05Z')).toBe('2026-12-24 00:04 KST')
    expect(kstDateTime('2026-12-23T15:04:05Z', true)).toBe('2026-12-24 00:04:05 KST')
    expect(kstDateTime('nope')).toBe('')
  })
})
