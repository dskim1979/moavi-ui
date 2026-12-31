// MOAVI VMware 모니터링 — 화면 계산 (화면과 분리, 시험 대상)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import useSWR from 'swr'
import { primedFetch } from '@/lib/moavi/primed'

import { hvKindName } from '@/lib/moavi/hv/kindName'
import type { VmwAlarm, VmwDatastore, VmwHost, VmwMonitor, VmwVm } from '@/lib/moavi/vmware/monitor'

export type { VmwAlarm, VmwDatastore, VmwHost, VmwMonitor, VmwVm }
export type HvKind = 'vmware' | 'xcpng' | 'hyperv' | 'nutanix'
export type HvCaps = { clone: boolean; suspend: boolean; guestOps: boolean; replica: boolean }
export type VmwConn = { id: string; name: string; type?: HvKind; label?: string; capabilities?: HvCaps | null; url?: string; ok: boolean; error?: string; monitor?: VmwMonitor }

/** 하이퍼바이저별 이름 · 로고 · 관리 화면 주소 */
export const HV_META: Record<HvKind, { title: string; logo: string; vmIcon?: string; manager: string; openPath?: (url: string) => string | null }> = {
  vmware: { title: 'VMware vSphere', logo: '/images/esxi-logo.svg', vmIcon: '/images/esxi-vm.svg', manager: 'vCenter', openPath: u => `${u.replace(/\/$/, '')}/ui/` },
  xcpng: { title: 'Citrix XenServer', logo: '/images/xcpng-logo.svg', manager: 'XAPI', openPath: u => u },
  hyperv: { title: 'Hyper-V', logo: '/images/hyperv-logo.svg', manager: 'Hyper-V', openPath: () => null },
  nutanix: { title: 'Nutanix AHV', logo: '/images/nutanix-logo.svg', manager: 'Prism', openPath: u => u },
}
export const HV_KINDS: HvKind[] = ['vmware', 'nutanix', 'hyperv', 'xcpng']
export const kindOf = (c?: Pick<VmwConn, 'type'> | null): HvKind => (c?.type && c.type in HV_META ? c.type : 'vmware')

export const VMW_BLUE = '#1668E3'
export const VMW_ALL_URL = '/api/v1/moavi/hv?partial=1'
/** 뒤에서 새로 읽는 중이면 곧 다시 물음 */
export const hvRefresh = (normalMs: number) => (d?: { refreshing?: boolean }) => (d?.refreshing ? 3000 : normalMs)
/** 'Proxmox 로 이관' 메뉴 → VM 화면이 이관 탭으로 열리게 */
export const VMW_TAB_KEY = 'moavi.vmw.tab'

const fetchJson = async (url: string) => {
  const r = await primedFetch(url)
  if (!r.ok) throw new Error(String(r.status))
  return r.json()
}

/** loading: 아직 한 번도 못 읽은 연결이 있음 (먼저 온 연결은 conns 에 이미 있음)
 *  등록된 VMware · XCP-ng · Hyper-V · Nutanix 연결 전부의 현황 (1분마다) */
export function useVmwareAll(enabled = true) {
  const { data, error, isLoading, mutate } = useSWR<{ data: VmwConn[]; reading?: Array<{ id: string; name: string }>; refreshing?: boolean }>(enabled ? VMW_ALL_URL : null, fetchJson, { refreshInterval: hvRefresh(60_000), revalidateOnFocus: false })
  return { conns: Array.isArray(data?.data) ? data.data : [], error, loading: isLoading || Boolean(data?.reading?.length), reload: mutate }
}

export const pct = (used: number, total: number) => (total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0)

/** 막대 색 — 85% 넘으면 빨강, 70% 넘으면 주황 */
export const usageColor = (p: number) => (p >= 85 ? '#E24B4A' : p >= 70 ? '#EF9F27' : VMW_BLUE)

export type HostState = 'ok' | 'warn' | 'crit' | 'maintenance' | 'off'

