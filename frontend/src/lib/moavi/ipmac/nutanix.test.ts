// MOAVI IP·MAC 관리 — Nutanix 주소 읽기: v2 · v3 응답 해석과 호출
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/crypto/secret', () => ({ decryptSecret: (s: string) => s }))

import type { HvConnRow } from '../hv/types'
import { cleanIps, nutanixMac, parseNutanixHosts, parseNutanixVms, readNutanixAddresses } from './nutanix'

const conn: HvConnRow = { id: 'c1', name: 'ntnx', type: 'nutanix', baseUrl: 'https://prism:9440/', apiTokenEnc: 'admin:pw', insecureTLS: false }
const VM1 = '11111111-1111-4111-8111-111111111111'
const VM2 = '22222222-2222-4222-8222-222222222222'
const CVM = '33333333-3333-4333-8333-333333333333'
const H1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const H2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const NET = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'

afterEach(() => { vi.unstubAllGlobals() })

describe('helpers', () => {
  it('formats MAC and drops junk', () => {
    expect(nutanixMac('50:6b:8d:aa:bb:cc')).toBe('50:6B:8D:AA:BB:CC')
    expect(nutanixMac('50-6B-8D-AA-BB-CC')).toBe('50:6B:8D:AA:BB:CC')
    expect(nutanixMac('')).toBe('')
    expect(nutanixMac('nope')).toBe('')
  })
  it('keeps searchable IPs only, unique', () => {
    expect(cleanIps(['10.0.0.5', '127.0.0.1', '169.254.1.1', 'fe80::1', '10.0.0.5', '', null, '2001:db8::5', '10.0.0.6/24'])).toEqual(['10.0.0.5', '2001:db8::5', '10.0.0.6'])
  })
})

describe('v2 parsing', () => {
  it('maps vm_nics with network names, skips CVM, prefers reported IP', () => {
    const vms = parseNutanixVms([
      { uuid: VM2, name: 'web', host_uuid: H1, vm_nics: [
        { mac_address: '50:6b:8d:11:22:33', network_uuid: NET, ip_address: '10.0.0.5', ip_addresses: ['10.0.0.5', '10.0.0.15'], requested_ip_address: '10.0.0.99' },
        { mac_address: '50:6b:8d:11:22:44', network_uuid: 'other', requested_ip_address: '192.168.1.10' },
      ] },
      { uuid: VM1, name: 'db', host_uuid: '', vm_nics: [{ mac_address: '', network_uuid: NET }] },
      { uuid: CVM, name: 'NTNX-CVM', is_controller_vm: true, vm_nics: [{ mac_address: '50:6b:8d:00:00:01', ip_address: '10.0.0.2' }] },
    ], new Map([[NET, 'VLAN100']]))
    expect(vms).toEqual([
      { id: VM1, name: 'db', hostId: '', nics: [{ mac: '', ips: [], network: 'VLAN100', label: 'NIC 1' }] },
      { id: VM2, name: 'web', hostId: H1, nics: [
        { mac: '50:6B:8D:11:22:33', ips: ['10.0.0.5', '10.0.0.15'], network: 'VLAN100', label: 'NIC 1' },
        { mac: '50:6B:8D:11:22:44', ips: ['192.168.1.10'], network: '', label: 'NIC 2' },
      ] },
    ])
  })

  it('maps hosts to hypervisor + CVM mgmt IPs, no IPMI', () => {
    const hosts = parseNutanixHosts([
      { uuid: H2, name: 'ahv-02', hypervisor_address: '10.0.0.22', service_vmexternal_ip: '10.0.0.32', ipmi_address: '10.0.1.22' },
      { uuid: H1, name: 'ahv-01', hypervisor_address: '10.0.0.21', service_vmexternal_ip: '', ipmi_address: '10.0.1.21' },
    ])
    expect(hosts).toEqual([
      { id: H1, name: 'ahv-01', nics: [{ mac: '', ips: ['10.0.0.21'], network: '', label: 'Host', role: 'mgmt' }] },
      { id: H2, name: 'ahv-02', nics: [
        { mac: '', ips: ['10.0.0.22'], network: '', label: 'Host', role: 'mgmt' },
        { mac: '', ips: ['10.0.0.32'], network: '', label: 'CVM', role: 'mgmt' },
      ] },
    ])
  })
})

