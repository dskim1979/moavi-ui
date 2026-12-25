// MOAVI 네트워크 구성 — 다른 하이퍼바이저(VMware · Hyper-V · Nutanix · Citrix XenServer)를 구성도·네트워크 탭에 더함
//  자료: /api/v1/moavi/ipmac (IP·MAC 관리와 같은 것 — 현황 + 카드마다 연결된 네트워크)
//  구성도: MOAVI → 연결 → 호스트 → VM (VM 이 많으면 요약 상자, 원래 Proxmox 와 같은 기준 vmThreshold)
//  네트워크: 연결 → 네트워크(포트 그룹 · 가상 스위치 · 서브넷 · 네트워크) 상자마다 VM 목록
//  상자 종류는 MOAVI 것(moaviHv*) — 원래 Proxmox 상세 창이 다른 하이퍼바이저를 Proxmox 로 읽지 않게
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { Edge, Node } from '@xyflow/react'

import { kindOf, KIND_COLOR, type IpMacKind } from './kinds'
import type { IpMacHvConn } from './merge'

export type HvTopoFilters = {
  vmThreshold: number
  vmStatus?: 'all' | 'running' | 'stopped' | string
  connectionId?: string
  viewMode?: string
}

export type HvVmStatus = 'running' | 'stopped' | 'paused' | 'unknown'
export type HvHealth = 'ok' | 'warning' | 'critical' | 'offline' | 'unknown'

export type HvConnNodeData = {
  kind: IpMacKind; connId: string; label: string; hostCount: number; vmCount: number; running: number
  health: HvHealth; reading: boolean; error: string | null; width: number; height: number
}
export type HvHostNodeData = {
  kind: IpMacKind; connId: string; hostId: string; label: string; cluster: string | null; health: HvHealth
  maintenance: boolean; cpuPct: number | null; memPct: number | null; vmCount: number; ips: string[]; width: number; height: number
}
export type HvVmNodeData = {
  kind: IpMacKind; connId: string; vmId: string; label: string; status: HvVmStatus; hostName: string
  ips: string[]; networks: string[]; guestOs: string; cpuPct: number | null; memPct: number | null; width: number; height: number
}
export type HvSummaryNodeData = {
  kind: IpMacKind; connId: string; hostId: string; label: string; total: number; running: number; stopped: number; width: number; height: number
}
export type HvNetVm = { vmId: string; name: string; status: HvVmStatus; hostName: string; ip: string | null }
export type HvNetNodeData = {
  kind: IpMacKind; connId: string; label: string; known: boolean; vms: HvNetVm[]; width: number; height: number
}

export const HV_NODE_TYPES = ['moaviHvConn', 'moaviHvHost', 'moaviHvVm', 'moaviHvSummary', 'moaviHvNet'] as const

export function vmStatusOf(power: string): HvVmStatus {
  const s = String(power || '').toLowerCase()
  if (/^(running|poweredon|on)$/.test(s)) return 'running'
  if (/^(stopped|poweredoff|off|halted)$/.test(s)) return 'stopped'
  if (/(paused|suspend)/.test(s)) return 'paused'
  return 'unknown'
}

function hostHealth(status: string, cpu: number | null, mem: number | null): HvHealth {
  if (status === 'offline') return 'offline'
  if (status === 'crit') return 'critical'
  if (status === 'warn') return 'warning'
  if (status === 'unknown') return 'unknown'
  const use = Math.max(cpu ?? 0, mem ?? 0) // % (0~100)
  return use >= 90 ? 'critical' : use >= 75 ? 'warning' : 'ok'
}

const RANK: Record<HvHealth, number> = { ok: 0, unknown: 1, warning: 2, critical: 3, offline: 4 }

const statusOk = (want: string | undefined, s: HvVmStatus) => !want || want === 'all' || want === s

function edge(source: string, target: string, color: string, animated = true, width = 1.5): Edge {
  return { id: `e-${source}-${target}`, source, target, type: 'smoothstep', animated, style: { stroke: color, strokeWidth: width } }
}

function connNode(c: IpMacHvConn, vmCount: number, running: number): Node {
  const kind = kindOf(c.type)
  const worst = c.hosts.reduce<HvHealth>((w, h) => {
    const x = hostHealth(h.status, h.cpuPct, h.memPct)
    return RANK[x] > RANK[w] ? x : w
  }, c.ok ? 'ok' : 'offline')
  const data: HvConnNodeData = {
    kind, connId: c.id, label: c.name, hostCount: c.hosts.length, vmCount, running,
    health: c.ok ? worst : 'offline', reading: !!c.reading && c.hosts.length === 0, error: c.ok ? null : (c.error ?? null),
    width: 220, height: 96,
  }
  return { id: `hvconn-${c.id}`, type: 'moaviHvConn', position: { x: 0, y: 0 }, data: data as any }
}

