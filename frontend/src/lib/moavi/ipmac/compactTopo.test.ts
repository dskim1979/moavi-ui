import { describe, expect, it } from 'vitest'
import type { Edge, Node } from '@xyflow/react'

import { attachPbs, foldVmsIntoHosts, hubTopology, moaviCompactTopology } from './compactTopo'

const n = (id: string, type: string, data: Record<string, unknown> = {}): Node => ({ id, type, position: { x: 0, y: 0 }, data: { width: 200, height: 80, ...data } })
const e = (source: string, target: string): Edge => ({ id: `e-${source}-${target}`, source, target })

const pve = {
  nodes: [
    n('proxcenter', 'proxcenter', { width: 300, height: 90, pbsCount: 2 }),
    n('cluster-c1', 'cluster', { label: 'GS-DC' }),
    n('host-c1-pve1', 'host', { label: 'pve1', connectionId: 'c1', nodeName: 'pve1', cpuUsage: 0.25, ramUsage: 0.5, status: 'ok', vmCount: 2 }),
    n('vm-c1-pve1-100', 'vm', { label: 'web', vmid: 100, vmStatus: 'running' }),
    n('vm-c1-pve1-101', 'vm', { label: 'db', vmid: 101, vmStatus: 'stopped' }),
    n('host-c1-pve2', 'host', { label: 'pve2', connectionId: 'c1', nodeName: 'pve2', status: 'ok', vmCount: 30 }),
    n('vmsummary-c1-pve2', 'vmSummary', { total: 30, running: 20, stopped: 10 }),
    n('pbs-p1', 'pbsServer', { serverId: 'p1', status: 'online' }),
    n('pbs-p2', 'pbsServer', { serverId: 'p2', status: 'online' }),
  ],
  edges: [
    e('proxcenter', 'cluster-c1'), e('cluster-c1', 'host-c1-pve1'), e('host-c1-pve1', 'vm-c1-pve1-100'), e('host-c1-pve1', 'vm-c1-pve1-101'),
    e('cluster-c1', 'host-c1-pve2'), e('host-c1-pve2', 'vmsummary-c1-pve2'), e('proxcenter', 'pbs-p1'), e('proxcenter', 'pbs-p2'),
  ],
}

