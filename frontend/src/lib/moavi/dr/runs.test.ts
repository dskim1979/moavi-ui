import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db/prisma', () => ({ prisma: {} }))

import { bytesPerSec, runRow, RUN_WINDOWS } from './runs'

describe('복제 회차 기록 (대역폭 그래프)', () => {
  it('회차 → 한 줄: 초는 밀리초로, 빈 값은 0, 시각이 이상하면 넣지 않음', () => {
    expect(runRow({ at: '2026-12-18T10:00:00Z', kind: 'delta', ok: true, bytes: 1048576.4, durationSec: 2.5 }))
      .toEqual({ at: '2026-12-18T10:00:00.000Z', kind: 'delta', ok: true, bytes: 1048576, durationMs: 2500 })
    expect(runRow({ at: '2026-12-18T10:00:00Z', kind: 'failover', ok: false })).toMatchObject({ bytes: 0, durationMs: 0 })
    expect(runRow({ at: 'nope', kind: 'delta', ok: true })).toBeNull()
  })
  it('속도는 Proxmox 사이트 복구와 같은 계산 (걸린 시간 0 이면 1초로)', () => {
    expect(bytesPerSec(10_000_000, 4000)).toBe(2_500_000)
    expect(bytesPerSec(5000, 0)).toBe(5000)
  })
  it('보기는 Proxmox 사이트 복구와 같은 값', () => {
    expect(Object.keys(RUN_WINDOWS)).toEqual(['1h', '6h', '24h', '7d', '30d'])
  })
})
