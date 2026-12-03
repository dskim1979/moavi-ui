import { describe, expect, it } from 'vitest'

import { blastBestCut, blastRadius, flowService, widestBlast } from './netBlast'

const zones = [
  { id: 'web', name: 'web', color: '#378ADD', members: 3 },
  { id: 'app', name: 'app', color: '#EF9F27', members: 3 },
  { id: 'db', name: 'db', color: '#D4537E', members: 2 },
  { id: 'mon', name: 'mon', color: '#E24B4A', members: 1, isolate: true },
]
const f = (id: string, s: string, d: string, proto = 'tcp', dport = '443') => ({ id, src_zone_id: s, dst_zone_id: d, proto, dport })
const flows = [f('1', 'web', 'app', 'tcp', '8080'), f('2', 'app', 'db', 'tcp', '3306'), f('3', 'mon', 'db', 'tcp', '9100'), f('4', 'web', '', 'tcp', '443')]

describe('netBlast', () => {
  it('follows the allowed flows level by level', () => {
    const r = blastRadius(zones, flows, 'web')!
    expect(r.steps.map(s => [s.zone.id, s.level])).toEqual([['app', 1], ['db', 2]])
    expect(r.steps[0].via).toEqual({ from: 'web', services: ['tcp/8080'] })
    expect(r.reachedVms).toBe(2 + 3 + 2)
    expect(r.maxLevel).toBe(2)
  })

  it('an isolated zone does not reach its own members, and a sink reaches nothing', () => {
    expect(blastRadius(zones, flows, 'mon')!.reachedVms).toBe(2)
    expect(blastRadius(zones, flows, 'db')!.steps).toEqual([])
    expect(blastRadius(zones, flows, 'nope')).toBeNull()
  })

  it('finds the rule whose removal saves the most', () => {
    const cut = blastBestCut(zones, flows, 'web')!
    expect(cut.flow.id).toBe('1')
    expect(cut.saves).toBe(5)
  })

  it('the widest zone and the service names', () => {
    expect(widestBlast(zones, flows)!.start.id).toBe('web')
    expect(flowService({ proto: 'any', dport: '' })).toBe('any')
    expect(flowService({ proto: 'icmp', dport: '' })).toBe('icmp')
  })
})
