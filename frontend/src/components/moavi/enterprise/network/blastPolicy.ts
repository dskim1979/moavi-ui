import type { MicrosegFlow, MicrosegPolicy, MicrosegSnapshot, MicrosegZone } from '@/lib/microseg/types'
import {
  guestId,
  memberId,
  zoneMembers,
  type PolicyGuest,
  type ZoneMember,
} from '@/app/(dashboard)/automation/network/components/microseg/zoneModel'
import { blastRadius, blastBestCut, type BlastResult, type BlastZone } from './netBlast'

export type PolicyMap = {
  zones: MicrosegZone[]
  nodes: BlastZone[]
  flows: MicrosegFlow[]
  members: Map<string, ZoneMember[]>
  owner: Map<string, string>
  unassigned: PolicyGuest[]
}

// Keep actual tags and queued moves separate. A rename changes neither the zone ID nor its current members.
export function policyMaps(p: MicrosegPolicy, guests: PolicyGuest[], snapshot?: MicrosegSnapshot) {
  const applied = p.pending_changes
    ? p.last_revision
      ? snapshot
      : { zones: [], flows: [], tag_prefix: p.policy.tag_prefix }
    : { zones: p.zones, flows: p.flows, tag_prefix: p.policy.tag_prefix }
  const prior = new Map(applied?.zones.map((z) => [z.id, z]))
  function build(zones: MicrosegZone[], flows: MicrosegFlow[], draft: boolean): PolicyMap {
    const members = new Map<string, ZoneMember[]>()
    const owner = new Map<string, string>()
    const nodes = zones.map((z) => {
      const tagged = prior.get(z.id)
      const list = zoneMembers(
        tagged ?? z,
        tagged ? applied!.tag_prefix : p.policy.tag_prefix,
        guests,
        draft ? p.pending_members : [],
        zones
      ).filter((m) => !m.change && !owner.has(memberId(m)))
      for (const m of list) owner.set(memberId(m), z.id)
      members.set(z.id, list)
      return { id: z.id, name: z.name, color: z.color, isolate: z.isolate_members, members: list.length }
    })
    return { zones, flows, nodes, members, owner, unassigned: guests.filter((g) => !owner.has(guestId(g))) }
  }
  const current = applied ? build(applied.zones, applied.flows, false) : null
  return { current, draft: !p.pending_changes && current ? current : build(p.zones, p.flows, true) }
}

export function maximum(map: PolicyMap | null) {
  let best: BlastResult | null = null
  if (map)
    for (const z of map.nodes) {
      const r = blastRadius(map.nodes, map.flows, z.id)!
      if (!best || r.reachedZones > best.reachedZones || (r.reachedZones === best.reachedZones && r.reachedVms > best.reachedVms)) best = r
    }
  return best
}

export type Origin = { zone: string; vm?: string }
export function reach(map: PolicyMap | null, origin: Origin) {
  if (!map) return null
  const start = origin.vm ? map.owner.get(origin.vm) : origin.zone
  return start ? blastRadius(map.nodes, map.flows, start) : null
}

export function priorityPath(map: PolicyMap, r: BlastResult) {
  const cut = blastBestCut(map.nodes, map.flows, r.start.id)
  if (!cut) return null
  const flow = map.flows.find((f) => f.id === cut.flow.id)!
  const after = blastRadius(map.nodes, map.flows, r.start.id, new Set([flow.id]))!
  const remaining = new Set(after.steps.map((s) => s.zone.id))
  const lost = r.steps.filter((s) => !remaining.has(s.zone.id))
  const count = (s: (typeof lost)[number]) => map.flows.filter((f) => f.src_zone_id === s.via.from && f.dst_zone_id === s.zone.id).length
  const [target] = [...lost].sort((a, b) => count(b) - count(a) || b.level - a.level)
  const path = [target.zone]
  for (let step: typeof target | undefined = target; step;) {
    const from: string = step.via.from
    path.unshift(map.nodes.find((z) => z.id === from)!)
    step = r.steps.find((s) => s.zone.id === from)
  }
  return { flow, saves: cut.saves, path, lost }
}