describe('v3 parsing', () => {
  it('uses status nic_list first, falls back to spec IP of the same MAC', () => {
    const vms = parseNutanixVms([{
      metadata: { uuid: VM1, kind: 'vm' },
      spec: { name: 'app', resources: { host_reference: { kind: 'host', uuid: H1 }, nic_list: [
        { mac_address: '50:6b:8d:aa:00:01', subnet_reference: { kind: 'subnet', name: 'VLAN100', uuid: NET }, ip_endpoint_list: [{ ip: '10.0.0.50' }] },
        { mac_address: '50:6b:8d:aa:00:02', subnet_reference: { kind: 'subnet', name: 'VLAN200' }, ip_endpoint_list: [{ ip: '10.2.0.50' }] },
      ] } },
      status: { name: 'app', state: 'COMPLETE', resources: { host_reference: { kind: 'host', uuid: H1 }, nic_list: [
        { mac_address: '50:6b:8d:aa:00:01', subnet_reference: { kind: 'subnet', name: 'VLAN100', uuid: NET }, ip_endpoint_list: [{ ip: '10.0.0.51', type: 'LEARNED' }, { ip: 'fe80::1' }] },
        { mac_address: '50:6b:8d:aa:00:02', subnet_reference: { kind: 'subnet', name: 'VLAN200' }, ip_endpoint_list: [] },
      ] } },
    }])
    expect(vms).toEqual([{ id: VM1, name: 'app', hostId: H1, nics: [
      { mac: '50:6B:8D:AA:00:01', ips: ['10.0.0.51'], network: 'VLAN100', label: 'NIC 1' },
      { mac: '50:6B:8D:AA:00:02', ips: ['10.2.0.50'], network: 'VLAN200', label: 'NIC 2' },
    ] }])
  })

  it('maps v3 hosts (hypervisor ip, controller_vm ip, no ipmi)', () => {
    const hosts = parseNutanixHosts([{
      metadata: { uuid: H1, kind: 'host' },
      status: { name: 'ahv-01', resources: { hypervisor: { ip: '10.0.0.21', hypervisor_full_name: 'AHV' }, controller_vm: { ip: '10.0.0.31' }, ipmi: { ip: '10.0.1.21' } } },
    }])
    expect(hosts).toEqual([{ id: H1, name: 'ahv-01', nics: [
      { mac: '', ips: ['10.0.0.21'], network: '', label: 'Host', role: 'mgmt' },
      { mac: '', ips: ['10.0.0.31'], network: '', label: 'CVM', role: 'mgmt' },
    ] }])
  })
})

describe('readNutanixAddresses', () => {
  function stub(route: (url: string) => { status?: number; body: unknown } | undefined) {
    const calls: Array<{ url: string; init: any }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
      calls.push({ url, init })
      const r = route(url) ?? { status: 404, body: { message: 'not found' } }
      const status = r.status ?? 200
      return { ok: status < 400, status, text: async () => JSON.stringify(r.body) } as unknown as Response
    }))
    return calls
  }

  it('reads hosts, vms and networks with GET only', async () => {
    const calls = stub(url => {
      if (url.endsWith('/v2.0/hosts')) return { body: { entities: [{ uuid: H1, name: 'ahv-01', hypervisor_address: '10.0.0.21' }] } }
      if (url.includes('/v2.0/vms?')) return { body: { entities: [{ uuid: VM1, name: 'web', host_uuid: H1, vm_nics: [{ mac_address: '50:6b:8d:11:22:33', network_uuid: NET, ip_address: '10.0.0.5' }] }] } }
      if (url.endsWith('/v2.0/networks')) return { body: { entities: [{ uuid: NET, name: 'VLAN100', vlan_id: 100 }] } }
      return undefined
    })
    const r = await readNutanixAddresses(conn)
    expect(r.hosts[0]).toMatchObject({ id: H1, nics: [{ ips: ['10.0.0.21'], role: 'mgmt' }] })
    expect(r.vms).toEqual([{ id: VM1, name: 'web', hostId: H1, nics: [{ mac: '50:6B:8D:11:22:33', ips: ['10.0.0.5'], network: 'VLAN100', label: 'NIC 1' }] }])
    expect(calls.every(c => c.init.method === 'GET')).toBe(true)
    expect(calls[0].url.startsWith('https://prism:9440/PrismGateway/services/rest/v2.0/')).toBe(true)
    expect(calls[0].init.headers.Authorization).toBe(`Basic ${Buffer.from('admin:pw').toString('base64')}`)
  })

  it('keeps going without network names, throws when Prism refuses', async () => {
    stub(url => {
      if (url.endsWith('/v2.0/hosts')) return { body: { entities: [] } }
      if (url.includes('/v2.0/vms?')) return { body: { entities: [{ uuid: VM1, name: 'web', vm_nics: [{ mac_address: '50:6b:8d:11:22:33', network_uuid: NET }] }] } }
      return { status: 500, body: { message: 'boom' } }
    })
    expect((await readNutanixAddresses(conn)).vms[0].nics[0].network).toBe('')

    stub(() => ({ status: 401, body: { message: 'Authentication required' } }))
    await expect(readNutanixAddresses(conn)).rejects.toThrow(/401/)
  })
})
