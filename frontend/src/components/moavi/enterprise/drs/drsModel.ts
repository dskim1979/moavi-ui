// MOAVI DRS 화면 계산 (화면과 분리 — 시험 대상)
//  결론 한 문장 · 서버 막대 · VM 배치 지도(블록·이동 표시) · 옮긴 뒤 예상 부하 · 점수 추이
//  예상 값은 화면이 지금 받은 노드·VM 사용량으로 단순히 옮겨 본 추정치 — 엔진의 판단과 같지 않을 수 있음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/drs/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { computeDrsHealthScore } from '@/lib/utils/drs-health'

export type DrsMetric = 'memory' | 'cpu'

export interface DrsNodeIn {
  node: string
  status?: string
  cpu_usage: number
  cpu_cores: number
  memory_used: number
  memory_total: number
  memory_usage: number
  in_maintenance?: boolean
  vm_count?: number
  running_vms?: number
}

export interface DrsVmIn {
  vmid: number
  name: string
  node: string
  status?: string
  cpu_usage: number
  cpus: number
  memory_used: number
  memory_total?: number
  type?: string
}

export interface DrsRecIn {
  id: string
  vmid: number
  vm_name?: string
  source_node: string
  target_node: string
  priority?: string | number
  score?: number
}

export interface DrsClusterIn {
  nodes?: DrsNodeIn[]
  vms?: DrsVmIn[]
  summary?: { avg_memory_usage?: number; avg_cpu_usage?: number; imbalance?: number } | null
}

const online = (n: { status?: string }) => !n.status || n.status === 'online'
const vmCores = (vm: DrsVmIn) => ((Number(vm.cpu_usage) || 0) / 100) * (Number(vm.cpus) || 0)
const pct = (used: number, total: number) => (total > 0 ? (used / total) * 100 : 0)

/** 노드 사이 편차 (가장 높은 노드 − 가장 낮은 노드, %p) — 켜진 노드만 */
export function drsSpread(nodes: DrsNodeIn[], metric: DrsMetric): number {
  const vals = nodes.filter(online).map(n => (metric === 'memory' ? n.memory_usage : n.cpu_usage))
  if (vals.length < 2) return 0
  return Math.max(...vals) - Math.min(...vals)
}

/** 권고대로 VM 을 옮겼다고 치고 노드 사용량을 다시 셈. 찾을 수 없는 VM·노드의 권고는 건너뜀 */
export function drsApplyMoves(cluster: DrsClusterIn, recs: DrsRecIn[]): { nodes: DrsNodeIn[]; applied: string[] } {
  const nodes = (cluster.nodes || []).map(n => ({
    ...n,
    _mem: Number(n.memory_used) || 0,
    _cpu: ((Number(n.cpu_usage) || 0) / 100) * (Number(n.cpu_cores) || 0),
  }))
  const byName = new Map(nodes.map(n => [n.node, n]))
  const vmAt = new Map((cluster.vms || []).map(vm => [vm.vmid, { ...vm }]))
  const applied: string[] = []
  for (const rec of recs) {
    const vm = vmAt.get(rec.vmid)
    const from = byName.get(rec.source_node)
    const to = byName.get(rec.target_node)
    if (!vm || !from || !to || vm.node !== rec.source_node || from === to) continue
    const mem = Number(vm.memory_used) || 0
    const cores = vmCores(vm)
    from._mem -= mem
    to._mem += mem
    from._cpu -= cores
    to._cpu += cores
    vm.node = rec.target_node
    applied.push(rec.id)
  }
  return {
    applied,
    nodes: nodes.map(({ _mem, _cpu, ...n }) => ({
      ...n,
      memory_used: Math.max(0, _mem),
      memory_usage: Math.max(0, pct(_mem, n.memory_total)),
      cpu_usage: Math.max(0, pct(_cpu, n.cpu_cores)),
    })),
  }
}

export type HostBlock =
  | { kind: 'vm'; vmid: number; name: string; size: number; running: boolean; moving?: string; load: number }
  | { kind: 'incoming'; vmid: number; name: string; size: number; from: string; rec: string }

