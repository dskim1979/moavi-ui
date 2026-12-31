// MOAVI 현황 관제판 — 이미 읽은 정책 · 관찰 흐름(보류 중)으로 만드는 숫자 (새 요청 없음, 화면과 분리 — 시험 대상)
//  순위: 막힌 (출발 → 목적 · 서비스) / 서비스 · 포트 — 막힌 횟수 합 순
//  분포: 막힌 통신을 목적 영역별 · 서비스 종류별 (횟수 합)
//  현황: 영역 들어오기 · 나가기 · 구성원끼리 상태 수
//  영역별: 허용 흐름 수 · 막힌 통신 종류 수
//  감시: 마지막 관찰 시각 순
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { zoneEgress, type MicrosegFlow, type MicrosegSuggestion, type MicrosegZone } from '@/lib/microseg/types'

import { portCat, pulseService, type PortCat } from './flowPulse'
import { topBlockedPairs, type BlockedPair } from './netWatch'

export type BoardRank = { key: string; label: string; hits: number; zoneId?: string; service?: string }
export type BoardSlice = { key: string; label: string; value: number; color?: string }
export type BoardStates = { enforce: number; observe: number; off: number }
export type BoardZoneBar = { id: string; name: string; color: string; flows: number; blocked: number }
export type BoardEvent = { id: string; lastSeen: string; blocked: boolean; srcZone: string; src: string; dstZone: string; dst: string; service: string; hits: number }
export type NetBoard = {
  pairs: BlockedPair[]
  services: BoardRank[]
  byZone: BoardSlice[]
  byCat: BoardSlice[]
  ingress: BoardStates
  egress: BoardStates
  isolated: number
  zoneBars: BoardZoneBar[]
  events: BoardEvent[]
  totals: { kinds: number; hits: number }
}

const srcOf = (s: MicrosegSuggestion) => s.src_ip || s.src_key || ''
const portOf = (dport: string) => { const n = parseInt(dport, 10); return Number.isFinite(n) ? n : null }

/** 정책과 현황에서 같은 출발·목적·프로토콜·포트를 한 종류로 센다. */
export function blockedKindCount(rows: readonly MicrosegSuggestion[]) {
  return new Set(rows.map(s => [s.src_zone_id || srcOf(s), s.dst_zone_id || s.dst_ip, s.proto.toLowerCase(), s.dport].join('|'))).size
}

export function netBoard(input: { zones: readonly MicrosegZone[]; flows: readonly MicrosegFlow[]; suggestions: readonly MicrosegSuggestion[]; recent?: readonly MicrosegSuggestion[] }, max = { rank: 6, zones: 8, events: 30, slices: 5 }): NetBoard {
  const pending = input.suggestions.filter(s => s.status === 'pending')
  const zoneById = new Map(input.zones.map(z => [z.id, z]))

  const svc = new Map<string, BoardRank>()
  const zoneHits = new Map<string, number>()
  const catHits = new Map<PortCat, number>()
  const blockedKinds = new Map<string, Set<string>>()
  let hits = 0
  for (const s of pending) {
    const h = s.hits || 0
    hits += h
    const service = pulseService(s.proto, s.dport)
    const r = svc.get(service) ?? { key: service, label: service, hits: 0, service }
    r.hits += h
    svc.set(service, r)
    // 목적 영역이 없는 외부 통신도 카드와 분포도 양쪽에 포함한다.
    const dst = s.dst_zone_id || ''
    zoneHits.set(dst, (zoneHits.get(dst) ?? 0) + h)
    const cat = portCat(portOf(s.dport))
    catHits.set(cat, (catHits.get(cat) ?? 0) + h)
    if (s.dst_zone_id) {
      const set = blockedKinds.get(s.dst_zone_id) ?? new Set<string>()
      set.add(`${s.src_zone_id || srcOf(s)}>${service}`)
      blockedKinds.set(s.dst_zone_id, set)
    }
  }

  // 많은 순, 넘치면 나머지를 '__rest' 한 조각으로 (서비스 종류의 '기타'(other)와 따로 — 같은 이름이 두 번 나오지 않게 합침)
  const slices = (rows: BoardSlice[], limit: number) => {
    const sorted = rows.filter(r => r.value > 0).sort((a, b) => b.value - a.value)
    if (sorted.length <= limit) return sorted
    const restRows = sorted.slice(limit - 1)
    const rest = restRows.reduce((n, r) => n + r.value, 0)
    return [...sorted.slice(0, limit - 1), { key: '__rest', label: '', value: rest }]
  }
  const byZone = slices([...zoneHits].map(([id, v]) => { const z = zoneById.get(id); return { key: id, label: z?.name ?? id, value: v, color: z?.color } }), max.slices)
  // 서비스 종류는 6가지뿐이라 합치지 않음
  const byCat = slices([...catHits].map(([cat, v]) => ({ key: cat, label: cat, value: v })), 6)

  const states = (pick: (z: MicrosegZone) => string): BoardStates => {
    const out = { enforce: 0, observe: 0, off: 0 }
    for (const z of input.zones) { const st = pick(z); if (st === 'enforce') out.enforce++; else if (st === 'observe') out.observe++; else out.off++ }
    return out
  }

  const flowCount = (id: string) => input.flows.filter(f => f.src_zone_id === id || f.dst_zone_id === id).length
  const zoneBars = input.zones
    .map(z => ({ id: z.id, name: z.name, color: z.color, flows: flowCount(z.id), blocked: blockedKinds.get(z.id)?.size ?? 0 }))
    .sort((a, b) => b.blocked + b.flows - (a.blocked + a.flows) || a.name.localeCompare(b.name))
    .slice(0, max.zones)

  // 실시간 표의 제한된 이벤트는 위의 누적 집계와 섞지 않는다.
  const events = [...(input.recent ?? pending)]
    .sort((a, b) => (b.last_seen || '').localeCompare(a.last_seen || '') || (b.hits || 0) - (a.hits || 0))
    .slice(0, max.events)
    .map(s => ({
      id: s.id, lastSeen: s.last_seen || '', blocked: s.kind === 'blocked',
      srcZone: s.src_zone_id, src: s.src_zone_id ? '' : srcOf(s), dstZone: s.dst_zone_id, dst: s.dst_zone_id ? '' : s.dst_ip,
      service: pulseService(s.proto, s.dport), hits: s.hits || 0,
    }))

  const kinds = blockedKindCount(pending)

  return {
    pairs: topBlockedPairs(pending, max.rank),
    services: [...svc.values()].sort((a, b) => b.hits - a.hits || a.label.localeCompare(b.label)).slice(0, max.rank),
    byZone,
    byCat,
    ingress: states(z => z.state),
    egress: states(z => zoneEgress(z)),
    isolated: input.zones.filter(z => z.isolate_members).length,
    zoneBars,
    events,
    totals: { kinds, hits },
  }
}
