import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  headers: vi.fn<() => Promise<Headers>>(),
  getPrincipal: vi.fn<(...a: any[]) => Promise<any>>(),
  infra: vi.fn<(...a: any[]) => Promise<any>>(),
  checkPermission: vi.fn<(...a: any[]) => Promise<Response | null>>(),
  creator: vi.fn<(...a: any[]) => Promise<boolean>>(),
  audit: vi.fn<(...a: any[]) => Promise<string>>(),
  pveFetch: vi.fn<(...a: any[]) => Promise<any>>(),
}))

vi.mock('next/headers', () => ({ headers: h.headers }))
vi.mock('@/lib/auth/principal', async io => ({
  ...await io<typeof import('@/lib/auth/principal')>(),
  getPrincipal: (...a: any[]) => h.getPrincipal(...a),
}))
vi.mock('@/lib/api-tokens/creatorCheck', () => ({ creatorStillHolds: (...a: any[]) => h.creator(...a) }))
vi.mock('@/lib/tenant/infraScope', async io => ({
  ...await io<typeof import('@/lib/tenant/infraScope')>(),
  getTenantInfrastructureScope: (...a: any[]) => h.infra(...a),
}))
vi.mock('@/lib/tenant', () => ({
  getCurrentTenantId: async () => 'default',
  getTenantConnectionIds: async () => new Set(['c1', 'c2']),
  DEFAULT_TENANT_ID: 'default',
}))
vi.mock('@/lib/connections/getConnection', () => ({ getConnectionById: async (id: string) => ({ id, baseUrl: 'https://pve', apiToken: 't' }) }))
vi.mock('@/lib/proxmox/client', () => ({ pveFetch: (...a: any[]) => h.pveFetch(...a) }))
vi.mock('@/lib/rbac', () => ({
  checkPermission: (...a: any[]) => h.checkPermission(...a),
  buildNodeResourceId: (conn: string, node: string) => `${conn}:${node}`,
  PERMISSIONS: { NODE_NETWORK: 'node.network', CONNECTION_MANAGE: 'connection.manage' },
}))
vi.mock('@/lib/audit', () => ({ audit: (...a: any[]) => h.audit(...a) }))

import { POST } from './route'

const TOKEN = {
  kind: 'token', tokenId: 'tok-a', tenantId: 'default', creatorUserId: 'u-a', connectionIds: ['c1'],
  scopes: ['network:write'], permissions: new Set(['node.view', 'connection.view', 'node.network', 'connection.manage']),
}

function tokenRequest(path: string, entry: string, body?: unknown) {
  h.headers.mockResolvedValue(new Headers({
    authorization: 'Bearer pxc_abcdefgh_secret', 'x-pxc-method': 'POST', 'x-pxc-path': path, 'x-pxc-entry': entry,
  }))
  return new Request(`http://test.local${path}`, {
    method: 'POST',
    ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
  })
}

// 네트워크 만들기: PVE 가 받는 형식으로 보냄 (TTA GS 2026-12-15 결함 1 — autostart 'true' → 400)
const create = (body: Record<string, unknown>) => POST(
  tokenRequest('/api/v1/connections/c1/nodes/n1/network', 'node-network-create', body),
  { params: Promise.resolve({ id: 'c1', node: 'n1' }) },
)
const sent = () => Object.fromEntries((h.pveFetch.mock.calls[0][2].body as URLSearchParams).entries())

beforeEach(() => {
  vi.clearAllMocks()
  h.getPrincipal.mockResolvedValue({ ok: true, principal: TOKEN })
  h.infra.mockResolvedValue({ kind: 'provider' })
  h.creator.mockResolvedValue(true)
  h.checkPermission.mockResolvedValue(null)
  h.audit.mockResolvedValue('audit-1')
  h.pveFetch.mockResolvedValue(null)
})

describe('node network create parameters', () => {
  it('참·거짓 값은 1/0 으로', async () => {
    expect((await create({ iface: 'vmbr9', type: 'bridge', autostart: true, bridge_vlan_aware: false })).status).toBe(200)
    expect(sent()).toMatchObject({ iface: 'vmbr9', type: 'bridge', autostart: '1', bridge_vlan_aware: '0' })
  })

  it('CIDR 표기는 cidr 로, bridge_stp·bridge_fd 는 보내지 않음', async () => {
    await create({ iface: 'vmbr9', type: 'bridge', address: '10.0.0.1/24', netmask: '255.255.255.0', bridge_stp: 'off', bridge_fd: '0' })
    const p = sent()

    expect(p.cidr).toBe('10.0.0.1/24')
    expect(p).not.toHaveProperty('address')
    expect(p).not.toHaveProperty('netmask')
    expect(p).not.toHaveProperty('bridge_stp')
    expect(p).not.toHaveProperty('bridge_fd')
  })

  it('본딩 필드는 PVE 이름으로 (예전 이름으로 와도)', async () => {
    await create({ iface: 'bond0', type: 'bond', bond_mode: 'active-backup', bond_primary: 'eno1', 'bond-xmit-hash-policy': 'layer2', slaves: 'eno1 eno2' })
    const p = sent()

    expect(p).toMatchObject({ 'bond-primary': 'eno1', bond_xmit_hash_policy: 'layer2', slaves: 'eno1 eno2' })
    expect(p).not.toHaveProperty('bond_primary')
    expect(p).not.toHaveProperty('bond-xmit-hash-policy')
  })
})