export interface HostTile {
  node: string
  online: boolean
  maintenance: boolean
  usage: number
  usageAfter: number | null
  vmCount: number
  running: number
  memory: number
  cpu: number
  status?: string
  blocks: HostBlock[]
}

/**
 * 호스트 지도 — 노드마다 VM 블록 (크기 = 메모리 또는 쓰는 CPU 코어), 큰 것부터
 *  나갈 VM 에는 moving(권고 id), 들어올 VM 은 incoming 블록. 꺼진 VM 은 메모리 0 이라 크기 최소
 */
export function drsHostTiles(cluster: DrsClusterIn, recs: DrsRecIn[], metric: DrsMetric, maintenance: Set<string> = new Set()): HostTile[] {
  const nodes = cluster.nodes || []
  const vms = cluster.vms || []
  const { nodes: after, applied } = drsApplyMoves(cluster, recs)
  const used = new Set(applied)
  const afterBy = new Map(after.map(n => [n.node, n]))
  const outgoing = new Map<number, DrsRecIn>()
  for (const r of recs) if (used.has(r.id)) outgoing.set(r.vmid, r)
  const sizeOf = (vm: DrsVmIn) => (metric === 'memory' ? Number(vm.memory_used) || 0 : vmCores(vm))
  const loadOf = (vm: DrsVmIn) => (metric === 'memory' ? (vm.memory_total ? pct(vm.memory_used, vm.memory_total) : 0) : Number(vm.cpu_usage) || 0)

  // 이름 순 (node-2 가 node-10 앞) — 새로 고칠 때마다 자리가 바뀌지 않게
  return [...nodes].sort((a, b) => a.node.localeCompare(b.node, undefined, { numeric: true })).map(n => {
    const mine = vms.filter(vm => vm.node === n.node)
    const blocks: HostBlock[] = mine
      .map(vm => ({
        kind: 'vm' as const, vmid: vm.vmid, name: vm.name || String(vm.vmid), size: sizeOf(vm),
        running: !vm.status || vm.status === 'running', moving: outgoing.get(vm.vmid)?.id, load: loadOf(vm),
      }))
    for (const r of recs) {
      if (!used.has(r.id) || r.target_node !== n.node) continue
      const vm = vms.find(v => v.vmid === r.vmid)
      if (vm) blocks.push({ kind: 'incoming', vmid: vm.vmid, name: vm.name || String(vm.vmid), size: sizeOf(vm), from: r.source_node, rec: r.id })
    }
    blocks.sort((a, b) => b.size - a.size)
    const usage = metric === 'memory' ? n.memory_usage : n.cpu_usage
    const moved = recs.some(r => used.has(r.id) && (r.source_node === n.node || r.target_node === n.node))
    const a = afterBy.get(n.node)
    return {
      node: n.node,
      online: online(n),
      maintenance: !!n.in_maintenance || maintenance.has(n.node),
      usage,
      usageAfter: moved && a ? (metric === 'memory' ? a.memory_usage : a.cpu_usage) : null,
      vmCount: n.vm_count ?? mine.length,
      running: n.running_vms ?? mine.filter(vm => vm.status === 'running').length,
      memory: n.memory_usage, cpu: n.cpu_usage, status: n.status,
      blocks,
    }
  })
}

/**
 * 서버 카드 안에 놓을 블록 — 2칸 × 4줄(8자리). 많이 쓰는 VM 은 두 줄, 절반 넘게 쓰는 VM 은 두 칸
 *  다 못 넣으면 마지막 한 자리는 '+n'. 옮길 VM·옮겨 올 VM 은 작아도 빠지지 않게 먼저 자리를 줌 (자리가 모자라면 큰 것부터)
 */
