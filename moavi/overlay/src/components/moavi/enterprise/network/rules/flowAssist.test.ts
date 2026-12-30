// MOAVI 새 허용 흐름 창 도우미 — 관찰 통신 묶기, 겹침, 풀리는 통신
import { describe, expect, it } from 'vitest'

import type { MicrosegFlow, MicrosegSuggestion } from '@/lib/microseg/types'

import { ruleChecks, flowOverlap, observedBetween, portCovered, unblockedBy } from './flowAssist'

const sug = (o: Partial<MicrosegSuggestion>): MicrosegSuggestion => ({
  id: Math.random().toString(36), policy_id: 'p', connection_id: 'c', kind: 'blocked', src_key: '', src_ip: '10.0.0.1', src_zone_id: 'web',
  dst_ip: '10.0.0.2', dst_zone_id: 'db', proto: 'tcp', dport: '3306', hits: 10, first_seen: '2026-12-27T00:00:00Z', last_seen: '2026-12-28T00:00:00Z', status: 'pending', ...o,
} as MicrosegSuggestion)
const flow = (o: Partial<MicrosegFlow>): MicrosegFlow => ({
  id: 'f1', policy_id: 'p', src_zone_id: 'web', src_cidr: '', dst_zone_id: 'db', dst_cidr: '', proto: 'tcp', dport: '3306', comment: '', origin: 'manual', created_by: '', ...o,
} as MicrosegFlow)
const v = { src_zone_id: 'web', src_cidr: '', dst_zone_id: 'db', dst_cidr: '', proto: 'tcp', dport: '3306' }

describe('observedBetween', () => {
  it('두 영역 사이 들어오는 통신만, 서비스마다 합쳐 많은 순', () => {
    const list = [
      sug({ hits: 5 }), sug({ hits: 7, kind: 'would_block' }), sug({ dport: '5355', hits: 100, kind: 'would_block' }),
      sug({ src_zone_id: 'app', hits: 999 }), sug({ direction: 'out', hits: 999 }),
    ]
    const got = observedBetween(list, 'web', 'db')
    expect(got.map(o => [o.dport, o.hits, o.blocked])).toEqual([['5355', 100, false], ['3306', 12, true]])
  })
  it('한쪽이라도 비면 없음', () => expect(observedBetween([sug({})], 'web', '')).toEqual([]))
})

describe('portCovered', () => {
  it('빈 목록은 모든 포트', () => expect(portCovered('22', '')).toBe(true))
  it('범위와 목록', () => {
    expect(portCovered('8050', '8000:8100')).toBe(true)
    expect(portCovered('443', '80,443')).toBe(true)
    expect(portCovered('22', '80,443')).toBe(false)
  })
})

describe('flowOverlap', () => {
  it('똑같은 흐름', () => expect(flowOverlap([flow({})], v).same?.id).toBe('f1'))
  it('고치는 중인 자신은 빼기', () => expect(flowOverlap([flow({})], v, 'f1').same).toBeNull())
  it('모든 포트 흐름이 이미 덮음', () => expect(flowOverlap([flow({ id: 'all', dport: '' })], v).covering?.id).toBe('all'))
  it('같은 출발 · 목적의 다른 흐름', () => {
    const o = flowOverlap([flow({ id: 'h', dport: '80' }), flow({ id: 'x', src_zone_id: 'app' })], v)
    expect([o.same, o.covering, o.others.map(f => f.id)]).toEqual([null, null, ['h']])
  })
})

describe('unblockedBy', () => {
  it('고른 서비스로 풀리는 관찰 통신', () => {
    const obs = observedBetween([sug({ hits: 3 }), sug({ dport: '5355', hits: 9 })], 'web', 'db')
    expect(unblockedBy(obs, 'tcp', '3306').map(o => o.dport)).toEqual(['3306'])
    expect(unblockedBy(obs, 'udp', '3306')).toEqual([])
  })
})

it('중복과 부분 겹침을 구분하고 다른 영역과 프로토콜은 제외한다', () => {
  const checks = ruleChecks([flow({}), flow({id:'copy'}), flow({id:'range',dport:'3300:3400'}),
    flow({id:'other',dst_zone_id:'other'}), flow({id:'udp',proto:'udp'})])
  expect(checks.get('copy')).toEqual(new Set(['duplicate','overlap']))
  expect(checks.get('range')).toEqual(new Set(['overlap']))
  expect(checks.size).toBe(3)
})
