// MOAVI 다른 하이퍼바이저 통합 — Hyper-V 제공자: PowerShell 출력 읽기 · 작업 스크립트 · 오류를 알아듣는 말로
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { beforeEach, describe, expect, it, vi } from 'vitest'

const execute = vi.fn<(ps: string) => Promise<string>>()
vi.mock('@/lib/hyperv/winrm', () => ({
  WinRMClient: class { execute = execute },
}))
vi.mock('@/lib/crypto/secret', () => ({ decryptSecret: (s: string) => s }))

import { hypervProvider, psQuote } from './hyperv'
import type { HvConnRow } from './types'

const conn: HvConnRow = { id: 'c1', name: 'hv', type: 'hyperv', baseUrl: 'http://10.0.0.5', apiTokenEnc: 'admin:pw', insecureTLS: false }
const VM1 = '6f1c2a3b-1111-4a2b-9c3d-0123456789ab'
const VM2 = '7a2d3c4e-2222-4b3c-8d4e-123456789abc'

const sample = {
  Host: { Name: 'HV01', Manufacturer: 'Dell Inc.', Model: 'PowerEdge R650', Logical: 8, MemTotal: 64 * 2 ** 30, MemFree: 16 * 2 ** 30, Load: 25, Uptime: 3600, Caption: 'Microsoft Windows Server 2022 Datacenter', Version: '10.0.20348', Vmms: 'Running' },
  Cluster: null, Nodes: [], Csv: [],
  // 하나뿐이면 배열이 아니라 개체로 옴
  Volumes: { Letter: 'D', Label: 'VMs', FS: 'NTFS', Size: 1000, Free: 400, Health: 'Healthy' },
  VMs: [
    { Id: VM1, Name: 'web', Host: 'HV01', State: 'Running', CPUUsage: 50, Cpus: 2, MemAssigned: 4 * 2 ** 30, MemDemand: 0, MemStartup: 2 * 2 ** 30, Uptime: 120, Generation: 2, Heartbeat: 'OkApplicationsUnknown', GuestOs: 'Windows Server 2022', Ips: ['fe80::1', '169.254.1.1', '10.0.0.9'], Nics: 1, Disks: { Path: 'D:\\VMs\\web.vhdx', Size: 300 } },
    { Id: VM2, Name: 'db', Host: 'HV01', State: 'Off', CPUUsage: 0, Cpus: 4, MemAssigned: 0, MemDemand: 0, MemStartup: 8 * 2 ** 30, Uptime: 0, Generation: 1, Heartbeat: '', GuestOs: '', Ips: [], Nics: 2, Disks: [{ Path: 'C:\\x.vhdx', Size: 10 }, { Path: 'D:\\VMs\\db.vhdx', Size: 20 }] },
  ],
  Events: { Log: 'Microsoft-Windows-Hyper-V-Worker-Admin', Record: 77, Id: 18590, Level: 2, Time: '2026-12-04T01:00:00.0000000Z', Message: `'web' has encountered a fatal error. (Virtual machine ID ${VM1.toUpperCase()})\nmore` },
}

