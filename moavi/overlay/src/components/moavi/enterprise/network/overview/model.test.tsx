import { describe, expect, it } from 'vitest'
import type { MicrosegPolicy, MicrosegSuggestion } from '@/lib/microseg/types'
import {
  isMulticast,
  reception,
  combine,
  paths,
  linkedView,
  major,
  other,
  progress,
  reachFrom,
  recentEvents,
  type Route,
  type Guest,
} from './model'
import { rankedTimeline } from '@/app/(dashboard)/automation/network/components/postureTimeline'
import { zoneFit } from './zoneFit'
import { zoneGroups } from './zoneGroups'
import { buildFlowPulse } from '../flowPulse'
import { blankRule, fromRow, planRule, validService } from './rule'
const now = Date.parse('2026-10-20T13:00Z')
const source = { key: 'c/qemu/1', type: 'qemu', name: 'web', connectionId: 'c', zone: 'a', vmid: 1, ips: ['10.1.1.1'] } as Guest
const dest = { ...source, zone: 'b', key: 'c/qemu/2', vmid: 2, ips: ['10.1.1.2'] }
const policy = {
  policy: { settings: { ready_after_hours: 168 } },
  zones: ['a', 'b'].map((id) => ({ id, name: id, state: 'observe', observe_since: '2026-10-18T13:00Z' })),
  flows: [],
  exceptions: [],
  pending_members: [],
} as unknown as MicrosegPolicy
const route: Route = {
  from: { ...source, ip: source.ips[0], zone: 'a' },
  to: { ...dest, zone: 'b', ip: dest.ips[0] },
  proto: 'tcp',
  port: '443',
  alerts: [],
  status: 'blocked',
  hits: 2,
}
describe('현황의 관찰 자료와 구성 단계', () => {
  it('이전 지도의 주소와 VM 바로가기를 해석한다', () => {
    expect(linkedView('flows', '1', null)).toBe('vm')
    expect(linkedView('microseg', 'overview', null)).toBe('zone')
    expect(linkedView(null, null, 7)).toBe('zone')
    expect(linkedView(null, null, null)).toBeUndefined()
  })
  it('구성 전과 2/7일, 관찰 완료, 적용 대기와 중지를 구별한다', () => {
    expect(progress({ ...policy, zones: [] }, false, false, false, now).count).toBe(0)
    expect(progress(policy, true, true, true, now)).toMatchObject({ next: 3, count: 3, elapsed: 48, hours: 168 })
    expect(progress(policy, true, true, true, now + 5 * 86400000).next).toBe(4)
    const applied = {
      ...policy,
      zones: [{ ...policy.zones[0], state: 'enforce' as const }],
      flows: [{ id: 'flow' }],
      last_revision: { id: 'rev' },
    } as MicrosegPolicy
    expect(progress(applied, true, true, true, now).count).toBe(6)
    expect(progress({ ...applied, pending_changes: true }, true, true, true, now).next).toBe(5)
    expect(progress({ ...applied, policy: { ...applied.policy, emergency_stop: true } }, true, true, true, now).next).toBe(5)
  })
  it('시간 밖 이벤트를 제외하고 실시간 표에는 행마다 1건을 넣는다', () => {
    const rows = [0, 3600, 3601, -30].map((s, seq) => ({
      ts: new Date(now - s * 1000).toISOString(),
      seq,
      src_zone: 'a',
      zone: 'b',
      verdict: 'blocked',
      direction: 'in',
      proto: 'TCP',
      dport: 443,
      cluster: 'c',
    }))
    const result = recentEvents(rows as Parameters<typeof recentEvents>[0], policy.zones, 'c', now)
    expect(result.map((r) => r.hits)).toEqual([1, 1])
    expect(result[0]).toMatchObject({ src_zone_id: 'a', dst_zone_id: 'b', dport: '443' })
  })
  it('주요 경로를 바꿔도 기타와 합친 횟수를 보존한다', () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({
      ...route,
      port: String(100 + i),
      hits: i + 1,
      alerts: i === 0 ? ['odd'] : [],
    }))
    const group = major(rows, 'hits', 'odd')
    expect(group[0].alerts).toEqual(['odd'])
    expect(group.at(-1).to.key).toBe(other)
    expect(group.reduce((sum, r) => sum + r.hits, 0)).toBe(465)
    expect(combine([route, route])[0].hits).toBe(4)
    expect(route.hits).toBe(2)
  })
  it('주소 쌍 일부에 영역 누적 횟수를 배분하지 않는다', () => {
    const row = {
      connection_id: 'c',
      kind: 'blocked',
      src_zone_id: 'a',
      dst_zone_id: 'b',
      proto: 'tcp',
      dport: '443',
      status: 'pending',
      hits: 352549,
      src_ip: source.ips[0],
      dst_ip: dest.ips[0],
    } as MicrosegSuggestion
    const build = (record: MicrosegSuggestion) => paths(policy, { vm: [source, dest], members: new Map() }, [record], 'c', [], [], [])
    const graph = build({ ...row, pairs: [{ src_ip: row.src_ip, dst_ip: row.dst_ip, hits: 244 }] })
    expect(graph.zones[0].hits).toBe(352549)
    expect(graph.vm[0].hits).toBe(244)
    expect(build(row).vm[0].hits).toBeUndefined()
  })
  it.each([4, 8, 9, 10, 12, 16])('영역 %i개와 외부·미배정 상자 및 우회선을 카드 안에 놓는다', (n) => {
    for (const [w, h] of [
      [765, 465],
      [870, 330],
      [1110, 580],
    ]) {
      const fit = zoneFit(n + 2, w, h)
      const points = Array.from({ length: n + 2 }, (_, i) => fit.point(i))
      const inside = points.every(
        (a) => a.x >= fit.boxW / 2 && a.y >= fit.boxH / 2 && a.x + fit.boxW / 2 <= w && a.y + fit.boxH / 2 <= h,
      )
      const all = points.flatMap((a, i) => points.slice(i + 1).map((b) => ({ a, b, label: '3306 +2', reverse: true })))
      const routed = fit.layout(all)
      expect(routed).toHaveLength(all.length)
      const placed = []
      for (const path of routed) {
        for (const p of path.points) {
          expect(p.x >= 4 && p.x <= w - 4 && p.y >= 4 && p.y <= h - 4).toBe(true)
        }
        const l = path.label
        if (!l) continue
        expect(l.x >= l.width / 2 && l.x + l.width / 2 <= w && l.y >= 10 && l.y + 10 <= h).toBe(true)
        expect(
          points.every((p) => Math.abs(l.x - p.x) >= (l.width + fit.boxW) / 2 || Math.abs(l.y - p.y) >= (l.height + fit.boxH) / 2),
        ).toBe(true)
        expect(placed.every((p) => Math.abs(l.x - p.x) >= (l.width + p.width) / 2 || Math.abs(l.y - p.y) >= 20)).toBe(true)
        placed.push(l)
      }
      expect(inside).toBe(true)
    }
  })
  it('8개 영역의 23쌍과 양방향·여러 서비스·내부 통신을 유지하고 확장 지도의 방향·판정별 수와 맞춘다', () => {
    const zones = Array.from({ length: 8 }, (_, i) => ({ ...policy.zones[0], id: 'z' + i }))
    const pairs = zones.flatMap((from, i) => zones.slice(i + 1).map((to) => [from.id, to.id])).slice(0, 23)
    const allow = ([src_zone_id, dst_zone_id]: string[], dport = '3306') => ({ src_zone_id, dst_zone_id, proto: 'tcp', dport })
    const flows = [
      ...pairs.slice(0, 10).map((p) => allow(p)),
      allow(pairs[0], '80'),
      allow(pairs[0], '443'),
    ] as MicrosegPolicy['flows']
    const blocked = (pair: string[], dport: string) => ({
      ...allow(pair, dport),
      status: 'pending',
      connection_id: 'c',
      kind: 'blocked',
      hits: 75,
      src_ip: '',
      dst_ip: '',
    })
    const suggestions = [
      ...Array.from({ length: 26 }, (_, i) => blocked(pairs[10 + (i % 13)], String(2000 + i))),
      ...['80', '22', '53'].map((port) => blocked(['z0', 'z0'], port)),
    ] as MicrosegSuggestion[]
    const compare = () => {
      const expanded = buildFlowPulse({ zones, flows, suggestions })
      const graph = paths({ ...policy, zones, flows }, { vm: [], members: new Map() }, suggestions, 'c', [], [], [])
      const map = zoneGroups(graph.zones)
      expect(graph.totals).toEqual(expanded.totals)
      expect(map.flows).toBe(expanded.links.length + expanded.hiddenLinks)
      expect(map.flows).toBe(expanded.flowCount)
      expect(map.links.length).toBe(23)
      expect(map.internal.get('z0')).toHaveLength(3)
      return { map, graph }
    }
    const { map, graph } = compare()
    expect(graph.totals).toMatchObject({ allowed: 12, blocked: 29 })
    expect(map.flows).toBe(24)
    expect(map.links[0].label).toBe('3306 +2')
    suggestions.push(blocked([...pairs[0]].reverse(), '22') as MicrosegSuggestion)
    const both = compare().map
    expect(both.flows).toBe(25)
    expect(both.links[0].reverse.port).toBe('22')
    expect(both.links[0].routes).toHaveLength(4)
  })
  it('영역이 12개를 넘어도 확장 지도와 같은 원래 방향·판정 수를 센다', () => {
    const zones = Array.from({ length: 16 }, (_, i) => ({ ...policy.zones[0], id: 'z' + i }))
    const flows = zones.flatMap((z, i) =>
      zones.slice(i + 1).map((to) => ({ src_zone_id: z.id, dst_zone_id: to.id, proto: 'tcp', dport: '443' })),
    ) as MicrosegPolicy['flows']
    const expanded = buildFlowPulse({ zones, flows, suggestions: [] })
    const graph = paths({ ...policy, zones, flows }, { vm: [], members: new Map() }, [], 'c', [], [], [])
    expect(expanded.flowCount).toBe(120)
    expect(zoneGroups(graph.zones).links).toHaveLength(expanded.flowCount)
  })
  it('직접 통신은 대상의 중복과 출발 VM을 제외한다', () => {
    const reach = reachFrom(
      policy,
      { vm: [source, dest], members: new Map() },
      [route, { ...route, port: '80' }, { ...route, to: route.from }],
      source,
    )
    expect(reach.vms).toBe(1)
    expect(reach.direct).toHaveLength(2)
  })
})
describe('허용 흐름 초안', () => {
  it('순위는 영역, 실시간은 선택한 연결의 VM으로 채운다', () => {
    const row = {
      connection_id: 'c',
      src_zone_id: 'a',
      dst_zone_id: 'b',
      src_ip: '10.1.1.1',
      dst_ip: '10.1.1.2',
      proto: 'tcp',
      dport: '443',
    } as MicrosegSuggestion
    const list = [source, dest, { ...source, connectionId: 'other' }]
    expect(fromRow(row, list, false).src).toEqual({ kind: 'zone', value: 'a' })
    const vmRule = fromRow(row, list, true)
    expect(vmRule.src).toEqual({ kind: 'vm', value: source.key })
    expect(planRule(vmRule, policy, list).exception).toMatchObject({ connectionId: 'c', services: ['tcp/443'] })
    expect(fromRow(row, [source, source], true).src.kind).toBe('ip')
  })
  it('기본 허용이며, 막기는 유일한 일치 규칙에 한정한다', () => {
    const allow = { ...blankRule(policy), port: '443' }
    expect(allow.block).toBe(false)
    expect(validService({ ...allow, port: '65536' })).toBe(false)
    const flow = { ...planRule(allow, policy, []).values, id: 'f' } as MicrosegPolicy['flows'][number]
    const block = { ...allow, block: true }
    expect(planRule(block, policy, []).problem).toBe('noExact')
    expect(planRule(block, { ...policy, flows: [flow, flow] }, []).problem).toBe('noExact')
    expect(planRule(block, { ...policy, flows: [flow] }, []).remove).toBe(flow)
  })
})

