// MOAVI IP·MAC 관리 — Citrix XenServer 주소 읽기: XAPI 레코드 → 호스트·VM 카드 (MAC · IP · 네트워크)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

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
    xapiLogin: vi.fn(async () => ({ baseUrl: 'https://xen1', insecureTLS: true, ref: 'OpaqueRef:sess' })),
    xapiLogout: vi.fn(async () => {}),
    xapiCall: vi.fn(),
    xapiDestroySnapshot: vi.fn(async () => {}),
  }
})

import { xapiCall, xapiLogin, xapiLogout, XapiError } from '@/lib/xcpng/xapi-client'
import { buildXcpngAddresses, cleanIps, guestIpsByDevice, normMac, readXcpngAddresses, type XapiAddrRecords } from './xcpng'

const H1 = '11111111-1111-4111-8111-111111111111'
const H2 = '22222222-2222-4222-8222-222222222222'
const V1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const V2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const V3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'

function records(): XapiAddrRecords {
  return {
    hosts: {
      'OpaqueRef:h1': { uuid: H1, name_label: 'xen-a', hostname: 'xen-a', address: '10.0.0.11' },
      'OpaqueRef:h2': { uuid: H2, name_label: 'xen-b', hostname: 'xen-b', address: '10.0.0.12' },
    },
    networks: {
      'OpaqueRef:n0': { name_label: 'Pool-wide network associated with eth0' },
      'OpaqueRef:n1': { name_label: 'Pool-wide network associated with eth1' },
      'OpaqueRef:n10': { name_label: 'VLAN10 storage' },
      'OpaqueRef:nint': { name_label: 'Host internal management network' },
    },
    pifs: {
      'OpaqueRef:p1': { host: 'OpaqueRef:h1', device: 'eth0', MAC: 'a0:36:9f:00:00:01', IP: '10.0.0.11', IPv6: ['fe80::a236:9fff:fe00:1/64'], management: true, physical: true, VLAN: '-1', network: 'OpaqueRef:n0' },
      'OpaqueRef:p2': { host: 'OpaqueRef:h1', device: 'eth1', MAC: 'a0:36:9f:00:00:02', IP: '', IPv6: [], management: false, physical: true, VLAN: '-1', network: 'OpaqueRef:n1' },
      // VLAN PIF: IP 있음 → mgmt 로
      'OpaqueRef:p3': { host: 'OpaqueRef:h1', device: 'eth1', MAC: 'a0:36:9f:00:00:02', IP: '192.168.10.11', IPv6: [], management: false, physical: false, VLAN: '10', network: 'OpaqueRef:n10' },
      // VLAN PIF: IP 없음 → 뺌
      'OpaqueRef:p4': { host: 'OpaqueRef:h1', device: 'eth1', MAC: 'a0:36:9f:00:00:02', IP: '', IPv6: [], management: false, physical: false, VLAN: '20', network: 'OpaqueRef:n10' },
      // 호스트 2: 관리 PIF 에 IP 가 안 보임 → host.address 를 붙임
      'OpaqueRef:p5': { host: 'OpaqueRef:h2', device: 'eth0', MAC: 'A0-36-9F-00-00-11', IP: '', IPv6: [], management: true, physical: true, VLAN: '-1', network: 'OpaqueRef:n0' },
      // 모르는 호스트 → 뺌
      'OpaqueRef:p9': { host: 'OpaqueRef:gone', device: 'eth0', MAC: 'a0:36:9f:00:00:99', IP: '10.0.0.99', management: true, physical: true, VLAN: '-1' },
    },
    vms: {
      'OpaqueRef:v1': {
        uuid: V1, name_label: 'web01', power_state: 'Running', resident_on: 'OpaqueRef:h1', affinity: 'OpaqueRef:NULL',
        VIFs: ['OpaqueRef:f2', 'OpaqueRef:f1'], guest_metrics: 'OpaqueRef:g1',
      },
      'OpaqueRef:v2': {
        uuid: V2, name_label: 'db01', power_state: 'Halted', resident_on: 'OpaqueRef:NULL', affinity: 'OpaqueRef:h2',
        VIFs: ['OpaqueRef:f3'], guest_metrics: 'OpaqueRef:g2',
      },
      // 도구 없음 → IP 없음
      'OpaqueRef:v3': { uuid: V3, name_label: 'app01', power_state: 'Running', resident_on: 'OpaqueRef:h2', VIFs: ['OpaqueRef:f4'], guest_metrics: 'OpaqueRef:NULL' },
      'OpaqueRef:tpl': { uuid: 'tpl', name_label: 'Debian 12', is_a_template: true, VIFs: [] },
      'OpaqueRef:dom0': { uuid: 'dom0', name_label: 'Control domain on host: xen-a', is_control_domain: true, power_state: 'Running', VIFs: [] },
      'OpaqueRef:snap': { uuid: 'snap', name_label: 'web01 before patch', is_a_snapshot: true, VIFs: ['OpaqueRef:f1'] },
    },
    vifs: {
      'OpaqueRef:f1': { device: '0', MAC: '96:2e:0c:11:22:33', network: 'OpaqueRef:n0', VM: 'OpaqueRef:v1' },
      'OpaqueRef:f2': { device: '1', MAC: '96:2e:0c:11:22:34', network: 'OpaqueRef:n10', VM: 'OpaqueRef:v1' },
      'OpaqueRef:f3': { device: '0', MAC: '96:2e:0c:aa:bb:cc', network: 'OpaqueRef:n1', VM: 'OpaqueRef:v2' },
      'OpaqueRef:f4': { device: '0', MAC: '', network: 'OpaqueRef:gone', VM: 'OpaqueRef:v3' },
    },
    guestMetrics: {
      'OpaqueRef:g1': {
        networks: {
          '0/ip': '10.0.0.51', '0/ipv4/0': '10.0.0.51', '0/ipv4/1': '10.0.0.52',
          '0/ipv6/0': 'fe80::942e:cff:fe11:2233', '0/ipv6/1': '2001:db8::51',
          '1/ipv4/0': '192.168.10.51', '2/ip': '172.16.0.1',
        },
      },
      // 꺼진 VM 의 남은 값 → 쓰지 않음
      'OpaqueRef:g2': { networks: { '0/ip': '10.0.0.60' } },
    },
  }
}

