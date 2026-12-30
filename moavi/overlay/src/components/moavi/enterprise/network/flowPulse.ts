// MOAVI 흐름 한눈에 — 영역(그룹)마다 VM, 영역 사이 실제 통신을 선 하나씩으로 그릴 자료
//  허용 규칙(초안의 흐름)과 관찰된 흐름(차단 · 보호 안 됨)을 영역 → 영역 선으로 모음 (어느 VM 이 오갔는지는 선에 남김)
//  포트가 많아도 보기 쉽게: 선에는 포트 종류(원격 · 웹 · DB · 감시 · 이름 · 기타)와 개수만, 아주 많으면 스캔 의심
//  영역이 아주 많으면 선이 많이 닿는 영역부터 그리고 나머지는 "다른 영역 N개", VM 은 영역마다 6대 (+N)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { MicrosegFlow, MicrosegSuggestion } from '@/lib/microseg/types'
import type { MicrosegVolume } from '@/lib/microseg/types'
import { pulseVolumes, type PulseSources } from './pulseVolume'
import { serviceName } from '@/lib/network/serviceNames'
import { bareIp, byGuestPair, type MapInput, type MapMember, type SeenPeriod } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'

export type PulseKind = 'allowed' | 'blocked' | 'unprotected'
/** 선의 한쪽 끝: 영역(id), 외부 네트워크(출발지 · 도착지 주소), 그리지 않은 영역 묶음 */
export type PulseEndKind = 'zone' | 'external' | 'outside' | 'others'
export type PulseEnd = { kind: PulseEndKind; zone?: string }
export type PulseVm = { key: string; name: string; running: boolean; /** 첫 주소 (없으면 빈 글자) */ ip: string }
export type PulseZone = { /** 영역 없음 카드 (어느 영역에도 없는 켜진 VM) */ unzoned?: boolean; id: string; name: string; color: string; vms: PulseVm[]; /** 그리지 않은 VM 수 */ more: number; /** VM 을 아직 모름 */ unknown: boolean; /** 이 영역으로 들어오다 막힌 관찰 흐름 수 */ blockedIn: number }
/** 포트 종류 — 선 이름표 · 상세에서 묶는 단위 */
export type PortCat = 'remote' | 'web' | 'db' | 'monitor' | 'name' | 'other'
export type PulseSvc = { text: string; proto: string; port: number | null; cat: PortCat }
export type PulseLink = {
  id: string; kind: PulseKind; from: PulseEnd; to: PulseEnd
  volume?: { packets: number; bytes: number; minutes: number }
  services: PulseSvc[]
  /** 관찰 횟수 합 — 허용 규칙은 null */
  hits: number | null
  firstSeen?: string
  hours?: number
  /** 이 선으로 오간 VM (마우스를 올린 VM 의 선을 밝힐 때) */
  fromVms: string[]; toVms: string[]
  /** 포트가 아주 많음 (PULSE_SCAN 개 이상): 포트 스캔으로 보임 */
  scan: boolean
  /** 가장 최근 관찰 (ISO) — 허용 규칙은 null */
  lastSeen: string | null
}
export type PulsePeer = { kind: PulseEndKind | 'unzoned'; name?: string }
export type PulseEntry = { kind: PulseKind; dir: 'in' | 'out'; peer: PulsePeer; service: string }
export type PulseRuleRow = { vmKey: string; vm: string; zoneId: string; zone: string; color: string; entries: PulseEntry[]; more: number }
export type PulseModel = {
  zones: PulseZone[]
  /** 펼칠 수 있는(VM 이 상한보다 많은) 영역이거나 이미 펼친 영역 */
  expandable: string[]
  /** 그리지 않은 영역 수 (다른 영역 상자 하나로) */
  hiddenZones: number
  external: boolean
  outside: boolean
  links: PulseLink[]
  hiddenLinks: number
  /** 영역의 단계 (보내는 쪽이 작음) — 격자에서 앞뒤를 정함 */
  level: Record<string, number>
  totals: Record<PulseKind, number>
  /** 스캔으로 보이는 선 수 */
  scans: number
  rules: PulseRuleRow[]
  moreRules: number
}
export type PulseLimits = { zones: number; vms: number; links: number; rules: number; entries: number }
/** 기본 상한 — 영역 12곳, 영역당 VM 6대 */
export const PULSE_LIMITS: PulseLimits = { zones: 12, vms: 6, links: 40, rules: 10, entries: 4 }
/** 영역 없음 카드의 id — 어느 영역에도 없는 켜진 VM */
export const PULSE_UNZONED = '__unzoned'
/** 펼친 영역이 보여 주는 VM 최대 수 (그 이상은 +N 으로 남음) */
export const PULSE_EXPANDED_VMS = 40
/** 한 선의 포트가 이만큼 이상이면 스캔 의심 */
export const PULSE_SCAN = 20

