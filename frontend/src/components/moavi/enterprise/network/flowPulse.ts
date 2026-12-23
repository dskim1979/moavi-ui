// MOAVI 흐름 한눈에 — 영역(그룹)마다 VM, 그 사이 실제 통신을 점으로 그릴 자료
//  허용 규칙(초안의 흐름)은 영역 → 영역, 관찰된 흐름(차단 · 보호 안 됨)은 주소로 VM 을 찾아 VM → VM (못 찾으면 영역)
//  영역·VM·선이 많으면 상위 몇 개만 그리고 나머지는 "다른 영역 N개" · "+N" · "선 N개 더" 로 묶음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { MicrosegFlow, MicrosegSuggestion } from '@/lib/microseg/types'
import { serviceName } from '@/lib/network/serviceNames'
import { bareIp, byGuestPair, type MapInput, type MapMember } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'

export type PulseKind = 'allowed' | 'blocked' | 'unprotected'
/** 선의 한쪽 끝: 영역(id), 외부 네트워크(출발지 · 도착지 주소), 그리지 않은 영역 묶음 */
export type PulseEndKind = 'zone' | 'external' | 'outside' | 'others'
export type PulseEnd = { kind: PulseEndKind; zone?: string; /** 그린 VM 의 key — 없으면 영역 가운데 */ vm?: string }
export type PulseVm = { key: string; name: string; running: boolean; /** 첫 주소 (없으면 빈 글자) */ ip: string }
export type PulseZone = { /** 영역 없음 카드 (어느 영역에도 없는 켜진 VM) */ unzoned?: boolean; id: string; name: string; color: string; vms: PulseVm[]; /** 그리지 않은 VM 수 */ more: number; /** VM 을 아직 모름 */ unknown: boolean; /** 이 영역으로 들어오다 막힌 관찰 흐름 수 */ blockedIn: number }
export type PulseLink = { id: string; kind: PulseKind; from: PulseEnd; to: PulseEnd; services: string[]; /** 관찰 횟수 합 — 허용 규칙은 null */ hits: number | null }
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
  /** 흐름이 많아 VM 끼리 선을 영역 단위로 묶었음 */
  folded: boolean
  totals: Record<PulseKind, number>
  rules: PulseRuleRow[]
  moreRules: number
}
export type PulseLimits = { zones: number; vms: number; links: number; rules: number; entries: number }
/** 기본 상한 — 영역당 VM 6대, 선은 영역 수에 맞춰 늘어남 (pulseLinkLimit) */
export const PULSE_LIMITS: PulseLimits = { zones: 6, vms: 6, links: 12, rules: 10, entries: 4 }
/** 영역 없음 카드의 id — 어느 영역에도 없는 켜진 VM (지도의 '영역 없음' 원과 같은 것) */
export const PULSE_UNZONED = '__unzoned'
/** 펼친 영역이 보여 주는 VM 최대 수 (그 이상은 +N 으로 남음) */
export const PULSE_EXPANDED_VMS = 40
/** 같은 두 영역 사이 VM 끼리 선이 이보다 많으면 영역 선 하나로 묶음 */
export const PULSE_PAIR_FOLD = 3
/** 선 상한: 영역이 많을수록 늘어남 (최소 limits.links) */
export const pulseLinkLimit = (zones: number, base: number) => Math.max(base, zones * 4)

const byText = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare

/** "SSH 22" · "HTTPS 443" — 이름 없는 포트는 "tcp/9999", 포트 없는 프로토콜은 "icmp" */
export function pulseService(proto: string, dport: string): string {
  const p = (proto || '').toLowerCase() || 'any'
  const port = (dport || '').trim()
  if (!port) return p
  const name = serviceName(p, port)
  return name ? `${name} ${port}` : `${p}/${port}`
}

type Ends = { from: PulseEnd; to: PulseEnd }
type Raw = Ends & { kind: PulseKind; service: string; hits: number | null }

const endKey = (e: PulseEnd) => `${e.kind}:${e.zone ?? ''}:${e.vm ?? ''}`

/** 관찰된 흐름의 kind → 그림의 kind (차단됨 / 정책을 켜면 막힐 것 = 지금은 보호 안 됨) */
const observedKind = (s: MicrosegSuggestion): PulseKind => (s.kind === 'blocked' ? 'blocked' : 'unprotected')