/** 구성도: 연결 → 호스트 → VM (또는 요약) */
export function buildHvInfra(conns: IpMacHvConn[], f: HvTopoFilters): { nodes: Node[]; edges: Edge[]; hosts: number; vms: number } {
  const nodes: Node[] = []
  const edges: Edge[] = []
  let hostTotal = 0
  let vmTotal = 0
  for (const c of conns) {
    if (f.connectionId && f.connectionId !== c.id) continue
    const kind = kindOf(c.type)
    const color = KIND_COLOR[kind]
    const connId = `hvconn-${c.id}`
    const byHost = new Map<string, typeof c.vms>()
    for (const v of c.vms) {
      if (!byHost.has(v.hostId)) byHost.set(v.hostId, [])
      byHost.get(v.hostId)!.push(v)
    }
    nodes.push(connNode(c, c.vms.length, c.vms.filter(v => vmStatusOf(v.power) === 'running').length))
    hostTotal += c.hosts.length
    vmTotal += c.vms.length
    const hostName = new Map(c.hosts.map(h => [h.id, h.name]))
    for (const h of c.hosts) {
      const hid = `hvhost-${c.id}-${h.id}`
      const vms = (byHost.get(h.id) ?? []).filter(v => statusOk(f.vmStatus, vmStatusOf(v.power)))
      const health = hostHealth(h.status, h.cpuPct, h.memPct)
      const data: HvHostNodeData = {
        kind, connId: c.id, hostId: h.id, label: h.name, cluster: h.cluster, health, maintenance: h.maintenance,
        cpuPct: h.cpuPct, memPct: h.memPct, vmCount: vms.length,
        ips: [...new Set(h.nics.filter(n => n.role !== 'phys').flatMap(n => n.ips))], width: 190, height: 78,
      }
      nodes.push({ id: hid, type: 'moaviHvHost', position: { x: 0, y: 0 }, data: data as any })
      edges.push(edge(connId, hid, health === 'offline' ? '#9e9e9e' : color, health !== 'offline'))
      if (vms.length === 0) continue
      if (vms.length <= f.vmThreshold) {
        for (const v of vms) {
          const vid = `hvvm-${c.id}-${v.id}`
          const status = vmStatusOf(v.power)
          const vd: HvVmNodeData = {
            kind, connId: c.id, vmId: v.id, label: v.name, status, hostName: hostName.get(v.hostId) ?? '',
            ips: [...new Set(v.nics.flatMap(n => n.ips))], networks: [...new Set(v.nics.map(n => n.network).filter(Boolean))],
            guestOs: v.guestOs, cpuPct: v.cpuPct, memPct: v.memPct, width: 170, height: 54,
          }
          nodes.push({ id: vid, type: 'moaviHvVm', position: { x: 0, y: 0 }, data: vd as any })
          edges.push(edge(hid, vid, status === 'running' ? '#4caf50' : '#9e9e9e', status === 'running', 1))
        }
      } else {
        const sid = `hvsum-${c.id}-${h.id}`
        const running = vms.filter(v => vmStatusOf(v.power) === 'running').length
        const sd: HvSummaryNodeData = {
          kind, connId: c.id, hostId: h.id, label: `${vms.length} VMs`, total: vms.length, running,
          stopped: vms.filter(v => vmStatusOf(v.power) === 'stopped').length, width: 180, height: 60,
        }
        nodes.push({ id: sid, type: 'moaviHvSummary', position: { x: 0, y: 0 }, data: sd as any })
        edges.push(edge(hid, sid, running > vms.length / 2 ? '#4caf50' : running > 0 ? '#ff9800' : '#9e9e9e', running > 0, 1))
      }
    }
    // 호스트 목록에 없는 VM (호스트를 못 읽음) — 연결 바로 아래에 요약
    const orphan = c.vms.filter(v => !hostName.has(v.hostId) && statusOk(f.vmStatus, vmStatusOf(v.power)))
    if (orphan.length > 0) {
      const sid = `hvsum-${c.id}-orphan`
      const running = orphan.filter(v => vmStatusOf(v.power) === 'running').length
      const sd: HvSummaryNodeData = {
        kind, connId: c.id, hostId: '', label: `${orphan.length} VMs`, total: orphan.length, running,
        stopped: orphan.filter(v => vmStatusOf(v.power) === 'stopped').length, width: 180, height: 60,
      }
      nodes.push({ id: sid, type: 'moaviHvSummary', position: { x: 0, y: 0 }, data: sd as any })
      edges.push(edge(connId, sid, '#9e9e9e', false, 1))
    }
  }
  return { nodes, edges, hosts: hostTotal, vms: vmTotal }
}

