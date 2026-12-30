// MOAVI 새 허용 흐름 창 도우미 — 두 영역 사이에 실제로 오간 통신, 이미 있는 흐름과 겹침 (순수 함수)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/rules/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { MicrosegFlow, MicrosegSuggestion } from '@/lib/microseg/types'

export type ObservedService = { proto: string; dport: string; hits: number; blocked: boolean; lastSeen: string }

/** 출발 영역 → 도착 영역으로 들어온(inbound) 관찰 통신을 서비스(proto · 포트)마다 묶어, 많은 순으로. */
export function observedBetween(suggestions: readonly MicrosegSuggestion[], srcZone: string, dstZone: string, max = 8): ObservedService[] {
  if (!srcZone || !dstZone) return []
  const by = new Map<string, ObservedService>()
  for (const s of suggestions) {
    if ((s.direction ?? 'in') !== 'in' || s.src_zone_id !== srcZone || s.dst_zone_id !== dstZone) continue
    const key = `${s.proto}/${s.dport}`
    const cur = by.get(key)
    if (cur) {
      cur.hits += s.hits
      cur.blocked ||= s.kind === 'blocked'
      if (s.last_seen > cur.lastSeen) cur.lastSeen = s.last_seen
    } else by.set(key, { proto: s.proto, dport: s.dport, hits: s.hits, blocked: s.kind === 'blocked', lastSeen: s.last_seen })
  }
  return [...by.values()].sort((a, b) => b.hits - a.hits).slice(0, max)
}

export type FlowSides = { src_zone_id: string; src_cidr: string; dst_zone_id: string; dst_cidr: string; proto: string; dport: string }

const ports = (dport: string) => dport.split(',').map(p => p.trim()).filter(Boolean)
const sameEnds = (f: FlowSides, v: FlowSides) => f.src_zone_id === v.src_zone_id && f.src_cidr === v.src_cidr && f.dst_zone_id === v.dst_zone_id && f.dst_cidr === v.dst_cidr

/** 한 포트("80", "8000:8100")가 다른 포트 목록 안에 들어가는지 — 포트가 비어 있으면 모든 포트 */
export function portCovered(port: string, list: string): boolean {
  const want = ports(list)
  if (want.length === 0) return true
  const [lo, hi] = port.split(':').map(Number)
  return want.some(w => {
    const [a, b] = w.split(':').map(Number)
    const top = Number.isFinite(b) ? b : a
    return Number.isFinite(lo) && lo >= a && (Number.isFinite(hi) ? hi : lo) <= top
  })
}

export type FlowOverlap = { same: MicrosegFlow | null; covering: MicrosegFlow | null; others: MicrosegFlow[] }

/**
 * 이미 있는 흐름과 견주기: 똑같은 흐름, 이 서비스를 이미 허용하는 흐름(포트가 비었거나 범위 안), 같은 출발 · 목적의 다른 흐름.
 * 고치는 중인 흐름 자신은 뺌.
 */
export function flowOverlap(flows: readonly MicrosegFlow[], v: FlowSides, editingId?: string): FlowOverlap {
  const ends = flows.filter(f => f.id !== editingId && sameEnds(f, v))
  const same = ends.find(f => f.proto === v.proto && ports(f.dport).join(',') === ports(v.dport).join(',')) ?? null
  const covering = same ? null : ends.find(f => f.proto === v.proto && ports(v.dport).length > 0 && ports(v.dport).every(p => portCovered(p, f.dport))) ?? null
  const others = ends.filter(f => f !== same && f !== covering)
  return { same, covering, others }
}

/** 고른 서비스를 허용하면 풀리는 관찰 통신 (지금 막힘 · 적용하면 막힘) */
export function unblockedBy(observed: readonly ObservedService[], proto: string, dport: string): ObservedService[] {
  return observed.filter(o => o.proto === proto && (o.dport === '' || portCovered(o.dport, dport)))
}

// Compare services only for identical endpoints. A partial port intersection counts too.
export function ruleChecks(flows: MicrosegFlow[]) {
  const checks = new Map<string, Set<string>>()
  const groups = new Map<string, MicrosegFlow[]>()
  const ranges = (value: string) => ports(value || '1:65535').map(p => {
    const [lo, hi = lo] = p.split(/[:-]/).map(Number)
    return [lo, hi]
  })
  for (const f of flows) {
    const key = JSON.stringify([f.src_zone_id, f.src_cidr, f.dst_zone_id, f.dst_cidr])
    const prior = groups.get(key) ?? []
    for (const g of prior) {
      if (f.proto !== g.proto && f.proto !== 'any' && g.proto !== 'any') continue
      const same = f.proto === g.proto && ports(f.dport).sort().join() === ports(g.dport).sort().join()
      if (!same && !ranges(f.dport).some(([a,b]) => ranges(g.dport).some(([c,d]) => a <= d && c <= b))) continue
      for (const id of [f.id,g.id]) checks.set(id,(checks.get(id) ?? new Set<string>()).add(same ? 'duplicate' : 'overlap'))
    }
    prior.push(f)
    groups.set(key,prior)
  }
  return checks
}
