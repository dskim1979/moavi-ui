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
  it('frees what the guests do not use beyond the margin', () => {
    const r = computeRecoverable(data)!

    expect(r.ramGB).toBe(1184 - Math.ceil(402 * 1.2))
    expect(r.vcpu).toBe(412 - Math.ceil(202 * 1.3))
    expect(r.ramRatio).toBeCloseTo(1.156, 2)
    expect(r.ramRatioAfter).toBeCloseTo(Math.ceil(402 * 1.2) / 1024, 3)
    expect(r.ramUsedPct).toBeCloseTo(33.95, 1)
  })

  it('never goes below zero and survives an empty estate', () => {
    const tight = { ...data, cpu: { ...data.cpu, allocated: 10, used: 10, physical: 0 }, ram: { ...data.ram, allocated: 10, used: 10, physical: 0 } }
    const r = computeRecoverable(tight)!

    expect(r).toMatchObject({ ramGB: 0, vcpu: 0, ramRatio: 0, ramRatioAfter: 0 })
    expect(computeRecoverable(null)).toBeNull()
  })
})

describe('sortCandidates', () => {
  it('puts the biggest memory or vCPU saving first', () => {
    expect(sortCandidates(data.topOverprovisioned, 'ram').map(v => v.name)).toEqual(['c', 'a', 'b'])
    expect(sortCandidates(data.topOverprovisioned, 'cpu').map(v => v.name)).toEqual(['b', 'c', 'a'])
  })
})
