import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ conns: [] as any[], quick: vi.fn(), full: vi.fn() }))
vi.mock('@/lib/tenant', () => ({ getSessionPrisma: async () => ({ connection: { findMany: async () => m.conns } }), getCurrentTenantId: async () => 'default' }))
vi.mock('@/lib/rbac', () => ({ checkPermission: async () => null, PERMISSIONS: {} }))
vi.mock('@/lib/moavi/bmc/status', () => ({ mapLimited: (a: any[], _n: number, f: any) => Promise.all(a.map(f)) }))
vi.mock('@/lib/moavi/hv/alarmAcks', () => ({ getHvAlarmAcks: async () => ({}), validHvAck: () => null }))
vi.mock('@/lib/moavi/hv', () => ({ HV_CONN_SELECT: {}, HV_KINDS: ['vmware', 'hyperv'], providerOf: () => null, hvQuickOf: m.quick, hvMonitorOf: m.full }))

import { GET } from './route'

const MON = { hosts: [], vms: [], alarms: [] }
beforeEach(() => { m.conns = ['fast', 'slow', 'down'].map(id => ({ id, name: id, type: 'vmware', baseUrl: '' })) })
afterEach(() => vi.clearAllMocks())

it('partial: sends what has arrived, and lists a slow server as being read, not as disconnected', async () => {
  m.quick.mockImplementation(async (c: any) => c.id === 'fast' ? { value: MON, refreshing: false } : c.id === 'slow' ? { refreshing: true } : { error: 'boom', refreshing: false })
  const j = await (await GET(new Request('http://x/api/v1/moavi/hv?partial=1'))).json()
  expect(j.data.map((c: any) => [c.id, c.ok])).toEqual([['fast', true], ['down', false]])
  expect(j.reading).toEqual([{ id: 'slow', name: 'slow', type: 'vmware' }])
  expect(j.refreshing).toBe(true)
})

it('without partial: waits for every server, as before', async () => {
  m.full.mockResolvedValue(MON)
  const j = await (await GET(new Request('http://x/api/v1/moavi/hv'))).json()
  expect(j.data).toHaveLength(3)
  expect(j.reading).toBeUndefined()
  expect(m.quick).not.toHaveBeenCalled()
})
