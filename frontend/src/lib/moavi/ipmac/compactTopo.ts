// MOAVI 네트워크 구성 — 구성도를 한 화면(과 PNG 한 장)에 들어오게 촘촘히 배치
//  1) VM 을 호스트 상자 안 목록으로 접음 (VM 이 맨 아래 한 줄로 길게 늘어서던 것을 없앰)
//     VLAN·태그별 그룹화를 켜면 원래대로 (그룹 상자가 사이에 있어서)
//  2) MOAVI 를 가운데 두고, 연결(클러스터)마다 한 덩어리를 위·아래·왼쪽·오른쪽에 나눠 놓음 (하이퍼바이저 순서대로 시계 방향)
//     덩어리는 연결 상자가 MOAVI 쪽을 보게 돌려 그리고(아래는 위→아래, 위는 아래→위, 오른쪽은 왼→오, 왼쪽은 오→왼),
//     선은 상자 가장자리끼리 곧게 (moaviFloat) — 방향과 상관없이 엉키지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import dagre from '@dagrejs/dagre'
import type { Edge, Node } from '@xyflow/react'

import { KIND_COLOR, KIND_LABEL, KIND_ORDER, type IpMacKind } from './kinds'
import { PBS_EDGE_COLOR } from './topoLegend'

export type HostBoxVm = { name: string; status: string; extra: string; sel: { type: string; data: unknown } }
export type HostBoxData = {
  kind: IpMacKind
  label: string
  connId: string
  nodeName: string
  health: string // ok | warning | critical | offline | unknown
  cpuPct: number | null
  memPct: number | null
  sub: string
  vms: HostBoxVm[]
  summary: { total: number; running: number; stopped: number } | null
  vmCount: number
  moaviSel: { type: string; data: unknown }
  width: number
  height: number
}
export type SectionData = { kind: IpMacKind | 'pbs'; label: string; count: number; width: number; height: number }

const GAP_X = 60
const GAP_Y = 70
export const HOSTBOX_W = 230
const VM_ROW = 17

const HOST_TYPES = new Set(['host', 'moaviHvHost'])
const LEAF_TYPES = new Set(['vm', 'moaviHvVm', 'vmSummary', 'moaviHvSummary'])

const pct = (r: unknown) => (typeof r === 'number' ? Math.round(r * 1000) / 10 : null)

function kindOfNode(n: Node | undefined): IpMacKind | 'pbs' {
  if (!n) return 'pve'
  if (n.type === 'pbsServer') return 'pbs'
  const k = (n.data as any)?.kind
  return typeof k === 'string' && (KIND_ORDER as string[]).includes(k) ? (k as IpMacKind) : 'pve'
}