describe('helpers', () => {
  it('normMac', () => {
    expect(normMac('96:2e:0c:11:22:33')).toBe('96:2E:0C:11:22:33')
    expect(normMac('96-2e-0c-11-22-33')).toBe('96:2E:0C:11:22:33')
    expect(normMac('962e0c112233')).toBe('96:2E:0C:11:22:33')
    expect(normMac('')).toBe('')
    expect(normMac('00:00:00:00:00:00')).toBe('')
    expect(normMac('zz')).toBe('')
  })
  it('cleanIps drops loopback, link-local, prefix and duplicates', () => {
    expect(cleanIps(['10.0.0.1/24', '10.0.0.1', '127.0.0.1', '169.254.1.1', 'fe80::1', '::1', '', null, '2001:db8::1/64'])).toEqual(['10.0.0.1', '2001:db8::1'])
  })
  it('guestIpsByDevice groups by VIF device', () => {
    const m = guestIpsByDevice({ '0/ipv6/0': '2001:db8::5', '0/ipv4/0': '10.0.0.5', '0/ip': '10.0.0.5', '1/ipv4/0': '10.1.0.5', 'junk': 'x', '3/ipv4/0': '127.0.0.1' })
    expect(m.get('0')).toEqual(['10.0.0.5', '2001:db8::5'])
    expect(m.get('1')).toEqual(['10.1.0.5'])
    expect(m.has('3')).toBe(false)
    expect(guestIpsByDevice(undefined).size).toBe(0)
  })
})

