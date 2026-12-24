import { beforeEach, describe, expect, it, vi } from 'vitest'

const { pveFetch, checkPermission, scope, audit, vdc } = vi.hoisted(() => ({
  pveFetch: vi.fn<(conn: any, path: string, opts?: any) => Promise<any>>(), checkPermission: vi.fn<(...a: any[]) => Promise<any>>(), scope: { value: { kind: 'provider' } as any }, audit: vi.fn<(e: any) => Promise<void>>(), vdc: { value: null as any },
}))
vi.mock('@/lib/proxmox/client', () => ({ pveFetch }))
vi.mock('@/lib/rbac', () => ({ checkPermission, buildVmResourceId: (...p: string[]) => p.join(':'), PERMISSIONS: { VM_MIGRATE: 'vm.migrate' } }))
vi.mock('@/lib/audit', () => ({ audit }))
vi.mock('@/lib/tenant', () => ({ getCurrentTenantId: async () => 't' }))
vi.mock('@/lib/tenant/infraScope', () => ({ getTenantInfrastructureScope: async () => scope.value, canMigrateConnections: (i: any) => i.kind === 'provider' }))
vi.mock('@/lib/connections/getConnection', () => ({ getConnectionById: async (id: string) => ({ id, name: id }) }))
vi.mock('@/lib/migration/ccm-prereqs', () => ({ captureReplicationJobs: async () => [] }))
vi.mock('@/lib/migration/remoteMigrateEndpoint', () => ({ buildRemoteMigrateEndpoint: async () => ({ ok: true, endpoint: 'ENDPOINT' }) }))
vi.mock('@/lib/migration/tunnelVersion', () => ({ checkMigrationTunnel: async () => null, tunnelTooOldMessage: () => '' }))
vi.mock('@/lib/vdc/move/context', () => ({ findVdcByPool: async () => vdc.value }))
vi.mock('@/lib/cache/guestSetRefresh', () => ({ refreshCachedGuests: async () => undefined }))

import { GET, POST } from './route'

const body = { connectionId: 'a', node: 'pve1', vmid: 101, targetConnectionId: 'b', targetNode: 'dr1', targetVmid: 101, storageMap: { zfs: 'tank' }, bridgeMap: { vmbr0: 'vmbr1' } }
const post = (b: object) => POST(new Request('http://x/', { method: 'POST', body: JSON.stringify(b) }))
let snapshots: any[]
let targetGuests: any[]

beforeEach(() => {
  scope.value = { kind: 'provider' }
  vdc.value = null
  snapshots = [{ name: 'current' }]
  targetGuests = []
  audit.mockReset()
  checkPermission.mockReset().mockResolvedValue(null)
  pveFetch.mockReset().mockImplementation(async (conn, path) => {
    if (path.endsWith('/remote_migrate')) return 'UPID:pve1:1'
    if (path.endsWith('/config')) return { hostname: 'web', rootfs: 'zfs:subvol-101-disk-0', net0: 'name=eth0,bridge=vmbr0' }
    if (path.endsWith('/status/current')) return { status: 'running' }
    if (path.endsWith('/snapshot')) return snapshots
    if (path.startsWith('/cluster/resources')) return conn.id === 'b' ? targetGuests : [{ vmid: 101, pool: 'p' }]
    if (path === '/nodes') return [{ node: 'dr1', status: 'online' }]
    if (path.includes('/storage?')) return [{ storage: 'tank', active: 1 }]
    if (path.includes('/network?')) return [{ iface: 'vmbr1' }]
    if (path === '/cluster/nextid') return '200'

    return { status: 'running' }
  })
})
const started = () => pveFetch.mock.calls.find(([, p]) => p.endsWith('/remote_migrate'))

describe('container move route', () => {
  it('starts the copy with one target per storage and network, and records it without the endpoint', async () => {
    const res = await post(body)
    expect(await res.json()).toEqual({ data: { upid: 'UPID:pve1:1' } })
    expect(Object.fromEntries(new URLSearchParams(started()![2].body))).toEqual({ 'target-endpoint': 'ENDPOINT', 'target-storage': 'zfs:tank', 'target-bridge': 'vmbr0:vmbr1', 'target-vmid': '101', restart: '1' })
    expect(JSON.stringify(audit.mock.calls)).not.toContain('ENDPOINT')
  })

  it.each([
    ['a snapshot', () => { snapshots = [{ name: 'old' }, { name: 'current' }] }, 409, 'blocked'],
    ['a number in use', () => { targetGuests = [{ vmid: 101 }] }, 409, 'vmidUsed'],
    ['a customer vDC', () => { vdc.value = { id: 'v' } }, 409, 'blocked'],
    ['a customer tenant', () => { scope.value = { kind: 'iaas' } }, 403, 'owner'],
    ['no right on the target', () => { checkPermission.mockImplementation(async (_p, type) => type === 'connection' ? new Response('{}', { status: 403 }) : null) }, 403, undefined],
  ])('refuses %s before anything starts', async (_name, arrange, status, code) => {
    arrange()
    const res = await post(body)
    expect(res.status).toBe(status)
    // 화면이 알아보고 한국어로 옮기는 코드
    if (code) expect((await res.json()).code).toBe(code)
    expect(started()).toBeUndefined()
  })

  it('refuses a storage the target does not have, and the same cluster', async () => {
    const map = await post({ ...body, storageMap: { zfs: 'x,y:z' } })
    expect([map.status, (await map.json()).code]).toEqual([400, 'mapping'])
    const same = await post({ ...body, targetConnectionId: 'a' })
    expect([same.status, (await same.json()).code]).toEqual([400, 'sameCluster'])
    expect(started()).toBeUndefined()
  })

  it('proposes a free number when the same one is taken', async () => {
    targetGuests = [{ vmid: 101 }]
    const res = await GET(new Request('http://x/?connectionId=a&node=pve1&vmid=101&targetConnectionId=b'))
    expect((await res.json()).data.target.vmid).toBe(200)
  })
})
