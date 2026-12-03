import { describe, expect, it } from 'vitest'

import { zoneBaselines } from './zoneBaseline'

const now = Date.parse('2026-12-03T12:00:00Z')
const at = (hoursAgo: number) => new Date(now - hoursAgo * 3600_000).toISOString()

describe('zoneBaselines', () => {
  it('compares the last 24 hours with the average day before, per source zone', () => {
    const buckets = [
      { at: at(1), zone: 'db', src_zone: 'Web', hits: 500 },
      { at: at(25), zone: 'db', src_zone: 'web', hits: 100 },
      { at: at(49), zone: 'db', src_zone: 'web', hits: 100 },
      { at: at(2), zone: 'db', src_zone: 'app', hits: 10 },
    ]
    const m = zoneBaselines(buckets, now)
    const web = m.get('web')!
    expect(web.recent).toBe(500)
    expect(web.avgDay).toBe(100)
    expect(web.ratio).toBe(5)
    expect(web.level).toBe('spike')
    expect(web.spark[7]).toBe(500)
    expect(web.band[7]).toEqual({ lo: 0, hi: 100 })
    expect(m.get('app')!.level).toBe('new')
  })

  it('an outbound row counts for the emitting zone, and old rows are ignored', () => {
    const m = zoneBaselines([{ at: at(3), zone: 'db', src_zone: '', hits: 5, direction: 'out' }, { at: at(24 * 8), zone: 'x', src_zone: 'old', hits: 9 }], now)
    expect(m.get('db')!.recent).toBe(5)
    expect(m.has('old')).toBe(false)
  })
})
