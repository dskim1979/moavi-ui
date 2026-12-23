// MOAVI 현황 관제 — 스캔 의심 · 최근 막힌 흐름 · 많이 막힌 포트
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { describe, expect, it } from 'vitest'

import type { MicrosegSuggestion } from '@/lib/microseg/types'

import { netWatch } from './netWatch'

const seen = (id: string, kind: 'blocked' | 'would_block', srcIp: string, dst: string, dport: string, hits: number, last: string): MicrosegSuggestion => ({
  id, policy_id: 'p', connection_id: 'c', kind, src_key: srcIp, src_ip: srcIp, src_zone_id: 'web', dst_ip: '10.0.2.11', dst_zone_id: dst, proto: 'tcp', dport, hits,
  first_seen: '', last_seen: last, status: 'pending',
})

describe('netWatch', () => {
  it('counts the pending flows, and finds no scan in a few ports', () => {
    const w = netWatch([seen('a', 'blocked', '10.0.0.1', 'db', '22', 5, '2026-12-23T01:00:00Z'), seen('b', 'would_block', '10.0.0.1', 'db', '5432', 9, '2026-12-23T02:00:00Z')])
    expect(w.totals).toEqual({ blocked: 1, unprotected: 1, blockedHits: 5 })
    expect(w.scans).toEqual([])
    expect(w.recent.map(r => r.service)).toEqual(['SSH 22'])
    expect(w.byZone.get('db')).toBe(1)
  })

  it('says a scan when one source knocks on many ports of one zone, and lists it once among the latest', () => {
    const many = Array.from({ length: 30 }, (_, i) => seen(`k${i}`, 'blocked', '10.9.9.9', 'db', String(4000 + i), 2, `2026-12-23T03:${String(i).padStart(2, '0')}:00Z`))
    const w = netWatch([...many, seen('a', 'blocked', '10.0.0.1', 'db', '22', 50, '2026-12-23T01:00:00Z')])
    expect(w.scans).toEqual([{ src: '10.9.9.9', srcZone: 'web', dstZone: 'db', ports: 30, hits: 60, lastSeen: '2026-12-23T03:29:00Z' }])
    expect(w.recent.map(r => r.scan)).toEqual([true, false])
    expect(w.ports[0]).toMatchObject({ service: 'SSH 22', hits: 50, cat: 'remote' })
    expect(w.ports).toHaveLength(5)
  })
})
