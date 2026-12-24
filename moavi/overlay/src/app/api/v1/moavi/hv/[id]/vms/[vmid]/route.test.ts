import { afterEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ check: vi.fn(async () => null as any), audit: vi.fn(async () => {}), action: vi.fn(async () => 'done'), quick: vi.fn() }))
vi.mock('@/lib/audit/withAudit', () => ({ withAudit: (_o: unknown, h: unknown) => h }))
vi.mock('@/lib/tenant', () => ({ getSessionPrisma: async () => ({ connection: { findFirst: async ({ where }: any) => where.id === 'c1' ? { id: 'c1', name: 'vc', type: 'vmware' } : null } }) }))
vi.mock('@/lib/rbac', () => ({ checkPermission: m.check, PERMISSIONS: { CONNECTION_VIEW: 'connection.view', VM_START: 'vm.start', VM_STOP: 'vm.stop', VM_RESTART: 'vm.restart', VM_SUSPEND: 'vm.suspend', VM_SNAPSHOT: 'vm.snapshot', VM_CLONE: 'vm.clone' } }))
vi.mock('@/lib/audit', () => ({ auditResource: m.audit }))
vi.mock('@/lib/moavi/hv', async () => {
  const real = await vi.importActual<any>('@/lib/moavi/hv/index')
  return { HV_CONN_SELECT: {}, HV_KINDS: ['vmware'], forgetHvMonitor: () => {}, providerOf: () => ({ action: m.action, snapshots: async () => [] }),
    hvVmResourceId: real.hvVmResourceId, hvVmNameOf: async (_c: any, id: string) => (await m.quick())?.value?.vms.find((v: any) => v.mor === id)?.name || id }
})

import { GET, POST } from './route'

const ctx = { params: Promise.resolve({ id: 'c1', vmid: 'vm-7' }) }
const post = (body: unknown) => POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }), ctx as any)
afterEach(() => vi.clearAllMocks())

it('checks the permission on this connection and VM, not resource-less', async () => {
  m.quick.mockResolvedValue({ value: { vms: [] } })
  await post({ action: 'powerOn' })
  expect(m.check).toHaveBeenCalledWith('vm.start', 'vm', 'c1:vm-7')
  await GET(new Request('http://x'), ctx as any)
  expect(m.check).toHaveBeenLastCalledWith('connection.view', 'vm', 'c1:vm-7')
})

it('a refusal stops the action before the hypervisor is touched', async () => {
  m.check.mockResolvedValueOnce(new Response('{}', { status: 403 }))
  const res = await post({ action: 'powerOff' })
  expect(res.status).toBe(403)
  expect(m.action).not.toHaveBeenCalled()
})

it('audits the VM name the server read, not the name sent in the body', async () => {
  m.quick.mockResolvedValue({ value: { vms: [{ mor: 'vm-7', name: 'db-real' }] } })
  await post({ action: 'powerOn', vmName: 'someone-else' })
  expect(m.audit).toHaveBeenCalledWith('start', 'vms', 'vmware-vm', 'c1:vm-7', 'db-real', expect.anything())
})

it('falls back to the VM id when the name is not known', async () => {
  m.quick.mockResolvedValue({})
  await post({ action: 'powerOn', vmName: 'fake' })
  expect((m.audit.mock.calls[0] as unknown[])[4]).toBe('vm-7')
})
