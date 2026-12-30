// MOAVI 흐름 한눈에 — 자료 묶기 (영역 · VM · 선 상한, 펼치기, 순서, 합계, VM 별 규칙)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { describe, expect, it } from 'vitest'

import type { MicrosegFlow, MicrosegSuggestion, MicrosegZone } from '@/lib/microseg/types'
import type { MapInput, MapMember } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'

import { bundledObservations, pulseLevel, pulseMetric, pulseReading } from './pulseVolume'
import { PULSE_LIMITS, PULSE_UNZONED, buildFlowPulse, filterPulseInput, groupPorts, portCat, pulseService, topCats } from './flowPulse'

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

  it('draws one line per zone pair and verdict, blocked first, with the VMs it went between', () => {
    const m = buildFlowPulse(input())
    expect(m.links[0]).toMatchObject({ kind: 'blocked', from: { kind: 'zone', zone: 'web' }, to: { kind: 'zone', zone: 'app' }, fromVms: ['qemu/102'], toVms: ['qemu/202'], hits: 40, scan: false })
    expect(m.links[0].services.map(s => s.text)).toEqual(['SSH 22'])
    expect(m.links[1]).toMatchObject({ kind: 'unprotected', fromVms: ['qemu/201'], toVms: ['qemu/301'] })
    const allowed = m.links.filter(l => l.kind === 'allowed')
    expect(allowed).toHaveLength(3)
    expect(allowed.find(l => l.from.kind === 'external')).toMatchObject({ to: { kind: 'zone', zone: 'web' }, hits: null })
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
  })

  it('folds the zones past the limit into one box and the lines past the limit into a count', () => {
    const big = input()
    big.zones = Array.from({ length: 16 }, (_, i) => zone(`z${i}`))
    big.members = new Map()
    big.flows = big.zones.slice(1).map((z, i) => flow(`f${i}`, 'z0', z.id, String(1000 + i)))
    big.suggestions = []
    const m = buildFlowPulse(big)
    expect(m.zones).toHaveLength(PULSE_LIMITS.zones)
    expect(m.hiddenZones).toBe(4)
    expect(m.links.some(l => l.to.kind === 'others')).toBe(true)
    const few = buildFlowPulse(big, { ...PULSE_LIMITS, links: 5 })
    expect(few.links).toHaveLength(5)
    expect(few.hiddenLinks).toBeGreaterThan(0)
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

  it('keeps one line however many VMs and ports a scan hits, and says it looks like a scan', () => {
    const scan = input()
    scan.members = new Map([...scan.members!, ['web', Array.from({ length: 40 }, (_, i) => vm(500 + i, `w-${i}`, `10.9.0.${i}`))]])
    // 40 web VMs, each knocked from one app VM on 30 ports
    const ports = Array.from({ length: 30 }, (_, i) => String(2000 + i))
    scan.suggestions = Array.from({ length: 40 }, (_, i) => ports.map(p => seen(`x${i}-${p}`, 'blocked', 'app', '10.0.1.11', 'web', `10.9.0.${i}`, p, 3))).flat()
    const m = buildFlowPulse(scan)
    const blocked = m.links.filter(l => l.kind === 'blocked')
    expect(blocked).toHaveLength(1)
    expect(blocked[0]).toMatchObject({ from: { zone: 'app' }, to: { zone: 'web' }, hits: 3600, scan: true })
    expect(blocked[0].services).toHaveLength(30)
    expect(blocked[0].toVms).toHaveLength(40)
    expect(m.scans).toBe(1)
    expect(m.totals.blocked).toBe(1200)
    // a scan does not reorder the zones: the allowed rules do
    expect(m.zones.map(z => z.id)).toEqual(['web', 'app', 'db'])
  })

  it('sorts the ports of a line by kind and joins the unnamed ones in a row into a range', () => {
    const svcs = ['22', '5432', '443', '3306', '2000', '2001', '2002', '2005'].map(p => ({ text: pulseService('tcp', p), proto: 'tcp', port: Number(p), cat: portCat(Number(p)) }))
    expect(groupPorts(svcs)).toEqual([
      { cat: 'remote', items: ['SSH 22'] },
      { cat: 'web', items: ['HTTPS 443'] },
      { cat: 'db', items: [pulseService('tcp', '3306'), pulseService('tcp', '5432')].sort() },
      { cat: 'other', items: ['tcp/2000–2002', 'tcp/2005'] },
    ])
    expect(topCats(svcs)).toEqual(['other', 'db', 'remote', 'web'])
  })

    it('draws the running VMs in no zone in a card of their own and ends their flows on them, not on External', () => {
    const lone = { ...input(), unzoned: [vm(900, 'lone-01', '10.5.0.9')] }
    lone.suggestions = [...lone.suggestions, seen('u1', 'would_block', '', '10.5.0.9', 'db', '10.0.2.11', '5432', 8)]
    const m = buildFlowPulse(lone)
    const card = m.zones.find(z => z.id === PULSE_UNZONED)!
    expect(card).toMatchObject({ unzoned: true, vms: [{ key: 'qemu/900', name: 'lone-01', ip: '10.5.0.9' }] })
    expect(m.links.find(l => l.from.zone === PULSE_UNZONED)).toMatchObject({ kind: 'unprotected', to: { zone: 'db' }, fromVms: ['qemu/900'], toVms: ['qemu/301'] })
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

it('filters individual observations before joining ports, counts, VM addresses and timestamps', () => {
  const data = input()
  const now = Date.parse('2026-12-30T10:00:00Z')
  const latest = { ...data.suggestions[0], last_seen: '2026-12-30T09:30:00Z' }
  data.suggestions = [
    latest, { ...latest, hits: 7, dport: '443' },
    { ...latest, hits: 23, dport: '3389', last_seen: '2026-12-30T08:00:00Z' },
    { ...latest, hits: 2, last_seen: '' },
  ]
  const result = buildFlowPulse(filterPulseInput(data, 'remote', '1h', now))
  expect(result.links).toMatchObject([{ services: [{ port: 22 }], hits: 42, lastSeen: latest.last_seen }])
  expect(result.totals).toEqual({ allowed: 0, blocked: 2, unprotected: 0 })
  expect(data.suggestions).toHaveLength(4)
  expect(filterPulseInput(data, '', '1h', now).flows).toHaveLength(3)
})

describe('fixed flow widths', () => {
  it('uses the selected hours or the full observed span across ports and directions', () => {
    const data = input()
    const last_seen = '2026-12-30T00:00Z'
    const row = { ...data.suggestions[0], first_seen: '2026-12-29T23:30Z', last_seen, hits: 1200 }
    data.suggestions = [row, { ...row, dport: '443', first_seen: '2026-09-21T00:00Z' }]
    const build = (period: 'all' | '1h' | '24h' | '7d') =>
      buildFlowPulse(filterPulseInput(data, '', period, Date.parse(last_seen))).links[0]
    expect(pulseReading(build('all'), 'hits')).toMatchObject({ value: 1, width: 1.5 })
    expect(pulseReading(build('1h'), 'hits')).toMatchObject({ value: 2400, width: 8 })
    expect(pulseReading(build('24h'), 'hits')).toMatchObject({ value: 100, width: 5 })
    expect(pulseReading(build('7d'), 'hits')).toMatchObject({ width: 3 })
    const link = build('all')
    const pair = bundledObservations([link, { ...link, from: link.to, to: link.from }])
    expect(pulseReading(pair, 'hits').value).toBe(2)
    data.suggestions = [row]
    expect(pulseReading(build('all'), 'hits').value).toBe(2400)
    for (const first_seen of ['', 'bad', last_seen, '2027-01-01T00:00Z']) {
      data.suggestions = [{ ...row, first_seen }]
      expect(pulseReading(build('all'), 'hits')).toMatchObject({ value: null, width: 1.5 })
    }
  })

  it.each([['hits', 10], ['bytes', 1], ['packets', 100]] as const)('caps %s at the fourth step', (metric, low) => {
    expect([null, low - .01, low, low * 10, low * 100, 1e15].map(n => pulseLevel(metric, n))).toEqual([0, 0, 1, 2, 3, 3])
  })

  it('assigns each measured service once, normalizes time and keeps reverse traffic separate', () => {
    const data = input()
    data.suggestions[0].first_seen = '2026-01-01T00:00Z'
    data.suggestions[0].last_seen = '2026-01-01T01:00Z'
    data.flows.push(flow('a', 'app', 'web', '22'), flow('b', 'web', 'app', '22'))
    const row = { src_zone: 'web', dst_zone: 'app', port: 22, proto: 'tcp', at: '', bytes: 60e6, packets: 600_000 }
    const volume = { from: '2026-01-01T00:00Z', to: '2026-01-01T01:00Z', step: 60, covered: true,
      buckets: [row, { ...row, src_zone: 'app', dst_zone: 'web', packets: 6000 }, { ...row, port: 9999 }] }
    const build = () => buildFlowPulse(data, PULSE_LIMITS, undefined, undefined, volume).links
    const links = build()
    const web = links.find(l => l.kind === 'allowed' && l.from.zone === 'web')!
    const reverse = links.find(l => l.to.zone === 'web' && l.from.zone === 'app')!
    const blocked = links.find(l => l.kind === 'blocked')!
    expect(pulseReading(web, pulseMetric(volume))).toMatchObject({ value: 10000, width: 8, dots: 4 })
    expect(pulseReading(reverse, pulseMetric(volume))).toMatchObject({ value: 100, width: 3, dots: 2 })
    expect(pulseReading(blocked, pulseMetric(volume)).value).toBeNull()
    volume.buckets = [{ ...row, packets: 0 }]
    expect(pulseReading(build().find(l => l.id === web.id)!, pulseMetric(volume))).toMatchObject({ value: 1, width: 3 })
    expect(pulseReading(blocked, pulseMetric({ ...volume, covered: false }))).toMatchObject({ value: 40, width: 3 })
    expect(pulseReading(web, pulseMetric(null))).toMatchObject({ value: null, width: 1.5 })
  })
})
