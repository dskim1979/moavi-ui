import { beforeEach, describe, expect, it, vi } from 'vitest'

import { inCidr, ipToInt, nextFree, overlaps, parseCidr } from './cidr'
import { ipamCsv, seenFrom, subnetOfIp, subnetView, type IpamEntry, type IpamSubnet } from './usage'

let saved: any = null
vi.mock('@/lib/db/settings', () => ({
  getSetting: vi.fn(async () => saved),
  setSetting: vi.fn(async (_k: string, _t: string, v: any) => { saved = JSON.parse(JSON.stringify(v)) }),
}))

const store = () => import('./store')

describe('cidr', () => {
  it('서브넷 범위 — 네트워크·브로드캐스트 빼고, 호스트 비트가 있어도 맞춤', () => {
    const c = parseCidr('192.168.10.77/24')!
    expect(c.text).toBe('192.168.10.0/24')
    expect(c.size).toBe(254)
    expect(inCidr(c, '192.168.10.1')).toBe(true)
    expect(inCidr(c, '192.168.10.0')).toBe(false)
    expect(inCidr(c, '192.168.10.255')).toBe(false)
    expect(parseCidr('10.0.0.0/31')!.size).toBe(2)
    expect(parseCidr('300.1.1.1/24')).toBeNull()
    expect(parseCidr('10.0.0.0')).toBeNull()
    expect(ipToInt('010.1.1.1')).toBeNull()
  })
  it('겹침 · 다음 빈 주소 (게이트웨이·쓰는 주소 건너뜀)', () => {
    expect(overlaps(parseCidr('10.0.0.0/16')!, parseCidr('10.0.5.0/24')!)).toBe(true)
    expect(overlaps(parseCidr('10.0.0.0/24')!, parseCidr('10.0.1.0/24')!)).toBe(false)
    const c = parseCidr('10.0.0.0/29')!
    expect(nextFree(c, new Set([ipToInt('10.0.0.2')!]), '10.0.0.1')).toBe('10.0.0.3')
    expect(nextFree(c, new Set([2, 3, 4, 5, 6].map(i => ipToInt(`10.0.0.${i}`)!)), '10.0.0.1')).toBeNull()
  })
})

const sub = (id: string, cidr: string, gateway: string | null = null): IpamSubnet => ({ id, name: id, cidr, gateway, vlan: null, note: '', createdAt: '', createdBy: '' })
const ent = (ip: string, x: Partial<IpamEntry> = {}): IpamEntry => ({ id: ip, subnetId: 's1', ip, state: 'reserved', label: '', mac: null, vm: null, note: '', updatedAt: '', updatedBy: '', ...x })

describe('사용 현황', () => {
  const data: any = {
    hosts: [{ key: 'h1', name: 'pve1', kind: 'pve', href: '', ips: ['10.0.0.10'], macs: [], nics: [] }],
    vms: [
      { key: 'v1', name: 'web', kind: 'vmware', href: '', template: false, ips: [], macs: [], nics: [{ mac: 'AA-BB-CC-00-00-01', ips: ['10.0.0.20', '172.17.0.1'], network: '', label: '' }] },
      { key: 'v2', name: 'db', kind: 'pve', href: '', template: false, ips: ['10.0.0.20', '10.0.0.30'], macs: ['aa:bb:cc:00:00:02'], nics: [] },
      { key: 'v3', name: 'tpl', kind: 'pve', href: '', template: true, ips: ['10.0.0.40'], macs: [], nics: [] },
    ],
  }
  const seen = seenFrom(data)

  it('실제 주소 — 템플릿·도커 기본 주소 빼고, MAC 소문자', () => {
    expect(seen.map(s => s.ip).sort()).toEqual(['10.0.0.10', '10.0.0.20', '10.0.0.20', '10.0.0.30'])
    expect(seen.find(s => s.ownerKey === 'v1')!.mac).toBe('aa:bb:cc:00:00:01')
  })

  it('예약·할당·등록 안 됨·겹침·다른 곳이 사용 표시, 남은 수와 다음 빈 주소', () => {
    const v = subnetView(sub('s1', '10.0.0.0/24', '10.0.0.1'), [
      ent('10.0.0.10', { state: 'assigned', vm: { key: 'h1', name: 'pve1', kind: 'pve', connId: '' } }),
      ent('10.0.0.30', { mac: 'aa:bb:cc:00:00:09' }),
      ent('10.0.0.2'),
    ], seen)
    const p = Object.fromEntries(v.rows.map(r => [r.ip, r.problem]))
    expect(p).toEqual({ '10.0.0.2': null, '10.0.0.10': null, '10.0.0.20': 'dup', '10.0.0.30': 'conflict' })
    expect(v.reserved).toBe(2)
    expect(v.assigned).toBe(1)
    expect(v.seenOnly).toBe(1)
    expect(v.problems).toBe(2)
    expect(v.free).toBe(254 - 5)
    expect(v.next).toBe('10.0.0.3')
  })

  it('같은 MAC 이 두 연결(vCenter·ESXi 직접)에서 보이면 하나로 — 겹침 아님, 어느 쪽에 할당해도 문제 아님', () => {
    const twice = seenFrom({ hosts: [], vms: [
      { key: 'vc:dns', name: 'dns', kind: 'vmware', href: '', template: false, ips: [], macs: [], nics: [{ mac: '00:0c:29:eb:79:9f', ips: ['10.0.0.120'], network: '', label: '' }] },
      { key: 'esx:dns', name: 'dns', kind: 'vmware', href: '', template: false, ips: [], macs: [], nics: [{ mac: '00:0c:29:eb:79:9f', ips: ['10.0.0.120'], network: '', label: '' }] },
    ] } as any)
    const v = subnetView(sub('s1', '10.0.0.0/24'), [], twice)
    expect(v.rows[0].seen).toHaveLength(1)
    expect(v.rows[0].problem).toBe('unregistered')
    const a = subnetView(sub('s1', '10.0.0.0/24'), [ent('10.0.0.120', { state: 'assigned', vm: { key: 'esx:dns', name: 'dns', kind: 'vmware', connId: '' } })], twice)
    expect(a.rows[0].problem).toBeNull()
  })

  it('할당한 VM 이 아닌 다른 VM 이 쓰면 문제', () => {
    const v = subnetView(sub('s1', '10.0.0.0/24'), [ent('10.0.0.30', { state: 'assigned', vm: { key: 'v1', name: 'web', kind: 'vmware', connId: '' } })], seen)
    expect(v.rows.find(r => r.ip === '10.0.0.30')!.problem).toBe('conflict')
  })

  it('가장 좁은 서브넷 고르기 · CSV', () => {
    expect(subnetOfIp([sub('a', '10.0.0.0/16'), sub('b', '10.0.0.0/24')], '10.0.0.5')!.id).toBe('b')
    const csv = ipamCsv([subnetView(sub('s1', '10.0.0.0/24'), [ent('10.0.0.2', { label: '=cmd' })], seen)], false)
    expect(csv.startsWith('\ufeff서브넷,')).toBe(true)
    expect(csv).toContain("'=cmd")
    expect(csv).toContain('등록 안 됨')
  })
})

