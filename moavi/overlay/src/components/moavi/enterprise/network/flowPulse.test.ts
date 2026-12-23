// MOAVI 흐름 한눈에 — 자료 묶기 (영역 · VM · 선 상한, 펼치기, 순서, 합계, VM 별 규칙)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { describe, expect, it } from 'vitest'

import type { MicrosegFlow, MicrosegSuggestion, MicrosegZone } from '@/lib/microseg/types'
import type { MapInput, MapMember } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'

import { PULSE_LIMITS, PULSE_UNZONED, buildFlowPulse, pulseLinkLimit, pulseService } from './flowPulse'

const zone = (id: string): MicrosegZone => ({ id, name: id, color: '#38bdf8' } as unknown as MicrosegZone)
const vm = (vmid: number, name: string, ip: string, status = 'running'): MapMember => ({ key: `qemu/${vmid}`, name, vmid, node: 'n1', type: 'qemu', status, ips: [ip], pending: false })
const flow = (id: string, src: string, dst: string, dport: string, cidr = ''): MicrosegFlow => ({
  id, policy_id: 'p', src_zone_id: cidr ? '' : src, src_cidr: cidr, dst_zone_id: dst, dst_cidr: '', proto: 'tcp', dport, comment: '', origin: 'manual', created_by: 'a',
})
const seen = (id: string, kind: 'blocked' | 'would_block', src: string, srcIp: string, dst: string, dstIp: string, dport: string, hits = 5): MicrosegSuggestion => ({
  id, policy_id: 'p', connection_id: 'c', kind, src_key: src, src_ip: srcIp, src_zone_id: src, dst_ip: dstIp, dst_zone_id: dst, proto: 'tcp', dport, hits,
  first_seen: '', last_seen: '', status: 'pending',
})

function input(): MapInput {
  return {
    zones: [zone('db'), zone('app'), zone('web')],
    members: new Map([
      ['web', [vm(101, 'web-01', '10.0.0.11'), vm(102, 'web-02', '10.0.0.12')]],
      ['app', [vm(201, 'app-01', '10.0.1.11'), vm(202, 'app-02', '10.0.1.12', 'stopped')]],
      ['db', [vm(301, 'db-01', '10.0.2.11')]],
    ]),
    flows: [flow('f1', '', 'web', '443', '0.0.0.0/0'), flow('f2', 'web', 'app', '8443'), flow('f3', 'app', 'db', '5432')],
    suggestions: [seen('s1', 'blocked', 'web', '10.0.0.12', 'app', '10.0.1.12', '22', 40), seen('s2', 'would_block', 'app', '10.0.1.11', 'db', '10.0.2.11', '6379')],
  }
}

describe('pulseService', () => {
  it('names a known port with its number, keeps an unknown one raw', () => {
    expect(pulseService('tcp', '22')).toBe('SSH 22')
    expect(pulseService('tcp', '9999')).toBe('tcp/9999')
    expect(pulseService('icmp', '')).toBe('icmp')
  })
})