/** `expanded`: VM 을 모두 펼친 영역 (+N 을 누른 영역) */
export function buildFlowPulse(input: MapInput, limits: PulseLimits = PULSE_LIMITS, expanded: ReadonlySet<string> = new Set()): PulseModel {
  const zonesById = new Map(input.zones.map(z => [z.id, z]))
  const members = input.members ?? null
  // 영역마다 주소 → VM
  const ipBook = new Map<string, Map<string, MapMember>>()
  for (const z of input.zones) {
    const book = new Map<string, MapMember>()
    for (const m of members?.get(z.id) ?? []) for (const ip of m.ips) book.set(bareIp(ip), m)
    ipBook.set(z.id, book)
  }
  // 어느 영역에도 없는 켜진 VM: 주소로 찾으면 '외부 네트워크' 대신 그 VM 으로 이음
  const unzoned = input.unzoned ?? null
  const unzonedBook = new Map<string, MapMember>()
  for (const m of unzoned ?? []) for (const ip of m.ips) unzonedBook.set(bareIp(ip), m)
  ipBook.set(PULSE_UNZONED, unzonedBook)
  const unzonedEnd = (ip: string): PulseEnd | null => {
    const m = unzonedBook.get(bareIp(ip || ''))
    return m ? { kind: 'zone', zone: PULSE_UNZONED, vm: m.key } : null
  }
  const vmEnd = (zoneId: string, ip: string): PulseEnd => {
    const m = ipBook.get(zoneId)?.get(bareIp(ip || ''))
    return m ? { kind: 'zone', zone: zoneId, vm: m.key } : { kind: 'zone', zone: zoneId }
  }

  // 1) 날 자료: 허용 규칙(영역 단위)과 관찰된 흐름(VM 단위)
  const raw: Raw[] = []
  for (const f of input.flows) {
    if (f.src_cidr && f.dst_cidr) continue
    const from: PulseEnd | null = f.src_cidr ? { kind: 'external' } : zonesById.has(f.src_zone_id) ? { kind: 'zone', zone: f.src_zone_id } : null
    const to: PulseEnd | null = f.dst_cidr ? { kind: 'outside' } : zonesById.has(f.dst_zone_id) ? { kind: 'zone', zone: f.dst_zone_id } : null
    if (!from || !to) continue
    raw.push({ kind: 'allowed', from, to, service: pulseService(f.proto, f.dport), hits: null })
  }
  for (const s of byGuestPair(input.suggestions.filter(x => x.status === 'pending'))) {
    const to: PulseEnd | null = zonesById.has(s.dst_zone_id) ? vmEnd(s.dst_zone_id, s.dst_ip)
      : unzonedEnd(s.dst_ip) ?? (s.direction === 'out' ? { kind: 'outside' } : null)
    if (!to) continue
    const from: PulseEnd = zonesById.has(s.src_zone_id) ? vmEnd(s.src_zone_id, s.src_ip) : unzonedEnd(s.src_ip) ?? { kind: 'external' }
    raw.push({ kind: observedKind(s), from, to, service: pulseService(s.proto, s.dport), hits: s.hits || 0 })
  }

  // 2) 그릴 영역: 많으면 선이 많이 닿는 것부터, 나머지는 "다른 영역"
  const touches = new Map<string, number>()
  for (const r of raw) for (const e of [r.from, r.to]) if (e.zone) touches.set(e.zone, (touches.get(e.zone) ?? 0) + 1)
  const order = new Map(input.zones.map((z, i) => [z.id, i]))
  const picked = new Set(
    [...input.zones]
      .sort((a, b) => (touches.get(b.id) ?? 0) - (touches.get(a.id) ?? 0) || order.get(a.id)! - order.get(b.id)!)
      .slice(0, limits.zones)
      .map(z => z.id),
  )
  const hiddenZones = input.zones.length - picked.size
  const fold = (e: PulseEnd): PulseEnd => (e.kind === 'zone' && e.zone !== PULSE_UNZONED && !picked.has(e.zone!) ? { kind: 'others' } : e)

  // 3) 영역마다 그릴 VM: 선이 닿는 VM → 켜진 VM → 이름 순
  const linked = new Set(raw.flatMap(r => [r.from.vm, r.to.vm]).filter(Boolean) as string[])
  const shownZones = [
    // 영역 없음 카드는 그런 VM 이 있을 때만, 맨 앞에 (영역 상한과 따로)
    ...(unzoned && unzoned.length ? [{ id: PULSE_UNZONED, name: '', color: '#94a3b8' }] : []),
    ...input.zones.filter(z => picked.has(z.id)),
  ]
  const zonesOut: PulseZone[] = shownZones.map(z => {
    const all = z.id === PULSE_UNZONED ? unzoned : members?.get(z.id) ?? null
    const sorted = [...(all ?? [])].sort((a, b) => Number(linked.has(b.key)) - Number(linked.has(a.key))
      || Number(b.status === 'running') - Number(a.status === 'running') || byText(a.name, b.name))
    const vms = sorted.slice(0, expanded.has(z.id) ? Math.max(limits.vms, PULSE_EXPANDED_VMS) : limits.vms).map(m => ({ key: m.key, name: m.name || `${m.vmid}`, running: m.status === 'running', ip: m.ips[0] ? bareIp(m.ips[0]) : '' }))
    const blockedIn = input.suggestions.filter(x => x.status === 'pending' && x.kind === 'blocked' && x.dst_zone_id === z.id).length
    return { ...(z.id === PULSE_UNZONED ? { unzoned: true } : {}), id: z.id, name: z.name, color: z.color, vms, more: Math.max(0, sorted.length - vms.length), unknown: all === null, blockedIn }
  })
  const shownVm = new Set(zonesOut.flatMap(z => z.vms.map(v => v.key)))
  const vmOnly = (e: PulseEnd): PulseEnd => (e.vm && !shownVm.has(e.vm) ? { kind: e.kind, zone: e.zone } : e)

  // 4) 영역 순서: 보내는 쪽이 왼쪽 (선 방향으로 단계, 고리는 영역 수만큼만 돌고 멈춤)
  //    허용 규칙이 있으면 그 방향만 따름 — 포트 스캔 같은 차단 흐름이 배치를 흔들지 않게
  const ordering = raw.some(r => r.kind === 'allowed') ? raw.filter(r => r.kind === 'allowed') : raw
  const level = new Map(zonesOut.map(z => [z.id, 0]))
  for (let round = 0; round < zonesOut.length; round++) {
    let moved = false
    for (const r of ordering) {
      const a = r.from.zone, b = r.to.zone
      if (!a || !b || a === b || !level.has(a) || !level.has(b)) continue
      const next = level.get(a)! + 1
      if (next > level.get(b)! && next < zonesOut.length) { level.set(b, next); moved = true }
    }
    if (!moved) break
  }
  const pos = new Map(zonesOut.map((z, i) => [z.id, i]))
  zonesOut.sort((a, b) => level.get(a.id)! - level.get(b.id)! || pos.get(a.id)! - pos.get(b.id)!)

  // 5) 선: 같은 끝 · 같은 종류는 하나로 (서비스 · 횟수 합침), 차단 → 보호 안 됨 → 허용 순으로 상위 N개
  //    VM 이 많거나 포트 스캔처럼 흐름이 많을 때: 같은 두 영역 사이 VM 끼리 선이 PULSE_PAIR_FOLD 개를 넘거나 전체가 상한을 넘으면
  //    영역 단위 선 하나로 묶음 (펼친 영역의 VM 은 그대로)
  const limit = pulseLinkLimit(zonesOut.length, limits.links)
  const pairOf = (kind: PulseKind, a: PulseEnd, b: PulseEnd) => `${kind}|${a.kind}:${a.zone ?? ''}>${b.kind}:${b.zone ?? ''}`
  const group = (foldPairs: ReadonlySet<string> | 'all') => {
    const out = new Map<string, PulseLink>()
    const strip = (v: PulseEnd): PulseEnd => (v.vm && !expanded.has(v.zone!) ? { kind: v.kind, zone: v.zone } : v)
    for (const r of raw) {
      let from = vmOnly(fold(r.from)), to = vmOnly(fold(r.to))
      if (foldPairs === 'all' || foldPairs.has(pairOf(r.kind, from, to))) { from = strip(from); to = strip(to) }
      if (endKey(from) === endKey(to)) continue
      const id = `${r.kind}|${endKey(from)}>${endKey(to)}`
      const link = out.get(id) ?? { id, kind: r.kind, from, to, services: [], hits: r.hits === null ? null : 0 }
      if (!link.services.includes(r.service)) link.services.push(r.service)
      if (r.hits !== null) link.hits = (link.hits ?? 0) + r.hits
      out.set(id, link)
    }
    return out
  }
  let grouped = group(new Set())
  const perPair = new Map<string, number>()
  for (const l of grouped.values()) if (l.from.vm || l.to.vm) perPair.set(pairOf(l.kind, l.from, l.to), (perPair.get(pairOf(l.kind, l.from, l.to)) ?? 0) + 1)
  const busy = new Set([...perPair].filter(([, n]) => n > PULSE_PAIR_FOLD).map(([k]) => k))
  if (busy.size) grouped = group(busy)
  const foldAll = grouped.size > limit
  if (foldAll) grouped = group('all')
  const folded = busy.size > 0 || foldAll
  const RANK: Record<PulseKind, number> = { blocked: 0, unprotected: 1, allowed: 2 }
  const all = [...grouped.values()].sort((a, b) => RANK[a.kind] - RANK[b.kind] || (b.hits ?? 0) - (a.hits ?? 0) || a.id.localeCompare(b.id))
  const links = all.slice(0, limit)
  for (const l of links) l.services.sort(byText)

  // 6) 합계: 초안 전체 (그리지 않은 것도)
  const pending = input.suggestions.filter(s => s.status === 'pending')
  const totals = {
    allowed: input.flows.length,
    blocked: pending.filter(s => s.kind === 'blocked').length,
    unprotected: pending.filter(s => s.kind !== 'blocked').length,
  }

  // 7) VM 별 규칙: 그 VM 영역으로 들어오는 허용 규칙 · 그 VM 에 닿은 관찰 흐름
  const peerOf = (e: PulseEnd, vmName: Map<string, string>): PulsePeer => {
    if (e.kind !== 'zone') return { kind: e.kind }
    const name = (e.vm && vmName.get(e.vm)) || zonesById.get(e.zone!)?.name
    return name || e.zone !== PULSE_UNZONED ? { kind: 'zone', name } : { kind: 'unzoned' }
  }
  const nameOfVm = new Map<string, string>()
  for (const list of [...(members?.values() ?? []), unzoned ?? []]) for (const m of list) nameOfVm.set(m.key, m.name || `${m.vmid}`)
  const rows: PulseRuleRow[] = []
  for (const z of zonesOut) {
    const inbound: PulseEntry[] = input.flows
      .filter((f: MicrosegFlow) => f.dst_zone_id === z.id && !f.dst_cidr)
      .map(f => ({ kind: 'allowed' as const, dir: 'in' as const, peer: f.src_cidr ? { kind: 'external' as const, name: /^(0\.0\.0\.0|::)\/0$/.test(f.src_cidr) ? undefined : f.src_cidr } : { kind: 'zone' as const, name: zonesById.get(f.src_zone_id)?.name }, service: pulseService(f.proto, f.dport) }))
    for (const vm of z.vms) {
      const seen: PulseEntry[] = raw
        .filter(r => r.kind !== 'allowed' && r.to.vm === vm.key)
        .map(r => ({ kind: r.kind, dir: 'in' as const, peer: peerOf(r.from, nameOfVm), service: r.service }))
      const entries: PulseEntry[] = []
      const keys = new Set<string>()
      for (const e of [...seen, ...inbound]) {
        const k = `${e.kind}|${e.peer.kind}|${e.peer.name ?? ''}|${e.service}`
        if (!keys.has(k)) { keys.add(k); entries.push(e) }
      }
      rows.push({ vmKey: vm.key, vm: vm.name, zoneId: z.id, zone: z.name, color: z.color, entries: entries.slice(0, limits.entries), more: Math.max(0, entries.length - limits.entries) })
    }
  }
  // 차단 · 보호 안 됨이 닿은 VM 먼저, 그다음 규칙이 있는 VM
  const weight = (r: PulseRuleRow) => (r.entries.some(e => e.kind !== 'allowed') ? 2 : r.entries.length > 0 ? 1 : 0)
  rows.sort((a, b) => weight(b) - weight(a))

  return {
    zones: zonesOut,
    expandable: zonesOut.filter(z => z.more > 0 || expanded.has(z.id) || (folded && z.vms.length > 0)).map(z => z.id),
    hiddenZones,
    external: links.some(l => l.from.kind === 'external' || l.to.kind === 'external'),
    outside: links.some(l => l.from.kind === 'outside' || l.to.kind === 'outside'),
    links,
    hiddenLinks: all.length - links.length,
    folded,
    totals,
    rules: rows.slice(0, limits.rules),
    moreRules: Math.max(0, rows.length - limits.rules),
  }
}
