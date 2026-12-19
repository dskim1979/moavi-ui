// MOAVI 지도 — 센터를 잇는 선: DR 복제(작업 목록에서)와 나머지 센터의 연결선
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/map/ 로 복사합니다. 수정은 moavi/overlay 에서.

/** dr = DR 복제(작업 방향), net = 관제 화면용 연결선(잰 통신량이 아님. 끊긴 센터는 off) */
export type MapLink = { from: string; to: string; kind: 'dr' | 'net'; jobs: number; state: 'ok' | 'error' | 'paused' | 'off' }

type JobRow = { source_cluster?: string | null; target_cluster?: string | null; status?: string }

const FAILED = new Set(['error', 'partial', 'no_match'])

/** 하나라도 실패면 error, 모두 멈춤이면 paused */
export function replicationLinks(jobs: unknown): MapLink[] {
  const pairs = new Map<string, { from: string; to: string; states: string[] }>()
  for (const j of Array.isArray(jobs) ? (jobs as JobRow[]) : []) {
    if (!j?.source_cluster || !j.target_cluster || j.source_cluster === j.target_cluster) continue
    const key = JSON.stringify([j.source_cluster, j.target_cluster])
    const pair = pairs.get(key) ?? { from: j.source_cluster, to: j.target_cluster, states: [] }
    pair.states.push(j.status ?? '')
    pairs.set(key, pair)
  }

  return [...pairs.values()].map(({ from, to, states }) => ({
    from, to, kind: 'dr' as const, jobs: states.length,
    state: states.some(s => FAILED.has(s)) ? 'error' : states.every(s => s === 'paused') ? 'paused' : 'ok',
  }))
}

/**
 * 본사를 정했으면 본사와 모든 지사를 이음(그 사이에 DR 선이 있으면 빼고).
 * 안 정했으면 DR 선이 없는 센터만 가운데 센터와 이음. 가운데 = 끊기지 않은 센터 중 DR 선이 가장 많은 곳, 같으면 VM 이 가장 많은 곳
 */
export function networkLinks(sites: Array<{ id: string; vms: number; off: boolean }>, dr: MapLink[], hubId?: string | null): MapLink[] {
  const ids = new Set(sites.map(s => s.id))
  const main = sites.find(s => s.id === hubId)
  if (main) {
    return sites.filter(s => s !== main && !dr.some(l => (l.from === main.id && l.to === s.id) || (l.from === s.id && l.to === main.id)))
      .map(s => ({ from: main.id, to: s.id, kind: 'net' as const, jobs: 0, state: s.off || main.off ? 'off' as const : 'ok' as const }))
  }
  const shown = dr.filter(l => ids.has(l.from) && ids.has(l.to))
  const degree = (id: string) => shown.filter(l => l.from === id || l.to === id).length
  const hub = sites.filter(s => !s.off).sort((a, b) => degree(b.id) - degree(a.id) || b.vms - a.vms || a.id.localeCompare(b.id))[0]
  if (!hub) return []

  return sites.filter(s => s.id !== hub.id && degree(s.id) === 0)
    .map(s => ({ from: hub.id, to: s.id, kind: 'net' as const, jobs: 0, state: s.off ? 'off' as const : 'ok' as const }))
}
