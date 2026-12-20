// MOAVI 다른 하이퍼바이저 통합 — XCP-ng 제공자: XAPI 레코드 → 현황 모양 · 작업 → XAPI 메서드 · 고장 → 알아듣는 말
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/crypto/secret', () => ({ decryptSecret: (s: string) => s }))
vi.mock('@/lib/http/insecure-fetch', () => ({ fetchWithInsecureTLS: vi.fn() }))
vi.mock('@/lib/xcpng/xapi-client', () => {
  class XapiError extends Error {
    constructor(public readonly code: string, public readonly params: string[]) { super(params.length ? `${code} ${params.join(' ')}` : code) }
  }
  return {
    XAPI_NULL_REF: 'OpaqueRef:NULL',
    XapiError,
    xapiLogin: vi.fn(async () => ({ baseUrl: 'https://xcp1', insecureTLS: true, ref: 'OpaqueRef:sess' })),
    xapiLogout: vi.fn(async () => {}),
    xapiCall: vi.fn(),
    xapiDestroySnapshot: vi.fn(async () => {}),
  }
})

import { fetchWithInsecureTLS } from '@/lib/http/insecure-fetch'
import { XapiError, xapiCall, xapiDestroySnapshot, xapiLogin, xapiLogout } from '@/lib/xcpng/xapi-client'
import { VmwareActionError } from '../vmware/actions'
import { firstIpv4, parseRrdUpdates, xapiTime, xcpngProvider } from './xcpng'

const call = vi.mocked(xapiCall)
const fetchMock = vi.mocked(fetchWithInsecureTLS)
const conn = { id: 'c1', name: 'pool', type: 'xcpng', subType: 'xapi', baseUrl: 'xcp1', apiTokenEnc: 'root:pw', insecureTLS: true }

const H1 = '11111111-1111-1111-1111-111111111111', H2 = '22222222-2222-2222-2222-222222222222'
const V1 = 'aaaaaaaa-0000-0000-0000-000000000001', V2 = 'aaaaaaaa-0000-0000-0000-000000000002'
const S1 = 'bbbbbbbb-0000-0000-0000-000000000001'
const SNAP = 'cccccccc-0000-0000-0000-000000000001'
const GiB = 1024 ** 3

const now = new Date()
const ts = (msAgo: number) => new Date(now.getTime() - msAgo).toISOString().replace(/[-]|\.\d{3}/g, '')

