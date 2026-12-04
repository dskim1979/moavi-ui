// MOAVI 다른 하이퍼바이저 통합 — Nutanix 제공자: Prism 응답을 VmwMonitor 로 · 전원 작업 · 상태 오류
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/crypto/secret', () => ({ decryptSecret: (s: string) => s }))

import { nutanixProvider } from './nutanix'
import type { HvConnRow } from './types'

const conn: HvConnRow = { id: 'c1', name: 'ntnx', type: 'nutanix', baseUrl: 'https://prism:9440/', apiTokenEnc: 'admin:pw', insecureTLS: false }
const VM1 = '11111111-1111-4111-8111-111111111111'
const VM2 = '22222222-2222-4222-8222-222222222222'
const CVM = '33333333-3333-4333-8333-333333333333'
const H1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const SC = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const TASK = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

type Route = (url: string, init: any) => { status?: number; body: unknown } | undefined
function stub(route: Route) {
  const calls: Array<{ url: string; init: any }> = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
    calls.push({ url, init })
    const r = route(url, init) ?? { status: 404, body: { message: 'not found' } }
    const status = r.status ?? 200
    return { ok: status < 400, status, text: async () => JSON.stringify(r.body) } as unknown as Response
  }))
  return calls
}

afterEach(() => { vi.unstubAllGlobals() })