const byText = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare

const CATS: [PortCat, number[]][] = [
  ['remote', [22, 23, 3389, 5900, 5901, 5985, 5986, 2222]],
  ['web', [80, 443, 8000, 8008, 8080, 8081, 8443, 8888, 3128]],
  ['db', [1433, 1521, 3306, 5432, 6379, 9042, 9200, 11211, 27017, 5984, 50000]],
  ['monitor', [161, 162, 514, 2003, 3000, 8086, 9090, 9093, 9100, 10050, 10051, 6514]],
  ['name', [53, 67, 68, 123, 137, 138, 139, 445, 5353, 5355, 389, 636, 88]],
]
const CAT_OF = new Map(CATS.flatMap(([c, ports]) => ports.map(p => [p, c] as const)))
export const PORT_CATS: PortCat[] = ['remote', 'web', 'db', 'monitor', 'name', 'other']
/** 포트의 종류 (모르는 포트 · 포트 없는 프로토콜은 기타) */
export const portCat = (port: number | null): PortCat => (port !== null && CAT_OF.get(port)) || 'other'

/** "SSH 22" · "HTTPS 443" — 이름 없는 포트는 "tcp/9999", 포트 없는 프로토콜은 "icmp" */
export function pulseService(proto: string, dport: string): string {
  const p = (proto || '').toLowerCase() || 'any'
  const port = (dport || '').trim()
  if (!port) return p
  const name = serviceName(p, port)
  return name ? `${name} ${port}` : `${p}/${port}`
}
function svcOf(proto: string, dport: string): PulseSvc {
  const port = /^\d+$/.test((dport || '').trim()) ? Number(dport) : null
  return { text: pulseService(proto, dport), proto: (proto || '').toLowerCase() || 'any', port, cat: portCat(port) }
}

/**
 * 포트를 종류별로 묶음 (상세 · 목록): 종류 순서대로, 이름 없는 이어진 포트는 범위로 ("tcp/1000–1099")
 */
export function groupPorts(services: readonly PulseSvc[]): { cat: PortCat; items: string[] }[] {
  const out: { cat: PortCat; items: string[] }[] = []
  for (const cat of PORT_CATS) {
    const mine = services.filter(s => s.cat === cat)
    if (!mine.length) continue
    const named = mine.filter(s => s.port === null || !/^[a-z]+\/\d+$/.test(s.text)).map(s => s.text).sort(byText)
    // 이름 없는 숫자 포트: 프로토콜마다 이어진 것을 범위로
    const bare = mine.filter(s => s.port !== null && /^[a-z]+\/\d+$/.test(s.text))
    const ranges: string[] = []
    for (const proto of [...new Set(bare.map(s => s.proto))].sort()) {
      const ports = [...new Set(bare.filter(s => s.proto === proto).map(s => s.port!))].sort((a, b) => a - b)
      let start = ports[0], prev = ports[0]
      for (const p of [...ports.slice(1), Infinity]) {
        if (p === prev + 1) { prev = p; continue }
        ranges.push(start === prev ? `${proto}/${start}` : `${proto}/${start}–${prev}`)
        start = prev = p
      }
    }
    out.push({ cat, items: [...named, ...ranges] })
  }
  return out
}

/** 선의 이름표에 쓸 포트 종류 (많은 것부터) */
export function topCats(services: readonly PulseSvc[]): PortCat[] {
  const n = new Map<PortCat, number>()
  for (const s of services) n.set(s.cat, (n.get(s.cat) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1] || PORT_CATS.indexOf(a[0]) - PORT_CATS.indexOf(b[0])).map(([c]) => c)
}

type Raw = { flow?: MicrosegFlow; observed?: MicrosegSuggestion; kind: PulseKind; from: PulseEnd; to: PulseEnd; fromVm?: string; toVm?: string; svc: PulseSvc; hits: number | null; lastSeen: string | null }

const endKey = (e: PulseEnd) => `${e.kind}:${e.zone ?? ''}`

/** 관찰된 흐름의 kind → 그림의 kind (차단됨 / 정책을 켜면 막힐 것 = 지금은 보호 안 됨) */
const observedKind = (s: MicrosegSuggestion): PulseKind => (s.kind === 'blocked' ? 'blocked' : 'unprotected')