it('수집은 선택한 연결의 에이전트가 모두 수신 중일 때만 완료한다', () => {
  const agents = Array.from({ length: 12 }, (_, i) => ({ connection_id: 'c', state: i < 9 ? 'receiving' : 'missing' }))
  expect(reception(agents, 'c')).toEqual({ n: 9, total: 12, complete: false })
  expect(reception(agents.slice(0, 9), 'c').complete).toBe(true)
  expect(reception(agents, 'another').complete).toBe(false)
})

it('표시 구간의 상위 출발지와 기타는 구간별 총합과 일치한다', () => {
  const series = ['a', 'b', 'c', 'd'].map((key) => ({ key, name: key, kind: 'zone' as const, color: '#000' }))
  const buckets = [
    { start: 0, total: 17, counts: { a: 1, b: 2, c: 10, d: 4 } },
    { start: 1, total: 11, counts: { a: 2, b: 7, c: 1, d: 1 } },
  ]
  const ranked = rankedTimeline({ series, buckets, stepMs: 1, total: 32, max: 17, windowMinutes: 1 }, 2)
  expect(ranked.series.map((s) => s.name)).toEqual(['c', 'b', ''])
  expect(ranked.total).toBe(28)
  const aligned = rankedTimeline({ ...ranked, buckets, series }, 2, ['missing', 'a', 'c'])
  expect(aligned.series.map((s) => s.name)).toEqual(['a', 'c', ''])
  expect(aligned.total).toBe(28)
  expect(aligned.buckets.map((b) => b.counts)).toEqual([
    { a: 1, c: 10, other: 6 },
    { a: 2, c: 1, other: 8 },
  ])
  for (const bucket of ranked.buckets) expect(Object.values(bucket.counts).reduce((a, b) => a + b, 0)).toBe(bucket.total)
})

it('IPv4·IPv6 멀티캐스트를 외부 호스트와 구별한다', () => {
  expect(['224.0.0.1', '228.0.0.4', '239.255.255.255', 'ff02::fb', 'FF05::1'].every(isMulticast)).toBe(true)
  expect(['192.168.0.101', '240.0.0.1', 'fe80::1'].some(isMulticast)).toBe(false)
})