describe('buildXcpngAddresses', () => {
  const out = buildXcpngAddresses(records())

  it('hosts: id = host uuid, mgmt / phys / VLAN PIFs', () => {
    expect(out.hosts.map(h => h.id)).toEqual([H1, H2])
    const a = out.hosts[0]
    expect(a.name).toBe('xen-a')
    expect(a.nics).toEqual([
      { mac: 'A0:36:9F:00:00:01', ips: ['10.0.0.11'], network: 'Pool-wide network associated with eth0', label: 'eth0', role: 'mgmt' },
      { mac: 'A0:36:9F:00:00:02', ips: [], network: 'Pool-wide network associated with eth1', label: 'eth1', role: 'phys' },
      { mac: 'A0:36:9F:00:00:02', ips: ['192.168.10.11'], network: 'VLAN10 storage', label: 'eth1 VLAN 10', role: 'mgmt' },
    ])
    expect(out.hosts[1].nics).toEqual([
      { mac: 'A0:36:9F:00:00:11', ips: ['10.0.0.12'], network: 'Pool-wide network associated with eth0', label: 'eth0', role: 'mgmt' },
    ])
  })

  it('vms: templates, dom0 and snapshots are skipped; id = VM uuid; hostId like the monitor', () => {
    expect(out.vms.map(v => v.id)).toEqual([V3, V2, V1])
    const web = out.vms.find(v => v.id === V1)!
    expect(web.hostId).toBe(H1)
    expect(web.nics).toEqual([
      { mac: '96:2E:0C:11:22:33', ips: ['10.0.0.51', '10.0.0.52', '2001:db8::51'], network: 'Pool-wide network associated with eth0', label: 'VIF 0' },
      { mac: '96:2E:0C:11:22:34', ips: ['192.168.10.51'], network: 'VLAN10 storage', label: 'VIF 1' },
    ])
    const db = out.vms.find(v => v.id === V2)!
    expect(db.hostId).toBe(H2)
    expect(db.nics).toEqual([{ mac: '96:2E:0C:AA:BB:CC', ips: [], network: 'Pool-wide network associated with eth1', label: 'VIF 0' }])
    const app = out.vms.find(v => v.id === V3)!
    expect(app.nics).toEqual([{ mac: '', ips: [], network: '', label: 'VIF 0' }])
  })

  it('single host: a VM with no resident_on/affinity goes to that host; host with no PIF gets address only', () => {
    const r = records()
    r.hosts = { 'OpaqueRef:h1': { uuid: H1, name_label: 'xen-a', address: '10.0.0.11' } }
    r.pifs = {}
    r.vms = { 'OpaqueRef:v2': { ...r.vms['OpaqueRef:v2'], affinity: 'OpaqueRef:NULL' } }
    const o = buildXcpngAddresses(r)
    expect(o.vms[0].hostId).toBe(H1)
    expect(o.hosts[0].nics).toEqual([{ mac: '', ips: ['10.0.0.11'], network: '', label: '', role: 'mgmt' }])
  })
})

describe('readXcpngAddresses', () => {
  const conn = { id: 'c1', name: 'pool', type: 'XCPNG', subType: 'xapi', baseUrl: 'https://xen1', apiTokenEnc: 'root:pw', insecureTLS: true }

  beforeEach(() => {
    vi.mocked(xapiCall).mockReset()
    vi.mocked(xapiLogin).mockClear()
    vi.mocked(xapiLogout).mockClear()
  })

  it('reads each class once with get_all_records and logs out', async () => {
    const r = records()
    const byCls: Record<string, unknown> = {
      'host.get_all_records': r.hosts, 'PIF.get_all_records': r.pifs, 'network.get_all_records': r.networks,
      'VM.get_all_records': r.vms, 'VIF.get_all_records': r.vifs, 'VM_guest_metrics.get_all_records': r.guestMetrics,
    }
    vi.mocked(xapiCall).mockImplementation(async (_s, method) => {
      if (!(method in byCls)) throw new Error(`unexpected ${method}`)
      return byCls[method]
    })
    const out = await readXcpngAddresses(conn)
    expect(out.hosts).toHaveLength(2)
    expect(out.vms).toHaveLength(3)
    expect(vi.mocked(xapiCall).mock.calls.map(c => c[1]).sort()).toEqual(Object.keys(byCls).sort())
    expect(xapiLogin).toHaveBeenCalledWith('https://xen1', 'root', 'pw', true)
    expect(xapiLogout).toHaveBeenCalledTimes(1)
  })

  it('a failure is thrown (and still logs out)', async () => {
    vi.mocked(xapiCall).mockRejectedValue(new XapiError('PERMISSION_DENIED', []))
    await expect(readXcpngAddresses(conn)).rejects.toThrow(/권한/)
    expect(xapiLogout).toHaveBeenCalledTimes(1)
  })

  it('a Xen Orchestra connection is refused without logging in', async () => {
    await expect(readXcpngAddresses({ ...conn, subType: 'xo' })).rejects.toThrow(/Xen Orchestra/)
    expect(xapiLogin).not.toHaveBeenCalled()
  })
})