describe('nutanix provider', () => {
  it('maps cluster, hosts, vms, containers and alerts into VmwMonitor', async () => {
    const boot = (Date.now() / 1000 - 3600) * 1e6
    const calls = stub(url => {
      if (url.endsWith('/v2.0/cluster')) return { body: { name: 'NTNX-CL', version: '6.5.2' } }
      if (url.endsWith('/v2.0/hosts')) return { body: { entities: [{ uuid: H1, name: 'ahv-01', hypervisor_full_name: 'AHV 20220304.342', num_cpu_cores: 16, cpu_capacity_in_hz: 32_000_000_000, memory_capacity_in_bytes: 256 * 2 ** 30, stats: { hypervisor_cpu_usage_ppm: '250000', hypervisor_memory_usage_ppm: '500000' }, state: 'NORMAL', host_in_maintenance_mode: false, is_degraded: false, boot_time_in_usecs: boot, block_model_name: 'NX-3060-G7' }] } }
      if (url.includes('/v2.0/vms?')) return { body: { entities: [
        { uuid: VM1, name: 'web', power_state: 'on', host_uuid: H1, num_vcpus: 2, num_cores_per_vcpu: 1, memory_mb: 4096, vm_disk_info: [{ is_cdrom: true, size: 0 }, { is_cdrom: false, size: 100 * 2 ** 30, storage_container_uuid: SC }], vm_nics: [{ ip_address: '10.0.0.5' }] },
        { uuid: VM2, name: 'db', power_state: 'off', num_vcpus: 4, memory_mb: 8192, vm_disk_info: [], vm_nics: [] },
      ] } }
      if (url.includes('/v1/vms?')) return { body: { metadata: { grandTotalEntities: 3 }, entities: [
        { uuid: VM1, vmName: 'web', powerState: 'on', hostUuid: H1, ipAddresses: ['10.0.0.5'], guestOperatingSystem: 'Rocky Linux', stats: { hypervisor_cpu_usage_ppm: '500000', 'guest.memory_usage_ppm': '250000' }, usageStats: { 'storage.usage_bytes': '1000' }, nutanixGuestTools: { enabled: true, communicationLinkActive: true } },
        { uuid: VM2, vmName: 'db', powerState: 'off', nutanixGuestTools: { enabled: true } },
        { uuid: CVM, vmName: 'NTNX-CVM', powerState: 'on', controllerVm: true },
      ] } }
      if (url.endsWith('/v2.0/storage_containers')) return { body: { entities: [{ storage_container_uuid: SC, name: 'default', usage_stats: { 'storage.usage_bytes': '400', 'storage.capacity_bytes': '1000' } }] } }
      if (url.includes('/v2.0/alerts?')) return { body: { entities: [
        { id: 'al1', alert_title: 'VM {vm_name} is down', severity: 'kCritical', created_time_stamp_in_usecs: 1_764_806_400_000_000, acknowledged: false, affected_entities: [{ entity_type: 'vm', uuid: VM1 }], context_types: ['vm_name'], context_values: ['web'] },
        { id: 'al2', alert_title: 'Host disk usage high', severity: 'kWarning', created_time_stamp_in_usecs: 1_764_806_000_000_000, acknowledged: false, affected_entities: [{ entity_type: 'host', uuid: H1 }] },
        { id: 'al3', alert_title: 'info', severity: 'kInfo', affected_entities: [] },
      ] } }
      return undefined
    })
    const m = await nutanixProvider.monitor(conn)
    expect(calls[0].init.headers.Authorization).toBe(`Basic ${Buffer.from('admin:pw').toString('base64')}`)
    expect(calls[0].init.headers['Accept-Encoding']).toBe('identity')
    expect(m.isVcenter).toBe(true)
    expect(m.version).toBe('6.5.2')

    expect(m.hosts).toHaveLength(1)
    const h = m.hosts[0]
    expect(h).toMatchObject({ mor: H1, name: 'ahv-01', cluster: 'NTNX-CL', connection: 'connected', power: 'poweredOn', maintenance: false, cores: 16, cpuTotalMhz: 32000, cpuUsedMhz: 8000, memUsedBytes: 128 * 2 ** 30, model: 'NX-3060-G7', vendor: 'Nutanix', product: 'AHV 20220304.342' })
    expect(h.status).toBe('warn') // 경고 경보가 걸림
    expect(h.uptimeS).toBeGreaterThan(3500)

    expect(m.vms.map(v => v.mor)).toEqual([VM2, VM1]) // 이름순, CVM 뺌
    const web = m.vms.find(v => v.mor === VM1)!
    expect(web).toMatchObject({ name: 'web', host: H1, power: 'poweredOn', vcpu: 2, cpuMaxMhz: 4000, cpuUsedMhz: 2000, memMb: 4096, memUsedMb: 1024, ip: '10.0.0.5', tools: 'guestToolsRunning', guestOs: 'Rocky Linux', disks: 1, nics: 1, provisioned: 100 * 2 ** 30, committed: 1000, datastores: [SC] })
    const db = m.vms.find(v => v.mor === VM2)!
    expect(db).toMatchObject({ power: 'poweredOff', tools: 'guestToolsNotRunning', cpuUsedMhz: 0 })

    expect(m.datastores).toEqual([{ mor: SC, name: 'default', type: 'NutanixContainer', capacity: 1000, free: 600, accessible: true, hosts: [H1] }])

    expect(m.alarms).toHaveLength(2)
    expect(m.alarms[0]).toMatchObject({ key: 'al1', entityType: 'VirtualMachine', entity: VM1, entityName: 'web', name: 'VM web is down', status: 'red', acknowledged: false })
    expect(m.alarms[1]).toMatchObject({ entityType: 'HostSystem', entityName: 'ahv-01', status: 'yellow' })
  })

  it('keeps monitoring when one endpoint fails, but throws a clear error when everything is refused', async () => {
    stub(url => (url.includes('/alerts') ? { status: 500, body: { message: 'boom' } } : url.endsWith('/cluster') ? { body: { name: 'X' } } : { body: { entities: [] } }))
    const m = await nutanixProvider.monitor(conn)
    expect(m.alarms).toEqual([])

    stub(() => ({ status: 401, body: { message: 'Authentication required' } }))
    await expect(nutanixProvider.monitor(conn)).rejects.toThrow(/Prism/)
  })

  it('posts the right power transition and waits for the task', async () => {
    const calls = stub((url, init) => {
      if (url.endsWith(`/v2.0/vms/${VM1}/set_power_state`) && init.method === 'POST') return { status: 201, body: { task_uuid: TASK } }
      if (url.endsWith(`/v2.0/tasks/${TASK}`)) return { body: { progress_status: 'Succeeded' } }
      return undefined
    })
    await expect(nutanixProvider.action(conn, VM1, { action: 'shutdownGuest' }, false)).resolves.toBe('done')
    expect(JSON.parse(calls[0].init.body)).toEqual({ transition: 'ACPI_SHUTDOWN' })
    expect(calls[0].url).toBe(`https://prism:9440/PrismGateway/services/rest/v2.0/vms/${VM1}/set_power_state`)
  })

  it('maps a 409 / invalid state to code state, auth to fault, and rejects bad ids', async () => {
    stub(() => ({ status: 409, body: { message: 'Invalid VM state' } }))
    await expect(nutanixProvider.action(conn, VM1, { action: 'powerOn' }, true)).rejects.toMatchObject({ code: 'state' })

    stub(() => ({ status: 500, body: { message: 'kInvalidVmState: VM is already powered on' } }))
    await expect(nutanixProvider.action(conn, VM1, { action: 'powerOn' }, false)).rejects.toMatchObject({ code: 'state' })

    stub(() => ({ status: 403, body: { message: 'forbidden' } }))
    await expect(nutanixProvider.action(conn, VM1, { action: 'powerOff' }, true)).rejects.toMatchObject({ code: 'fault', message: expect.stringContaining('permission') })

    await expect(nutanixProvider.action(conn, 'vm-1; rm', { action: 'powerOn' }, true)).rejects.toMatchObject({ code: 'input' })
    await expect(nutanixProvider.action(conn, VM1, { action: 'snapshot', name: ' ' }, true)).rejects.toMatchObject({ code: 'input' })
  })

  it('creates a snapshot and lists snapshots', async () => {
    const SNAP = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
    const calls = stub((url, init) => {
      if (url.endsWith('/v2.0/snapshots') && init.method === 'POST') return { body: { task_uuid: TASK } }
      if (url.endsWith(`/v2.0/tasks/${TASK}`)) return { body: { progress_status: 'Succeeded' } }
      if (url.includes(`/v2.0/snapshots?vm_uuid=${VM1}`)) return { body: { entities: [{ uuid: SNAP, snapshot_name: 'before', created_time: 1_764_806_400_000_000, vm_uuid: VM1 }] } }
      return undefined
    })
    await expect(nutanixProvider.action(conn, VM1, { action: 'snapshot', name: 'before' }, false)).resolves.toBe('done')
    expect(JSON.parse(calls[0].init.body)).toEqual({ snapshot_specs: [{ vm_uuid: VM1, snapshot_name: 'before' }] })
    expect(await nutanixProvider.snapshots(conn, VM1)).toEqual([{ mor: SNAP, name: 'before', description: '', created: new Date(1_764_806_400_000).toISOString(), current: false, depth: 0 }])
  })
})
