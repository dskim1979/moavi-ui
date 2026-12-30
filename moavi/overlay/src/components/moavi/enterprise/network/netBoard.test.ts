// MOAVI 현황 관제판 숫자
import { describe, expect, it } from 'vitest'

import type { MicrosegFlow, MicrosegSuggestion, MicrosegZone } from '@/lib/microseg/types'

import { netBoard } from './netBoard'

const zone = (id: string, o: Partial<MicrosegZone> = {}) => ({ id, name: id, state: 'enforce', egress_state: 'off', isolate_members: false, color: '#123', ...o } as MicrosegZone)
const seen = (id: string, src: string, dst: string, dport: string, hits: number, o: Partial<MicrosegSuggestion> = {}): MicrosegSuggestion => ({
  id, policy_id: 'p', connection_id: 'c', kind: 'blocked', src_key: '', src_ip: '10.0.0.1', src_zone_id: src, dst_ip: '10.0.2.1', dst_zone_id: dst, proto: 'tcp', dport, hits,
  first_seen: '', last_seen: `2026-12-28T0${id.length}:00:00Z`, status: 'pending', ...o,
} as MicrosegSuggestion)

describe('netBoard', () => {
  it('ranks, splits and counts what is pending', () => {
    const zones = [zone('web'), zone('db', { state: 'observe', isolate_members: true }), zone('app', { state: 'disabled' })]
    const flows = [{ id: 'f', src_zone_id: 'web', dst_zone_id: 'db', src_cidr: '', dst_cidr: '', proto: 'tcp', dport: '3306' } as MicrosegFlow]
    const b = netBoard({ zones, flows, suggestions: [
      seen('a', 'web', 'db', '22', 100), seen('bb', 'web', 'db', '22', 50), seen('ccc', 'app', 'web', '80', 10, { kind: 'would_block' }),
      seen('dddd', 'web', 'db', '22', 999, { status: 'dismissed' }),
    ] })
    expect(b.pairs[0]).toMatchObject({ srcZone: 'web', dstZone: 'db', service: 'SSH 22', hits: 150 })
    expect(b.services.map(s => [s.label, s.hits])).toEqual([['SSH 22', 150], ['HTTP 80', 10]])
    expect(b.byZone.map(s => [s.key, s.value])).toEqual([['db', 150], ['web', 10]])
    expect(b.byCat.map(s => s.key)).toEqual(['remote', 'web'])
    expect(b.ingress).toEqual({ enforce: 1, observe: 1, off: 1 })
    expect(b.isolated).toBe(1)
    expect(b.zoneBars.find(z => z.id === 'db')).toMatchObject({ flows: 1, blocked: 1 })
    expect(b.events.map(e => e.id)).toEqual(['ccc', 'bb', 'a'])
    expect(b.totals).toEqual({ kinds: 2, hits: 160 })
  })
})

it('includes traffic without a destination zone in both distributions even when slices are folded', () => {
  const zones = Array.from({ length: 11 }, (_, i) => zone('z' + i))
  const b = netBoard({ zones, flows: [], suggestions: [
    ...zones.map(z => seen(z.id, 'web', z.id, '443', 300)),
    seen('out', 'web', '', '22', 352549),
  ] })
  expect(b.byZone[0]).toMatchObject({ key: '', value: 352549 })
  for (const distribution of [b.byZone, b.byCat]) {
    expect(distribution.reduce((sum, s) => sum + s.value, 0)).toBe(b.totals.hits)
  }
})
