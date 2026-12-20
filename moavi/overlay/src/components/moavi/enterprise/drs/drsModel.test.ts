import { describe, expect, it } from 'vitest'

import { drsApplyMoves, drsHostBars, drsRecImpact, drsHostTiles, drsLoadTone, drsScoreSeries, drsSpread, drsTileLayout, drsVerdict } from './drsModel'

const GB = 1024 ** 3
const cluster = {
  summary: { avg_memory_usage: 50, avg_cpu_usage: 20, imbalance: 0 },
  nodes: [
    { node: 'a', status: 'online', cpu_usage: 40, cpu_cores: 10, memory_used: 80 * GB, memory_total: 100 * GB, memory_usage: 80 },
    { node: 'b', status: 'online', cpu_usage: 0, cpu_cores: 10, memory_used: 20 * GB, memory_total: 100 * GB, memory_usage: 20 },
  ],
  vms: [
    { vmid: 1, name: 'db', node: 'a', status: 'running', cpu_usage: 50, cpus: 4, memory_used: 30 * GB, memory_total: 32 * GB },
    { vmid: 2, name: 'web', node: 'a', status: 'running', cpu_usage: 50, cpus: 4, memory_used: 10 * GB, memory_total: 16 * GB },
    { vmid: 3, name: 'dns', node: 'b', status: 'running', cpu_usage: 0, cpus: 1, memory_used: 20 * GB, memory_total: 24 * GB },
  ],
}
const rec = { id: 'r1', vmid: 1, source_node: 'a', target_node: 'b' }

describe('drsModel', () => {
  it('spread is max minus min over online nodes', () => {
    expect(drsSpread(cluster.nodes, 'memory')).toBe(60)
    expect(drsSpread([...cluster.nodes, { ...cluster.nodes[0], node: 'c', status: 'offline', memory_usage: 99 }], 'memory')).toBe(60)
  })

  it('moves memory and used cores from source to target', () => {
    const { nodes, applied } = drsApplyMoves(cluster, [rec])
    expect(applied).toEqual(['r1'])
    expect(nodes[0].memory_usage).toBeCloseTo(50)
    expect(nodes[1].memory_usage).toBeCloseTo(50)
    expect(nodes[0].cpu_usage).toBeCloseTo(20)
    expect(nodes[1].cpu_usage).toBeCloseTo(20)
  })

  it('skips a recommendation whose guest is not on its source', () => {
    expect(drsApplyMoves(cluster, [{ ...rec, source_node: 'b', target_node: 'a' }]).applied).toEqual([])
    expect(drsApplyMoves(cluster, [{ ...rec, vmid: 99 }]).applied).toEqual([])
  })

  it('host bars go from busiest to idlest, offline last, with the usage after the moves', () => {
    const c = { ...cluster, nodes: [{ ...cluster.nodes[1] }, { ...cluster.nodes[0], node: 'off', status: 'offline' }, { ...cluster.nodes[0] }] }
    const bars = drsHostBars(c, [rec], 'memory')
    expect(bars.map(b => b.node)).toEqual(['a', 'b', 'off'])
    expect(bars[0]).toMatchObject({ before: 80 })
    expect(bars[0].after).toBeCloseTo(50)
    expect(bars[2].after).toBe(bars[2].before)
  })

  it('verdict: crowded, then even after the picked moves', () => {
    expect(drsVerdict(cluster, [rec], [rec], 'memory')).toMatchObject({ kind: 'crowded', metric: 'memory', hot: 1, hotAfter: 0, spreadBefore: 60, applied: 1 })
    expect(drsVerdict(cluster, [rec], [], 'memory')).toMatchObject({ kind: 'crowded', hotAfter: 1, applied: 0 })
    expect(drsVerdict(cluster, [], [], 'memory').kind).toBe('stuck')
  })

  it('verdict: looks at the other resource before calling the load even', () => {
    const c = { ...cluster, nodes: cluster.nodes.map(n => ({ ...n, memory_usage: 50 })) }
    expect(drsVerdict(c, [], [], 'memory')).toMatchObject({ kind: 'stuck', metric: 'cpu' })
    expect(drsVerdict({ ...c, nodes: c.nodes.map(n => ({ ...n, cpu_usage: 10 })) }, [], [], 'memory').kind).toBe('ok')
  })

  it('verdict: maintenance comes first, a full cluster is not called crowded', () => {
    expect(drsVerdict(cluster, [{ ...rec, maintenance_evacuation: true }], [rec], 'memory').kind).toBe('evacuate')
    expect(drsVerdict({ ...cluster, nodes: cluster.nodes.map(n => ({ ...n, memory_usage: 93 })) }, [rec], [rec], 'memory').kind).toBe('full')
  })

  it('host tiles mark the leaving guest and the arriving one', () => {
    const tiles = drsHostTiles(cluster, [rec], 'memory')
    expect(tiles[0].blocks.find(b => b.vmid === 1)).toMatchObject({ kind: 'vm', moving: 'r1' })
    expect(tiles[1].blocks[0]).toMatchObject({ kind: 'incoming', vmid: 1, from: 'a' })
    expect(tiles[0].usageAfter).toBeCloseTo(50)
    expect(tiles[0].vmCount).toBe(2)
  })

  it('score series is sorted and skips rows without a time', () => {
    const s = drsScoreSeries([
      { collected_at: '2026-12-03T02:00:00Z', nodes: cluster.nodes, summary: cluster.summary },
      { collected_at: '2026-12-03T01:00:00Z', nodes: cluster.nodes, summary: cluster.summary },
      { nodes: cluster.nodes },
    ])
    expect(s).toHaveLength(2)
    expect(s[0].t).toBeLessThan(s[1].t)
  })

  it('impact of one recommendation on its two nodes', () => {
    const i = drsRecImpact(cluster, rec)!
    expect(i.from.before).toBe(80)
    expect(i.from.after).toBeCloseTo(50)
    expect(i.to.after).toBeCloseTo(50)
    expect(drsRecImpact(cluster, { ...rec, vmid: 99 })).toBeNull()
  })

  it('load tone', () => {
    expect(drsLoadTone(84, 61)).toBe('hot')
    expect(drsLoadTone(66, 61)).toBe('warm')
    expect(drsLoadTone(52, 61)).toBe('ok')
  })
})

