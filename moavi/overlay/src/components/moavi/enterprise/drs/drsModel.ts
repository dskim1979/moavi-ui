// MOAVI DRS 화면 계산 (화면과 분리 — 시험 대상)
//  호스트 지도(VM 블록·이동 표시) · 권고 적용 뒤 예상 부하·균형 점수 · 권고 한 건의 효과 · 점수 추이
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

function summaryOf(nodes: DrsNodeIn[], base: DrsClusterIn['summary']) {
  const on = nodes.filter(online)
  const avg = (f: (n: DrsNodeIn) => number) => (on.length ? on.reduce((s, n) => s + f(n), 0) / on.length : 0)
  return { ...(base || {}), avg_memory_usage: avg(n => n.memory_usage), avg_cpu_usage: avg(n => n.cpu_usage) }
}

/** 지금 점수와 권고를 모두 적용했을 때의 예상 점수·편차 */
export function drsProjection(cluster: DrsClusterIn, recs: DrsRecIn[]) {
  const before = cluster.nodes || []
  const { nodes: after, applied } = drsApplyMoves(cluster, recs)
  const scoreBefore = computeDrsHealthScore(cluster.summary || null, before).score
  const scoreAfter = applied.length ? computeDrsHealthScore(summaryOf(after, cluster.summary), after).score : scoreBefore
  return {
    scoreBefore,
    scoreAfter,
    applied: applied.length,
    memSpreadBefore: drsSpread(before, 'memory'),
    memSpreadAfter: drsSpread(applied.length ? after : before, 'memory'),
    cpuSpreadBefore: drsSpread(before, 'cpu'),
    cpuSpreadAfter: drsSpread(applied.length ? after : before, 'cpu'),
    nodesAfter: applied.length ? after : before,
  }
}

/** 권고 한 건만 적용했을 때 메모리·CPU 편차가 얼마나 주는지 (%p, 음수가 좋아짐). 계산할 수 없으면 null */
export function drsRecEffect(cluster: DrsClusterIn, rec: DrsRecIn, metric: DrsMetric = 'memory'): number | null {
  const { nodes, applied } = drsApplyMoves(cluster, [rec])
  if (!applied.length) return null
  return drsSpread(nodes, metric) - drsSpread(cluster.nodes || [], metric)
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

  return nodes.map(n => {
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
      vmCount: mine.length,
      blocks,
    }
  })
}

/** 지난 수집 기록 → 균형 점수 줄 [{ t(ms), score }] (시간 순) */
export function drsScoreSeries(history: Array<{ collected_at?: string; nodes?: DrsNodeIn[]; summary?: DrsClusterIn['summary'] }>) {
  return (history || [])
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