describe('compactTopo', () => {
  it('VM 을 호스트 상자 안 목록으로, 요약은 수만', () => {
    const r = foldVmsIntoHosts(pve.nodes, pve.edges)
    expect(r.nodes.some(x => x.type === 'vm' || x.type === 'vmSummary')).toBe(false)
    const h1 = r.nodes.find(x => x.id === 'host-c1-pve1')!
    expect(h1.type).toBe('moaviHostBox')
    expect((h1.data as any).vms.map((v: any) => [v.name, v.status, v.extra])).toEqual([['db', 'stopped', '101'], ['web', 'running', '100']])
    expect((h1.data as any).vms[0].sel.type).toBe('vm')
    expect((h1.data as any).moaviSel.type).toBe('host')
    expect((h1.data as any).cpuPct).toBe(25)
    expect((r.nodes.find(x => x.id === 'host-c1-pve2')!.data as any).summary).toEqual({ total: 30, running: 20, stopped: 10 })
    expect(r.edges.some(x => x.target.startsWith('vm'))).toBe(false)
  })

  it('VLAN 그룹 상자가 사이에 있으면 원래대로', () => {
    const nodes = [n('host-a', 'host'), n('vlan-a', 'vlanGroup'), n('vm-a', 'vm')]
    const edges = [e('host-a', 'vlan-a'), e('vlan-a', 'vm-a')]
    expect(foldVmsIntoHosts(nodes, edges).nodes).toBe(nodes)
  })

  it('PBS 는 쓰는 클러스터 아래로, 안 쓰는 PBS 는 거르지 않을 때만 따로', () => {
    const r = attachPbs(pve.nodes, pve.edges, [{ pveId: 'c1', pbsId: 'p1' }, { pveId: 'c1', pbsId: null }], {})
    expect(r.edges.some(x => x.source === 'cluster-c1' && x.target === 'pbs-p1@c1')).toBe(true)
    expect(r.edges.some(x => x.source === 'proxcenter' && x.target === 'pbs-p1')).toBe(false)
    expect(r.edges.some(x => x.source === 'proxcenter' && x.target === 'pbs-p2')).toBe(true)
    const only = attachPbs(pve.nodes, pve.edges, [{ pveId: 'c1', pbsId: 'p1' }], { connectionId: 'c1' })
    expect(only.nodes.filter(x => x.type === 'pbsServer').map(x => x.id)).toEqual(['pbs-p1@c1'])
    const other = attachPbs([n('proxcenter', 'proxcenter'), n('pbs-p1', 'pbsServer')], [e('proxcenter', 'pbs-p1')], [{ pveId: 'c1', pbsId: 'p1' }], { connectionId: 'vmw' })
    expect(other.nodes).toEqual([])
    const noLinks = attachPbs(pve.nodes, pve.edges, null, { connectionId: 'c1' })
    expect(noLinks.nodes.some(x => x.type === 'pbsServer')).toBe(false)
  })

  const noOverlap = (nodes: Node[]) => {
    const boxes = nodes.map(x => ({ id: x.id, x: x.position.x, y: x.position.y, w: (x.data as any).width ?? 200, h: (x.data as any).height ?? 80 }))
    for (const a of boxes) for (const b of boxes) {
      if (a.id >= b.id) continue
      const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
      expect(overlap, `${a.id} / ${b.id}`).toBe(false)
    }
  }

  it('MOAVI 가 가운데(0,0), 모든 연결이 MOAVI 와 선으로 이어지고 선은 곧은 선', () => {
    const hv = [n('hvconn-v1', 'moaviHvConn', { kind: 'vmware' }), n('hvhost-v1-h', 'moaviHvHost', { kind: 'vmware', label: 'esx', health: 'ok', ips: [] })]
    const r = moaviCompactTopology(
      [...pve.nodes, ...hv], [...pve.edges, e('proxcenter', 'hvconn-v1'), e('hvconn-v1', 'hvhost-v1-h')],
      {}, [{ pveId: 'c1', pbsId: 'p1' }],
    )
    const root = r.nodes.find(x => x.id === 'proxcenter')!
    expect(root.position.x + 150).toBe(0)
    expect(root.position.y + 45).toBe(0)
    expect(r.edges.filter(x => x.source === 'proxcenter').map(x => x.target).sort()).toEqual(['cluster-c1', 'hvconn-v1', 'pbs-p2'])
    expect(r.edges.every(x => x.type === 'moaviFloat')).toBe(true)
    noOverlap(r.nodes)
  })

  it('연결이 많으면 네 방향에 나눠 놓고 겹치지 않음, 연결 상자는 MOAVI 쪽', () => {
    const nodes: Node[] = [n('proxcenter', 'proxcenter', { width: 300, height: 90 })]
    const edges: Edge[] = []
    const kinds = ['pve', 'pve', 'pve', 'pve', 'pve', 'pve', 'vmware', 'vmware', 'vmware', 'hyperv', 'nutanix', 'xcpng']
    kinds.forEach((k, i) => {
      nodes.push(n(`c${i}`, k === 'pve' ? 'cluster' : 'moaviHvConn', { kind: k, width: 220, height: 100 }))
      edges.push(e('proxcenter', `c${i}`))
      for (let j = 0; j < 2; j++) { nodes.push(n(`c${i}h${j}`, 'moaviHostBox', { width: 230, height: 140 })); edges.push(e(`c${i}`, `c${i}h${j}`)) }
    })
    const r = hubTopology(nodes, edges)
    noOverlap(r.nodes)
    const pos = (id: string) => r.nodes.find(x => x.id === id)!.position
    const sides = new Set(kinds.map((_, i) => {
      const p = pos(`c${i}`)
      return p.x > 1000 ? 'right' : p.x < -1000 ? 'left' : p.y > 0 ? 'bottom' : 'top'
    }))
    expect(sides.size).toBe(4)
    // 연결 상자는 자기 호스트보다 MOAVI 쪽 (아래 덩어리는 위, 위 덩어리는 아래, 오른쪽은 왼쪽, 왼쪽은 오른쪽)
    kinds.forEach((_, i) => {
      const c = pos(`c${i}`)
      const h = pos(`c${i}h0`)
      if (c.x > 1000) expect(c.x).toBeLessThan(h.x)
      else if (c.x < -1000) expect(c.x).toBeGreaterThan(h.x)
      else if (c.y > 0) expect(c.y).toBeLessThan(h.y)
      else expect(c.y).toBeGreaterThan(h.y)
    })
    const xs = r.nodes.flatMap(x => [x.position.x, x.position.x + ((x.data as any).width ?? 200)])
    const ys = r.nodes.flatMap(x => [x.position.y, x.position.y + ((x.data as any).height ?? 80)])
    expect((Math.max(...xs) - Math.min(...xs)) / (Math.max(...ys) - Math.min(...ys))).toBeLessThan(4)
  })
})
