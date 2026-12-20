// MOAVI 관제 화면 — 자료 계산 (화면 없이 시험할 수 있게 따로)
//  센터·지사·전산실을 같은 모양(NocSite)으로, 여러 곳의 경보를 같은 모양(NocAlert)으로 모음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/noc/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { hvKindName } from '@/lib/moavi/hv/kindName'
import { groupNear, project } from '@/lib/moavi/map/geo'
import type { MapLink } from '@/lib/moavi/map/links'

export type NocTone = 'ok' | 'warn' | 'off'

export interface NocHost {
  name: string
  tone: NocTone
  /** 사용률(%), 모르면 null */
  cpu: number | null
  mem: number | null
}

export interface NocSite {
  id: string
  name: string
  /** pve · vmware · hyperv · nutanix · xcpng */
  kind: string
  lat: number | null
  lng: number | null
  place: string
  tone: NocTone
  hosts: NocHost[]
  /** VM 만 — 대시보드의 VM 숫자와 같은 기준. 컨테이너(LXC)는 따로 */
  vms: number
  running: number
  containers?: number
  containersRunning?: number
  cpu: number | null
  mem: number | null
  /** 본사(중심 센터)로 정한 곳 */
  main: boolean
}

export interface NocAlert {
  id: string
  siteId: string
  severity: 'critical' | 'warning' | 'info'
  /** open = 확인 전, acked = 확인함(아직 진행 중), done = 끝남 */
  state: 'open' | 'acked' | 'done'
  who: string
  what: string
  /** 처음(모르면 0) · 마지막으로 본 때 (ms) */
  since: number
  last: number
  canAck: boolean
}

/** 데모에서만 쓰는 예시 장면 (lib/moavi/noc/samples.ts) */
export interface NocSample {
  key: string
  label: { ko: string; en: string }
  sites: NocSite[]
  alerts: NocAlert[]
  links: MapLink[]
}

const BUSY = 80
const pct = (used: number, total: number) => (total > 0 ? Math.min(100, Math.round((used / total) * 100)) : null)
const busy = (...v: Array<number | null>) => v.some(x => x != null && x >= BUSY)

/** Proxmox 연결 하나 (/api/v1/inventory 의 clusters) */
export function pveSite(c: any, hubId: string | null): NocSite {
  const nodes: any[] = c.nodes ?? []
  const guests = nodes.flatMap(n => n.guests ?? []).filter((g: any) => !g.template)
  const vms = guests.filter((g: any) => g.type !== 'lxc'), cts = guests.filter((g: any) => g.type === 'lxc')
  const isUp = (g: any) => g.status === 'running'
  const on = nodes.filter(n => n.status === 'online')
  const hosts = nodes.map(n => {
    const up = n.status === 'online'
    const cpu = up ? Math.round((n.cpu ?? 0) * 100) : null, mem = up ? pct(n.mem ?? 0, n.maxmem ?? 0) : null

    return { name: String(n.node), cpu, mem, tone: !up ? 'off' as const : busy(cpu, mem) ? 'warn' as const : 'ok' as const }
  })
  const cores = on.reduce((s, n) => s + (n.maxcpu || 1), 0)
  const cpu = cores ? Math.round((on.reduce((s, n) => s + (n.cpu ?? 0) * (n.maxcpu || 1), 0) / cores) * 100) : null
  const mem = pct(on.reduce((s, n) => s + (n.mem ?? 0), 0), on.reduce((s, n) => s + (n.maxmem ?? 0), 0))
  const down = c.status === 'offline' || (nodes.length > 0 && on.length === 0)

  return {
    id: c.id, name: c.name, kind: 'pve', lat: c.latitude ?? null, lng: c.longitude ?? null, place: c.locationLabel ?? '',
    tone: down ? 'off' : c.status === 'degraded' || on.length < nodes.length || busy(cpu, mem) ? 'warn' : 'ok',
    hosts, vms: vms.length, running: vms.filter(isUp).length, containers: cts.length, containersRunning: cts.filter(isUp).length,
    cpu: down ? null : cpu, mem: down ? null : mem, main: c.id === hubId,
  }
}