/** 1) 호스트 아래 VM(또는 요약)을 호스트 상자 안 목록으로 */
export function foldVmsIntoHosts(nodes: Node[], edges: Edge[]): { nodes: Node[]; edges: Edge[] } {
  const byId = new Map(nodes.map(n => [n.id, n]))
  const hasChild = new Set(edges.map(e => e.source))
  const kids = new Map<string, Node[]>()
  for (const e of edges) {
    const s = byId.get(e.source)
    const t = byId.get(e.target)
    if (!s || !t || !HOST_TYPES.has(s.type ?? '') || !LEAF_TYPES.has(t.type ?? '') || hasChild.has(t.id)) continue
    if (!kids.has(s.id)) kids.set(s.id, [])
    kids.get(s.id)!.push(t)
  }
  const hosts = nodes.filter(n => HOST_TYPES.has(n.type ?? ''))
  if (hosts.length === 0) return { nodes, edges }
  // 그룹 상자(VLAN·태그)가 호스트와 VM 사이에 있으면 원래 그림 그대로
  if (edges.some(e => HOST_TYPES.has(byId.get(e.source)?.type ?? '') && !LEAF_TYPES.has(byId.get(e.target)?.type ?? ''))) return { nodes, edges }

  const gone = new Set<string>()
  const out = nodes.map(n => {
    if (!HOST_TYPES.has(n.type ?? '')) return n
    const d = n.data as any
    const children = kids.get(n.id) ?? []
    const vms: HostBoxVm[] = []
    let summary: HostBoxData['summary'] = null
    for (const c of children) {
      gone.add(c.id)
      const cd = c.data as any
      if (c.type === 'vm') vms.push({ name: cd.label, status: String(cd.vmStatus ?? 'unknown'), extra: String(cd.vmid ?? ''), sel: { type: 'vm', data: cd } })
      else if (c.type === 'moaviHvVm') vms.push({ name: cd.label, status: String(cd.status ?? 'unknown'), extra: cd.ips?.[0] ?? '', sel: { type: 'moaviHvVm', data: cd } })
      else summary = { total: cd.total ?? 0, running: cd.running ?? 0, stopped: cd.stopped ?? 0 }
    }
    vms.sort((a, b) => a.name.localeCompare(b.name))
    const pve = n.type === 'host'
    const box: HostBoxData = {
      kind: pve ? 'pve' : d.kind,
      label: d.label,
      connId: pve ? d.connectionId : d.connId,
      nodeName: pve ? d.nodeName : '',
      health: pve ? d.status : d.health,
      cpuPct: pve ? pct(d.cpuUsage) : d.cpuPct,
      memPct: pve ? pct(d.ramUsage) : d.memPct,
      sub: pve ? '' : (d.maintenance ? '점검 중 · ' : '') + (d.ips?.[0] ?? ''),
      vms,
      summary,
      vmCount: d.vmCount ?? vms.length,
      moaviSel: { type: n.type ?? 'host', data: d },
      width: HOSTBOX_W,
      height: 70 + vms.length * VM_ROW + (summary ? 22 : 0),
    }
    return { ...n, type: 'moaviHostBox', data: box as any }
  }).filter(n => !gone.has(n.id))
  return { nodes: out, edges: edges.filter(e => !gone.has(e.source) && !gone.has(e.target)) }
}

function dagreLayout(nodes: Node[], edges: Edge[], rankdir: 'TB' | 'BT' | 'LR' | 'RL' = 'TB'): { nodes: Node[]; w: number; h: number } {
  const g = new dagre.graphlib.Graph()
  g.setDefaultEdgeLabel(() => ({}))
  g.setGraph({ rankdir, nodesep: 40, ranksep: 70 })
  const size = (n: Node) => ({ width: (n.data as any)?.width ?? 200, height: (n.data as any)?.height ?? 80 })
  for (const n of nodes) g.setNode(n.id, size(n))
  for (const e of edges) g.setEdge(e.source, e.target)
  dagre.layout(g)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const placed = nodes.map(n => {
    const p = g.node(n.id)
    const { width, height } = size(n)
    const x = p.x - width / 2
    const y = p.y - height / 2
    minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x + width); maxY = Math.max(maxY, y + height)
    return { ...n, position: { x, y } }
  })
  return { nodes: placed.map(n => ({ ...n, position: { x: n.position.x - minX, y: n.position.y - minY } })), w: maxX - minX, h: maxY - minY }
}

type Side = 'right' | 'bottom' | 'left' | 'top'
const RANKDIR: Record<Side, 'TB' | 'BT' | 'LR' | 'RL'> = { bottom: 'TB', top: 'BT', right: 'LR', left: 'RL' }
const HUB_GAP = 140