const RECORDS: Record<string, any> = {
  'pool.get_all_records': { 'OpaqueRef:p': { name_label: 'lab-pool', master: 'OpaqueRef:h1' } },
  'host.get_all_records': {
    'OpaqueRef:h1': { uuid: H1, name_label: 'xcp1', address: '10.0.0.1', enabled: true, metrics: 'OpaqueRef:hm1', cpu_info: { cpu_count: '4' }, host_CPUs: [], other_config: { boot_time: String(Math.floor(now.getTime() / 1000) - 3600) }, bios_strings: { 'system-manufacturer': 'Dell', 'system-product-name': 'R640' }, software_version: { product_brand: 'XenServer', product_version: '8.3.0' } },
    'OpaqueRef:h2': { uuid: H2, name_label: 'xcp2', address: '10.0.0.2', enabled: false, metrics: 'OpaqueRef:hm2', cpu_info: { cpu_count: '2' }, host_CPUs: [], other_config: {}, bios_strings: {}, software_version: {} },
  },
  'host_metrics.get_all_records': {
    'OpaqueRef:hm1': { live: true, memory_total: 64 * GiB, memory_free: 48 * GiB },
    'OpaqueRef:hm2': { live: false, memory_total: 32 * GiB, memory_free: 32 * GiB },
  },
  'host_cpu.get_all_records': { 'OpaqueRef:c1': { host: 'OpaqueRef:h2', utilisation: 0.5 } },
  'VM.get_all_records': {
    'OpaqueRef:v1': { uuid: V1, name_label: 'web', power_state: 'Running', resident_on: 'OpaqueRef:h1', affinity: 'OpaqueRef:NULL', metrics: 'OpaqueRef:vm1', guest_metrics: 'OpaqueRef:g1', VCPUs_at_startup: '2', memory_dynamic_max: 4 * GiB, VBDs: ['OpaqueRef:b1', 'OpaqueRef:b2'], VIFs: ['OpaqueRef:if1'] },
    'OpaqueRef:v2': { uuid: V2, name_label: 'db', power_state: 'Halted', resident_on: 'OpaqueRef:NULL', affinity: 'OpaqueRef:h2', metrics: 'OpaqueRef:vm2', guest_metrics: 'OpaqueRef:NULL', VCPUs_at_startup: '1', memory_dynamic_max: 2 * GiB, VBDs: [], VIFs: [] },
    'OpaqueRef:t': { uuid: 't', name_label: 'tmpl', is_a_template: true },
    'OpaqueRef:d0': { uuid: 'd0', name_label: 'Control domain', is_control_domain: true },
    'OpaqueRef:s': { uuid: 's', name_label: 'snap', is_a_snapshot: true },
  },
  'VM_metrics.get_all_records': {
    'OpaqueRef:vm1': { VCPUs_number: 2, memory_actual: 4 * GiB, start_time: ts(600_000) },
    'OpaqueRef:vm2': { VCPUs_number: 0, memory_actual: 0, start_time: '19700101T00:00:00Z' },
  },
  'VM_guest_metrics.get_all_records': {
    'OpaqueRef:g1': { os_version: { name: 'Debian GNU/Linux 12' }, networks: { '0/ipv6/0': 'fe80::1', '0/ipv4/0': '10.0.0.50' }, PV_drivers_detected: true },
  },
  'SR.get_all_records': {
    'OpaqueRef:sr1': { uuid: S1, name_label: 'Local storage', type: 'ext', content_type: 'user', physical_size: 100 * GiB, physical_utilisation: 40 * GiB, PBDs: ['OpaqueRef:pb1'] },
    'OpaqueRef:sr2': { uuid: 'iso', name_label: 'ISOs', type: 'iso', content_type: 'iso', physical_size: 10 * GiB, physical_utilisation: 1, PBDs: [] },
    'OpaqueRef:sr3': { uuid: 'udev', name_label: 'DVD', type: 'udev', content_type: 'disk', physical_size: 0, physical_utilisation: 0, PBDs: [] },
  },
  'PBD.get_all_records': { 'OpaqueRef:pb1': { host: 'OpaqueRef:h1', currently_attached: true } },
  'VBD.get_all_records': {
    'OpaqueRef:b1': { type: 'Disk', empty: false, VDI: 'OpaqueRef:vdi1' },
    'OpaqueRef:b2': { type: 'CD', empty: true, VDI: 'OpaqueRef:NULL' },
  },
  'VDI.get_all_records': { 'OpaqueRef:vdi1': { SR: 'OpaqueRef:sr1', virtual_size: 20 * GiB, physical_utilisation: 5 * GiB } },
  'message.get_since': {
    'OpaqueRef:m1': { uuid: 'm1', name: 'HA_HOST_FAILED', priority: 1, cls: 'Host', obj_uuid: H1, timestamp: ts(60_000) },
    'OpaqueRef:m2': { uuid: 'm2', name: 'SR_LARGE_IO_LATENCY', priority: '2', cls: 'SR', obj_uuid: S1, timestamp: ts(120_000) },
    'OpaqueRef:m3': { uuid: 'm3', name: 'VM_STARTED', priority: 5, cls: 'VM', obj_uuid: V1, timestamp: ts(30_000) },
  },
}

const RRD = `<xport><meta><start>0</start><step>5</step><end>10</end><rows>2</rows><columns>4</columns><legend>
<entry>AVERAGE:host:${H1}:cpu_avg</entry><entry>AVERAGE:vm:${V1}:cpu0</entry><entry>AVERAGE:vm:${V1}:cpu1</entry><entry>AVERAGE:vm:${V1}:memory_internal_free</entry>
</legend></meta><data><row><t>10</t><v>0.25</v><v>0.2</v><v>0.4</v><v>1048576</v></row><row><t>5</t><v>0.25</v><v>NaN</v><v>NaN</v><v>1048576</v></row></data></xport>`

beforeEach(() => {
  vi.clearAllMocks()
  call.mockImplementation(async (_s: any, method: string) => {
    if (method in RECORDS) return RECORDS[method]
    throw new Error(`unexpected ${method}`)
  })
  fetchMock.mockImplementation(async (url: string) => (url.startsWith('https://xcp1/') ? new Response(RRD) : new Response('', { status: 500 })))
})

describe('xcpng helpers', () => {
  it('reads XAPI dates, the first IPv4 and rrd averages', () => {
    expect(xapiTime('20261204T01:02:03Z')).toBe(Date.UTC(2026, 11, 4, 1, 2, 3))
    expect(xapiTime('19700101T00:00:00Z')).toBe(0)
    expect(firstIpv4({ '0/ipv6/0': 'fe80::1', '1/ipv4/0': '192.168.1.5', '0/ip': '169.254.0.1' })).toBe('192.168.1.5')
    const m = parseRrdUpdates(RRD)
    expect(m.get(`AVERAGE:vm:${V1}:cpu0`)).toBeCloseTo(0.2)
    expect(m.get(`AVERAGE:host:${H1}:cpu_avg`)).toBeCloseTo(0.25)
  })
})

