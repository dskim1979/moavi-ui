import { describe, expect, it } from 'vitest'
import type { Edge, Node } from '@xyflow/react'

import { hubTopology } from './compactTopo'
import { KIND_COLOR } from './kinds'
import { PBS_EDGE_COLOR, topoLegend } from './topoLegend'

const n = (id: string, type: string, data: any = {}): Node => ({ id, type, position: { x: 0, y: 0 }, data: { width: 100, height: 50, ...data } })
const e = (source: string, target: string, stroke: string): Edge => ({ id: `e-${source}-${target}`, source, target, style: { stroke } })

const nodes = [
  n('proxcenter', 'proxcenter'),
  n('cluster-a', 'cluster'),
  n('host-1', 'host'),
  n('host-2', 'host'),
  n('hvconn-v', 'moaviHvConn', { kind: 'vmware' }),
  n('hvhost-v1', 'moaviHvHost', { kind: 'vmware' }),
  n('pbs-1@a', 'pbsServer'),
]
const edges = [
  e('proxcenter', 'cluster-a', '#1668E3'),
  e('cluster-a', 'host-1', '#4caf50'),
  e('cluster-a', 'host-2', '#f44336'),
  e('proxcenter', 'hvconn-v', KIND_COLOR.vmware),
  e('hvconn-v', 'hvhost-v1', KIND_COLOR.vmware),
  e('cluster-a', 'pbs-1@a', PBS_EDGE_COLOR),
]

describe('구성도 선 범례', () => {
  it('그림에 있는 선만, 연결 → 노드 → PBS 순서로', () => {
    const rows = topoLegend(nodes, edges)
    expect(rows.map(r => r.label)).toEqual([
      'MOAVI ↔ Proxmox VE 클러스터',
      'MOAVI ↔ VMware 연결',
      'VMware 호스트 (연결됨)',
      '노드 정상',
      '노드 위험 · 응답 없음',
      'PBS 백업 서버 (쓰는 클러스터와 이음)',
    ])
    expect(rows.find(r => r.key === 'host-#f44336')?.color).toBe('#f44336')
  })

  it('영어 화면은 영어로', () => {
    expect(topoLegend(nodes, edges, true)[0].label).toBe('MOAVI ↔ Proxmox VE cluster')
  })

  it('같은 뜻의 선은 한 줄만', () => {
    const more = [...edges, e('cluster-a', 'host-1', '#4caf50')]
    expect(topoLegend(nodes, more).filter(r => r.key === 'host-#4caf50')).toHaveLength(1)
  })

  it('한 화면 보기: Proxmox 클러스터 선은 Proxmox 색, PBS 선은 노드 정상과 다른 색', () => {
    const out = hubTopology(nodes, edges)
    const col = (s: string, t: string) => (out.edges.find(x => x.source === s && x.target === t)?.style as any)?.stroke
    expect(col('proxcenter', 'cluster-a')).toBe(KIND_COLOR.pve)
    expect(col('cluster-a', 'pbs-1@a')).toBe(PBS_EDGE_COLOR)
    expect(col('cluster-a', 'host-1')).toBe('#4caf50')
    expect(PBS_EDGE_COLOR).not.toBe('#4caf50')
    const rows = topoLegend(out.nodes, out.edges)
    expect(rows[0]).toMatchObject({ key: 'conn-pve', color: KIND_COLOR.pve })
  })
})
