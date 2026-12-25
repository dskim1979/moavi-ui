// MOAVI IP·MAC 관리 — Hyper-V 주소 읽기: PowerShell 출력 해석 · 읽기 전용 스크립트
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { beforeEach, describe, expect, it, vi } from 'vitest'

const execute = vi.fn<(ps: string) => Promise<string>>()
vi.mock('@/lib/hyperv/winrm', () => ({
  WinRMClient: class { execute = execute },
}))
vi.mock('@/lib/crypto/secret', () => ({ decryptSecret: (s: string) => s }))

import { hypervProvider } from '../hv/hyperv'
import type { HvConnRow } from '../hv/types'
import { ADDR_PS, cleanIps, hvMac, readHypervAddresses, toHypervAddresses } from './hyperv'

const conn: HvConnRow = { id: 'c1', name: 'hv', type: 'hyperv', baseUrl: 'http://10.0.0.5', apiTokenEnc: 'admin:pw', insecureTLS: false }
const VM1 = '6f1c2a3b-1111-4a2b-9c3d-0123456789ab'
const VM2 = '7a2d3c4e-2222-4b3c-8d4e-123456789abc'
const VM3 = '8b3e4d5f-3333-4c4d-9e5f-23456789abcd'

// 단독 호스트 · 클러스터 노드 둘 (HV01 이 접속한 노드)
const sample = {
  Me: 'HV01',
  Adapters: [
    { Name: 'Ethernet0', Desc: 'Intel(R) Ethernet Controller X710', Mac: '3C-EC-EF-01-02-03', Hw: true, Idx: 4 },
    { Name: 'Ethernet1', Desc: 'Intel(R) Ethernet Controller X710 #2', Mac: '3C-EC-EF-01-02-04', Hw: true, Idx: 5 },
    { Name: 'vEthernet (vSwitch-LAN)', Desc: 'Hyper-V Virtual Ethernet Adapter', Mac: '00-15-5D-0A-00-01', Hw: false, Idx: 12 },
    { Name: 'Loopback Pseudo-Interface 1', Desc: 'Software Loopback Interface 1', Mac: '', Hw: false, Idx: 1 },
  ],
  Ips: [
    { Idx: 12, Ip: '192.168.10.21' },
    { Idx: 12, Ip: 'fe80::1c2d:3e4f:5a6b:7c8d%12' },
    { Idx: 5, Ip: '10.10.0.21' },
    { Idx: 5, Ip: '169.254.10.20' },
    { Idx: 1, Ip: '127.0.0.1' },
    { Idx: 1, Ip: '::1' },
  ],
  Mgmt: { Name: 'vSwitch-LAN', Mac: '00155D0A0001', Switch: 'vSwitch-LAN' },
  Switches: [{ Name: 'vSwitch-LAN', Descs: 'Intel(R) Ethernet Controller X710' }, { Name: 'Internal', Descs: [] }],
  Vms: [
    { Id: VM1, Name: 'web01', Host: 'HV01' },
    { Id: VM2, Name: 'db01', Host: 'HV01' },
    { Id: VM3, Name: 'nonic', Host: 'HV01' },
  ],
  VmNics: [
    { VmId: VM1, VmName: 'web01', Host: 'HV01', Name: 'Network Adapter', Mac: '00155D0A0102', Switch: 'vSwitch-LAN', Ips: ['192.168.10.51', 'fe80::215:5dff:fe0a:102', '2001:db8::51', '192.168.10.51'] },
    { VmId: VM1, VmName: 'web01', Host: 'HV01', Name: 'Network Adapter', Mac: '00155D0A0103', Switch: 'Internal', Ips: '172.16.0.5' },
    { VmId: VM2, VmName: 'db01', Host: 'HV01', Name: 'Network Adapter', Mac: '000000000000', Switch: '', Ips: [] },
  ],
  Nodes: ['hv01', 'HV02'],
  ClusterNics: [
    { Node: 'HV01', Name: 'HV01 - vEthernet (vSwitch-LAN)', Adapter: 'Hyper-V Virtual Ethernet Adapter', Network: 'Cluster Network 1', Ips: ['192.168.10.21'] },
    { Node: 'HV02', Name: 'HV02 - vEthernet (vSwitch-LAN)', Adapter: 'Hyper-V Virtual Ethernet Adapter', Network: 'Cluster Network 1', Ips: ['192.168.10.22', '192.168.10.22'] },
    { Node: 'HV02', Name: 'HV02 - Ethernet1', Adapter: 'Intel(R) Ethernet Controller X710 #2', Network: 'Cluster Network 2', Ips: '10.10.0.22' },
  ],
}

