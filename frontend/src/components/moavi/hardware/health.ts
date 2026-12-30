import type { Health, HwSensor, HwStatus } from '@/lib/moavi/bmc/redfish'
import type { DiskRow } from '@/lib/moavi/disks/view'
import type { UpsStatus } from '@/lib/moavi/ups/read'

type Device<T> = {
  id: string
  name: string
  host: string
  checkedAt: string
  error?: string
  status: (Omit<T, 'alarms' | 'issues'> & { issues: string[] }) | null
}
export type Server = Device<HwStatus> & { node: string | null; connId: string | null }
export type Ups = Device<UpsStatus> & { location: string | null }
export type DiskNode = { connId: string; node: string; error?: string; disks: DiskRow[] }
export type Disk = DiskRow & { node: string; connId: string; id: string }
export type EventRow = {
  at: string
  serverId: string
  name: string
  kind: 'new' | 'escalated' | 'recovered'
  severity: 'warning' | 'critical'
  text: string
}
export type Hardware = {
  configured: boolean
  canManage?: boolean
  servers: Server[]
  monitor?: { enabled: boolean; lastRunAt: number | null }
  events?: EventRow[]
  summary: { total: number; ok: number; warning: number; critical: number; unreachable: number; powerWatts: number | null }
}
export type UpsData = { devices: Ups[]; canManage?: boolean }
export type DiskData = {
  enabled: boolean
  nodes: DiskNode[]
  canManage?: boolean
  thresholds?: { warnPct: number; critPct: number }
}
export type Level = Health | 'none'
export type Selection = { kind: 'server' | 'ups' | 'disk'; id: string }
export type Select = (item: Selection) => void
export type Manage = 'bmc' | 'manageUps' | 'rules'
export type Format = (value?: string | number | null) => string

export const health = (r: Server | Ups): Level => r.status?.health ?? 'none'
export const diskHealth = (d: Disk): Health =>
  (({ critical: 'Critical', warning: 'Warning', ok: 'OK', unknown: 'Unknown' }) as const)[d.state] ?? 'Unknown'
export const alarm = (d: Disk) => d.state === 'critical' || d.state === 'warning'
export const rank = { Critical: 0, none: 1, Warning: 2, Unknown: 3, OK: 4 }
export const byName = (a: Server, b: Server) => a.name.localeCompare(b.name)
export const highest = (r: Server) =>
  r.status?.temps?.reduce<HwSensor | undefined>(
    (best, sensor) => (sensor.value != null && (!best || sensor.value > best.value!) ? sensor : best),
    undefined,
  )
export const watts = (r: Server) => r.status?.powerWatts
export const measured = (n?: number | null, unit = '') => (n == null ? '—' : n + unit)
export const matches = (r: Server, d: Disk) => !!r.connId && r.connId === d.connId && r.node === d.node
export const upsSource = (u: Ups) => (u.status?.source === 'off' ? 'outputOff' : u.status?.source || 'unknown')

export function overview(bmc: Hardware | null, ups: UpsData | null, data: DiskData | null) {
  const servers = [...(bmc?.servers || [])].sort(byName)
  const devices = ups?.devices || []
  const nodes = data?.enabled ? data.nodes : []
  const disks = nodes.flatMap((n) =>
    (n.disks || []).map((d) => ({
      ...d,
      node: n.node,
      connId: n.connId,
      id: JSON.stringify([n.connId, n.node, d.key, d.devpath]),
    })),
  )
  const issues = disks.filter(alarm)
  const measuredTemps = servers.flatMap((server) => {
    const sensor = highest(server)
    return sensor ? [{ server, sensor }] : []
  })
  const hottest = measuredTemps.reduce<(typeof measuredTemps)[number] | undefined>(
    (best, x) => (!best || x.sensor.value! > best.sensor.value! ? x : best),
    undefined,
  )?.server
  const shortest = devices.filter((u) => u.status?.runtimeMin != null).sort((a, b) => a.status!.runtimeMin! - b.status!.runtimeMin!)[0]
  const lowest = disks.filter((d) => d.lifePct != null).sort((a, b) => a.lifePct! - b.lifePct!)[0]
  const temperatures = disks.flatMap((d) => (d.tempC == null ? [] : [d.tempC]))
  const onBattery = devices.filter((d) => d.status?.source === 'battery').length
  // BMC 확인 불가는 '이상만'에는 포함하지만 API의 위험·주의·무응답 합계에는 넣지 않는다.
  const badServers = servers.filter((r) => rank[health(r)] <= rank.Warning)
  const badUps = devices.filter((u) => health(u) !== 'OK' || u.status?.source === 'battery')
  const problems = badServers.length + badUps.length + issues.length
  const critical =
    onBattery || [...badServers, ...badUps].some((d) => health(d) === 'Critical') || issues.some((d) => d.state === 'critical')
  const worst: Level = critical ? 'Critical' : problems ? 'Warning' : 'OK'
  return {
    servers,
    devices,
    nodes,
    disks,
    issues,
    badServers,
    badUps,
    problems,
    worst,
    hottest,
    shortest,
    lowest,
    onBattery,
    maxDiskTemp: temperatures.length ? Math.max(...temperatures) : null,
    total: servers.length + devices.length + disks.length,
    events: [...(bmc?.events || [])].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200),
  }
}
export type Snapshot = ReturnType<typeof overview>
