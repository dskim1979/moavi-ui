import type { MicrosegPolicy, MicrosegZone, MicrosegSuggestion, MicrosegFlow } from '@/lib/microseg/types'
import type { FirewallCoverage } from '@/hooks/useZeroTrust'
import { buildEndpointIndex } from '@/app/(dashboard)/automation/network/components/flows/flowSearch'
import { loggedEnds } from '@/app/(dashboard)/automation/network/components/postureTimeline'
import type { ClusterEvent } from '@/app/(dashboard)/automation/network/components/dashboardAggregate'
import { guestId, zoneMembers, type PolicyGuest } from '@/app/(dashboard)/automation/network/components/microseg/zoneModel'
import { bareIp, type MapMember } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'
import { mapGuests } from '@/app/(dashboard)/automation/network/components/microseg/mapClusters'
import { pulseTraffic, pulseId, PULSE_UNZONED, pulseService, type PulseEnd } from '../flowPulse'
import { blastRadius } from '../netBlast'
import { pairKey, type Anomaly, type Pair, type Talker } from '../traffic/anomalyModel'

export const views = ['zone', 'vm', 'volume'] as const
export type View = (typeof views)[number]
export function linkedView(tab: string | null, sub: string | null, vm: number | null): View | undefined {
  tab = tab?.trim()
  sub = sub?.trim()
  if (tab === 'flows' && sub === 'map' && vm === null) return 'vm'
  if (vm !== null || (tab === 'microseg' && sub === 'overview') || sub === 'map') return 'zone'
  if (sub === 'vmMap' || (tab === 'flows' && ['1', 'mapVM', 'vm', 'map'].includes(sub || ''))) return 'vm'
  if (sub === 'sankey') return 'volume'
}

export function reception(agents: readonly { connection_id: string; state: string }[] | undefined, connection: string) {
  const scoped = agents?.filter((a) => a.connection_id === connection) ?? []
  const n = scoped.filter((a) => a.state === 'receiving').length
  return { n, total: scoped.length, complete: n > 0 && n === scoped.length }
}

export function progress(policy: MicrosegPolicy, firewall: boolean, telemetry: boolean, assigned: boolean, now: number) {
  const watching = policy.zones.filter((z) => z.state === 'observe')
  const enforcing = policy.zones.some((z) => z.state === 'enforce')
  const hours = policy.policy.settings?.ready_after_hours || 24
  const since = Math.max(...watching.map((z) => Date.parse(z.observe_since || '')))
  const elapsed = Number.isFinite(since) ? Math.max(0, Math.floor((now - since) / 3600000)) : 0
  const zoned = !!policy.zones.length && assigned
  const observed = enforcing || (!!watching.length && elapsed >= hours)
  const allowed = policy.flows.length + policy.exceptions.length > 0
  const applied = !!policy.last_revision && !policy.pending_changes && enforcing && !policy.policy.emergency_stop
  const done = [firewall, telemetry, zoned, observed, allowed, applied]
  return { done, count: done.filter(Boolean).length, next: done.indexOf(false), hours, elapsed, watching: watching.length }
}

// 한 행은 방화벽 이벤트 한 건이다. 누적 제안의 횟수를 시간 범위로 잘라 추정하지 않는다.
export function recentEvents(events: ClusterEvent[], zones: MicrosegZone[], connection: string, now: number): MicrosegSuggestion[] {
  const ids = new Map(zones.map((z) => [z.name.toLowerCase(), z.id]))
  return events
    .filter((e) => Date.parse(e.ts) >= now - 3600000 && Date.parse(e.ts) <= now)
    .map<MicrosegSuggestion>((e) => {
      const { emitter, receiver } = loggedEnds(e)
      return {
        id: (e.cluster || connection) + ':' + e.seq,
        policy_id: '',
        connection_id: e.cluster || connection,
        kind: e.verdict,
        direction: e.direction,
        src_key: e.src_ip,
        src_ip: e.src_ip,
        dst_ip: e.dst_ip,
        src_zone_id: ids.get(emitter.toLowerCase()) || '',
        dst_zone_id: ids.get(receiver.toLowerCase()) || '',
        proto: e.proto.toLowerCase(),
        dport: String(e.dport || ''),
        hits: 1,
        first_seen: e.ts,
        last_seen: e.ts,
        status: 'pending',
      }
    })
    .sort((a, b) => Date.parse(b.last_seen) - Date.parse(a.last_seen))
}

