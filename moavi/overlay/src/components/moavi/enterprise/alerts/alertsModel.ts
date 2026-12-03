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
