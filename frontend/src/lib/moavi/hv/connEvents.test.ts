// MOAVI 연결 끊김·복구 이력 → 이벤트 줄
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/orchestrator/client', () => ({ orchestratorFetch: vi.fn() }))

import { connectionEventsOf } from './connEvents'

const row = (o: any) => ({ id: 'a1', connection_id: 'c1', type: 'connection_down', resource: 'Hyper-V', resource_type: 'hyperv', message: '연결 Hyper-V(Hyper-V) 에 닿지 않습니다', first_seen_at: '2026-12-31T08:00:00.000Z', status: 'active', ...o })

describe('connectionEventsOf', () => {
  it('열린 경보는 끊김 한 줄, 닫힌 경보는 끊김·복구 두 줄', () => {
    const names = new Map([['c1', 'Hyper-V']])
    const open = connectionEventsOf([row({})], names)
    expect(open).toHaveLength(1)
    expect(open[0]).toMatchObject({ level: 'error', typeLabel: '연결 끊김', category: 'log', ts: '2026-12-31T08:00:00.000Z', connectionName: 'Hyper-V' })

    const closed = connectionEventsOf([row({ status: 'resolved', resolved_at: '2026-12-31T08:42:00.000Z' })], names)
    expect(closed.map(e => e.typeLabel)).toEqual(['연결 끊김', '연결 복구'])
    expect(closed[1]).toMatchObject({ level: 'info', ts: '2026-12-31T08:42:00.000Z' })
    expect(closed[1].message).toContain('42분')
  })

  it('보이지 않는 연결·모르는 종류는 버림', () => {
    expect(connectionEventsOf([row({ connection_id: 'other' }), row({ type: 'cpu' })], new Map([['c1', 'x']]))).toEqual([])
  })

  it('호스트 응답 없음은 호스트 이름을 노드로', () => {
    const [e] = connectionEventsOf([row({ type: 'hv_host_down', resource: 'esx1', resource_type: 'host' })], new Map([['c1', 'vCenter']]))
    expect(e).toMatchObject({ typeLabel: '호스트 응답 없음', node: 'esx1' })
  })
})