export type Guest = PolicyGuest & { key: string; zone?: string; firewall?: boolean | null }
export function inventory(policy: MicrosegPolicy, guests: PolicyGuest[], coverage: Record<string, FirewallCoverage | undefined>) {
  const firewall = new Map<string, boolean | null>()
  for (const [connectionId, result] of Object.entries(coverage))
    for (const row of result?.guests || [])
      firewall.set(guestId({ connectionId, vmid: Number(row.vmid), type: row.type }), row.enabled)
  const vm = guests.map<Guest>((g) => ({ ...g, key: guestId(g), firewall: firewall.get(guestId(g)) }))
  const members = new Map<string, MapMember[]>()
  const allMembers = new Map<string, ReturnType<typeof zoneMembers>>()
  for (const zone of policy.zones) {
    const list = zoneMembers(zone, policy.policy.tag_prefix, vm, policy.pending_members, policy.zones)
    allMembers.set(zone.id, list)
    members.set(
      zone.id,
      list
        .filter((m) => !m.change && m.guest)
        .map((m) => {
          const guest = m.guest as Guest
          guest.zone = zone.id
          return { ...guest, ips: guest.ips ?? [], pending: !!m.pending }
        }),
    )
  }
  return { vm, members, unzoned: mapGuests(allMembers, vm, null).unzoned }
}

export function isMulticast(ip: string) {
  if (/^ff[0-9a-f]{2}:/i.test(ip)) return true
  const parts = ip.split('.')
  return parts.length === 4 && +parts[0] >= 224 && +parts[0] <= 239
}

export const outside = '@outside'
export const unassigned = '@unassigned'
export const other = '@other'
export type Status = 'allowed' | 'blocked' | 'unprotected' | 'would' | 'sample'
export type Endpoint = { key: string; name: string; ip: string; zone: string; guest?: Guest; vmid?: number }
export type Route = {
  from: Endpoint
  to: Endpoint
  proto: string
  port: string
  status: Status
  bytes?: number
  hits?: number
  alerts: string[]
  rule?: MicrosegFlow
  pulseId?: string
}
export const service = (r: Route) => pulseService(r.proto, r.port)
export const routeId = (r: Route) => [r.from.key, r.to.key, r.proto, r.port, r.status].join('|')
export function combine(rows: Route[], byZone = false) {
  const grouped = new Map<string, Route>()
  const endpoint = (e: Endpoint) => (byZone ? { ...e, key: e.zone } : e)
  for (const row of rows) {
    const r = { ...row, from: endpoint(row.from), to: endpoint(row.to) }
    const key = routeId(r)
    const prev = grouped.get(key)
    if (!prev) grouped.set(key, r)
    else {
      if (r.pulseId) prev.pulseId = r.pulseId
      if (r.bytes != null) prev.bytes = (prev.bytes || 0) + r.bytes
      if (r.hits != null) prev.hits = (prev.hits || 0) + r.hits
      prev.alerts = [...new Set([...prev.alerts, ...r.alerts])]
    }
  }
  return [...grouped.values()]
}

