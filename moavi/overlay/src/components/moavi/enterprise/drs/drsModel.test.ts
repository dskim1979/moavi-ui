import { describe, expect, it } from 'vitest'

import { drsApplyMoves, drsRecImpact, drsHostTiles, drsLoadTone, drsProjection, drsRecEffect, drsScoreSeries, drsSpread } from './drsModel'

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

  it('projects a better score once balanced', () => {
    const p = drsProjection(cluster, [rec])
    expect(p.memSpreadBefore).toBe(60)
    expect(p.memSpreadAfter).toBeCloseTo(0)
    expect(p.scoreAfter).toBeGreaterThan(p.scoreBefore)
  })

  it('effect of one recommendation is the change in spread', () => {
    expect(drsRecEffect(cluster, rec)).toBeCloseTo(-60)
    expect(drsRecEffect(cluster, { ...rec, vmid: 99 })).toBeNull()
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
