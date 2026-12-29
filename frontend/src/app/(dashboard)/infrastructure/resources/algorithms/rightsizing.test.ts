import { describe, expect, it } from 'vitest'

import type { OverprovisioningData } from '../types'
import { computeRecoverable, sortCandidates } from './rightsizing'

const vm = (name: string, cpu: number, ramGB: number) => ({
  vmid: name, name, node: 'pve1', cpuAllocated: 8, cpuUsedPct: 5, ramAllocatedGB: 32, ramUsedPct: 10,
  recommendedCpu: 1, recommendedRamGB: 4, potentialSavings: { cpu, ramGB },
})

const data: OverprovisioningData = {
  cpu: { allocated: 412, used: 202, physical: 192, ratio: 2.15, efficiency: 49 },
  ram: { allocated: 1184, used: 402, physical: 1024, ratio: 1.16, efficiency: 34 },
  perNode: [],
  topOverprovisioned: [vm('a', 2, 10), vm('b', 10, 4), vm('c', 6, 10)],
}

describe('computeRecoverable', () => {
  it('adds up the per-VM savings the server sums over every running VM', () => {
    const r = computeRecoverable({ ...data, recoverable: { ramGB: 702.4, cpu: 148, vms: 31 } })!

    expect(r.ramGB).toBe(702)
    expect(r.vcpu).toBe(148)
    expect(r.ramRatio).toBeCloseTo(1.156, 2)
    expect(r.ramRatioAfter).toBeCloseTo((1184 - 702) / 1024, 3)
    expect(r.ramUsedPct).toBeCloseTo(33.95, 1)
  })

  it('does not hide idle VMs behind busy ones: the estate-wide use is high, the listed VMs still free memory', () => {
    // 153 case: 484 GB allocated, 410 GB used (410 × 1.2 > 484), yet VMs that can shrink.
    const busy = { ...data, ram: { ...data.ram, allocated: 484, used: 410 } }

    expect(computeRecoverable(busy)!.ramGB).toBe(24)
    expect(computeRecoverable(busy)!.vcpu).toBe(18)
  })

  it('survives an empty estate', () => {
    const empty = { ...data, topOverprovisioned: [], cpu: { ...data.cpu, physical: 0 }, ram: { ...data.ram, physical: 0 } }

    expect(computeRecoverable(empty)).toMatchObject({ ramGB: 0, vcpu: 0, ramRatio: 0, ramRatioAfter: 0 })
    expect(computeRecoverable(null)).toBeNull()
  })
})

describe('sortCandidates', () => {
  it('puts the biggest memory or vCPU saving first', () => {
    expect(sortCandidates(data.topOverprovisioned, 'ram').map(v => v.name)).toEqual(['c', 'a', 'b'])
    expect(sortCandidates(data.topOverprovisioned, 'cpu').map(v => v.name)).toEqual(['b', 'c', 'a'])
  })
})