/** 2) MOAVI 를 가운데, 연결 덩어리를 네 방향에. 모든 선은 상자 가장자리끼리 곧게 */
export function hubTopology(nodes: Node[], edges: Edge[]): { nodes: Node[]; edges: Edge[] } {
  const root = nodes.find(n => n.id === 'proxcenter')
  // 선 색: MOAVI↔Proxmox 클러스터는 Proxmox 색(VMware 파랑과 헷갈리지 않게), PBS 선은 노드 정상(초록)과 다른 색 — 범례(topoLegend)와 같음
  const typeOf = new Map(nodes.map(n => [n.id, n.type]))
  const recolor = (e: Edge): Edge => {
    const tt = typeOf.get(e.target)
    const stroke = tt === 'pbsServer' ? PBS_EDGE_COLOR : e.source === 'proxcenter' && tt === 'cluster' ? KIND_COLOR.pve : null
    return stroke ? { ...e, style: { ...(e.style ?? {}), stroke } } : e
  }
  const float = (list: Edge[]) => list.map(e => ({ ...recolor(e), type: 'moaviFloat' }))
  if (!root) return { nodes, edges: float(edges) }
  const byId = new Map(nodes.map(n => [n.id, n]))
  const out = new Map<string, string[]>()
  for (const e of edges) {
    if (!out.has(e.source)) out.set(e.source, [])
    out.get(e.source)!.push(e.target)
  }
  const taken = new Set<string>(['proxcenter'])
  type Block = { kind: IpMacKind | 'pbs'; ids: string[]; w: number }
  const blocks: Block[] = []
  const collect = (head: string): string[] => {
    const ids: string[] = []
    const stack = [head]
    while (stack.length) {
      const id = stack.pop()!
      if (taken.has(id) || !byId.has(id)) continue
      taken.add(id)
      ids.push(id)
      for (const t of out.get(id) ?? []) stack.push(t)
    }
    return ids
  }
  const sub = (ids: string[], dir: 'TB' | 'BT' | 'LR' | 'RL') => {
    const set = new Set(ids)
    return dagreLayout(ids.map(id => byId.get(id)!), edges.filter(e => set.has(e.source) && set.has(e.target)), dir)
  }
  for (const h of out.get('proxcenter') ?? []) {
    const ids = collect(h)
    if (ids.length) blocks.push({ kind: kindOfNode(byId.get(h)), ids, w: sub(ids, 'TB').w })
  }
  const rest = nodes.map(n => n.id).filter(id => !taken.has(id))
  if (rest.length) blocks.push({ kind: 'pve', ids: rest, w: sub(rest, 'TB').w })
  if (blocks.length === 0) return { nodes, edges: float(edges) }

  // 하이퍼바이저 순서대로 늘어놓고, 길이(가로 폭)를 오른쪽 9 · 아래 16 · 왼쪽 9 · 위 16 비율로 나눔 (시계 방향)
  const order: (IpMacKind | 'pbs')[] = [...KIND_ORDER, 'pbs']
  blocks.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
  const sides: Side[] = ['right', 'bottom', 'left', 'top']
  const cap = [9, 16, 9, 16]
  const total = blocks.reduce((s, b) => s + b.w, 0)
  const bySide: Record<Side, Block[]> = { right: [], bottom: [], left: [], top: [] }
  if (blocks.length <= 2) bySide.bottom = blocks
  else {
    let acc = 0
    for (const b of blocks) {
      const mid = (acc + b.w / 2) / total * 50
      let i = 0
      let edge = cap[0]
      while (i < 3 && mid > edge) { i++; edge += cap[i] }
      bySide[sides[i]].push(b)
      acc += b.w
    }
  }

  const rootW = (root.data as any)?.width ?? 300
  const rootH = (root.data as any)?.height ?? 90
  const placed: Node[] = [{ ...root, position: { x: -rootW / 2, y: -rootH / 2 } }]
  const put = (lay: { nodes: Node[] }, dx: number, dy: number) => { for (const n of lay.nodes) placed.push({ ...n, position: { x: n.position.x + dx, y: n.position.y + dy } }) }
  const lays = (side: Side) => bySide[side].map(b => sub(b.ids, RANKDIR[side]))

  // 아래 · 위 줄 (가운데 맞춤, 오른쪽에서 이어지게: 아래는 오른쪽→왼쪽, 위는 왼쪽→오른쪽)
  const bottom = lays('bottom').reverse()
  const top = lays('top')
  const rowW = (l: { w: number }[]) => l.reduce((s, x) => s + x.w, 0) + Math.max(0, l.length - 1) * GAP_X
  const half = Math.max(rowW(bottom), rowW(top), rootW) / 2
  let x = -rowW(bottom) / 2
  for (const l of bottom) { put(l, x, rootH / 2 + HUB_GAP); x += l.w + GAP_X }
  x = -rowW(top) / 2
  for (const l of top) { put(l, x, -rootH / 2 - HUB_GAP - l.h); x += l.w + GAP_X }
  // 오른쪽 · 왼쪽 기둥 (줄 바깥, 세로 가운데 맞춤: 오른쪽은 위→아래, 왼쪽은 아래→위)
  const colH = (l: { h: number }[]) => l.reduce((s, c) => s + c.h, 0) + Math.max(0, l.length - 1) * GAP_Y
  const right = lays('right')
  const left = lays('left').reverse()
  let y = -colH(right) / 2
  for (const l of right) { put(l, half + HUB_GAP, y); y += l.h + GAP_Y }
  y = -colH(left) / 2
  for (const l of left) { put(l, -half - HUB_GAP - l.w, y); y += l.h + GAP_Y }

  return { nodes: placed, edges: float(edges) }
}