const isOn = (v: any) => v.power === 'poweredOn' || /^running$/i.test(v.power ?? '')

/** VMware · Hyper-V · Nutanix · XCP-ng 연결 하나 (/api/v1/moavi/hv) */
export function externalSite(c: any): NocSite {
  const m = c.ok ? c.monitor : null
  const hosts: NocHost[] = (m?.hosts ?? []).map((h: any) => {
    const off = (h.connection && h.connection !== 'connected') || h.power === 'poweredOff'
    const cpu = off ? null : pct(h.cpuUsedMhz ?? 0, h.cpuTotalMhz ?? 0), mem = off ? null : pct(h.memUsedBytes ?? 0, h.memTotalBytes ?? 0)

    return { name: String(h.name), cpu, mem, tone: off ? 'off' : busy(cpu, mem) ? 'warn' : 'ok' }
  })
  const sum = (k: string) => (m?.hosts ?? []).reduce((s: number, h: any) => s + (h[k] ?? 0), 0)
  const cpu = pct(sum('cpuUsedMhz'), sum('cpuTotalMhz')), mem = pct(sum('memUsedBytes'), sum('memTotalBytes'))
  const vms = (m?.vms ?? []).filter((v: any) => !v.template)

  return {
    id: c.id, name: c.name, kind: hvKindName(c), lat: null, lng: null, place: '',
    tone: !m ? 'off' : hosts.some(h => h.tone === 'off') || busy(cpu, mem) ? 'warn' : 'ok',
    hosts, vms: vms.length, running: vms.filter(isOn).length, cpu: m ? cpu : null, mem: m ? mem : null, main: false,
  }
}

const ms = (v: unknown) => Math.max(0, typeof v === 'number' ? v : new Date(String(v ?? '')).getTime() || 0)
const severityOf = (s: unknown) => (s === 'critical' || s === 'crit' ? 'critical' : s === 'warning' || s === 'warn' ? 'warning' : 'info')

/** 알림 화면과 같은 행(엔진 · 하드웨어 · 하이퍼바이저 · 복제 · 이상 트래픽) */
export function rowAlert(r: any, canAck: boolean): NocAlert {
  const last = ms(r.last_seen_at)

  return {
    id: String(r.id), siteId: r.connection_id ?? '', severity: severityOf(r.severity),
    state: r.status === 'active' ? 'open' : r.status === 'resolved' ? 'done' : 'acked',
    who: r.resource_name || r.resource || '', what: String(r.message ?? ''), since: ms(r.first_seen_at), last, canAck: canAck && r.status === 'active',
  }
}

const STATE_RANK = { open: 0, acked: 1, done: 2 }
const RANK = { critical: 0, warning: 1, info: 2 }
const TONE_RANK = { off: 0, warn: 1, ok: 2 }

/** 심한 것부터, 같으면 새 것부터. 확인한 것은 뒤로 */
export const sortAlerts = (a: NocAlert[]) =>
  [...a].sort((x, y) => STATE_RANK[x.state] - STATE_RANK[y.state] || RANK[x.severity] - RANK[y.severity] || y.last - x.last)

/** 문제 있는 곳부터, 다음은 메모리를 많이 쓰는 곳부터 */
export const sortSites = (s: NocSite[]) =>
  [...s].sort((a, b) => TONE_RANK[a.tone] - TONE_RANK[b.tone] || (b.mem ?? 0) - (a.mem ?? 0) || a.name.localeCompare(b.name))