describe('저장', () => {
  beforeEach(() => { saved = null })

  it('서브넷 등록 — 겹치거나 /16 보다 크면 거절, 게이트웨이는 범위 안', async () => {
    const s = await store()
    const a = await s.addSubnet({ name: 'A', cidr: '10.1.0.0/24', gateway: '10.1.0.1', vlan: 10 }, 'u')
    expect(a.cidr).toBe('10.1.0.0/24')
    await expect(s.addSubnet({ name: 'B', cidr: '10.1.0.128/25' }, 'u')).rejects.toThrow(/겹칩니다/)
    await expect(s.addSubnet({ name: 'C', cidr: '10.0.0.0/8' }, 'u')).rejects.toThrow(/16/)
    await expect(s.addSubnet({ name: 'D', cidr: '10.2.0.0/24', gateway: '10.3.0.1' }, 'u')).rejects.toThrow(/게이트웨이/)
    await expect(s.addSubnet({ name: 'E', cidr: '10.2.0.0/24', vlan: 5000 }, 'u')).rejects.toThrow(/VLAN/)
  })

  it('예약 → 할당 → 할당 풀기 → 해제, 같은 주소 두 번·게이트웨이·범위 밖 거절', async () => {
    const s = await store()
    const a = await s.addSubnet({ name: 'A', cidr: '10.1.0.0/24', gateway: '10.1.0.1' }, 'u')
    const { entry } = await s.reserveIp({ subnetId: a.id, ip: '10.1.0.5', label: '웹', mac: 'AA-BB-CC-DD-EE-FF' }, 'u')
    expect(entry.state).toBe('reserved')
    expect(entry.mac).toBe('aa:bb:cc:dd:ee:ff')
    await expect(s.reserveIp({ subnetId: a.id, ip: '10.1.0.5' }, 'u')).rejects.toThrow(/이미/)
    await expect(s.reserveIp({ subnetId: a.id, ip: '10.1.0.1' }, 'u')).rejects.toThrow(/게이트웨이/)
    await expect(s.reserveIp({ subnetId: a.id, ip: '10.9.0.1' }, 'u')).rejects.toThrow(/안의 주소/)
    await expect(s.reserveIp({ subnetId: a.id, ip: '10.1.0.6', mac: 'zz' }, 'u')).rejects.toThrow(/MAC/)

    const vm = { key: 'pve:c1:100', name: 'web01', kind: 'pve', connId: 'c1' }
    const r1 = await s.updateEntry(entry.id, { vm }, 'u2')
    expect(r1.entry.state).toBe('assigned')
    expect(r1.entry.updatedBy).toBe('u2')
    const r2 = await s.updateEntry(entry.id, { vm: null }, 'u')
    expect(r2.entry.state).toBe('reserved')
    expect(r2.before.vm?.name).toBe('web01')

    await s.releaseIp(entry.id)
    expect((await s.readIpam()).entries).toHaveLength(0)
  })

  it('동시에 같은 주소를 예약해도 하나만', async () => {
    const s = await store()
    const a = await s.addSubnet({ name: 'A', cidr: '10.1.0.0/24' }, 'u')
    const r = await Promise.allSettled([1, 2, 3].map(() => s.reserveIp({ subnetId: a.id, ip: '10.1.0.9' }, 'u')))
    expect(r.filter(x => x.status === 'fulfilled')).toHaveLength(1)
  })

  it('서브넷 범위를 줄여 예약이 밖으로 나가면 거절, 서브넷을 지우면 예약도 해제', async () => {
    const s = await store()
    const a = await s.addSubnet({ name: 'A', cidr: '10.1.0.0/24' }, 'u')
    await s.reserveIp({ subnetId: a.id, ip: '10.1.0.200' }, 'u')
    await expect(s.updateSubnet(a.id, { cidr: '10.1.0.0/25' })).rejects.toThrow(/밖/)
    const r = await s.removeSubnet(a.id)
    expect(r.released).toBe(1)
    expect(await s.readIpam()).toEqual({ subnets: [], entries: [] })
  })
})
