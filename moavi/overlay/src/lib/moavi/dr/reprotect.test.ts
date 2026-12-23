// MOAVI 사이트 복구 — 다시 보호 전 확인: VMware 원본이 살아 있을 때만 (아니면 아무것도 지우지 않음)
import { beforeEach, describe, expect, it, vi } from 'vitest'

const hv = vi.hoisted(() => ({ vms: [] as any[], error: null as Error | null, force: [] as boolean[] }))
vi.mock('@/lib/moavi/hv', () => ({ hvMonitorOf: vi.fn(async (_c: any, force: boolean) => { hv.force.push(force); if (hv.error) throw hv.error; return { vms: hv.vms } }) }))
const started = vi.hoisted(() => ({ ids: [] as string[] }))
vi.mock('@/lib/migration/warm/replica', async () => {
  const real = await vi.importActual<any>('@/lib/migration/warm/replica-state')
  return {
    isReprotecting: (id: string) => id === 'busy',
    reprotectBlocker: (job: any) => (job?.config?.replicaFailover ? null : 'Only a replica that was failed over can be protected again'),
    reprotectReplicaFromSource: vi.fn(async (id: string) => { started.ids.push(id); if (id === 'bad') throw new Error('boom') }),
    hasReplicaCopy: real.hasReplicaCopy,
  }
})
vi.mock('@/lib/tenant/background', () => ({ runWithBackgroundTenant: (_t: string, fn: () => any) => Promise.resolve().then(fn) }))

import { reprotectInBackground, reprotectPreflight } from './reprotect'

const conn = { id: 'vc1', name: 'vcenter-01', type: 'vmware' }
const prisma = (c: any = conn) => ({ connection: { findUnique: vi.fn(async () => c) } })
const job = { id: 'j1', status: 'completed', sourceConnectionId: 'vc1', sourceVmId: 'vm-9', sourceVmName: 'erp-db', config: { replica: true, replicaFailover: { at: 'x' } } }

beforeEach(() => { hv.vms = [{ mor: 'vm-9', name: 'erp-db' }]; hv.error = null; hv.force.length = 0; started.ids.length = 0 })

describe('reprotect preflight', () => {
  it('passes when the VMware VM is there, reading VMware afresh', async () => {
    expect(await reprotectPreflight(prisma(), job)).toBeNull()
    expect(hv.force).toEqual([true])
  })
  it('refuses while the same VM is already being protected again', async () => {
    expect(await reprotectPreflight(prisma(), { ...job, id: 'busy' })).toMatch(/already running/)
  })
  it('refuses when VMware is not reached, saying nothing was removed', async () => {
    hv.error = new Error('ECONNREFUSED')
    expect(await reprotectPreflight(prisma(), job)).toMatch(/not reachable.*Nothing was removed/)
  })
  it('refuses when the VMware VM is gone', async () => {
    hv.vms = [{ mor: 'vm-7', name: 'web' }]
    expect(await reprotectPreflight(prisma(), job)).toMatch(/erp-db was not found/)
  })
  it('refuses a source that is not VMware, a deleted connection and a replica not failed over', async () => {
    expect(await reprotectPreflight(prisma({ ...conn, type: 'xcpng' }), job)).toMatch(/VMware sources only/)
    expect(await reprotectPreflight(prisma(null), job)).toMatch(/no longer exists/)
    expect(await reprotectPreflight(prisma(), { ...job, config: { replica: true } })).toMatch(/failed over/)
    expect(hv.force).toEqual([])
  })
  it('protects several VMs one after another, going on after a failure', async () => {
    reprotectInBackground('default', ['bad', 'j2'], 'admin')
    await vi.waitFor(() => expect(started.ids).toEqual(['bad', 'j2']))
  })
})