export function hostState(h: VmwHost): HostState {
  if (h.maintenance) return 'maintenance'
  if (h.connection !== 'connected' || h.power === 'poweredOff') return h.power === 'standBy' ? 'off' : 'crit'
  if (h.status === 'crit') return 'crit'
  if (h.status === 'warn') return 'warn'
  return 'ok'
}
export const HOST_STATE_COLOR: Record<HostState, string> = { ok: '#1D9E75', warn: '#EF9F27', crit: '#E24B4A', maintenance: '#EF9F27', off: '#9e9e9e' }

/** VM CPU 사용률 — 최대(MHz)가 없으면 vCPU × 호스트 코어 속도로 어림 */
export function vmCpuPct(v: VmwVm, host?: VmwHost) {
  const max = v.cpuMaxMhz || (host && host.cores ? (host.cpuTotalMhz / host.cores) * v.vcpu : 0)
  return pct(v.cpuUsedMhz, max)
}
export const vmMemPct = (v: VmwVm) => pct(v.memUsedMb, v.memMb)

export function fmtBytes(b: number) {
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  let v = Math.max(0, b), i = 0
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++ }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`
}

export function fmtUptime(s: number, ko: boolean) {
  if (!s) return '-'
  const d = Math.floor(s / 86_400), h = Math.floor((s % 86_400) / 3600)
  return ko ? (d ? `${d}일 ${h}시간` : `${h}시간`) : (d ? `${d}d ${h}h` : `${h}h`)
}

/** 클러스터별 호스트 (클러스터 없는 호스트는 null 묶음) */
export function hostsByCluster(m: VmwMonitor): Array<[string | null, VmwHost[]]> {
  const by = new Map<string | null, VmwHost[]>()
  for (const h of m.hosts) by.set(h.cluster, [...(by.get(h.cluster) ?? []), h])
  return [...by.entries()].sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b)))
}

export const vmsOnHost = (m: VmwMonitor, hostMor: string) => m.vms.filter(v => v.host === hostMor)
export const datastoresOfHost = (m: VmwMonitor, hostMor: string) => m.datastores.filter(d => d.hosts.includes(hostMor))
/** 그 호스트와 그 위 VM·데이터스토어에 걸린 경보 */
export function alarmsOfHost(m: VmwMonitor, hostMor: string) {
  const mine = new Set([hostMor, ...vmsOnHost(m, hostMor).map(v => v.mor)])
  return m.alarms.filter(a => mine.has(a.entity))
}

export type VmwTotals = { conns: number; hosts: number; hostsDown: number; vms: number; vmsOn: number; cpuUsed: number; cpuTotal: number; memUsed: number; memTotal: number; dsUsed: number; dsTotal: number; alarms: number; alarmsRed: number; kinds: HvKindCount[] }
/** 종류별 대수 — 카드에 마우스를 올리면 나옴 */
export type HvKindCount = { name: string; hosts: number; vms: number; vmsOn: number }

/** 홈 대시보드 합계용 */
export function vmwareTotals(conns: VmwConn[]): VmwTotals {
  const t: VmwTotals = { conns: 0, hosts: 0, hostsDown: 0, vms: 0, vmsOn: 0, cpuUsed: 0, cpuTotal: 0, memUsed: 0, memTotal: 0, dsUsed: 0, dsTotal: 0, alarms: 0, alarmsRed: 0, kinds: [] }
  for (const c of [...conns].sort((a, b) => HV_KINDS.indexOf(kindOf(a)) - HV_KINDS.indexOf(kindOf(b)))) {
    if (!c.monitor) continue
    const m = c.monitor
    t.conns++
    t.hosts += m.hosts.length
    t.hostsDown += m.hosts.filter(h => hostState(h) === 'crit').length
    // 템플릿은 VM 으로 세지 않음 — 관제 화면(lib/moavi/noc/model.ts externalSite)과 같은 기준
    const vms = m.vms.filter(v => !(v as { template?: boolean }).template)
    const on = vms.filter(v => v.power === 'poweredOn' || /^running$/i.test(v.power ?? '')).length
    t.vms += vms.length
    t.vmsOn += on
    const name = hvKindName(c)
    let k = t.kinds.find(x => x.name === name)
    if (!k) t.kinds.push(k = { name, hosts: 0, vms: 0, vmsOn: 0 })
    k.hosts += m.hosts.length; k.vms += vms.length; k.vmsOn += on
    for (const h of m.hosts) if (!h.maintenance && h.connection === 'connected') { t.cpuUsed += h.cpuUsedMhz; t.cpuTotal += h.cpuTotalMhz; t.memUsed += h.memUsedBytes; t.memTotal += h.memTotalBytes }
    // 여러 호스트가 같은 데이터스토어를 보므로 한 번씩만
    for (const d of m.datastores) { t.dsUsed += d.capacity - d.free; t.dsTotal += d.capacity }
    t.alarms += m.alarms.length
    t.alarmsRed += m.alarms.filter(a => a.status === 'red').length
  }
  return t
}

/** vCenter·Hyper-V·Nutanix·XCP-ng 경보 → MOAVI 알림 표의 행 (원래 경보 화면과 같은 모양)
 *  확인·삭제는 MOAVI 안에서만 기록 (api/v1/moavi/hv/alarms) — 관리 서버의 경보는 그대로. 삭제한 경보는 행에서 빠짐 */
export const VMW_ALERT_PREFIX = 'vmw-'
export const isVmwareAlertId = (id: unknown) => typeof id === 'string' && id.startsWith(VMW_ALERT_PREFIX)
export const HV_ALARMS_URL = '/api/v1/moavi/hv/alarms'

/** 확인·삭제 요청에 보낼 내용 — rows: vmwareAlertRows(…, true) 의 행 */
export function hvAlarmItems(rows: any[], ids: unknown[]) {
  const want = new Set(ids.map(String))
  return rows.filter(r => want.has(r.id)).map(r => ({ id: r.id, since: r._moaviSince, connectionId: r.connection_id, name: r.resource, severity: r.severity, message: r.message }))
}

/** 확인(ack)·확인 취소(unack)·삭제(delete)·삭제 되돌리기(restore) — 바뀐 건수, 실패면 오류 */
export async function postHvAlarmAction(action: 'ack' | 'unack' | 'delete' | 'restore', items: ReturnType<typeof hvAlarmItems>) {
  if (!items.length) return 0
  const res = await fetch(`${HV_ALARMS_URL}?action=${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items }) })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j?.error || `HTTP ${res.status}`)
  return Number(j?.count) || 0
}

