import type { OverprovisioningData } from '../types'

// MOAVI: the same margins as the per-VM recommendation of the overview
// (lib/resources/overviewBuilder.ts): used memory + 20 %, used CPU + 30 %.
export const RAM_MARGIN = 1.2
export const CPU_MARGIN = 1.3

export type Recoverable = {
  /** Memory the running guests could give back, in GB. */
  ramGB: number
  /** vCPUs the running guests could give back. */
  vcpu: number
  /** Allocated memory over physical memory, today and once every guest is resized. */
  ramRatio: number
  ramRatioAfter: number
  /** Share of the allocated memory the guests really use, 0 to 100. */
  ramUsedPct: number
  cpuUsedPct: number
}

/** What resizing every running guest to its use plus a margin would free. */
export function computeRecoverable(data: OverprovisioningData | null): Recoverable | null {
  if (!data) return null
  const { cpu, ram } = data
  const ramGB = Math.max(0, Math.round(ram.allocated - Math.ceil(ram.used * RAM_MARGIN)))
  const vcpu = Math.max(0, cpu.allocated - Math.ceil(cpu.used * CPU_MARGIN))
  const share = (part: number, whole: number) => (whole > 0 ? Math.min(100, (part / whole) * 100) : 0)

  return {
    ramGB,
    vcpu,
    ramRatio: ram.physical > 0 ? ram.allocated / ram.physical : 0,
    ramRatioAfter: ram.physical > 0 ? (ram.allocated - ramGB) / ram.physical : 0,
    ramUsedPct: share(ram.used, ram.allocated),
    cpuUsedPct: share(cpu.used, cpu.allocated),
  }
}

export type RightsizingSort = 'ram' | 'cpu'

type Candidate = OverprovisioningData['topOverprovisioned'][number]

/** Biggest saving first, on memory or on vCPU, the other one breaking ties. */
export function sortCandidates(vms: Candidate[], by: RightsizingSort): Candidate[] {
  return [...vms].sort((a, b) => (by === 'ram'
    ? b.potentialSavings.ramGB - a.potentialSavings.ramGB || b.potentialSavings.cpu - a.potentialSavings.cpu
    : b.potentialSavings.cpu - a.potentialSavings.cpu || b.potentialSavings.ramGB - a.potentialSavings.ramGB))
}
