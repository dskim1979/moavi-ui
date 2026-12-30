import { describe, expect, it } from 'vitest'

import type { MapInput } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'
import { buildFlowPulse, PULSE_LIMITS } from './flowPulse'
import { overlaps } from './mapLabels'
import { pulseLayout } from './pulseLayout'

describe('zone map layout', () => {
  it.each([1, 2, 6, 12, 50])('keeps cards and visible labels apart for %i zones, with cycles and a hub', count => {
    const zones = Array.from({ length: count }, (_, i) => ({ id: 'z' + i, name: '영역'.repeat(30) + i }))
    const data = {
      zones,
      members: new Map(zones.map(z => [z.id, Array.from({ length: 10 }, (_, i) => ({
        key: z.id + '/' + i, name: z.id + i, vmid: i, ips: [], status: 'running',
      }))])),
      unzoned: [{ key: 'vm', name: 'other', ips: [] }],
      flows: zones.flatMap((z, i) => [
        { src_zone_id: z.id, dst_zone_id: zones[(i + 1) % count].id, proto: 'tcp', dport: '443' },
        { src_zone_id: zones[0].id, dst_zone_id: z.id, proto: 'tcp', dport: '22' },
      ]),
      suggestions: [],
    } as unknown as MapInput
    data.flows.unshift({ ...data.flows[0], src_cidr: '0.0.0.0/0' }, { ...data.flows[0], dst_cidr: '0.0.0.0/0' })
    const model = buildFlowPulse(data, { ...PULSE_LIMITS, zones: count, vms: 10 })
    const layout = pulseLayout(model, l => l.services[0].text)
    expect(layout.nodes.size).toBe(count + 3)
    expect(layout.routes.length).toBe(model.links.length)
    const boxes = [...layout.nodes.values(), ...layout.routes.flatMap(r => r.label ? [r.label] : [])]
    expect(boxes.some((a, i) => boxes.slice(i + 1).some(b => overlaps(a, b)))).toBe(false)
    for (const r of layout.routes) expect(r.d).not.toMatch(/NaN|Infinity/)
  })
})