/** vCenter 기본 경보 이름(영문) → 한국어. 목록에 없는 이름(사용자 정의 경보 등)은 원래 이름 그대로 */
const VC_ALARM_KO: Record<string, string> = {
  'Datastore usage on disk': '데이터스토어 디스크 사용률',
  'Host CPU usage': '호스트 CPU 사용률',
  'Host memory usage': '호스트 메모리 사용률',
  'Virtual machine CPU usage': 'VM CPU 사용률',
  'Virtual machine memory usage': 'VM 메모리 사용률',
  'Host connection and power state': '호스트 연결·전원 상태',
  'Host connection failure': '호스트 연결 실패',
  'Cannot connect to storage': '스토리지에 연결할 수 없음',
  'Network connectivity lost': '네트워크 연결 끊김',
  'Network uplink redundancy lost': '네트워크 업링크 이중화 끊김',
  'Network uplink redundancy degraded': '네트워크 업링크 이중화 저하',
  'Host error': '호스트 오류',
  'Virtual machine error': 'VM 오류',
  'Host hardware power status': '호스트 하드웨어 전원 상태',
  'Host hardware temperature status': '호스트 하드웨어 온도 상태',
  'Host hardware fan status': '호스트 하드웨어 팬 상태',
  'Host hardware voltage': '호스트 하드웨어 전압',
  'Host hardware system board status': '호스트 시스템 보드 상태',
  'Host memory status': '호스트 메모리 상태',
  'Host processor status': '호스트 프로세서 상태',
  'Host storage status': '호스트 스토리지 상태',
  'Host battery status': '호스트 배터리 상태',
  'Status of other host hardware objects': '기타 호스트 하드웨어 상태',
  'Host IPMI System Event Log status': '호스트 IPMI 이벤트 로그 상태',
  'Host Baseboard Management Controller status': '호스트 BMC 상태',
  'Health status changed alarm': '상태 점검 결과 변경',
  'Certificate Status': '인증서 상태',
  'License inventory monitoring': '라이선스 사용 현황',
  'License error': '라이선스 오류',
  'vSphere HA host status': 'vSphere HA 호스트 상태',
  'vSphere HA failover in progress': 'vSphere HA 장애 조치 진행 중',
  'vSphere HA virtual machine failover failed': 'vSphere HA VM 장애 조치 실패',
  'Insufficient vSphere HA failover resources': 'vSphere HA 장애 조치 자원 부족',
  'vSphere HA virtual machine monitoring error': 'vSphere HA VM 감시 오류',
  'Thin-provisioned volume capacity threshold exceeded': '씬 프로비저닝 볼륨 용량 임계 초과',
  'Datastore cluster is out of space': '데이터스토어 클러스터 공간 부족',
  'Virtual machine Consolidation Needed status': 'VM 스냅숏 통합 필요',
  'Migration error': '마이그레이션 오류',
  'Host service console swap rates': '호스트 스왑 비율',
  'Timed out starting Secondary VM': '보조 VM 시작 시간 초과',
  'No compatible host for Secondary VM': '보조 VM 을 둘 호환 호스트 없음',
}
const vcAlarmName = (name: string, ko: boolean) => (ko && VC_ALARM_KO[name.trim()]) || name

