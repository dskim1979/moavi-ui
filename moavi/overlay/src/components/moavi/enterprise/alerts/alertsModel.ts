/** MOAVI 알림 화면 — 받은 알림을 자원별로 묶고, 24시간 막대·규칙 문장을 만드는 순수 함수 */

export type AlertSeverity = 'info' | 'warning' | 'critical'
export type AlertStatus = 'active' | 'acknowledged' | 'resolved' | 'silenced'

export interface InboxAlert {
  id: string
  connection_id: string
  severity: AlertSeverity
  status: AlertStatus
  resource: string
  resource_type: string
  resource_name?: string
  message: string
  current_value: number
  threshold: number
  unit: string
  occurrences: number
  first_seen_at: string
  last_seen_at: string
  silenced_until?: string | null
  _fingerprint?: string
  rule_id?: string
  acknowledged_at?: string
  type?: string
  source?: string
  tenant_id?: string
  resource_id?: number | string
  event_code?: string
  event_type?: string
  storage_id?: string
  metric?: string
  acknowledged_by?: string
}

export const SEVERITY_RANK: Record<string, number> = { critical: 0, warning: 1, info: 2 }

export interface AlertGroup {
  key: string
  name: string
  resource: string
  resourceType: string
  connectionId: string
  worst: AlertSeverity
  alerts: InboxAlert[]
}

const time = (s: string | undefined) => (s ? new Date(s).getTime() || 0 : 0)

/** 같은 자원(연결·종류·이름)끼리 묶음 — 가장 심한 알림이 있는 묶음부터, 같으면 최근 것부터 */
export function groupByResource(alerts: InboxAlert[]): AlertGroup[] {
  const by = new Map<string, AlertGroup>()
  for (const a of alerts) {
    const key = `${a.connection_id || ''}|${a.resource_type || ''}|${a.resource || ''}`
    let g = by.get(key)
    if (!g) {
      g = { key, name: a.resource_name || a.resource || '—', resource: a.resource || '', resourceType: a.resource_type || '', connectionId: a.connection_id || '', worst: a.severity, alerts: [] }
      by.set(key, g)
    }
    g.alerts.push(a)
    if ((SEVERITY_RANK[a.severity] ?? 9) < (SEVERITY_RANK[g.worst] ?? 9)) g.worst = a.severity
  }
  const latest = (g: AlertGroup) => Math.max(...g.alerts.map(a => time(a.last_seen_at)))
  for (const g of by.values()) {
    g.alerts.sort((a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9) || time(b.last_seen_at) - time(a.last_seen_at))
  }
  return [...by.values()].sort((a, b) => (SEVERITY_RANK[a.worst] ?? 9) - (SEVERITY_RANK[b.worst] ?? 9) || latest(b) - latest(a))
}

/** 지난 N시간을 한 시간씩 — 그 시간에 마지막으로 울린 알림 수와 가장 심한 등급 */
export function hourlyBuckets(alerts: InboxAlert[], now = Date.now(), hours = 24) {
  const hour = 3_600_000
  const out = Array.from({ length: hours }, (_, i) => ({ start: now - (hours - i) * hour, count: 0, worst: null as AlertSeverity | null }))
  for (const a of alerts) {
    const t = time(a.last_seen_at)
    if (!t || t > now || t <= now - hours * hour) continue
    const i = Math.min(hours - 1, Math.floor((t - (now - hours * hour)) / hour))
    const b = out[i]
    b.count += 1
    if (!b.worst || (SEVERITY_RANK[a.severity] ?? 9) < (SEVERITY_RANK[b.worst] ?? 9)) b.worst = a.severity
  }
  return out
}

/** 기준선 게이지 — 기준이 있고 값이 숫자일 때만. 막대 끝은 값·기준 중 큰 쪽의 1.1배 */
export function gaugeOf(a: Pick<InboxAlert, 'current_value' | 'threshold' | 'unit'>) {
  const v = Number(a.current_value), th = Number(a.threshold)
  if (!Number.isFinite(v) || !Number.isFinite(th) || th <= 0) return null
  const max = a.unit === '%' ? 100 : Math.max(v, th) * 1.1
  const clamp = (x: number) => Math.max(0, Math.min(100, (x / max) * 100))
  return { valuePct: clamp(v), thresholdPct: clamp(th), over: v >= th }
}