/** 확인하지 않은 심각·주의 경보가 있는 곳은 정상으로 보이지 않게 */
export function withAlerts(sites: NocSite[], alerts: NocAlert[]): NocSite[] {
  const hot = new Set(alerts.filter(a => a.state === 'open' && a.severity !== 'info').map(a => a.siteId))

  return sites.map(s => (s.tone === 'ok' && hot.has(s.id) ? { ...s, tone: 'warn' as const } : s))
}

/** 끊긴 곳 가운데 심각 경보가 아직 없는 곳 — 경보 수에 하나씩 더함 (관제 화면·대시보드 공통) */
export const withoutCritical = <T extends { id: string }>(down: T[], alerts: NocAlert[]): T[] =>
  down.filter(s => !alerts.some(a => a.severity === 'critical' && a.siteId === s.id && a.state !== 'done'))

export interface NocState {
  tone: NocTone
  critical: number
  warning: number
  acked: number
  /** 끊겼거나 주의할 센터 수 (경보가 없어도) */
  troubled: number
  /** 끊겼는데 심각 경보가 아직 없는 센터 — 경보 수에 더함 */
  silentDown: NocSite[]
  sitesUp: number
  hosts: number
  hostsUp: number
  vms: number
  running: number
  containers: number
  containersRunning: number
}

export function nocState(sites: NocSite[], alerts: NocAlert[]): NocState {
  const open = alerts.filter(a => a.state === 'open')
  const critical = open.filter(a => a.severity === 'critical'), warning = open.filter(a => a.severity === 'warning')
  const silentDown = withoutCritical(sites.filter(s => s.tone === 'off'), alerts)
  const hosts = sites.flatMap(s => s.hosts)
  const crit = critical.length + silentDown.length
  const troubled = sites.filter(s => s.tone !== 'ok').length

  return {
    tone: crit ? 'off' : warning.length || troubled ? 'warn' : 'ok',
    troubled, critical: crit, warning: warning.length, acked: alerts.filter(a => a.state === 'acked').length, silentDown,
    sitesUp: sites.filter(s => s.tone !== 'off').length,
    hosts: hosts.length, hostsUp: hosts.filter(h => h.tone !== 'off').length,
    vms: sites.reduce((n, s) => n + s.vms, 0), running: sites.reduce((n, s) => n + s.running, 0),
    containers: sites.reduce((n, s) => n + (s.containers ?? 0), 0), containersRunning: sites.reduce((n, s) => n + (s.containersRunning ?? 0), 0),
  }
}

/** 지난 24시간을 한 시간씩: 그 시간에 시작한 심각 · 주의 수 */
export function dayBars(alerts: NocAlert[], now: number): Array<{ critical: number; warning: number }> {
  const bars = Array.from({ length: 24 }, () => ({ critical: 0, warning: 0 }))
  for (const a of alerts) {
    if (!a.since) continue
    const i = 23 - Math.floor((now - a.since) / 3_600_000)
    if (i >= 0 && i < 24 && a.severity !== 'info') bars[i][a.severity] += 1
  }

  return bars
}

export const located = (s: NocSite) => s.lat != null && s.lng != null

/** 서로 떨어진 곳이 둘 이상이면 지도, 한곳이거나 위치가 없으면 서버 보기 */
export function autoView(sites: NocSite[]): 'map' | 'hosts' {
  const spots = groupNear(sites.filter(located).map(s => ({ item: s, p: project(s.lat!, s.lng!) })), 40_000, 40)

  return spots.length >= 2 ? 'map' : 'hosts'
}

/** '3분째' · '2시간째' · '5일째' */
export function forHowLong(since: number, now: number, ko: boolean): string {
  if (!since) return ''
  const min = Math.max(0, Math.floor((now - since) / 60_000))
  const [n, k, e] = min < 60 ? [min, '분', 'min'] : min < 2880 ? [Math.floor(min / 60), '시간', 'h'] : [Math.floor(min / 1440), '일', 'd']
  if (min < 1) return ko ? '방금' : 'just now'

  return ko ? `${n}${k}째` : `for ${n} ${e}`
}
