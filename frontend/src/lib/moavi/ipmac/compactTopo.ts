// MOAVI 네트워크 구성 — 구성도를 한 화면(과 PNG 한 장)에 들어오게 촘촘히 배치
//  1) VM 을 호스트 상자 안 목록으로 접음 (VM 이 맨 아래 한 줄로 길게 늘어서던 것을 없앰)
//     VLAN·태그별 그룹화를 켜면 원래대로 (그룹 상자가 사이에 있어서)
//  2) MOAVI 아래 연결(클러스터)마다 한 덩어리로 배치한 뒤, 하이퍼바이저별 줄에 화면 비율(16:9)로 여러 줄로 놓음
//     줄마다 로고가 있는 제목 상자. MOAVI → 연결 선은 그리지 않음 (줄을 가로질러 엉키므로)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import dagre from '@dagrejs/dagre'
import type { Edge, Node } from '@xyflow/react'

import { KIND_LABEL, KIND_ORDER, type IpMacKind } from './kinds'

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
const ROW_HEADER = 44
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

function dagreLayout(nodes: Node[], edges: Edge[]): { nodes: Node[]; w: number; h: number } {
  const g = new dagre.graphlib.Graph()
  g.setDefaultEdgeLabel(() => ({}))
  g.setGraph({ rankdir: 'TB', nodesep: 40, ranksep: 70 })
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

/** 2) 연결마다 한 덩어리 → 하이퍼바이저별 줄에 여러 줄로. 맨 위 MOAVI 상자 가운데 */
export function packTopology(nodes: Node[], edges: Edge[], labels: { pbs: string } = { pbs: 'PBS' }): { nodes: Node[]; edges: Edge[] } {
  const root = nodes.find(n => n.id === 'proxcenter')
  if (!root) return { nodes, edges }
  const byId = new Map(nodes.map(n => [n.id, n]))
  const out = new Map<string, string[]>()
  for (const e of edges) {
    if (!out.has(e.source)) out.set(e.source, [])
    out.get(e.source)!.push(e.target)
  }
  const heads = (out.get('proxcenter') ?? []).filter(id => byId.has(id))
  const taken = new Set<string>(['proxcenter'])
  type Block = { kind: IpMacKind | 'pbs'; nodes: Node[]; w: number; h: number }
  const blocks: Block[] = []
  for (const h of heads) {
    if (taken.has(h)) continue
    const ids: string[] = []
    const stack = [h]
    while (stack.length) {
      const id = stack.pop()!
      if (taken.has(id)) continue
      taken.add(id)
      ids.push(id)
      for (const t of out.get(id) ?? []) stack.push(t)
    }
    const set = new Set(ids)
    const sub = dagreLayout(ids.map(id => byId.get(id)!), edges.filter(e => set.has(e.source) && set.has(e.target)))
    blocks.push({ kind: kindOfNode(byId.get(h)), ...sub, nodes: sub.nodes })
  }
  // 어느 덩어리에도 안 든 상자(드묾)는 그대로 한 덩어리로
  const rest = nodes.filter(n => !taken.has(n.id))
  if (rest.length) {
    const set = new Set(rest.map(n => n.id))
    const sub = dagreLayout(rest, edges.filter(e => set.has(e.source) && set.has(e.target)))
    blocks.push({ kind: 'pve', ...sub })
  }
  if (blocks.length === 0) return { nodes, edges }

  const order: (IpMacKind | 'pbs')[] = [...KIND_ORDER, 'pbs']
  const area = blocks.reduce((s, b) => s + (b.w + GAP_X) * (b.h + GAP_Y), 0)
  const targetW = Math.max(...blocks.map(b => b.w), Math.sqrt(area * (16 / 9)))
  const rootW = (root.data as any)?.width ?? 300
  const rootH = (root.data as any)?.height ?? 90

  // 하이퍼바이저 줄마다 (제목 + 덩어리들을 targetW 안에서 줄 바꿈) 한 판으로 만든 뒤,
  // 판들도 targetW 안에 옆으로 놓음 → 작은 줄(Hyper-V · Nutanix …)은 나란히, 큰 줄은 혼자
  type Panel = { nodes: Node[]; w: number; h: number }
  const panels: Panel[] = []
  for (const kind of order) {
    const list = blocks.filter(b => b.kind === kind)
    if (list.length === 0) continue
    const sec: SectionData = {
      kind, label: kind === 'pbs' ? labels.pbs : KIND_LABEL[kind], count: list.length, width: 240, height: 34,
    }
    const pn: Node[] = [{ id: `moavi-section-${kind}`, type: 'moaviSection', position: { x: 0, y: 0 }, data: sec as any, selectable: false, draggable: false }]
    let x = 0
    let y = ROW_HEADER
    let rowH = 0
    let w = sec.width
    for (const b of list) {
      if (x > 0 && x + b.w > targetW) { x = 0; y += rowH + GAP_Y; rowH = 0 }
      for (const n of b.nodes) pn.push({ ...n, position: { x: n.position.x + x, y: n.position.y + y } })
      w = Math.max(w, x + b.w)
      x += b.w + GAP_X
      rowH = Math.max(rowH, b.h)
    }
    panels.push({ nodes: pn, w, h: y + rowH })
  }
  const placed: Node[] = []
  let px = 0
  let py = rootH + GAP_Y
  let shelfH = 0
  for (const p of panels) {
    if (px > 0 && px + p.w > targetW) { px = 0; py += shelfH + GAP_Y; shelfH = 0 }
    for (const n of p.nodes) placed.push({ ...n, position: { x: n.position.x + px, y: n.position.y + py } })
    px += p.w + GAP_X * 2
    shelfH = Math.max(shelfH, p.h)
  }
  const usedW = Math.max(...placed.map(n => n.position.x + ((n.data as any)?.width ?? 200)))
  placed.unshift({ ...root, position: { x: Math.max(0, usedW / 2 - rootW / 2), y: 0 } })
  return { nodes: placed, edges: edges.filter(e => e.source !== 'proxcenter') }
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
      addEdges.push({ id: `e-${cid}-${id}`, source: cid, target: id, type: 'smoothstep', animated: (src.data as any)?.status === 'online', style: { stroke: '#26a269', strokeWidth: 1.5 } })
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
  labels?: { pbs: string },
) {
  const withPbs = attachPbs(nodes, edges, links, f)
  if (withPbs.nodes.length === 0) return withPbs
  const folded = f.viewMode === 'network' || f.groupByVlan || f.groupByTag ? withPbs : foldVmsIntoHosts(withPbs.nodes, withPbs.edges)
  return packTopology(folded.nodes, folded.edges, labels)
}