export function drsTileLayout(blocks: HostBlock[], slots = 8): { shown: Array<{ block: HostBlock; cols: 1 | 2; rows: 1 | 2 }>; hidden: number } {
  const total = blocks.reduce((s, b) => s + b.size, 0)
  const isMove = (b: HostBlock) => b.kind === 'incoming' || !!b.moving
  const fit = (limit: number, scale: boolean) => {
    const picked = new Map<HostBlock, { cols: 1 | 2; rows: 1 | 2 }>()
    let left = limit
    for (const b of [...blocks.filter(isMove), ...blocks.filter(b => !isMove(b))]) {
      const share = scale && total > 0 ? b.size / total : 0
      const cols = share > 0.5 ? 2 : 1, rows = share >= 0.3 ? 2 : 1
      const cost = cols * rows
      if (cost <= left) { picked.set(b, { cols, rows }); left -= cost }
    }
    return picked
  }
  // 다 들어가면 크기대로, 아니면 모두 한 자리씩 (이름이 하나라도 더 보이게)
  let picked = fit(slots, true)
  if (picked.size < blocks.length) picked = fit(slots, false)
  if (picked.size < blocks.length) picked = fit(slots - 1, false)
  return { shown: blocks.filter(b => picked.has(b)).map(block => ({ block, ...picked.get(block)! })), hidden: blocks.length - picked.size }
}

/** 지난 수집 기록 → 균형 점수 줄 [{ t(ms), score }] (시간 순) */
export function drsScoreSeries(history: Array<{ collected_at?: string; nodes?: DrsNodeIn[]; summary?: DrsClusterIn['summary'] }>) {
  return (history || [])
    .filter(h => h?.summary != null)
    .map(h => ({ t: Date.parse(String(h.collected_at || '')), score: computeDrsHealthScore(h.summary || null, h.nodes || []).score }))
    .filter(p => Number.isFinite(p.t))
    .sort((a, b) => a.t - b.t)
}

/** 사용률 → 색 (평균보다 많이 높으면 빨강, 조금 높으면 노랑, 아니면 초록) */
export function drsLoadTone(usage: number, avg: number): 'hot' | 'warm' | 'ok' {
  if (usage >= avg + 15 || usage >= 90) return 'hot'
  if (usage >= avg + 5 || usage >= 80) return 'warm'
  return 'ok'
}

/** 권고 한 건을 적용했을 때 출발·도착 노드 사용률 (기준: 메모리 또는 CPU). 계산할 수 없으면 null */
export function drsRecImpact(cluster: DrsClusterIn, rec: DrsRecIn, metric: DrsMetric = 'memory') {
  const { nodes, applied } = drsApplyMoves(cluster, [rec])
  if (!applied.length) return null
  const val = (n?: DrsNodeIn) => (n ? (metric === 'memory' ? n.memory_usage : n.cpu_usage) : 0)
  const before = new Map((cluster.nodes || []).map(n => [n.node, n]))
  const after = new Map(nodes.map(n => [n.node, n]))
  return {
    from: { before: val(before.get(rec.source_node)), after: val(after.get(rec.source_node)) },
    to: { before: val(before.get(rec.target_node)), after: val(after.get(rec.target_node)) },
  }
}

// ── 지금 상태 화면: 서버 막대 · 결론 한 문장 ───────────────────────────────

export interface HostBar {
  node: string
  online: boolean
  maintenance: boolean
  before: number
  /** 고른 VM 을 옮긴 뒤 (추정). 바뀌지 않는 서버는 before 와 같음 */
  after: number
}

const usageOf = (n: DrsNodeIn, metric: DrsMetric) => Number(metric === 'memory' ? n.memory_usage : n.cpu_usage) || 0

/** 켜진 서버의 평균 사용률 */
export function drsAverage(nodes: DrsNodeIn[], metric: DrsMetric): number {
  const on = nodes.filter(online)
  return on.length ? on.reduce((s, n) => s + usageOf(n, metric), 0) / on.length : 0
}

