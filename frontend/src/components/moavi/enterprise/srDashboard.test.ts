// MOAVI Site Recovery 대시보드 계산 — 활동 문장, 대역폭 묶기, 단위
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { describe, expect, it } from 'vitest'

import { srActivityText, srAgo, srBucketThroughput, srBytes, srDuration, srRate } from './srDashboard'

describe('srActivityText', () => {
  it('turns every engine log line into the screen language', () => {
    expect(srActivityText('Sync ended: 1 synced, 0 not', false)).toEqual({ kind: 'ok', text: '동기화 완료 — VM 1대 성공, 실패 없음' })
    expect(srActivityText('Sync ended: 3 synced, 1 not', false)).toEqual({ kind: 'warn', text: '동기화 완료 — VM 3대 성공, 1대 실패' })
    expect(srActivityText('Sync ended: 2 synced, 0 not', true).text).toBe('Sync finished — 2 VMs synced, no failures')
    expect(srActivityText('VM 102 (a-prd-db01): synced 1 disk(s)', false)).toEqual({ kind: 'disk', text: 'VM 102 a-prd-db01 — 디스크 1개 동기화' })
    expect(srActivityText('VM 7: synced 2 disk(s)', true).text).toBe('VM 7 — 2 disks synced')
    expect(srActivityText('VM 102 (db): rbd export-diff failed', false)).toEqual({ kind: 'fail', text: 'VM 102 db — 실패: rbd export-diff failed' })
    expect(srActivityText('VM 9: replica removed for a full reseed', false).text).toBe('VM 9 — 전체 재동기화를 위해 복제본 삭제')
    expect(srActivityText('Sync failed: ssh timeout', false)).toEqual({ kind: 'fail', text: '동기화 실패: ssh timeout' })
    expect(srActivityText('Sync cancelled by the operator', false).text).toBe('운영자가 동기화를 취소함')
    expect(srActivityText('No guest matches the job', false).text).toBe('작업에 맞는 VM 이 없음')
  })

  it('keeps an unknown line as it is', () => {
    expect(srActivityText('Something new', false)).toEqual({ kind: 'info', text: 'Something new' })
  })
})

describe('srBucketThroughput', () => {
  const now = Date.parse('2026-12-03T12:00:00Z')
  it('buckets per path with the peak, drops samples outside the window and fills empty buckets with 0', () => {
    const r = srBucketThroughput({
      'A → B': [
        { timestamp: '2026-12-03T11:40:00Z', bytes_per_sec: 100 },
        { timestamp: '2026-12-03T11:50:00Z', bytes_per_sec: 300 },
        { timestamp: '2026-12-01T00:00:00Z', bytes_per_sec: 999 },
      ],
      'C → D': [{ timestamp: '2026-12-03T02:10:00Z', bytes_per_sec: 50 }],
    }, '24h', now)
    expect(r.rows).toHaveLength(48)
    expect(r.keys).toEqual(['A → B', 'C → D'])
    const last = r.rows[r.rows.length - 1]
    expect(last['A → B']).toBe(300)
    expect(r.rows.find(x => x['C → D'] > 0)!['C → D']).toBe(50)
    expect(r.peak).toBe(300)
    expect(r.count).toBe(3)
    expect(Math.round(r.avg)).toBe(150)
    expect(r.rows.every(x => typeof x['A → B'] === 'number')).toBe(true)
  })

  it('uses coarser buckets for longer windows', () => {
    expect(srBucketThroughput({}, '7d', now).rows).toHaveLength(56)
    expect(srBucketThroughput({}, '30d', now).rows).toHaveLength(60)
  })
})

describe('units', () => {
  it('formats bytes, rates, durations and ages', () => {
    expect(srBytes(0)).toBe('0 B')
    expect(srBytes(1.3 * 1024 ** 3)).toBe('1.3 GB')
    expect(srRate(5 * 1024 * 1024)).toBe('5.0 MB/s')
    expect(srDuration(660, false)).toBe('11분')
    expect(srDuration(660, true)).toBe('11m')
    const now = Date.parse('2026-12-03T12:00:00Z')
    expect(srAgo('2026-12-03T11:49:00Z', false, now)).toBe('11분 전')
    expect(srAgo('2026-12-03T11:59:55Z', true, now)).toBe('just now')
    expect(srAgo(null, false, now)).toBe('—')
  })
})
