import { describe, expect, it } from 'vitest'

import { buildClusterCapacity, buildStoragePools, sumPools, type ConnectionSnapshot } from '@/lib/resources/capacity'

import { isUnlimited, sized } from './unlimited'

const TiB = 2 ** 40
const thresholds = { cpu: { warning: 80, critical: 90 }, ram: { warning: 80, critical: 90 }, storage: { warning: 80, critical: 90 } }

// What a real NFS server answered: a little under 2^56.
const NO_LIMIT = 72_057_594_037_927_900

const snap = {
  id: 'c1', name: 'DC', nodes: [], guests: [],
  storages: [
    { storage: 'nfs-test', node: 'pve1', status: 'available', shared: 1, disk: 4e9, maxdisk: NO_LIMIT, plugintype: 'nfs' },
    { storage: 'local', node: 'pve1', status: 'available', shared: 0, disk: 3 * TiB, maxdisk: 10 * TiB, plugintype: 'dir' },
    { storage: 'big', node: 'pve1', status: 'available', shared: 1, disk: 1 * TiB, maxdisk: 10 * TiB, plugintype: 'rbd' },
  ],
} as unknown as ConnectionSnapshot

describe('a share that reports "no limit"', () => {
  it('is told apart from a large real pool', () => {
    expect(isUnlimited(NO_LIMIT)).toBe(true)
    expect(isUnlimited(20 * 1024 * TiB)).toBe(false)
    expect(isUnlimited(undefined)).toBe(false)
    expect(sized([{ total: NO_LIMIT }, { total: 0 }, { total: 5 }])).toHaveLength(2)
  })

  it('stays listed but out of the fleet and cluster totals', () => {
    const pools = buildStoragePools([snap], new Map(), thresholds)

    expect(pools.find(p => p.name === 'nfs-test')).toMatchObject({ unlimited: true })
    expect(pools.filter(p => p.unlimited)).toHaveLength(1)
    expect(sumPools(pools)).toEqual({ used: 4 * TiB, total: 20 * TiB })
    expect(buildClusterCapacity(snap, [], pools, thresholds, []).storage.pct).toBe(20)
  })
})
