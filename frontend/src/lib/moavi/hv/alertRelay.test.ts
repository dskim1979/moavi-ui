// MOAVI 다른 하이퍼바이저 경보 넘기기 — 현황 → 엔진에 넘길 모양
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db/prisma', () => ({ prisma: {} }))
vi.mock('@/lib/orchestrator/client', () => ({ orchestratorFetch: vi.fn() }))
vi.mock('./index', () => ({ HV_CONN_SELECT: {}, HV_KINDS: [], hvMonitorOf: vi.fn() }))
vi.mock('@/lib/moavi/bmc/status', () => ({ mapLimited: vi.fn() }))

import { externalStatusOf } from './alertRelay'

const host = (o: any) => ({ name: 'h', connection: 'connected', power: 'poweredOn', maintenance: false, cpuUsedMhz: 50, cpuTotalMhz: 200, memUsedBytes: 3, memTotalBytes: 4, ...o })

describe('externalStatusOf', () => {
  it('호스트 상태·사용률, 데이터스토어 사용률', () => {
    const m: any = {
      hosts: [host({ name: 'a' }), host({ name: 'b', connection: 'notResponding' }), host({ name: 'c', maintenance: true }), host({ name: 'd', power: 'poweredOff' }), host({ name: 'e', cpuTotalMhz: 0 })],
      datastores: [{ name: 'ds', capacity: 1000, free: 250, accessible: true }, { name: 'x', capacity: 0, free: 0, accessible: false }],
    }
    expect(externalStatusOf('c1', m)).toEqual({
      id: 'c1',
      hosts: [
        { name: 'a', state: 'ok', cpuPct: 25, memPct: 75 },
        { name: 'b', state: 'down', cpuPct: 25, memPct: 75 },
        { name: 'c', state: 'maintenance', cpuPct: 25, memPct: 75 },
        { name: 'd', state: 'off', cpuPct: 25, memPct: 75 },
        { name: 'e', state: 'ok', cpuPct: null, memPct: 75 },
      ],
      datastores: [{ name: 'ds', accessible: true, usedPct: 75 }, { name: 'x', accessible: false, usedPct: null }],
    })
  })
})