/** 요약 문장의 바탕 — 확인을 기다리는 긴급·주의 수 */
export function pendingCounts(alerts: InboxAlert[]) {
  const open = alerts.filter(a => a.status === 'active')
  return {
    critical: open.filter(a => a.severity === 'critical').length,
    warning: open.filter(a => a.severity === 'warning').length,
    info: open.filter(a => a.severity === 'info').length,
  }
}

export interface RuleLike {
  id: string
  category: 'task' | 'log' | 'all'
  level: 'error' | 'warning' | 'info' | 'all'
  task_types: string
  pattern: string
  node_pattern?: string
}

/** 규칙의 "이럴 때" 문장 — 화면 언어로 */
export function ruleWhen(r: RuleLike, ko: boolean): string {
  const types = (r.task_types || '').split(',').map(s => s.trim()).filter(Boolean)
  const what = types.length
    ? (ko ? `${types.slice(0, 3).join(', ')}${types.length > 3 ? ` 외 ${types.length - 3}` : ''} 작업이` : `${types.slice(0, 3).join(', ')}${types.length > 3 ? ` +${types.length - 3}` : ''} task`)
    : r.category === 'task' ? (ko ? '작업이' : 'any task') : r.category === 'log' ? (ko ? '로그에' : 'a log line') : (ko ? '작업이나 로그에' : 'a task or log line')
  const level = ko
    ? { error: '오류로 끝나면', warning: '경고가 나오면', info: '정보가 나오면', all: '무엇이든 나오면' }[r.level] ?? ''
    : { error: 'fails', warning: 'warns', info: 'logs info', all: 'reports anything' }[r.level] ?? ''
  const pat = r.pattern ? (ko ? ` ("${r.pattern}" 포함)` : ` (matching "${r.pattern}")`) : ''
  const node = r.node_pattern ? (ko ? ` · 노드 ${r.node_pattern}` : ` · node ${r.node_pattern}`) : ''
  return ko ? `${what} ${level}${pat}${node}` : `When ${what} ${level}${pat}${node}`
}

/** 규칙마다 지금 떠 있는 알림 수 (알림의 rule_id 로) */
export function ruleHits(alerts: InboxAlert[]) {
  const m = new Map<string, number>()
  for (const a of alerts) if (a.rule_id && a.status !== 'resolved') m.set(a.rule_id, (m.get(a.rule_id) ?? 0) + 1)
  return m
}

export const KINDS = ['node', 'vm', 'storage', 'network', 'gpu', 'other'] as const
export type Kind = typeof KINDS[number]

export function sourceOf(a: InboxAlert) {
  if (a.id.startsWith('vmw-')) return 'hypervisor'
  if (a.id.startsWith('bmc-')) return 'bmc'
  if (a.id.startsWith('rep-')) return 'replica'
  if (a.id.startsWith('net-')) return 'traffic'
  return 'orchestrator'
}

export function kindOf(a: InboxAlert): Kind {
  if (/^gpu(_|$)/.test(a.type ?? '')) return 'gpu'
  if (/^(sflow|network)(_|$)/.test(a.type ?? '')) return 'network'
  if (/^(iscsi|san_path|multipath)(_|$)/.test(a.type ?? '')) return 'storage'
  switch (a.resource_type?.toLowerCase()) {
    case 'node': case 'server': case 'host': return 'node'
    case 'qemu': case 'lxc': case 'ct': case 'vm': case 'container': return 'vm'
    case 'storage': case 'datastore': case 'disk': return 'storage'
    case 'network': case 'interface': return 'network'
    case 'gpu': return 'gpu'
    default: return 'other'
  }
}

export function uniqueAlerts<T extends InboxAlert>(rows: T[]): T[] {
  const seen = new Map<string, T>()
  for (const row of rows) {
    const previous = seen.get(row.id)
    if (!previous || time(previous.last_seen_at) < time(row.last_seen_at)) seen.set(row.id, row)
  }
  return [...seen.values()]
}