describe('xcpng monitor', () => {
  it('maps hosts, VMs, SRs and alarms from XAPI records', async () => {
    const m = await xcpngProvider.monitor(conn)
    expect(xapiLogin).toHaveBeenCalledTimes(1)
    expect(xapiLogout).toHaveBeenCalledTimes(1)
    expect(call).toHaveBeenCalledWith(expect.anything(), 'message.get_since', expect.stringMatching(/^\d{8}T\d{2}:\d{2}:\d{2}Z$/))
    // rrd: 마스터는 로그인 주소, 꺼진 호스트는 묻지 않음
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/^https:\/\/xcp1\/rrd_updates\?start=\d+&cf=AVERAGE&host=true&session_id=OpaqueRef%3Asess$/)

    expect(m.isVcenter).toBe(true)
    expect(m.version).toBe('XenServer 8.3.0')
    expect(m.hosts.map(h => h.mor)).toEqual([H1, H2])
    const [h1, h2] = m.hosts
    expect(h1).toMatchObject({ name: 'xcp1', cluster: 'lab-pool', connection: 'connected', power: 'poweredOn', maintenance: false, status: 'crit', cores: 4, cpuTotalMhz: 4000, cpuUsedMhz: 1000, memTotalBytes: 64 * GiB, memUsedBytes: 16 * GiB, vendor: 'Dell', model: 'R640', product: 'XenServer 8.3.0' })
    expect(h1.uptimeS).toBeGreaterThanOrEqual(3599)
    expect(h2).toMatchObject({ connection: 'notResponding', maintenance: true, status: 'crit', cpuUsedMhz: 1000, cpuTotalMhz: 2000, uptimeS: 0 })

    expect(m.vms.map(v => v.name)).toEqual(['db', 'web'])
    const web = m.vms.find(v => v.mor === V1)!
    expect(web).toMatchObject({ host: H1, power: 'poweredOn', vcpu: 2, cpuMaxMhz: 2000, cpuUsedMhz: 600, memMb: 4096, memUsedMb: 3072, guestOs: 'Debian GNU/Linux 12', ip: '10.0.0.50', tools: 'guestToolsRunning', disks: 1, nics: 1, committed: 5 * GiB, provisioned: 20 * GiB, datastores: [S1] })
    expect(web.uptimeS).toBeGreaterThanOrEqual(599)
    const db = m.vms.find(v => v.mor === V2)!
    expect(db).toMatchObject({ host: H2, power: 'poweredOff', cpuUsedMhz: 0, memUsedMb: 0, memMb: 2048, uptimeS: 0, ip: '', tools: 'guestToolsNotRunning' })

    expect(m.datastores).toEqual([{ mor: S1, name: 'Local storage', type: 'ext', capacity: 100 * GiB, free: 60 * GiB, accessible: true, hosts: [H1] }])

    expect(m.alarms).toHaveLength(2)
    expect(m.alarms[0]).toMatchObject({ key: 'm1', entityType: 'HostSystem', entity: H1, entityName: 'xcp1', alarm: 'HA_HOST_FAILED', name: 'HA host failed', status: 'red', acknowledged: false })
    expect(m.alarms[1]).toMatchObject({ entityType: 'Datastore', entity: S1, entityName: 'Local storage', status: 'yellow' })
  })

  it('falls back to 0 when rrd_updates fails', async () => {
    fetchMock.mockRejectedValue(new Error('down'))
    const m = await xcpngProvider.monitor(conn)
    expect(m.vms.find(v => v.mor === V1)).toMatchObject({ cpuUsedMhz: 0, memUsedMb: 0 })
    expect(m.hosts[0].cpuUsedMhz).toBe(0)
  })

  it('refuses a Xen Orchestra connection without logging in', async () => {
    await expect(xcpngProvider.monitor({ ...conn, subType: 'xo' })).rejects.toMatchObject({ code: 'fault' })
    expect(xapiLogin).not.toHaveBeenCalled()
  })
})

/** Async.* 를 받으면 task 를 돌려주고, task.get_record 는 주어진 결과 */
function tasks(result: Record<string, any> = { status: 'success', result: '<value>OpaqueRef:0a1b-2c3d</value>' }) {
  call.mockImplementation(async (_s: any, method: string, ...p: any[]) => {
    if (method === 'VM.get_by_uuid') return p[0] === SNAP ? 'OpaqueRef:snap' : 'OpaqueRef:vm'
    if (method.startsWith('Async.')) return 'OpaqueRef:task'
    if (method === 'task.get_record') return result
    if (method === 'task.destroy') return null
    if (method === 'VM.get_record') return { is_a_snapshot: true, snapshot_of: 'OpaqueRef:vm', uuid: SNAP, name_label: 'before', name_description: '', snapshot_time: '20261201T10:00:00Z' }
    if (method === 'VM.get_snapshots') return ['OpaqueRef:snap']
    return null
  })
}

