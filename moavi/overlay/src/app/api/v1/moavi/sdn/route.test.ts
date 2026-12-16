import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ pveFetch: vi.fn<(c: any, p: string, o?: any) => Promise<any>>(), checkPermission: vi.fn<(...a: any[]) => Promise<any>>(), own: { value: null as Set<string> | null }, audit: vi.fn<(e: any) => Promise<void>>(), guests: { value: 0 } }))
vi.mock('@/lib/proxmox/client', () => ({ pveFetch: h.pveFetch }))
vi.mock('@/lib/rbac', () => ({ checkPermission: h.checkPermission, PERMISSIONS: { CONNECTION_VIEW: 'connection.view', CONNECTION_MANAGE: 'connection.manage' } }))
vi.mock('@/lib/audit/withAudit', () => ({ withAudit: (_s: unknown, h: unknown) => h }))
vi.mock('@/lib/audit', () => ({ audit: h.audit }))
vi.mock('@/lib/connections/getConnection', () => ({ getConnectionById: async (id: string) => ({ id }) }))
vi.mock('@/lib/vdc/sdnReadScope', () => ({ sdnOwnVnets: async () => h.own.value }))
vi.mock('@/lib/vdc/sdn', () => ({ countVnetAttachments: async () => h.guests.value }))
vi.mock('@/lib/db/prisma', () => ({ prisma: {
  vdc: { findMany: async () => [{ sdnZoneName: 'cust', vnets: [{ pveName: 'custnet', zoneName: 'shared' }] }] }, sdnVlanZone: { findMany: async () => [] }, sdnEvpnZoneMember: { findMany: async () => [] },
} }))

import { DELETE, GET, POST } from './route'

const call = (fn: (r: Request) => Promise<Response>, body: object) => fn(new Request('http://x/', { method: 'POST', body: JSON.stringify({ connectionId: 'c', ...body }) }))
const writes = () => h.pveFetch.mock.calls.filter(([, , o]) => o?.method).map(([, p, o]) => [o.method, p, String(o.body ?? '')])

beforeEach(() => {
  h.own.value = null
  h.guests.value = 0
  h.audit.mockReset()
  h.checkPermission.mockReset().mockResolvedValue(null)
  h.pveFetch.mockReset().mockImplementation(async (_c, path, o) => {
    if (o?.method) return null
    if (path.startsWith('/cluster/sdn/zones')) return [{ zone: 'prod', type: 'vlan', bridge: 'vmbr0', mtu: 1400 }, { zone: 'cust', type: 'vxlan' }]
    if (path.includes('/subnets')) return [{ subnet: 'prod-10.0.0.0-24', cidr: '10.0.0.0/24', gateway: '10.0.0.1' }]
    if (path.startsWith('/cluster/sdn/vnets')) return [{ vnet: 'web', zone: 'prod', tag: 10 }]

    return []
  })
})

describe('SDN edit route', () => {
  it('creates, changes and removes, with an audit entry each', async () => {
    expect((await call(POST, { create: true, item: { kind: 'vnet', id: 'db', zone: 'prod', tag: 20 } })).status).toBe(200)
    expect((await call(POST, { item: { kind: 'zone', id: 'prod', type: 'vlan', bridge: 'vmbr1' } })).status).toBe(200)
    expect((await call(POST, { item: { kind: 'subnet', vnet: 'web', cidr: '10.0.0.0/24', gateway: '10.0.0.254' } })).status).toBe(200)
    expect((await call(DELETE, { item: { kind: 'vnet', id: 'web' } })).status).toBe(200)
    expect(writes()).toEqual([
      ['POST', '/cluster/sdn/vnets', 'vnet=db&type=vnet&zone=prod&tag=20'], ['PUT', '/cluster/sdn/zones/prod', 'bridge=vmbr1&delete=mtu'],
      ['PUT', '/cluster/sdn/vnets/web/subnets/prod-10.0.0.0-24', 'gateway=10.0.0.254'], ['DELETE', '/cluster/sdn/vnets/web', ''],
    ])
    expect(h.audit).toHaveBeenCalledTimes(4)
  })

  it.each([
    ['a zone of a vDC', POST, { item: { kind: 'zone', id: 'cust', type: 'vxlan', peers: ['10.0.0.1'] } }], ['a new VNet in a zone of a vDC', POST, { create: true, item: { kind: 'vnet', id: 'x', zone: 'shared' } }],
    ['a subnet of a vDC network', POST, { create: true, item: { kind: 'subnet', vnet: 'custnet', cidr: '10.1.0.0/24' } }], ['removing a VNet of a vDC', DELETE, { item: { kind: 'vnet', id: 'custnet' } }],
  ])('refuses %s', async (_n, fn, body) => {
    expect((await call(fn, body)).status).toBe(409)
    expect(writes()).toEqual([])
  })

  it('refuses a VNet that guests use, a customer tenant, and a changed type', async () => {
    h.guests.value = 2
    expect((await call(DELETE, { item: { kind: 'vnet', id: 'web' } })).status).toBe(409)
    expect((await call(POST, { item: { kind: 'zone', id: 'prod', type: 'simple' } })).status).toBe(400)
    h.own.value = new Set()
    expect((await call(POST, { create: true, item: { kind: 'vnet', id: 'db', zone: 'prod' } })).status).toBe(403)
    expect(writes()).toEqual([])
  })

  it('names the wrong fields, and marks the networks of a vDC', async () => {
    const bad = await call(POST, { create: true, item: { kind: 'zone', id: 'a', type: 'vlan' } })
    expect(bad.status).toBe(400)
    expect((await bad.json()).fields).toContain('bridge')
    const { data } = await (await GET(new Request('http://x/?connectionId=c'))).json()
    expect(data.zones.map((z: any) => [z.zone, z.managed])).toEqual([['prod', false], ['cust', true]])
    expect(data.vnets[0].subnets[0].cidr).toBe('10.0.0.0/24')
  })
})