export const resourceLabel = (a: InboxAlert) =>
  (sourceOf(a) === 'hypervisor' || sourceOf(a) === 'replica' ? a.resource : a.resource_name || a.resource) || '—'

export function resourceCount(rows: InboxAlert[]) {
  return new Set(rows.map(a => JSON.stringify([a.tenant_id, a.connection_id, a.resource_type,
    a.resource_id || a.resource || a.id]))).size
}

export const repeats = (a: InboxAlert) => Math.max(1, Number(a.occurrences) || 1)
export const firstTime = (a: InboxAlert) => time(a.first_seen_at) || Infinity
/** 묶음에서 가장 최근에 생긴 경보의 시각 (모르면 가장 오래된 것으로) */
const newestTime = (alerts: InboxAlert[]) => Math.max(...alerts.map(a => time(a.first_seen_at) || -Infinity))

// 포괄적인 유형이나 메시지 문구만으로 서로 다른 장애를 합치지 않는다.
const metricTypes = new Set([
  'cpu', 'memory', 'disk', 'disk_latency', 'storage_usage', 'node_down', 'vm_down',
  'cluster_quorum', 'replication_rpo', 'replication_failed', 'osd_latency',
  'ha_recovery_failed', 'iscsi_failure', 'san_path_down',
  'sflow_telemetry', 'sflow_missing', 'gpu_temperature', 'gpu_temp', 'snapshot_age', 'connection_down',
])

function causeKey(a: InboxAlert) {
  const code = a.event_code || a.event_type || a.metric || (metricTypes.has(a.type || '') && a.type)
  if (!a.connection_id || !a.resource_type || (!code && !a.rule_id)) return JSON.stringify([a.id])
  return JSON.stringify([sourceOf(a), a.source, a.tenant_id, a.connection_id, a.resource_type,
    a.rule_id, a.type, a.metric, a.event_code, a.event_type, a.severity, a.status])
}

export function byCause(rows: InboxAlert[]) {
  const groups = new Map<string, InboxAlert[]>()
  for (const a of uniqueAlerts(rows)) {
    const key = causeKey(a)
    const group = groups.get(key)
    if (group) group.push(a)
    else groups.set(key, [a])
  }
  return Array.from(groups, ([key, alerts]) => {
    alerts.sort((a, b) => firstTime(a) - firstTime(b) || a.id.localeCompare(b.id))
    const first = alerts[0]
    const latest = alerts.reduce((prev, a) => time(a.last_seen_at) > time(prev.last_seen_at) ? a : prev)
    return { key, alerts, first, latest, count: alerts.reduce((sum, a) => sum + repeats(a), 0) }
  }).sort((a, b) => SEVERITY_RANK[a.first.severity] - SEVERITY_RANK[b.first.severity]
    // 같은 등급은 가장 최근에 생긴 것부터 (방금 뜬 경보가 오래된 경보 뒤에 묻히지 않게)
    || newestTime(b.alerts) - newestTime(a.alerts) || a.key.localeCompare(b.key))
}

export function inventoryLink(a: InboxAlert, allowed: (permission: string, kind: 'node' | 'vm' | 'storage', id: string) => boolean) {
  const conn = a.connection_id
  // 일부 스토리지 경보의 resource는 노드 이름이다. 명시된 저장소 ID만 사용한다.
  const resource = a.resource_type === 'storage' ? a.storage_id : a.resource
  if (!conn || (!resource && !a.resource_id) || !['orchestrator', 'bmc'].includes(sourceOf(a))) return
  const base = '/infrastructure/inventory?'
  if (a.resource_type === 'node' || a.resource_type === 'storage') {
    const kind = a.resource_type
    const id = conn + ':' + resource
    if (resource && /^[^:/]+$/.test(resource) && allowed(kind + '.view', kind, id))
      return base + new URLSearchParams({ selectType: kind, selectId: id })
  }
  const vmid = String(a.resource_id || resource)
  if (kindOf(a) === 'vm' && /^\d+$/.test(vmid) && allowed('vm.view', 'vm', conn + ':' + vmid))
    return base + new URLSearchParams({ connId: conn, vmid })
}
