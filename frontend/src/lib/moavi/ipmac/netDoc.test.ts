import { describe, expect, it } from 'vitest'
import type { Edge, Node } from '@xyflow/react'

import { hubTopology } from './compactTopo'
import { buildNetDoc, netDocSvg } from './netDoc'

const n = (id: string, type: string, data: any = {}): Node => ({ id, type, position: { x: 0, y: 0 }, data: { width: 100, height: 50, ...data } })
const e = (source: string, target: string): Edge => ({ id: `e-${source}-${target}`, source, target, style: { stroke: '#4caf50' } })

const box = (id: string, kind: string, label: string, extra: any = {}) => n(id, 'moaviHostBox', {
  kind, label, connId: extra.connId ?? 'c1', nodeName: label, health: extra.health ?? 'ok', vmCount: extra.vmCount ?? 3,
  vms: [{ name: 'a', status: 'running' }, { name: 'b', status: 'stopped' }], summary: null, moaviSel: { data: { ips: extra.ips ?? [] } },
})

const nodes: Node[] = [
  n('proxcenter', 'proxcenter', { label: 'MOAVI' }),
  n('cluster-c1', 'cluster', { label: 'GS-DC', status: 'ok' }),
  box('h1', 'pve', 'mkspve01'), box('h2', 'pve', 'mkspve02', { health: 'warning' }), box('h3', 'pve', 'mkspve03'),
  n('pbs-1@c1', 'pbsServer', { label: 'GS-PBS', status: 'online' }),
  n('hvconn-v', 'moaviHvConn', { kind: 'vmware', label: 'vCenter', health: 'ok' }),
  box('v1', 'vmware', 'esxi01.makus.local', { ips: ['192.168.0.178'], connId: 'v' }),
  box('v2', 'vmware', 'esxi02.makus.local', { ips: ['192.168.0.179'], connId: 'v', health: 'critical' }),
  n('hvconn-x', 'moaviHvConn', { kind: 'xcpng', label: 'X<p>', health: 'offline' }),
  n('pbs-9', 'pbsServer', { label: 'DR-PBS', status: 'offline' }),
]
const edges: Edge[] = [
  e('proxcenter', 'cluster-c1'), e('cluster-c1', 'h1'), e('cluster-c1', 'h2'), e('cluster-c1', 'h3'), e('cluster-c1', 'pbs-1@c1'),
  e('proxcenter', 'hvconn-v'), e('hvconn-v', 'v1'), e('hvconn-v', 'v2'), e('proxcenter', 'hvconn-x'), e('proxcenter', 'pbs-9'),
]

describe('문서식 네트워크 구성도 (PNG 내보내기)', () => {
  const ips = new Map([['c1|mkspve01', '192.168.0.100']])
  const doc = buildNetDoc(nodes, edges, ips)

  it('연결마다 영역 하나, 안에 서버·PBS, 연결 안 된 PBS 는 따로', () => {
    expect(doc.zones.map(z => `${z.kind}:${z.name}:${z.hosts.length}:${z.pbs.length}`)).toEqual([
      'pve:GS-DC:3:1', 'vmware:vCenter:2:0', 'xcpng:X<p>:0:0', 'pbs::0:1',
    ])
    expect(doc.zones[0].hosts[0]).toMatchObject({ name: 'mkspve01', ip: '192.168.0.100', vmCount: 3, running: 1 })
    expect(doc.zones[1].hosts[1]).toMatchObject({ ip: '192.168.0.179', health: 'critical' })
    expect(doc.zones[2].offline).toBe(true)
    expect(doc.totals).toEqual({ conns: 3, hosts: 5, vms: 15 })
  })

  it('흰 바탕 · 제목 · 범례 · 표제란, 글자는 이스케이프', () => {
    const { svg, width, height } = netDocSvg(doc, { date: '2026-12-25', version: 'v1.1.0' })
    if (process.env.MOAVI_NETDOC_OUT) require('node:fs').writeFileSync(process.env.MOAVI_NETDOC_OUT, svg)
    expect(width).toBeGreaterThan(1000)
    expect(height).toBeGreaterThan(400)
    expect(svg).toContain('MOAVI 네트워크 구성도')
    expect(svg).toContain('범례')
    expect(svg).toContain('MOAVI v1.1.0 자동 생성')
    expect(svg).toContain('X&lt;p&gt;')
    expect(svg).not.toContain('X<p>')
    expect(svg).toContain('192.168.0.100')
  })

  it('한 화면 보기 결과에서도 같은 영역', () => {
    const hub = hubTopology(nodes, edges)
    expect(buildNetDoc(hub.nodes, hub.edges).zones.length).toBe(4)
  })

  it('연결이 많으면 여러 줄로 (미리보기 MOAVI_NETDOC_OUT2)', () => {
    const many = { ...doc, zones: [...doc.zones, ...doc.zones, ...doc.zones].map((z, i) => ({ ...z, name: `${z.name}-${i}` })) }
    const { svg, width } = netDocSvg(many, { date: '2026-12-25', version: 'v1.1.0' })
    expect(width).toBeLessThan(1900)
    if (process.env.MOAVI_NETDOC_OUT2) require('node:fs').writeFileSync(process.env.MOAVI_NETDOC_OUT2, svg)
  })

  it('영어 화면은 영어로', () => {
    expect(netDocSvg(doc, { date: '2026-12-25', en: true }).svg).toContain('MOAVI network diagram')
  })
})
