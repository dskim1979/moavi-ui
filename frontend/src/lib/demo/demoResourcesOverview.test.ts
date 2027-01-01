import { describe, expect, it } from 'vitest'

import { EXTRA_MOCKS, demoResponse } from './demo-api'

type DemoOverview = {
  data: {
    topCpuVms: Array<{ id: string; cpu: number; ram: number }>
    topRamVms: Array<{ ram: number }>
    storagePools: Array<{ daysToThreshold: number | null; growthPctPerDay: number | null }>
    clusters: Array<{ id: string; name: string; nodesTotal: number; nPlusOne: unknown }>
    nodes: Array<{ connectionId: string }>
    connections: Array<{ id: string; name: string }>
    kpis: { vms: { total: number } }
    networkMetrics: {
      totalIn: number; totalOut: number
      perNode: Array<{ name: string; netin: number }>
      trends: Array<{ netin: number; netout: number }>
      topVms: Array<{ id: string }>
    } | null
  }
}

async function scoped(connectionId: string): Promise<DemoOverview> {
  process.env.DEMO_MODE = 'true'
  return (await demoResponse(new Request(`http://demo.test/api/v1/resources/overview?connectionId=${connectionId}`))!).json()
}

describe('demo resources overview', () => {
  const overview = EXTRA_MOCKS['GET:/api/v1/resources/overview'] as DemoOverview

  it('lists the top guests with the id the VM drawer opens, usage in percent', () => {
    const top = overview.data.topCpuVms

    expect(top.length).toBeGreaterThan(0)
    expect(top[0].id).toMatch(/^demo-pve-(cluster|dr)-001:(qemu|lxc):[^:]+:\d+$/)
    for (const vm of [...top, ...overview.data.topRamVms]) expect(vm.ram).toBeGreaterThanOrEqual(0)
    expect(top.map(v => v.cpu)).toEqual([...top.map(v => v.cpu)].sort((a, b) => b - a))
  })

  it('builds the capacity model with the functions of the real overview', () => {
    const { clusters, nodes, storagePools } = overview.data

    // Both demo clusters, so the scope picker (shown from two clusters up) appears.
    expect(clusters.map(c => c.id)).toEqual(['demo-pve-cluster-001', 'demo-pve-dr-001'])
    expect(overview.data.connections.map(c => c.name)).toEqual(['Production Cluster', 'DR Cluster (GRA)'])
    expect(clusters[0].nPlusOne).toBeTruthy()
    expect(nodes).toHaveLength(clusters.reduce((a, c) => a + c.nodesTotal, 0))
    // Sixty days of growth: every pool gets a growth rate.
    expect(storagePools.length).toBeGreaterThan(0)
    expect(storagePools.every(p => p.growthPctPerDay !== null)).toBe(true)
  })

  it('has network I/O to draw: totals, every node, thirty days, top guests', () => {
    const net = overview.data.networkMetrics!

    expect(net.totalIn).toBeGreaterThan(0)
    expect(net.totalOut).toBeGreaterThan(0)
    expect(net.perNode.length).toBe(overview.data.nodes.length)
    expect(net.trends).toHaveLength(30)
    expect(net.topVms.length).toBeGreaterThan(0)
  })

  it('narrows everything to the cluster picked in the scope picker', async () => {
    const dr = await scoped('demo-pve-dr-001')

    expect(dr.data.clusters.map(c => c.id)).toEqual(['demo-pve-dr-001'])
    expect(dr.data.nodes.every(n => n.connectionId === 'demo-pve-dr-001')).toBe(true)
    expect(dr.data.topCpuVms.every(v => v.id.startsWith('demo-pve-dr-001:'))).toBe(true)
    expect(dr.data.networkMetrics!.perNode.every(n => n.name.startsWith('pve-dr-'))).toBe(true)
    // The picker still lists both clusters, and the scoped figures are a part of the whole.
    expect(dr.data.connections).toHaveLength(2)
    expect(dr.data.kpis.vms.total).toBeLessThan(overview.data.kpis.vms.total)
  })
})