export function paths(
  policy: MicrosegPolicy,
  hosts: { vm: Guest[]; members: Map<string, MapMember[]>; unzoned?: MapMember[] },
  records: MicrosegSuggestion[],
  connection: string,
  pairs: Pair[],
  talkers: Talker[],
  anomalies: Anomaly[],
) {
  const byIP = new Map<string, Guest | null>(),
    byVM = new Map<number, Guest>()
  for (const g of hosts.vm) {
    if (g.connectionId === connection) byVM.set(g.vmid, g)
    for (const ip of new Set((g.ips || []).map(bareIp))) {
      const key = g.connectionId + '|' + ip
      byIP.set(key, byIP.has(key) ? null : g)
    }
  }
  const index = buildEndpointIndex(pairs.map((p) => ({ ...p, packets: p.packets || 0 })))
  const names = new Map(talkers.map((t) => [t.vmid, t.vm_name]))
  function end(ip: string, conn: string, id?: number, zoneId?: string): Endpoint {
    const vmid = id || (conn === connection ? index.get(ip)?.vmid : undefined)
    const guest = (vmid && conn === connection ? byVM.get(vmid) : byIP.get(conn + '|' + ip)) || undefined
    const zone = zoneId || guest?.zone || (guest || vmid ? unassigned : outside)
    return {
      guest,
      vmid: guest?.vmid || vmid,
      zone,
      ip,
      key: guest?.key || conn + '|' + (vmid ? 'vm:' + vmid : ip),
      name: guest?.name || (vmid ? names.get(vmid) || 'VM ' + vmid : ip),
    }
  }
  const issues = new Map<string, string[]>()
  for (const a of anomalies) for (const k of a.pairKeys) issues.set(k, [...(issues.get(k) || []), a.id])
  // 영역 합계는 한 번만 센다. 개별 주소에는 API가 명시한 주소 쌍의 횟수만 붙인다.
  const observed = (s: MicrosegSuggestion, src: string, dst: string, hits?: number): Route => ({
    from: end(src, s.connection_id, undefined, s.src_zone_id),
    to: end(dst, s.connection_id, undefined, s.dst_zone_id),
    status: s.kind === 'blocked' ? 'blocked' : 'would',
    proto: (s.proto || 'any').toLowerCase(),
    port: s.dport,
    hits,
    alerts: [],
  })
  const byPair = new Map<string, Route>()
  const logs = records.flatMap((s) => {
    const entries = s.pairs?.length
      ? s.pairs.map((p) => observed(s, p.src_ip, p.dst_ip, p.hits))
      : s.src_ip && s.dst_ip
        ? [observed(s, s.src_ip, s.dst_ip, s.hits === 1 ? 1 : undefined)]
        : []
    if (s.connection_id === connection) {
      for (const r of entries) {
        const key = [r.from.ip, r.to.ip, r.proto, r.port].join('|')
        byPair.set(key, r)
        r.alerts = issues.get(key) || issues.get([r.from.ip, r.to.ip, r.proto.toUpperCase(), r.port].join('|')) || []
      }
    }
    return entries
  })
  const rules = new Map(
    policy.flows
      .filter((f) => f.src_zone_id && f.dst_zone_id)
      .map((f) => [[f.src_zone_id, f.dst_zone_id, f.proto, f.dport].join('|'), f]),
  )
  const sampleOf = (p: Pair & { src_name?: string; dst_name?: string }): Route => {
    const from = end(p.src_ip, connection, p.src_vmid),
      to = end(p.dst_ip, connection, p.dst_vmid)
    if (!from.guest && p.src_name) from.name = p.src_name
    if (!to.guest && p.dst_name) to.name = p.dst_name
    const proto = p.protocol.toLowerCase(),
      port = String(p.dst_port || '')
    const rule = rules.get([from.zone, to.zone, proto, port].join('|'))
    const key = pairKey(p)
    const logged = byPair.get([from.ip, to.ip, proto, port].join('|'))
    const alerts = issues.get(key) || []

    const status =
      logged?.status || (from.guest?.firewall === false || to.guest?.firewall === false ? 'unprotected' : rule ? 'allowed' : 'sample')
    return { from, to, proto, port, bytes: p.bytes, alerts, status, rule }
  }
  const samples = pairs.map(sampleOf).sort((a, b) => b.bytes - a.bytes)
  // 확장 지도와 같은 단위로 세되 내부 통신과 sFlow에서만 보이는 서비스도 그린다.
  const { raw, totals, unmapped } = pulseTraffic({
    zones: policy.zones,
    flows: policy.flows,
    suggestions: records,
    members: hosts.members,
    unzoned: hosts.unzoned,
  })
  const node = (e: PulseEnd): Endpoint => {
    const zone = e.zone === PULSE_UNZONED ? unassigned : e.zone || outside
    return { key: zone, zone, ip: '', name: zone }
  }
  const policyRows = raw.map<Route>((r) => ({
    from: node(r.from),
    to: node(r.to),
    proto: r.svc.proto,
    port: r.port,
    status: r.kind === 'unprotected' ? 'would' : r.kind,
    hits: r.hits ?? undefined,
    alerts: [],
    pulseId: pulseId(r),
  }))
  const vm = combine([...samples, ...logs])
  const zones = combine([...samples, ...policyRows], true)
  return {
    samples,
    vm,
    zones,
    totals,
    unmapped,
    logs,
    byVM,
    byIP,
    sampleOf,
    anomalyKeys: new Set(issues.keys()),
    pairs: pairs.map((p) => ({ ...p, packets: p.packets || 0 })),
  }
}

export function reachFrom(
  policy: MicrosegPolicy,
  hosts: Pick<ReturnType<typeof inventory>, 'members' | 'vm'>,
  samples: Route[],
  source: Guest,
) {
  const zones = policy.zones.map((z) => ({ ...z, isolate: z.isolate_members, members: hosts.members.get(z.id)?.length || 0 }))
  const blast = source.zone ? blastRadius(zones, policy.flows, source.zone) : null
  const direct = combine(samples.filter((r) => r.from.key === source.key && r.to.key !== source.key))
  const vms = new Set(direct.filter((r) => r.to.vmid).map((r) => r.to.key))
  const ips = new Set(direct.filter((r) => !r.to.vmid).map((r) => r.to.ip))
  return { source, blast, direct, vms: vms.size, ips: [...ips] }
}

export function major(rows: Route[], key: 'hits' | 'bytes', selected?: string, limit = 12) {
  const sorted = rows
    .filter((r) => r[key] > 0)
    .sort((a, b) => Number(b.alerts.includes(selected)) - Number(a.alerts.includes(selected)) || b[key] - a[key])
  const rest = sorted.slice(limit)
  const result = sorted.slice(0, limit)
  const end: Endpoint = { key: other, name: '', zone: other, ip: '' }
  for (const status of new Set(rest.map((r) => r.status))) {
    const amount = rest.filter((r) => r.status === status).reduce((sum, r) => sum + r[key], 0)
    result.push({ from: end, to: end, status, port: '', proto: '', alerts: [], [key]: amount })
  }
  return result
}
