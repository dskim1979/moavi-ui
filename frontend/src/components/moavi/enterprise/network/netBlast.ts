// MOAVI 침해 확산 범위 — "이 영역(또는 VM)이 뚫리면 허용 규칙을 타고 어디까지 가나"
//  영역 사이 허용 규칙(src_zone → dst_zone)만 따라감. CIDR 로 가는 규칙·예외(게스트 단위)는 넣지 않음 (보수적으로 단순하게)
//  같은 영역 안은 isolate_members 가 아니면 서로 닿는다고 봄
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

export type BlastZone = { id: string; name: string; color: string; isolate?: boolean; members: number }
export type BlastFlow = { id: string; src_zone_id: string; dst_zone_id: string; proto: string; dport: string }

export type BlastStep = { zone: BlastZone; level: number; via: { from: string; services: string[] } }
export type BlastResult = {
  start: BlastZone
  steps: BlastStep[]
  /** 출발 영역 VM 을 빼고 닿는 VM 수 (출발 영역 안은 isolate 가 아니면 출발 VM 말고 나머지 포함) */
  reachedVms: number
  reachedZones: number
  totalVms: number
  maxLevel: number
}

export const flowService = (f: Pick<BlastFlow, 'proto' | 'dport'>) => {
  const proto = (f.proto || 'any').toLowerCase()
  if (proto === 'any' || proto === '') return 'any'
  return f.dport ? `${proto}/${f.dport}` : proto
}

/** 출발 영역에서 허용 규칙을 따라 갈 수 있는 영역들 (가까운 순) */
export function blastRadius(zones: BlastZone[], flows: BlastFlow[], startZoneId: string, skipFlowIds: ReadonlySet<string> = new Set()): BlastResult | null {
  const byId = new Map(zones.map(z => [z.id, z]))
  const start = byId.get(startZoneId)
  if (!start) return null
  const out = new Map<string, BlastFlow[]>()
  for (const f of flows) {
    if (skipFlowIds.has(f.id) || !f.src_zone_id || !f.dst_zone_id || f.src_zone_id === f.dst_zone_id) continue
    if (!byId.has(f.src_zone_id) || !byId.has(f.dst_zone_id)) continue
    const edges = out.get(f.src_zone_id)
    if (edges) edges.push(f)
    else out.set(f.src_zone_id, [f])
  }
  const seen = new Set([start.id])
  const steps: BlastStep[] = []
  let frontier = [start.id]
  let level = 0
  while (frontier.length) {
    level++
    const next: string[] = []
    const found = new Map<string, { from: string; services: Set<string> }>()
    for (const from of frontier) {
      for (const f of out.get(from) ?? []) {
        if (seen.has(f.dst_zone_id)) continue
        const hit = found.get(f.dst_zone_id) ?? { from, services: new Set<string>() }
        if (hit.from === from) hit.services.add(flowService(f))
        found.set(f.dst_zone_id, hit)
      }
    }
    for (const [id, hit] of found) {
      seen.add(id)
      next.push(id)
      steps.push({ zone: byId.get(id)!, level, via: { from: hit.from, services: [...hit.services].sort() } })
    }
    frontier = next
  }
  const own = start.isolate ? 0 : Math.max(0, start.members - 1)
  const reachedVms = own + steps.reduce((n, s) => n + s.zone.members, 0)
  return {
    start, steps, reachedVms, reachedZones: steps.length,
    totalVms: zones.reduce((n, z) => n + z.members, 0),
    maxLevel: steps.reduce((m, s) => Math.max(m, s.level), 0),
  }
}

/** 확산을 가장 많이 줄이는 규칙 하나 (그 규칙만 빼고 다시 셈). 줄일 게 없으면 null */
export function blastBestCut(zones: BlastZone[], flows: BlastFlow[], startZoneId: string): { flow: BlastFlow; saves: number } | null {
  const base = blastRadius(zones, flows, startZoneId)
  if (!base || !base.steps.length) return null
  let best: { flow: BlastFlow; saves: number } | null = null
  // A rule outside the representative tree cannot disconnect a destination.
  const via = new Map(base.steps.map(step => [step.zone.id, step.via.from]))
  const counts = new Map<string, number>()
  for (const f of flows) if (via.get(f.dst_zone_id) === f.src_zone_id) counts.set(f.dst_zone_id, (counts.get(f.dst_zone_id) ?? 0) + 1)
  for (const f of flows) {
    if (via.get(f.dst_zone_id) !== f.src_zone_id || counts.get(f.dst_zone_id) !== 1) continue
    const r = blastRadius(zones, flows, startZoneId, new Set([f.id]))
    if (!r) continue
    const saves = base.reachedVms - r.reachedVms
    if (saves > 0 && (!best || saves > best.saves)) best = { flow: f, saves }
  }
  return best
}

/** 영역마다 확산 범위를 세어 가장 넓게 퍼지는 영역 (현황 "지금 확인할 것"용) */
export function widestBlast(zones: BlastZone[], flows: BlastFlow[]): BlastResult | null {
  let best: BlastResult | null = null
  for (const z of zones) {
    const r = blastRadius(zones, flows, z.id)
    if (r && r.steps.length && (!best || r.reachedVms > best.reachedVms)) best = r
  }
  return best
}
