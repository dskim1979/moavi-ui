import { describe, expect, it } from 'vitest'
import type { Edge, Node } from '@xyflow/react'

import { attachPbs, foldVmsIntoHosts, moaviCompactTopology, packTopology } from './compactTopo'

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

  it('하이퍼바이저별 줄 제목, 맨 위 MOAVI, 루트 선은 없음, 겹치지 않게', () => {
    const hv = [n('hvconn-v1', 'moaviHvConn', { kind: 'vmware' }), n('hvhost-v1-h', 'moaviHvHost', { kind: 'vmware', label: 'esx', health: 'ok', ips: [] })]
    const r = moaviCompactTopology(
      [...pve.nodes, ...hv], [...pve.edges, e('proxcenter', 'hvconn-v1'), e('hvconn-v1', 'hvhost-v1-h')],
      {}, [{ pveId: 'c1', pbsId: 'p1' }], { pbs: 'PBS' },
    )
    expect(r.nodes[0].id).toBe('proxcenter')
    expect(r.nodes[0].position.y).toBe(0)
    expect(r.nodes.filter(x => x.type === 'moaviSection').map(x => (x.data as any).kind)).toEqual(['pve', 'vmware', 'pbs'])
    expect(r.edges.some(x => x.source === 'proxcenter')).toBe(false)
    const boxes = r.nodes.map(x => ({ id: x.id, x: x.position.x, y: x.position.y, w: (x.data as any).width ?? 200, h: (x.data as any).height ?? 80 }))
    for (const a of boxes) for (const b of boxes) {
      if (a.id >= b.id) continue
      const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
      expect(overlap, `${a.id} / ${b.id}`).toBe(false)
    }
  })

  it('여러 덩어리는 가로로 끝없이 늘지 않고 줄을 바꿈', () => {
    const nodes: Node[] = [n('proxcenter', 'proxcenter', { width: 300, height: 90 })]
    const edges: Edge[] = []
    for (let i = 0; i < 12; i++) { nodes.push(n(`hvconn-${i}`, 'moaviHvConn', { kind: 'vmware', width: 220, height: 96 })); edges.push(e('proxcenter', `hvconn-${i}`)) }
    const r = packTopology(nodes, edges)
    const xs = r.nodes.map(x => x.position.x + ((x.data as any).width ?? 200))
    const ys = r.nodes.map(x => x.position.y + ((x.data as any).height ?? 80))
    expect(Math.max(...xs)).toBeLessThan(12 * 280)
    expect(Math.max(...xs) / Math.max(...ys)).toBeLessThan(4)
  })

  it('작은 하이퍼바이저 줄은 나란히 (세로로 길게 쌓지 않음)', () => {
    const nodes: Node[] = [n('proxcenter', 'proxcenter', { width: 300, height: 90 })]
    const edges: Edge[] = []
    for (let i = 0; i < 8; i++) { nodes.push(n(`cluster-${i}`, 'cluster', { width: 220, height: 115 })); edges.push(e('proxcenter', `cluster-${i}`)) }
    for (const k of ['hyperv', 'nutanix', 'xcpng']) { nodes.push(n(`hvconn-${k}`, 'moaviHvConn', { kind: k, width: 220, height: 96 })); edges.push(e('proxcenter', `hvconn-${k}`)) }
    const r = packTopology(nodes, edges)
    const secY = (k: string) => r.nodes.find(x => x.id === `moavi-section-${k}`)!.position.y
    expect(secY('hyperv')).toBe(secY('nutanix'))
    // 세 줄이 모두 따로 쌓이지는 않음
    expect(new Set([secY('hyperv'), secY('nutanix'), secY('xcpng')]).size).toBeLessThan(3)
  })
})
