// MOAVI 현황 관제 — 이미 읽은 관찰 흐름(보류 중)으로 만드는 숫자 (새 요청 없음, 화면과 분리 — 시험 대상)
//  스캔 의심: 한 출발지가 한 영역의 포트를 PULSE_SCAN 개 이상 두드림
//  최근 막힌 흐름: 마지막 관찰 시각 순 · 많이 막힌 포트: 차단 횟수 합 순
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { MicrosegSuggestion } from '@/lib/microseg/types'

import { PULSE_SCAN, portCat, pulseService, type PortCat } from './flowPulse'

export type WatchScan = { src: string; srcZone: string; dstZone: string; ports: number; hits: number; lastSeen: string }
export type WatchRecent = { id: string; src: string; srcZone: string; dst: string; dstZone: string; service: string; hits: number; lastSeen: string; scan: boolean }
export type WatchPort = { service: string; cat: PortCat; hits: number; flows: number }
export type NetWatch = {
  totals: { blocked: number; unprotected: number; blockedHits: number }
  scans: WatchScan[]
  recent: WatchRecent[]
  ports: WatchPort[]
  /** 막힌 흐름이 가장 많이 닿은 영역 (id → 수) */
  byZone: Map<string, number>
}

const srcOf = (s: MicrosegSuggestion) => s.src_ip || s.src_key || ''

export function netWatch(suggestions: readonly MicrosegSuggestion[], limits = { recent: 6, ports: 5, scans: 3 }): NetWatch {
  const pending = suggestions.filter(s => s.status === 'pending')
  const blocked = pending.filter(s => s.kind === 'blocked')

  // 스캔: (출발지, 도착 영역)마다 서로 다른 포트
  const scanMap = new Map<string, { s: MicrosegSuggestion; ports: Set<string>; hits: number; last: string }>()
  for (const s of pending) {
    const k = `${srcOf(s)}>${s.dst_zone_id}`
    const e = scanMap.get(k) ?? { s, ports: new Set<string>(), hits: 0, last: '' }
    e.ports.add(`${s.proto}/${s.dport}`)
    e.hits += s.hits || 0
    if ((s.last_seen || '') > e.last) e.last = s.last_seen || ''
    scanMap.set(k, e)
  }
  const scanKeys = new Set<string>()
  const scans: WatchScan[] = []
  for (const [k, e] of scanMap) {
    if (e.ports.size < PULSE_SCAN) continue
    scanKeys.add(k)
    scans.push({ src: srcOf(e.s), srcZone: e.s.src_zone_id, dstZone: e.s.dst_zone_id, ports: e.ports.size, hits: e.hits, lastSeen: e.last })
  }
  scans.sort((a, b) => b.ports - a.ports || b.hits - a.hits)

  // 최근 막힌 흐름: 스캔 하나는 한 줄로 (포트마다 줄이 생기지 않게)
  const seenScan = new Set<string>()
  const recent: WatchRecent[] = []
  for (const s of [...blocked].sort((a, b) => (b.last_seen || '').localeCompare(a.last_seen || '') || b.hits - a.hits)) {
    const k = `${srcOf(s)}>${s.dst_zone_id}`
    const scan = scanKeys.has(k)
    if (scan && seenScan.has(k)) continue
    if (scan) seenScan.add(k)
    recent.push({
      id: s.id, src: srcOf(s), srcZone: s.src_zone_id, dst: s.dst_ip, dstZone: s.dst_zone_id,
      service: scan ? '' : pulseService(s.proto, s.dport), hits: scan ? scanMap.get(k)!.hits : s.hits || 0, lastSeen: s.last_seen || '', scan,
    })
    if (recent.length >= limits.recent) break
  }

  // 많이 막힌 포트
  const portMap = new Map<string, WatchPort>()
  for (const s of blocked) {
    const service = pulseService(s.proto, s.dport)
    const p = portMap.get(service) ?? { service, cat: portCat(/^\d+$/.test(s.dport) ? Number(s.dport) : null), hits: 0, flows: 0 }
    p.hits += s.hits || 0
    p.flows += 1
    portMap.set(service, p)
  }
  const ports = [...portMap.values()].sort((a, b) => b.hits - a.hits || a.service.localeCompare(b.service)).slice(0, limits.ports)

  const byZone = new Map<string, number>()
  for (const s of blocked) if (s.dst_zone_id) byZone.set(s.dst_zone_id, (byZone.get(s.dst_zone_id) ?? 0) + 1)

  return {
    totals: { blocked: blocked.length, unprotected: pending.length - blocked.length, blockedHits: blocked.reduce((n, s) => n + (s.hits || 0), 0) },
    scans: scans.slice(0, limits.scans),
    recent,
    ports,
    byZone,
  }
}

// ── 현황의 '막히고 있는 통신' 표: (출발 영역 · 도착 영역 · 서비스)마다 묶어 막힌 횟수 많은 순 ──
export type BlockedPair = { ids: string[]; srcZone: string; src: string; dstZone: string; dst: string; service: string; hits: number; blocked: boolean; lastSeen: string }

/** 보류 중인 관찰 흐름(막힘 · 적용하면 막힘)을 묶음. 출발이 영역 밖이면 주소로. */
export function topBlockedPairs(suggestions: readonly MicrosegSuggestion[], max = 6): BlockedPair[] {
  const by = new Map<string, BlockedPair>()
  for (const s of suggestions) {
    if (s.status !== 'pending') continue
    const service = pulseService(s.proto, s.dport)
    const src = s.src_zone_id ? '' : srcOf(s)
    const dst = s.dst_zone_id ? '' : s.dst_ip
    const k = `${s.src_zone_id || src}>${s.dst_zone_id || dst}>${service}`
    const e = by.get(k) ?? { ids: [] as string[], srcZone: s.src_zone_id, src, dstZone: s.dst_zone_id, dst, service, hits: 0, blocked: false, lastSeen: '' }
    e.ids.push(s.id)
    e.hits += s.hits || 0
    e.blocked ||= s.kind === 'blocked'
    if ((s.last_seen || '') > e.lastSeen) e.lastSeen = s.last_seen || ''
    by.set(k, e)
  }
  return [...by.values()].sort((a, b) => b.hits - a.hits || a.service.localeCompare(b.service)).slice(0, max)
}