beforeEach(() => execute.mockReset())

describe('MAC · IP 정리', () => {
  it('구분자 없는 12자리 · 하이픈 형식 → AA:BB:.., 모르는 값은 빈 값', () => {
    expect(hvMac('00155D0A0102')).toBe('00:15:5D:0A:01:02')
    expect(hvMac('3c-ec-ef-01-02-03')).toBe('3C:EC:EF:01:02:03')
    expect(hvMac('000000000000')).toBe('')
    expect(hvMac('')).toBe('')
    expect(hvMac(null)).toBe('')
  })

  it('루프백·링크 로컬 빼고 중복 제거, 하나면 개체로 와도 됨', () => {
    expect(cleanIps(['10.0.0.1', '127.0.0.1', '169.254.1.1', 'fe80::1', '::1', '10.0.0.1', '2001:db8::1'])).toEqual(['10.0.0.1', '2001:db8::1'])
    expect(cleanIps('10.0.0.2')).toEqual(['10.0.0.2'])
    expect(cleanIps(null)).toEqual([])
  })
})

describe('toHypervAddresses', () => {
  const r = toHypervAddresses(sample)

  it('접속한 호스트: 물리 카드 phys(연결 스위치), 관리용 가상 카드 mgmt, 루프백은 뺌', () => {
    expect(r.hosts[0]).toEqual({
      id: 'HV01', name: 'HV01',
      nics: [
        { mac: '3C:EC:EF:01:02:03', ips: [], network: 'vSwitch-LAN', label: 'Ethernet0', role: 'phys' },
        { mac: '3C:EC:EF:01:02:04', ips: ['10.10.0.21'], network: '', label: 'Ethernet1', role: 'phys' },
        { mac: '00:15:5D:0A:00:01', ips: ['192.168.10.21'], network: 'vSwitch-LAN', label: 'vEthernet (vSwitch-LAN)', role: 'mgmt' },
      ],
    })
  })

  it('클러스터 다른 노드: 노드 이름이 id, 클러스터 네트워크의 IP (MAC 모름), 자기 자신은 한 번만', () => {
    expect(r.hosts.map(h => h.id)).toEqual(['HV01', 'HV02'])
    expect(r.hosts[1].nics).toEqual([
      { mac: '', ips: ['192.168.10.22'], network: 'Cluster Network 1', label: 'Hyper-V Virtual Ethernet Adapter', role: 'mgmt' },
      { mac: '', ips: ['10.10.0.22'], network: 'Cluster Network 2', label: 'Intel(R) Ethernet Controller X710 #2', role: 'phys' },
    ])
  })

  it('VM: VMId 가 id, 카드마다 MAC · 통합 서비스 IP · 가상 스위치, 카드 없는 VM 도 나옴', () => {
    expect(r.vms.map(v => v.id)).toEqual([VM1, VM2, VM3])
    expect(r.vms[0]).toEqual({
      id: VM1, name: 'web01', hostId: 'HV01',
      nics: [
        { mac: '00:15:5D:0A:01:02', ips: ['192.168.10.51', '2001:db8::51'], network: 'vSwitch-LAN', label: 'Network Adapter' },
        { mac: '00:15:5D:0A:01:03', ips: ['172.16.0.5'], network: 'Internal', label: 'Network Adapter' },
      ],
    })
    expect(r.vms[1].nics).toEqual([{ mac: '', ips: [], network: '', label: 'Network Adapter' }])
    expect(r.vms[2]).toEqual({ id: VM3, name: 'nonic', hostId: 'HV01', nics: [] })
  })

  it('단일 개체 (VM 하나 · 카드 하나 · 노드 없음) · 대문자 GUID · 빈 값', () => {
    const one = toHypervAddresses({
      Me: 'HV9',
      Adapters: { Name: 'Ethernet', Desc: 'Broadcom NetXtreme', Mac: 'AA-BB-CC-DD-EE-FF', Hw: true, Idx: 3 },
      Ips: { Idx: 3, Ip: '10.1.1.9' },
      Mgmt: null, Switches: null,
      Vms: { Id: VM1.toUpperCase(), Name: 'solo', Host: '' },
      VmNics: { VmId: VM1.toUpperCase(), VmName: 'solo', Host: '', Name: 'Network Adapter', Mac: '00155DAABBCC', Switch: 'Default Switch', Ips: null },
      Nodes: [], ClusterNics: [],
    })
    expect(one.hosts).toEqual([{ id: 'HV9', name: 'HV9', nics: [{ mac: 'AA:BB:CC:DD:EE:FF', ips: ['10.1.1.9'], network: '', label: 'Ethernet', role: 'phys' }] }])
    expect(one.vms).toEqual([{ id: VM1, name: 'solo', hostId: 'HV9', nics: [{ mac: '00:15:5D:AA:BB:CC', ips: [], network: 'Default Switch', label: 'Network Adapter' }] }])
    expect(toHypervAddresses({})).toEqual({ hosts: [{ id: 'hyperv', name: 'hyperv', nics: [] }], vms: [] })
  })
})