// 최근 관찰 시각 기준. 날짜가 없는 관찰과 시각이 없는 허용 규칙은 기존 지도처럼 남긴다.
export const PULSE_HOURS = { '1h': 1, '6h': 6, '24h': 24, '7d': 168 }
type PulseInput = MapInput & { hours?: number }

export function filterPulseInput(input: MapInput, service: string, period: SeenPeriod, now: number): PulseInput {
  if (!service && period === 'all') return input
  const matches = (flow: { dport: string }) => !service || portCat(/^\d+$/.test(flow.dport.trim()) ? Number(flow.dport) : null) === service
  const since = period === 'all' ? -Infinity : now - PULSE_HOURS[period] * 3_600_000
  return {
    ...input,
    hours: period === 'all' ? undefined : PULSE_HOURS[period],
    flows: input.flows.filter(matches),
    suggestions: input.suggestions.filter(s => matches(s) && !(Date.parse(s.last_seen) < since)),
  }
}

/** `expanded`: VM 을 모두 펼친 영역 (+N 을 누른 영역) */
export function buildFlowPulse(input: PulseInput, limits: PulseLimits = PULSE_LIMITS, expanded: ReadonlySet<string> = new Set(), priority?: { zone?: string | null; vm?: string | null }, volume?: MicrosegVolume | null): PulseModel {
  const zonesById = new Map(input.zones.map(z => [z.id, z]))
  const members = input.members ?? null
  // 영역마다 주소 → VM
  const ipBook = new Map<string, Map<string, MapMember>>()
  for (const z of input.zones) {
    const book = new Map<string, MapMember>()
    for (const m of members?.get(z.id) ?? []) for (const ip of m.ips) book.set(bareIp(ip), m)
    ipBook.set(z.id, book)
  }
  // 어느 영역에도 없는 켜진 VM: 주소로 찾으면 '외부' 대신 영역 없음 카드로 이음
  const unzoned = input.unzoned ?? null
  const unzonedBook = new Map<string, MapMember>()
  for (const m of unzoned ?? []) for (const ip of m.ips) unzonedBook.set(bareIp(ip), m)
  const vmOf = (zoneId: string, ip: string) => (zoneId === PULSE_UNZONED ? unzonedBook : ipBook.get(zoneId))?.get(bareIp(ip || ''))?.key

  // 1) 날 자료: 허용 규칙(영역 단위)과 관찰된 흐름(주소로 VM)
  const raw: Raw[] = []
  for (const f of input.flows) {
    if (f.src_cidr && f.dst_cidr) continue
    const from: PulseEnd | null = f.src_cidr ? { kind: 'external' } : zonesById.has(f.src_zone_id) ? { kind: 'zone', zone: f.src_zone_id } : null
    const to: PulseEnd | null = f.dst_cidr ? { kind: 'outside' } : zonesById.has(f.dst_zone_id) ? { kind: 'zone', zone: f.dst_zone_id } : null
    if (!from || !to) continue
    raw.push({ flow: f, kind: 'allowed', from, to, svc: svcOf(f.proto, f.dport), hits: null, lastSeen: null })
  }
  for (const s of byGuestPair(input.suggestions.filter(x => x.status === 'pending'))) {
    const toZone = zonesById.has(s.dst_zone_id) ? s.dst_zone_id : unzonedBook.has(bareIp(s.dst_ip || '')) ? PULSE_UNZONED : null
    const to: PulseEnd | null = toZone ? { kind: 'zone', zone: toZone } : s.direction === 'out' ? { kind: 'outside' } : null
    if (!to) continue
    const fromZone = zonesById.has(s.src_zone_id) ? s.src_zone_id : unzonedBook.has(bareIp(s.src_ip || '')) ? PULSE_UNZONED : null
    const from: PulseEnd = fromZone ? { kind: 'zone', zone: fromZone } : { kind: 'external' }
    raw.push({
      observed: s, kind: observedKind(s), from, to, fromVm: fromZone ? vmOf(fromZone, s.src_ip) : undefined, toVm: toZone ? vmOf(toZone, s.dst_ip) : undefined,
      svc: svcOf(s.proto, s.dport), hits: s.hits || 0, lastSeen: s.last_seen || null,
    })
  }

  // 2) 그릴 영역: 많으면 선이 많이 닿는 것부터, 나머지는 "다른 영역"
  const touches = new Map<string, number>()
  for (const r of raw) for (const e of [r.from, r.to]) if (e.zone) touches.set(e.zone, (touches.get(e.zone) ?? 0) + 1)
  const order = new Map(input.zones.map((z, i) => [z.id, i]))
  const picked = new Set(
    [...input.zones]
      .sort((a, b) => Number(b.id === priority?.zone) - Number(a.id === priority?.zone) || (touches.get(b.id) ?? 0) - (touches.get(a.id) ?? 0) || order.get(a.id)! - order.get(b.id)!)
      .slice(0, limits.zones)
      .map(z => z.id),
  )
  const hiddenZones = input.zones.length - picked.size
  const fold = (e: PulseEnd): PulseEnd => (e.kind === 'zone' && e.zone !== PULSE_UNZONED && !picked.has(e.zone!) ? { kind: 'others' } : e)

  // 3) 영역마다 그릴 VM: 선이 닿는 VM → 켜진 VM → 이름 순
  const linked = new Set(raw.flatMap(r => [r.fromVm, r.toVm]).filter(Boolean) as string[])
  const shownZones = [
    ...(unzoned && unzoned.length ? [{ id: PULSE_UNZONED, name: '', color: '#94a3b8' }] : []),
    ...input.zones.filter(z => picked.has(z.id)),
  ]
  const zonesOut: PulseZone[] = shownZones.map(z => {
    const all = z.id === PULSE_UNZONED ? unzoned : members?.get(z.id) ?? null
    const sorted = [...(all ?? [])].sort((a, b) => Number(b.key === priority?.vm) - Number(a.key === priority?.vm) || Number(linked.has(b.key)) - Number(linked.has(a.key))
      || Number(b.status === 'running') - Number(a.status === 'running') || byText(a.name, b.name))
    const vms = sorted.slice(0, expanded.has(z.id) ? Math.max(limits.vms, PULSE_EXPANDED_VMS) : limits.vms).map(m => ({ key: m.key, name: m.name || `${m.vmid}`, running: m.status === 'running', ip: m.ips[0] ? bareIp(m.ips[0]) : '' }))
    const blockedIn = input.suggestions.filter(x => x.status === 'pending' && x.kind === 'blocked' && x.dst_zone_id === z.id).length
    return { ...(z.id === PULSE_UNZONED ? { unzoned: true } : {}), id: z.id, name: z.name, color: z.color, vms, more: Math.max(0, sorted.length - vms.length), unknown: all === null, blockedIn }
  })

  // 4) 영역 단계: 보내는 쪽이 앞 (허용 규칙이 있으면 그 방향만 — 포트 스캔 같은 차단 흐름이 배치를 흔들지 않게)
  const ordering = raw.some(r => r.kind === 'allowed') ? raw.filter(r => r.kind === 'allowed') : raw
  const level = new Map(zonesOut.filter(z => !z.unzoned).map(z => [z.id, 0]))
  for (let round = 0; round < level.size; round++) {
    let moved = false
    for (const r of ordering) {
      const a = r.from.zone, b = r.to.zone
      if (!a || !b || a === b || !level.has(a) || !level.has(b)) continue
      const next = level.get(a)! + 1
      if (next > level.get(b)! && next < level.size) { level.set(b, next); moved = true }
    }
    if (!moved) break
  }
  const pos = new Map(zonesOut.map((z, i) => [z.id, i]))
  zonesOut.sort((a, b) => Number(!a.unzoned) - Number(!b.unzoned) || (level.get(a.id) ?? 0) - (level.get(b.id) ?? 0) || pos.get(a.id)! - pos.get(b.id)!)

  // 5) 선: 같은 두 끝 · 같은 판정은 하나로 (서비스 · 횟수 · VM 합침), 차단 → 보호 안 됨 → 허용 순으로 상위 N개
  const out = new Map<string, PulseLink>()
  const sources = new Map<string, PulseSources>()
  for (const r of raw) {
    const from = fold(r.from), to = fold(r.to)
    if (endKey(from) === endKey(to)) continue
    const id = `${r.kind}|${endKey(from)}>${endKey(to)}`
    const link: PulseLink = out.get(id) ?? { id, hours: input.hours, kind: r.kind, from, to, services: [], hits: r.hits === null ? null : 0, fromVms: [], toVms: [], scan: false, lastSeen: null }
    if (!link.services.some(s => s.text === r.svc.text)) link.services.push(r.svc)
    if (r.hits !== null) link.hits = (link.hits ?? 0) + r.hits
    if (r.fromVm && !link.fromVms.includes(r.fromVm)) link.fromVms.push(r.fromVm)
    if (r.toVm && !link.toVms.includes(r.toVm)) link.toVms.push(r.toVm)
    const first = r.observed?.first_seen
    if (first && Date.parse(first) < (link.firstSeen ? Date.parse(link.firstSeen) : Infinity)) link.firstSeen = first
    if (r.lastSeen && Date.parse(r.lastSeen) > (link.lastSeen ? Date.parse(link.lastSeen) : -Infinity)) link.lastSeen = r.lastSeen
    if (volume?.covered) {
      const data: PulseSources = sources.get(id) ?? { kind: r.kind, flows: [], observed: [] }
      if (r.flow) data.flows.push(r.flow)
      if (r.observed) data.observed.push(r.observed)
      sources.set(id, data)
    }
    out.set(id, link)
  }
  const RANK: Record<PulseKind, number> = { blocked: 0, unprotected: 1, allowed: 2 }
  const all = [...out.values()].sort((a, b) => RANK[a.kind] - RANK[b.kind] || (b.hits ?? 0) - (a.hits ?? 0) || a.id.localeCompare(b.id))
  for (const l of all) {
    l.services.sort((a, b) => byText(a.text, b.text))
    l.scan = l.kind !== 'allowed' && l.services.length >= PULSE_SCAN
  }
  if (volume?.covered && volume.buckets.length) pulseVolumes(all, sources, volume, id => zonesById.get(id)?.name)
  const links = all.slice(0, limits.links)

  // 6) 합계: 초안 전체 (그리지 않은 것도)
  const pending = input.suggestions.filter(s => s.status === 'pending')
  const totals = {
    allowed: input.flows.length,
    blocked: pending.filter(s => s.kind === 'blocked').length,
    unprotected: pending.filter(s => s.kind !== 'blocked').length,
  }

  // 7) VM 별 규칙: 그 VM 영역으로 들어오는 허용 규칙 · 그 VM 에 닿은 관찰 흐름
  const nameOfVm = new Map<string, string>()
  for (const list of [...(members?.values() ?? []), unzoned ?? []]) for (const m of list) nameOfVm.set(m.key, m.name || `${m.vmid}`)
  const peerOf = (e: PulseEnd, vm?: string): PulsePeer => {
    if (e.kind !== 'zone') return { kind: e.kind }
    const name = (vm && nameOfVm.get(vm)) || zonesById.get(e.zone!)?.name
    return name || e.zone !== PULSE_UNZONED ? { kind: 'zone', name } : { kind: 'unzoned' }
  }
  const rows: PulseRuleRow[] = []
  const byRecipient = new Map<string, Raw[]>()
  for (const r of raw) {
    if (!r.toVm) continue
    const seen = byRecipient.get(r.toVm) ?? []
    seen.push(r)
    byRecipient.set(r.toVm, seen)
  }
  for (const z of zonesOut) {
    const inbound: PulseEntry[] = input.flows
      .filter((f: MicrosegFlow) => f.dst_zone_id === z.id && !f.dst_cidr)
      .map(f => ({ kind: 'allowed' as const, dir: 'in' as const, peer: f.src_cidr ? { kind: 'external' as const, name: /^(0\.0\.0\.0|::)\/0$/.test(f.src_cidr) ? undefined : f.src_cidr } : { kind: 'zone' as const, name: zonesById.get(f.src_zone_id)?.name }, service: pulseService(f.proto, f.dport) }))
    for (const vm of z.vms) {
      const seen: PulseEntry[] = (byRecipient.get(vm.key) ?? [])
        .map(r => ({ kind: r.kind, dir: 'in' as const, peer: peerOf(r.from, r.fromVm), service: r.svc.text }))
      const entries: PulseEntry[] = []
      const keys = new Set<string>()
      for (const e of [...seen, ...inbound]) {
        const k = `${e.kind}|${e.peer.kind}|${e.peer.name ?? ''}|${e.service}`
        if (!keys.has(k)) { keys.add(k); entries.push(e) }
      }
      rows.push({ vmKey: vm.key, vm: vm.name, zoneId: z.id, zone: z.name, color: z.color, entries: entries.slice(0, limits.entries), more: Math.max(0, entries.length - limits.entries) })
    }
  }
  const weight = (r: PulseRuleRow) => (r.entries.some(e => e.kind !== 'allowed') ? 2 : r.entries.length > 0 ? 1 : 0)
  rows.sort((a, b) => weight(b) - weight(a))

  return {
    zones: zonesOut,
    expandable: zonesOut.filter(z => z.more > 0 || expanded.has(z.id)).map(z => z.id),
    hiddenZones,
    external: links.some(l => l.from.kind === 'external' || l.to.kind === 'external'),
    outside: links.some(l => l.from.kind === 'outside' || l.to.kind === 'outside'),
    links,
    hiddenLinks: all.length - links.length,
    level: Object.fromEntries(level),
    totals,
    scans: all.filter(l => l.scan).length,
    rules: rows.slice(0, limits.rules),
    moreRules: Math.max(0, rows.length - limits.rules),
  }
}