describe('buildFlowPulse', () => {
  it('puts the sending zones left of the receiving ones', () => {
    expect(buildFlowPulse(input()).zones.map(z => z.id)).toEqual(['web', 'app', 'db'])
  })

  it('draws allowed rules zone to zone, observed flows VM to VM, blocked first', () => {
    const m = buildFlowPulse(input())
    expect(m.links[0]).toMatchObject({ kind: 'blocked', from: { zone: 'web', vm: 'qemu/102' }, to: { zone: 'app', vm: 'qemu/202' }, services: ['SSH 22'], hits: 40 })
    expect(m.links[1]).toMatchObject({ kind: 'unprotected', from: { vm: 'qemu/201' }, to: { vm: 'qemu/301' } })
    const allowed = m.links.filter(l => l.kind === 'allowed')
    expect(allowed).toHaveLength(3)
    expect(allowed.find(l => l.from.kind === 'external')).toMatchObject({ to: { kind: 'zone', zone: 'web' }, services: ['HTTPS 443'], hits: null })
    expect(m.external).toBe(true)
  })

  it('counts every rule and every pending observed flow', () => {
    expect(buildFlowPulse(input()).totals).toEqual({ allowed: 3, blocked: 1, unprotected: 1 })
  })

  it('shows six VMs per zone by default, the rest as +N, and every one once the zone is expanded', () => {
    const many = input()
    many.members = new Map([...many.members!, ['web', Array.from({ length: 20 }, (_, i) => vm(500 + i, `w-${i}`, `10.9.0.${i}`))]])
    const folded = buildFlowPulse(many).zones.find(z => z.id === 'web')!
    expect(PULSE_LIMITS.vms).toBe(6)
    expect(folded.vms).toHaveLength(6)
    expect(folded.more).toBe(14)
    const open = buildFlowPulse(many, PULSE_LIMITS, new Set(['web']))
    expect(open.zones.find(z => z.id === 'web')!.vms).toHaveLength(20)
    expect(open.expandable).toContain('web')
  })

  it('draws the VMs a flow reaches first', () => {
    const m = buildFlowPulse(input(), { ...PULSE_LIMITS, vms: 1 })
    expect(m.zones.find(z => z.id === 'web')!.vms[0].key).toBe('qemu/102')
    // A VM not drawn ends its flow on its zone.
    expect(m.links[0].to).toEqual({ kind: 'zone', zone: 'app' })
  })

  it('folds the zones past the limit into one box and the lines past the limit into a count', () => {
    const big = input()
    big.zones = Array.from({ length: 10 }, (_, i) => zone(`z${i}`))
    big.members = new Map()
    big.flows = big.zones.slice(1).map((z, i) => flow(`f${i}`, 'z0', z.id, String(1000 + i)))
    big.suggestions = []
    const m = buildFlowPulse(big)
    expect(m.zones).toHaveLength(PULSE_LIMITS.zones)
    expect(m.hiddenZones).toBe(4)
    expect(m.links.some(l => l.to.kind === 'others')).toBe(true)
    expect(pulseLinkLimit(6, 12)).toBe(24)
  })

  it('lists per VM the allowed rules into its zone and the observed flows that reached it', () => {
    const rows = buildFlowPulse(input()).rules
    const app02 = rows.find(r => r.vm === 'app-02')!
    expect(app02.entries).toEqual([
      { kind: 'blocked', dir: 'in', peer: { kind: 'zone', name: 'web-02' }, service: 'SSH 22' },
      { kind: 'allowed', dir: 'in', peer: { kind: 'zone', name: 'web' }, service: pulseService('tcp', '8443') },
    ])
    expect(rows.find(r => r.vm === 'web-01')!.entries[0]).toMatchObject({ peer: { kind: 'external', name: undefined }, service: 'HTTPS 443' })
  })

  it('groups the lines per zone when VMs are many or many ports are blocked, but keeps an expanded zone per VM', () => {
    const scan = input()
    scan.members = new Map([...scan.members!, ['web', Array.from({ length: 40 }, (_, i) => vm(500 + i, `w-${i}`, `10.9.0.${i}`))]])
    // 40 web VMs, each scanned from the app zone on 10 ports: far more VM-to-VM lines than the limit
    const ports = ['22', '23', '25', '135', '139', '445', '1433', '3306', '3389', '5900']
    scan.suggestions = Array.from({ length: 40 }, (_, i) => ports.map(p => seen(`x${i}-${p}`, 'blocked', 'app', '10.0.1.11', 'web', `10.9.0.${i}`, p, 3))).flat()
    const m = buildFlowPulse(scan)
    expect(m.folded).toBe(true)
    const blocked = m.links.filter(l => l.kind === 'blocked')
    expect(blocked).toHaveLength(1)
    expect(blocked[0]).toMatchObject({ from: { kind: 'zone', zone: 'app' }, to: { kind: 'zone', zone: 'web' }, hits: 1200 })
    expect(blocked[0].services).toHaveLength(10)
    expect(m.totals.blocked).toBe(400)
    // every zone with VMs can be shown per VM
    expect(m.expandable).toEqual(expect.arrayContaining(['web', 'app']))
    const open = buildFlowPulse(scan, PULSE_LIMITS, new Set(['web']))
    expect(open.links.filter(l => l.kind === 'blocked' && l.to.vm).length).toBeGreaterThan(1)
  })

    it('draws the running VMs in no zone in a card of their own and ends their flows on them, not on External', () => {
    const lone = { ...input(), unzoned: [vm(900, 'lone-01', '10.5.0.9')] }
    lone.suggestions = [...lone.suggestions, seen('u1', 'would_block', '', '10.5.0.9', 'db', '10.0.2.11', '5432', 8)]
    const m = buildFlowPulse(lone)
    const card = m.zones.find(z => z.id === PULSE_UNZONED)!
    expect(card).toMatchObject({ unzoned: true, vms: [{ key: 'qemu/900', name: 'lone-01', ip: '10.5.0.9' }] })
    expect(m.links.find(l => l.from.vm === 'qemu/900')).toMatchObject({ kind: 'unprotected', to: { zone: 'db', vm: 'qemu/301' } })
    expect(m.rules.find(r => r.vm === 'db-01')!.entries.some(e => e.peer.name === 'lone-01' && e.kind === 'unprotected')).toBe(true)
    // no card without such VMs
    expect(buildFlowPulse({ ...input(), unzoned: [] }).zones.some(z => z.unzoned)).toBe(false)
  })

  it('has nothing to draw without zones', () => {
    const m = buildFlowPulse({ zones: [], flows: [], suggestions: [] })
    expect(m.zones).toEqual([])
    expect(m.links).toEqual([])
  })

  it('says a zone whose VMs are not known yet', () => {
    const m = buildFlowPulse({ ...input(), members: null })
    expect(m.zones.every(z => z.unknown && z.vms.length === 0)).toBe(true)
  })
})