/** 네트워크: 연결 → 네트워크 상자 (VM 은 카드가 붙은 네트워크마다) */
export function buildHvNetwork(conns: IpMacHvConn[], f: HvTopoFilters, unknownLabel: string): { nodes: Node[]; edges: Edge[]; hosts: number; vms: number } {
  const nodes: Node[] = []
  const edges: Edge[] = []
  let hostTotal = 0
  let vmTotal = 0
  for (const c of conns) {
    if (f.connectionId && f.connectionId !== c.id) continue
    const kind = kindOf(c.type)
    const connId = `hvconn-${c.id}`
    const hostName = new Map(c.hosts.map(h => [h.id, h.name]))
    const vms = c.vms.filter(v => statusOk(f.vmStatus, vmStatusOf(v.power)))
    nodes.push(connNode(c, vms.length, vms.filter(v => vmStatusOf(v.power) === 'running').length))
    hostTotal += c.hosts.length
    vmTotal += vms.length
    const buckets = new Map<string, HvNetVm[]>()
    const put = (net: string, item: HvNetVm) => {
      if (!buckets.has(net)) buckets.set(net, [])
      const list = buckets.get(net)!
      if (!list.some(x => x.vmId === item.vmId && x.ip === item.ip)) list.push(item)
    }
    for (const v of vms) {
      const base = { vmId: v.id, name: v.name, status: vmStatusOf(v.power), hostName: hostName.get(v.hostId) ?? '' }
      const withNet = v.nics.filter(n => n.network)
      if (withNet.length === 0) put('', { ...base, ip: v.nics.flatMap(n => n.ips)[0] ?? null })
      for (const n of withNet) put(n.network, { ...base, ip: n.ips[0] ?? null })
    }
    const ordered = [...buckets.entries()].sort((a, b) => (a[0] === '' ? 1 : b[0] === '' ? -1 : a[0].localeCompare(b[0])))
    for (const [net, list] of ordered) {
      const nid = `hvnet-${c.id}-${net || '__none__'}`
      const nd: HvNetNodeData = {
        kind, connId: c.id, label: net || unknownLabel, known: !!net, vms: list.sort((a, b) => a.name.localeCompare(b.name)),
        width: 240, height: Math.max(70, 32 + 16 + list.length * 18),
      }
      nodes.push({ id: nid, type: 'moaviHvNet', position: { x: 0, y: 0 }, data: nd as any })
      edges.push(edge(connId, nid, KIND_COLOR[kind]))
    }
  }
  return { nodes, edges, hosts: hostTotal, vms: vmTotal }
}

/**
 * 원래 그래프(Proxmox)에 다른 하이퍼바이저를 붙임 — 배치는 부르는 쪽이 전체를 다시 (layoutGraph)
 *  MOAVI 맨 위 상자가 없으면(Proxmox 연결이 없거나 걸러짐) 새로 만들고, 있으면 수를 더함
 *  added: 그림이 바뀌었는지 (부르는 쪽이 다시 배치할지)
 */
export function withHvTopology(
  base: { nodes: Node[]; edges: Edge[] },
  conns: IpMacHvConn[] | null | undefined,
  f: HvTopoFilters,
  unknownLabel: string,
): { nodes: Node[]; edges: Edge[]; added: boolean } {
  if (!conns || conns.length === 0) return { ...base, added: false }
  const extra = f.viewMode === 'network' ? buildHvNetwork(conns, f, unknownLabel) : buildHvInfra(conns, f)
  const roots = extra.nodes.filter(n => n.type === 'moaviHvConn')
  if (roots.length === 0) return { ...base, added: false }
  let nodes = base.nodes
  const root = nodes.find(n => n.id === 'proxcenter')
  if (root) {
    const d = root.data as any
    nodes = nodes.map(n => n.id === 'proxcenter'
      ? { ...n, data: { ...d, clusterCount: (d.clusterCount ?? 0) + roots.length, totalNodes: (d.totalNodes ?? 0) + extra.hosts, totalVms: (d.totalVms ?? 0) + extra.vms } }
      : n)
  } else {
    nodes = [...nodes, {
      id: 'proxcenter', type: 'proxcenter', position: { x: 0, y: 0 },
      data: { label: 'MOAVI', clusterCount: roots.length, totalNodes: extra.hosts, totalVms: extra.vms, width: 300, height: 90 } as any,
    }]
  }
  const rootEdges = roots.map(r => ({
    id: `e-proxcenter-${r.id}`, source: 'proxcenter', target: r.id, type: 'smoothstep', animated: true,
    style: { stroke: KIND_COLOR[(r.data as any).kind as IpMacKind], strokeWidth: 2 },
  }))
  return { nodes: [...nodes, ...extra.nodes], edges: [...base.edges, ...rootEdges, ...extra.edges], added: true }
}
