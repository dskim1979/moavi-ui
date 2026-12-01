// MOAVI: 백업 콘솔의 데이터스토어 상세 (detail=1) — 관리자에게만 GC·개수 자료, 없으면 기존 호출 그대로
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { clearStoreDetailCache } from '@/lib/moavi/pbsStoreDetailCache'

const { assertVdcPbsAccessMock, getVdcScopeMock, pbsFetchMock } = vi.hoisted(() => ({
  assertVdcPbsAccessMock: vi.fn<(id: string) => Promise<any>>(),
  getVdcScopeMock: vi.fn<(...a: any[]) => Promise<any>>(),
  pbsFetchMock: vi.fn<(...a: any[]) => Promise<any>>(),
}))

vi.mock('@/lib/demo/demo-api', () => ({ demoResponse: vi.fn().mockReturnValue(null) }))
vi.mock('@/lib/rbac', () => ({ checkPermission: vi.fn().mockResolvedValue(null), PERMISSIONS: { BACKUP_VIEW: 'backup.view' } }))
vi.mock('@/lib/vdc/scope', () => ({ assertVdcPbsAccess: assertVdcPbsAccessMock, getVdcScope: getVdcScopeMock }))
vi.mock('@/lib/connections/getConnection', () => ({
  getPbsConnectionById: vi.fn().mockResolvedValue({ id: 'p1' }),
  getPbsConnectionByIdUnscoped: vi.fn().mockResolvedValue({ id: 'p1' }),
}))
vi.mock('@/lib/proxmox/pbs-client', () => ({ pbsFetch: pbsFetchMock }))
vi.mock('@/lib/tenant', () => ({ getCurrentTenantId: vi.fn().mockResolvedValue('default') }))

const call = async (query = '') => {
  const { GET } = await import('./route')
  const res = await GET(new Request(`http://x/api/v1/pbs/p1/datastores${query}`), { params: { id: 'p1' } })

  return (await res.json()).data[0]
}

const paths = () => pbsFetchMock.mock.calls.map(c => c[1])

beforeEach(() => {
  vi.clearAllMocks()
  clearStoreDetailCache()
  getVdcScopeMock.mockResolvedValue({ pbsNamespacesByConnection: new Map([['p1', [{ datastore: 'ds1', namespace: '' }]]]) })
  assertVdcPbsAccessMock.mockResolvedValue({ kind: 'admin' })
  pbsFetchMock.mockImplementation(async (_c: any, path: string) => {
    if (path === '/admin/datastore') return [{ store: 'ds1' }]
    if (path.includes('/status?verbose=true')) {
      return { total: 100, used: 10, avail: 90, counts: { vm: { groups: 3, snapshots: 30 }, ct: { groups: 1, snapshots: 5 } }, 'gc-status': { 'index-data-bytes': 500, 'disk-bytes': 10 } }
    }
    if (path.endsWith('/status')) return { total: 100, used: 10, avail: 90 }
    if (path.endsWith('/gc')) return { 'last-run-endtime': 1700000000 }

    return null
  })
})

describe('GET datastores detail', () => {
  it('adds the GC figures and turns verbose counts into numbers', async () => {
    const ds = await call('?detail=1')

    expect(ds.gcStatus).toMatchObject({ 'index-data-bytes': 500, 'disk-bytes': 10, 'last-run-endtime': 1700000000 })
    expect(ds).toMatchObject({ vmCount: 3, ctCount: 1, hostCount: 0, backupCount: 4 })
  })

  it('keeps the data when the GC job status cannot be read', async () => {
    const plain = pbsFetchMock.getMockImplementation()!

    pbsFetchMock.mockImplementation(async (c: any, path: string) => {
      if (path.endsWith('/gc')) throw new Error('old PBS')

      return plain(c, path)
    })
    expect((await call('?detail=1')).gcStatus).toMatchObject({ 'index-data-bytes': 500 })
  })

  it('asks PBS for the slow verbose status once when the screen asks twice at the same time', async () => {
    const [a, b] = await Promise.all([call('?detail=1'), call('?detail=1')])

    expect(a.gcStatus).toEqual(b.gcStatus)
    expect(paths().filter(p => p.includes('verbose'))).toHaveLength(1)
    expect(paths().filter(p => p.endsWith('/gc'))).toHaveLength(1)
  })

  it('leaves the call as it was without detail', async () => {
    const ds = await call()

    expect(ds.gcStatus).toBeNull()
    expect(paths()).toEqual(['/admin/datastore', '/admin/datastore/ds1/status'])
  })

  it('gives a tenant no whole-datastore figures even when asked', async () => {
    assertVdcPbsAccessMock.mockResolvedValue({ kind: 'tenant', allowed: [{ datastore: 'ds1', namespace: '' }] })
    const ds = await call('?detail=1')

    expect(ds.gcStatus).toBeNull()
    expect(paths()).toEqual(['/admin/datastore', '/admin/datastore/ds1/status'])
  })
})