export type PbsLink = { pveId: string; pbsId: string | null }

/**
 * PBS 상자를 그 PBS 를 저장소로 쓰는 Proxmox 클러스터 아래로 (/api/v1/pbs-storages — 클러스터 저장소의 PBS 서버를 MOAVI PBS 연결과 맞춤)
 *  한 PBS 를 여러 클러스터가 쓰면 클러스터마다 하나씩. 어느 클러스터도 안 쓰는 PBS 는 연결을 고르지 않았을 때만 따로 (PBS 줄)
 *  연결 정보를 못 받았으면(권한 없음 등) 원래대로, 다만 연결을 골랐으면 PBS 는 뺌
 */
export function attachPbs(nodes: Node[], edges: Edge[], links: PbsLink[] | null, f: { connectionId?: string }): { nodes: Node[]; edges: Edge[] } {
  const pbs = nodes.filter(n => n.type === 'pbsServer')
  if (pbs.length === 0) return { nodes, edges }
  const pbsIds = new Set(pbs.map(n => n.id))
  let keep = nodes.filter(n => !pbsIds.has(n.id))
  const outEdges = edges.filter(e => !pbsIds.has(e.source) && !pbsIds.has(e.target))
  const added: Node[] = []
  const addEdges: Edge[] = []
  const shown = new Set<string>()
  if (links) {
    const clusters = new Set(keep.filter(n => n.type === 'cluster').map(n => n.id))
    const done = new Set<string>()
    for (const l of links) {
      if (!l.pbsId) continue
      const cid = `cluster-${l.pveId}`
      const src = pbs.find(n => n.id === `pbs-${l.pbsId}`)
      const id = `pbs-${l.pbsId}@${l.pveId}`
      if (!src || !clusters.has(cid) || done.has(id)) continue
      done.add(id)
      shown.add(src.id)
      added.push({ ...src, id })
      addEdges.push({ id: `e-${cid}-${id}`, source: cid, target: id, type: 'smoothstep', animated: (src.data as any)?.status === 'online', style: { stroke: PBS_EDGE_COLOR, strokeWidth: 1.5 } })
    }
  }
  if (!f.connectionId) {
    for (const n of pbs) {
      if (links && shown.has(n.id)) continue
      added.push(n)
      shown.add(n.id)
      addEdges.push(...edges.filter(e => e.target === n.id))
    }
  }
  keep = keep.map(n => (n.id === 'proxcenter' ? { ...n, data: { ...(n.data as any), pbsCount: shown.size } } : n))
  // 루트만 남으면(고른 연결이 없음) 빈 그림
  const all = [...keep, ...added]
  if (all.length === 1 && all[0].id === 'proxcenter') return { nodes: [], edges: [] }
  return { nodes: all, edges: [...outEdges, ...addEdges] }
}

/** 구성도·네트워크 공통: PBS 를 클러스터 아래로, 접고(구성도만) 묶어서 배치 */
export function moaviCompactTopology(
  nodes: Node[], edges: Edge[],
  f: { viewMode?: string; groupByVlan?: boolean; groupByTag?: boolean; connectionId?: string },
  links: PbsLink[] | null,
  _labels?: { pbs: string },
) {
  const withPbs = attachPbs(nodes, edges, links, f)
  if (withPbs.nodes.length === 0) return withPbs
  const folded = f.viewMode === 'network' || f.groupByVlan || f.groupByTag ? withPbs : foldVmsIntoHosts(withPbs.nodes, withPbs.edges)
  return hubTopology(folded.nodes, folded.edges)
}