describe('hyperv provider', () => {
  beforeEach(() => execute.mockReset())

  it('reads one PowerShell JSON into the VmwMonitor shape', async () => {
    execute.mockResolvedValueOnce(JSON.stringify(sample))
    const m = await hypervProvider.monitor(conn)
    expect(execute).toHaveBeenCalledTimes(1)
    expect(m.isVcenter).toBe(false)
    expect(m.version).toBe('10.0.20348')
    expect(m.hosts).toEqual([{
      mor: 'HV01', name: 'HV01', cluster: null, connection: 'connected', power: 'poweredOn', maintenance: false, status: 'ok',
      cpuUsedMhz: 2000, cpuTotalMhz: 8000, cores: 8, memUsedBytes: 48 * 2 ** 30, memTotalBytes: 64 * 2 ** 30, uptimeS: 3600,
      vendor: 'Dell Inc.', model: 'PowerEdge R650', product: 'Microsoft Windows Server 2022 Datacenter 10.0.20348',
    }])
    expect(m.vms[0]).toEqual({
      mor: VM1, name: 'web', host: 'HV01', power: 'poweredOn', cpuUsedMhz: 4000, cpuMaxMhz: 2000, memUsedMb: 4096, memMb: 4096,
      vcpu: 2, uptimeS: 120, guestOs: 'Windows Server 2022', ip: '10.0.0.9', tools: 'guestToolsRunning',
      committed: 300, provisioned: 300, disks: 1, nics: 1, datastores: ['vol-D'],
    })
    expect(m.vms[1]).toMatchObject({ mor: VM2, power: 'poweredOff', tools: '', memMb: 8192, cpuMaxMhz: 4000, committed: 30, disks: 2, nics: 2, datastores: ['vol-D'] })
    expect(m.datastores).toEqual([{ mor: 'vol-D', name: 'VMs (D:)', type: 'NTFS', capacity: 1000, free: 400, accessible: true, hosts: ['HV01'] }])
    expect(m.alarms).toEqual([{
      key: 'Microsoft-Windows-Hyper-V-Worker-Admin:77', entityType: 'VirtualMachine', entity: VM1, entityName: 'web', alarm: 'event-18590',
      name: `'web' has encountered a fatal error. (Virtual machine ID ${VM1.toUpperCase()})`, status: 'red', time: '2026-12-04T01:00:00.0000000Z', acknowledged: false,
    }])
  })

  it('builds the cmdlet by GUID and escapes quotes in names', async () => {
    execute.mockResolvedValueOnce('{"ok":true}')
    await expect(hypervProvider.action(conn, VM1, { action: 'snapshot', name: "Bob's ‘pre’ patch" }, false)).resolves.toBe('done')
    const ps = execute.mock.calls[0][0]
    expect(ps).toContain(`$vm = Get-VM -Id '${VM1}'`)
    expect(ps).toContain(`Checkpoint-VM -VM $vm -SnapshotName 'Bob''s ‘‘pre’’ patch'`)
    expect(psQuote("a'b\nc")).toBe("'a''b c'")
    await expect(hypervProvider.action(conn, "x'; Remove-VM *", { action: 'powerOn' }, false)).rejects.toMatchObject({ code: 'input' })
    await expect(hypervProvider.action(conn, VM1, { action: 'clone', name: 'c' }, true)).rejects.toMatchObject({ code: 'restricted' })
    expect(execute).toHaveBeenCalledTimes(1)
  })

  it('maps a wrong-state PowerShell error to code state', async () => {
    execute.mockResolvedValueOnce(JSON.stringify({ ok: false, err: "'web' failed to change state. The operation cannot be performed while the object is in its current state.", id: 'InvalidState,Microsoft.HyperV.PowerShell.Commands.SaveVM', cat: 'InvalidOperation' }))
    await expect(hypervProvider.action(conn, VM2, { action: 'suspend' }, true)).rejects.toMatchObject({ code: 'state', message: 'The VM is not in a state that allows this.' })
    expect(execute.mock.calls[0][0]).toContain('Save-VM -VM $vm')
  })

  it('lists checkpoints as a tree with the current one', async () => {
    execute.mockResolvedValueOnce(JSON.stringify({ ok: true, Current: 'B0000000-0000-4000-8000-000000000002', Snapshots: [
      { Id: 'b0000000-0000-4000-8000-000000000002', Name: 'child', Notes: '', Created: '2026-12-02T00:00:00Z', Parent: 'b0000000-0000-4000-8000-000000000001' },
      { Id: 'b0000000-0000-4000-8000-000000000001', Name: 'base', Notes: 'n', Created: '2026-12-01T00:00:00Z', Parent: '' },
    ] }))
    expect(await hypervProvider.snapshots(conn, VM1)).toEqual([
      { mor: 'b0000000-0000-4000-8000-000000000001', name: 'base', description: 'n', created: '2026-12-01T00:00:00Z', current: false, depth: 0 },
      { mor: 'b0000000-0000-4000-8000-000000000002', name: 'child', description: '', created: '2026-12-02T00:00:00Z', current: true, depth: 1 },
    ])
  })
})

describe('long PowerShell scripts', () => {
  it('packs the monitor script under the Windows command line limit and leaves short ones alone', async () => {
    const { packPs, MONITOR_PS, PS_ENCODED_LIMIT } = await import('./hyperv')
    const encoded = (s: string) => Buffer.from(s, 'utf16le').toString('base64').length
    expect(encoded(MONITOR_PS)).toBeGreaterThan(PS_ENCODED_LIMIT)
    const packed = packPs(MONITOR_PS)
    expect(encoded(packed)).toBeLessThan(8000)
    expect(packed).toMatch(/^iex .*GZipStream/)
    // 풀면 원래 스크립트(공백·주석 정리)와 같음
    const b64 = /FromBase64String\('([^']+)'\)/.exec(packed)![1]
    const { gunzipSync } = await import('zlib')
    const back = gunzipSync(Buffer.from(b64, 'base64')).toString('utf8')
    expect(back).toContain('ConvertTo-Json')
    expect(packPs('Get-VM')).toBe('Get-VM')
  })
})