/** 서버마다 지금·옮긴 뒤 사용률 — 바쁜 서버부터, 꺼진 서버는 맨 뒤 */
export function drsHostBars(cluster: DrsClusterIn, recs: DrsRecIn[], metric: DrsMetric, maintenance: Set<string> = new Set()): HostBar[] {
  const { nodes: after, applied } = drsApplyMoves(cluster, recs)
  const touched = new Set(recs.filter(r => applied.includes(r.id)).flatMap(r => [r.source_node, r.target_node]))
  const afterBy = new Map(after.map(n => [n.node, n]))
  return (cluster.nodes || [])
    .map(n => ({
      node: n.node,
      online: online(n),
      maintenance: !!n.in_maintenance || maintenance.has(n.node),
      before: usageOf(n, metric),
      after: touched.has(n.node) ? usageOf(afterBy.get(n.node)!, metric) : usageOf(n, metric),
    }))
    .sort((a, b) => Number(b.online) - Number(a.online) || b.before - a.before || a.node.localeCompare(b.node))
}

export type DrsVerdictKind = 'evacuate' | 'crowded' | 'full' | 'stuck' | 'rule' | 'tune' | 'ok'

export interface DrsVerdict {
  kind: DrsVerdictKind
  /** 결론의 근거가 된 자원 — 보고 있는 자원에 몰림이 없으면 다른 자원도 살핌 */
  metric: DrsMetric
  /** 몰린 서버 수 (지금 / 옮긴 뒤) */
  hot: number
  hotAfter: number
  avg: number
  spreadBefore: number
  spreadAfter: number
  /** 옮긴 뒤를 계산할 수 있었던 VM 수 (0 이면 추정 없음) */
  applied: number
}

const FULL_AVG = 85

/**
 * 화면 맨 위 한 문장의 근거. all = 대기 중인 추천 모두, picked = 그중 고른 것
 *  몰림(hot) 기준은 서버 막대 색과 같은 drsLoadTone
 */
export function drsVerdict(
  cluster: DrsClusterIn,
  all: Array<DrsRecIn & { maintenance_evacuation?: boolean; rule_violation?: boolean }>,
  picked: DrsRecIn[],
  viewing: DrsMetric,
): DrsVerdict {
  const nodes = cluster.nodes || []
  const { nodes: after, applied } = drsApplyMoves(cluster, picked)
  const other: DrsMetric = viewing === 'memory' ? 'cpu' : 'memory'
  const hotIn = (list: DrsNodeIn[], m: DrsMetric, avg: number) => list.filter(n => online(n) && drsLoadTone(usageOf(n, m), avg) === 'hot').length
  const metric = hotIn(nodes, viewing, drsAverage(nodes, viewing)) === 0 && hotIn(nodes, other, drsAverage(nodes, other)) > 0 ? other : viewing
  const avg = drsAverage(nodes, metric)
  const hot = hotIn(nodes, metric, avg)

  const kind: DrsVerdictKind =
    all.some(r => r.maintenance_evacuation) ? 'evacuate'
      : hot > 0 && avg >= FULL_AVG ? 'full'
        : hot > 0 ? (all.length ? 'crowded' : 'stuck')
          : all.some(r => r.rule_violation) ? 'rule'
            : all.length ? 'tune' : 'ok'

  return {
    kind, metric, hot, avg,
    hotAfter: applied.length ? hotIn(after, metric, avg) : hot,
    spreadBefore: drsSpread(nodes, metric),
    spreadAfter: applied.length ? drsSpread(after, metric) : drsSpread(nodes, metric),
    applied: applied.length,
  }
}

/** 전체 이력 조회 한도에 닿으면 선택한 클러스터의 하루 합계도 잘릴 수 있다. */
export function drsRecentMoves(
  history: { connection_id: string; status: string; completed_at?: string; started_at: string }[],
  clusterId: string, now = Date.now(),
) {
  let done = 0
  let failed = 0
  for (const move of history) {
    if (move.connection_id !== clusterId) continue
    const time = Date.parse(move.completed_at || move.started_at)
    if (!Number.isFinite(time) || time < now - 86_400_000 || time > now) continue
    if (move.status === 'completed') done++
    if (move.status === 'failed') failed++
  }
  return { done, failed, limited: history.length >= 200 }
}