describe('drsTileLayout', () => {
  const vm = (vmid: number, size: number, moving?: string) => ({ kind: 'vm' as const, vmid, name: `vm${vmid}`, size, running: true, load: 0, moving })
  const cells = (r: ReturnType<typeof drsTileLayout>) => r.shown.reduce((s, b) => s + b.cols * b.rows, 0)

  it('몇 대뿐이면 많이 쓰는 VM 을 크게', () => {
    const r = drsTileLayout([vm(1, 60), vm(2, 35), vm(3, 5)])
    expect(r.shown.map(b => [b.cols, b.rows])).toEqual([[2, 2], [1, 2], [1, 1]])
    expect(r.hidden).toBe(0)
  })
  it('많으면 한 자리씩 놓고 나머지는 +n 으로 셈', () => {
    const r = drsTileLayout([vm(0, 500), ...Array.from({ length: 19 }, (_, i) => vm(i + 1, 10))])
    expect(cells(r)).toBe(7)
    expect(r.shown.length + r.hidden).toBe(20)
  })
  it('옮길 VM 은 작아도 빠지지 않고, 순서는 그대로', () => {
    const r = drsTileLayout([...Array.from({ length: 19 }, (_, i) => vm(i, 100 - i)), vm(99, 1, 'r1')])
    expect(r.shown.at(-1)?.block.vmid).toBe(99)
    expect(r.shown[0].block.vmid).toBe(0)
  })
})

describe('drsHostTiles 순서', () => {
  it('서버 이름 순 — node-2 가 node-10 앞', () => {
    const nodes = ['node-10', 'node-2', 'node-1'].map(node => ({ ...cluster.nodes[0], node }))
    expect(drsHostTiles({ ...cluster, nodes, vms: [] }, [], 'memory').map(t => t.node)).toEqual(['node-1', 'node-2', 'node-10'])
  })
})