describe('id 가 현황(monitor)과 같음', () => {
  it('호스트 · 노드 · VM · VM 의 호스트', async () => {
    const monitorJson = {
      Host: { Name: 'HV01', Logical: 8, MemTotal: 1, MemFree: 0, Vmms: 'Running' },
      Cluster: 'CL1', Nodes: [{ Name: 'hv01', State: 'Up' }, { Name: 'HV02', State: 'Up' }],
      VMs: [{ Id: VM1, Name: 'web01', Host: 'HV01', State: 'Running' }, { Id: VM3, Name: 'nonic', Host: '', State: 'Off' }],
    }
    execute.mockResolvedValueOnce(JSON.stringify(monitorJson))
    const m = await hypervProvider.monitor(conn)
    const a = toHypervAddresses({ ...sample, Vms: [sample.Vms[0], { ...sample.Vms[2], Host: '' }], VmNics: sample.VmNics.slice(0, 1) })
    expect(a.hosts.map(h => h.id)).toEqual(m.hosts.map(h => h.mor))
    expect(a.vms.map(v => [v.id, v.hostId])).toEqual(m.vms.map(v => [v.mor, v.host]))
  })
})

describe('readHypervAddresses', () => {
  it('스크립트 한 번 실행, 앞뒤 다른 줄이 붙은 출력도 읽음', async () => {
    execute.mockResolvedValueOnce(`WARNING: something\r\n${JSON.stringify(sample)}\r\n`)
    const r = await readHypervAddresses(conn)
    expect(execute).toHaveBeenCalledTimes(1)
    expect(r.hosts).toHaveLength(2)
    expect(r.vms).toHaveLength(3)
  })

  it('실패는 오류로', async () => {
    execute.mockRejectedValueOnce(new Error('PowerShell error: Access is denied'))
    await expect(readHypervAddresses(conn)).rejects.toThrow(/Access is denied/)
  })
})

describe('ADDR_PS', () => {
  it('읽기(Get-*) 명령만 — 바꾸는 명령 없음', () => {
    const cmdlets = [...ADDR_PS.matchAll(/\b([A-Z][a-z]+)-([A-Z][A-Za-z]+)\b/g)].map(m => m[0])
    const pipeline = new Set(['ConvertTo-Json', 'ForEach-Object', 'Where-Object'])
    const used = [...new Set(cmdlets.filter(c => !pipeline.has(c)))]
    expect(used.length).toBeGreaterThan(5)
    expect(used.filter(c => !c.startsWith('Get-'))).toEqual([])
    expect(used).toEqual(expect.arrayContaining(['Get-VMNetworkAdapter', 'Get-NetAdapter', 'Get-NetIPAddress', 'Get-VM', 'Get-VMHost']))
    expect(ADDR_PS).not.toMatch(/\b(Set|New|Remove|Start|Stop|Restart|Invoke|Add|Enable|Disable|Rename|Connect|Disconnect)-[A-Z]/)
    expect(ADDR_PS).toMatch(/Get-VMNetworkAdapter -ManagementOS/)
    expect(ADDR_PS).toMatch(/ConvertTo-Json -Depth \d+ -Compress$/)
  })
})