describe('xcpng actions', () => {
  it('maps actions to XAPI methods', async () => {
    tasks()
    expect(await xcpngProvider.action(conn, V1, { action: 'powerOn' }, false)).toBe('done')
    expect(call).toHaveBeenCalledWith(expect.anything(), 'VM.get_by_uuid', V1)
    expect(call).toHaveBeenCalledWith(expect.anything(), 'Async.VM.start', 'OpaqueRef:vm', false, false)
    await xcpngProvider.action(conn, V1, { action: 'reset' }, false)
    expect(call).toHaveBeenCalledWith(expect.anything(), 'Async.VM.hard_reboot', 'OpaqueRef:vm')
    expect(await xcpngProvider.action(conn, V1, { action: 'shutdownGuest' }, false)).toBe('running')
    expect(call).toHaveBeenCalledWith(expect.anything(), 'Async.VM.clean_shutdown', 'OpaqueRef:vm')
    await xcpngProvider.action(conn, V1, { action: 'snapshot', name: 'before', description: 'd' }, false)
    expect(call).toHaveBeenCalledWith(expect.anything(), 'Async.VM.snapshot', 'OpaqueRef:vm', 'before')
    expect(call).toHaveBeenCalledWith(expect.anything(), 'VM.set_name_description', 'OpaqueRef:0a1b-2c3d', 'd')
    await xcpngProvider.action(conn, V1, { action: 'revertSnapshot', snapshot: SNAP }, false)
    expect(call).toHaveBeenCalledWith(expect.anything(), 'Async.VM.revert', 'OpaqueRef:snap')
    await xcpngProvider.action(conn, V1, { action: 'removeSnapshot', snapshot: SNAP }, false)
    expect(xapiDestroySnapshot).toHaveBeenCalledWith(expect.anything(), 'OpaqueRef:snap')
    await xcpngProvider.action(conn, V1, { action: 'clone', name: 'web-copy' }, false)
    expect(call).toHaveBeenCalledWith(expect.anything(), 'Async.VM.clone', 'OpaqueRef:vm', 'web-copy')
    expect(xapiLogout).toHaveBeenCalledTimes(vi.mocked(xapiLogin).mock.calls.length)
  })

  it('turns a bad power state into code state, missing tools into a hint', async () => {
    tasks({ status: 'failure', error_info: ['VM_BAD_POWER_STATE', 'OpaqueRef:vm', 'halted', 'running'] })
    const e = await xcpngProvider.action(conn, V1, { action: 'powerOff' }, true).catch(x => x)
    expect(e).toBeInstanceOf(VmwareActionError)
    expect(e.code).toBe('state')
    tasks({ status: 'failure', error_info: ['VM_MISSING_PV_DRIVERS', 'OpaqueRef:vm'] })
    const t = await xcpngProvider.action(conn, V1, { action: 'shutdownGuest' }, false).catch(x => x)
    expect(t).toMatchObject({ code: 'state' })
    expect(t.message).toContain('강제 끄기')
    call.mockRejectedValueOnce(new XapiError('RBAC_PERMISSION_DENIED', ['VM.start']))
    await expect(xcpngProvider.action(conn, V1, { action: 'powerOn' }, true)).rejects.toMatchObject({ code: 'fault' })
  })

  it('rejects bad ids and a snapshot of another VM before acting', async () => {
    await expect(xcpngProvider.action(conn, 'vm-1; rm', { action: 'powerOn' }, false)).rejects.toMatchObject({ code: 'input' })
    expect(xapiLogin).not.toHaveBeenCalled()
    tasks()
    call.mockImplementation(async (_s: any, method: string) => method === 'VM.get_record' ? { is_a_snapshot: true, snapshot_of: 'OpaqueRef:other' } : 'OpaqueRef:vm')
    await expect(xcpngProvider.action(conn, V1, { action: 'removeSnapshot', snapshot: SNAP }, false)).rejects.toMatchObject({ code: 'input' })
    expect(xapiDestroySnapshot).not.toHaveBeenCalled()
  })

  it('lists snapshots', async () => {
    tasks()
    expect(await xcpngProvider.snapshots(conn, V1)).toEqual([{ mor: SNAP, name: 'before', description: '', created: '2026-12-01T10:00:00.000Z', current: false, depth: 0 }])
  })
})
