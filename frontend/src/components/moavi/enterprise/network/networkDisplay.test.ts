import { describe, expect, it } from 'vitest'
import { axisScale, byteAxis, eventStamp, serverClock } from './networkDisplay'

describe('network display', () => {
  it('uses integer steps, keeps the peak in range and scales bytes in binary units', () => {
    expect(axisScale(1)).toEqual({ max: 1, ticks: [] })
    expect(axisScale(31)).toEqual({ max: 40, ticks: [10, 20, 30] })
    expect(axisScale(18001)).toEqual({ max: 20000, ticks: [5000, 10000, 15000] })
    expect(axisScale(3584, 1024)).toEqual({ max: 4096, ticks: [1024, 2048, 3072] })
  })
  it('uses the same binary scale in the sFlow volume charts', () => {
    const gib = 1024 ** 3
    expect(byteAxis(3.9 * gib)).toEqual({ domain: [0, 4 * gib], ticks: [0, gib, 2 * gib, 3 * gib, 4 * gib] })
    expect(byteAxis(0).ticks).toEqual([0, 1])
  })
  it('uses the server date at midnight and handles an invalid timestamp', () => {
    const clock = serverClock('Asia/Seoul')
    const today = clock(Date.parse('2026-12-30T15:00:01Z')).date
    expect(eventStamp('2026-12-30T15:00:00Z', clock, today)).toBe('00:00:00')
    expect(eventStamp('2026-12-30T14:59:59Z', clock, today)).toBe('12-30 23:59')
    expect(eventStamp('', clock, today)).toBe('—')
  })
})