export function vmwareAlertRows(conns: VmwConn[], withDeleted = false, ko = false) {
  return conns.flatMap(c => (c.monitor?.alarms ?? []).filter(a => withDeleted || !a.moaviDeleted).map(a => ({
    id: `${VMW_ALERT_PREFIX}${c.id}-${a.key}`,
    _moaviSince: a.time || '',
    _moaviDeleted: a.moaviDeleted ?? null,
    _moaviKind: kindOf(c),
    acknowledged_by: a.moaviAck?.by,
    acknowledged_at: a.moaviAck?.at,
    connection_id: c.id,
    type: 'vmware',
    severity: a.status === 'red' ? 'critical' : 'warning',
    status: a.acknowledged || a.moaviAck ? 'acknowledged' : 'active',
    resource: a.entityName,
    resource_type: a.entityType === 'HostSystem' ? 'node' : a.entityType === 'VirtualMachine' ? 'vm' : 'storage',
    resource_name: c.name,
    message: `${kindOf(c) === 'vmware' ? vcAlarmName(a.name, ko) : a.name} (${HV_META[kindOf(c)].manager} · ${a.entityName})`,
    current_value: 0,
    threshold: 0,
    unit: '',
    occurrences: 1,
    first_seen_at: a.time || c.monitor!.fetchedAt,
    last_seen_at: c.monitor!.fetchedAt,
    _moaviVmware: true,
  })))
}

/** 홈 대시보드 숫자 카드용 — VMware 연결이 없으면 null */
/** 대시보드 카드의 한 줄 — Proxmox 와 그 외(VMware · Hyper-V · Nutanix · XCP-ng)를 나눠 적음. 아직 읽는 중이면 그렇다고 적음 */
export const otherHvText = (ko: boolean, proxmox: string | number, other: string | number | null, reading = false) =>
  `Proxmox ${proxmox} · ${ko ? '그 외' : 'Other'} ${[other, other === null || reading ? (ko ? '읽는 중' : 'loading') : null].filter(v => v !== null).join(' · ')}`

/** 다른 하이퍼바이저 자료를 아직 받는 중 (관리 서버가 느리면 십여 초) */
export const useVmwareReading = () => useVmwareAll().loading

export function useVmwareTotals(): VmwTotals | null {
  const { conns } = useVmwareAll()
  if (!conns.some(c => c.monitor)) return null
  return vmwareTotals(conns)
}
