import { describe, expect, it, vi } from 'vitest'

// 시간 구성 편집의 시간대 목록 (TTA GS 2026-12-15 결함 5): PVE 에 목록 API 가 없어 서버가 직접 줌
const pveFetch = vi.fn(async (_c: unknown, path: string) => {
  if (path.endsWith('/time')) return { timezone: 'Asia/Seoul', localtime: 1, time: 1 }
  throw new Error(`No 'get' handler defined for '${path}'`)
})

vi.mock('@/lib/proxmox/client', () => ({ pveFetch: (...a: any[]) => (pveFetch as any)(...a) }))
vi.mock('@/lib/connections/getConnection', () => ({ getConnectionById: async (id: string) => ({ id }) }))
vi.mock('@/lib/rbac', () => ({ checkPermission: async () => null, PERMISSIONS: { NODE_VIEW: 'node.view', NODE_MANAGE: 'node.manage' } }))
vi.mock('@/lib/audit/withAudit', () => ({ withAudit: (fn: any) => fn }))
vi.mock('@/lib/tenant/iaasGuard', () => ({ denyIaasTenant: async () => null }))

import { GET } from './route'

describe('node system time section', () => {
  it('PVE 를 부르지 않고 IANA 시간대 목록을 줌 (UTC·노드의 지금 값 포함)', async () => {
    const res = await GET(new Request('http://t/api?section=time'), { params: Promise.resolve({ id: 'c1', node: 'n1' }) })
    const { data } = await res.json()

    expect(data.time.timezone).toBe('Asia/Seoul')
    expect(data.timezones.length).toBeGreaterThan(300)
    expect(data.timezones).toEqual(expect.arrayContaining(['UTC', 'Asia/Seoul', 'Europe/Paris']))
    expect(pveFetch.mock.calls.some(c => String(c[1]).includes('timezones'))).toBe(false)
  })
})
