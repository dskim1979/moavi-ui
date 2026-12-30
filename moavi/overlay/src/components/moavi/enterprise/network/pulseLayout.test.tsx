import { describe, expect, it } from 'vitest'

import type { MapInput } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'
import { buildFlowPulse, PULSE_LIMITS } from './flowPulse'
import { overlaps } from './mapLabels'
import { pulseGrid } from './pulseGrid'
import { pairKey, pulseLayout } from './pulseLayout'

function denseInput(): MapInput {
  const zones = ['metric', 'nc-ww', 'nc-db', 'proxy', 'cache', 'api', 'admin', 'backup']
    .map((id, i) => ({ id, name: id, color: ['#1970cf', '#138676', '#7951c8'][i % 3], state: 'enforce' }))
  const edges = ['01','10','02','20','12','21','03','04','05','06','07','13','14','15','16','17','23','24','25','26','27']
  const ports = [['22','9100'], ['22','443'], ['22','3306'], ['3306','5432','6379','9999','5555','443','8080'], ['443','80','22'], ['22']]
  const suggestions = edges.flatMap(([a, b], i) => ports[i % ports.length].map((dport, j) => ({
    id: i + '-' + j, kind: 'blocked', status: 'pending', src_zone_id: zones[+a].id, dst_zone_id: zones[+b].id,
    src_ip: '10.0.0.' + a, dst_ip: '10.0.0.' + b, proto: 'tcp', dport, hits: [2500, 25000, 250000, 1000000][i % 4],
    first_seen: '2026-01-01T00:00Z', last_seen: '2026-12-30T00:00Z',
  })))
  const flows = ['34','45'].map(([a,b]) => ({ src_zone_id: zones[+a].id, dst_zone_id: zones[+b].id, proto: 'tcp', dport: '443' }))
  return { zones, members: null, suggestions, flows } as unknown as MapInput
}

describe('zone map layout', () => {
  it('keeps one label per pair with clear space on both 8-zone, 23-flow maps', () => {
    const model = buildFlowPulse(denseInput())
    expect(model.links).toHaveLength(23)
    expect(model.links.filter(l => l.kind === 'blocked')).toHaveLength(21)
    const label = (l: typeof model.links[number]) => l.services.length === 1 ? '22' : '원격·감시+ ' + l.services.length
    const full = pulseLayout(model, label)
    const small = pulseGrid(model, label, undefined, true)
    const tiles = [...small.tiles.values()].map(b => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, w: b.x1 - b.x0, h: b.y1 - b.y0 }))
    for (const [routes, cards] of [[full.routes, [...full.nodes.values()]], [small.routes, tiles]] as const) {
      const visible = routes.filter(r => r.label)
      expect(visible.length).toBeGreaterThan(3)
      expect(new Set(visible.map(r => pairKey(r.link))).size).toBe(visible.length)
      const boxes = visible.map(r => r.label!)
      expect(boxes.some((a, i) => [...cards, ...boxes.slice(i + 1)].some(b => overlaps(a, b, 10)))).toBe(false)
      expect(routes.some(r => r.text.startsWith('↔'))).toBe(true)
    }
    expect(pulseLayout(model, () => '원격'.repeat(30)).routes.every(r => !r.label)).toBe(true)
  })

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
