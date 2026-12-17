// MOAVI 다른 하이퍼바이저 통합 — Nutanix AHV 제공자 (Prism Element REST: v2.0 기본, 사용률은 v1)
//  현황: 클러스터 · 호스트 · VM(+NGT) · 스토리지 컨테이너(=데이터스토어) · 안 풀린 경보 — 하나씩 따로 읽어 하나가 실패해도 나머지는 보임
//  작업: 전원 · 스냅샷(만들기·되돌리기·지우기) · 복제 — v2 가 돌려주는 task 를 90초까지 기다림
//  VM·호스트 mor 는 Prism uuid 그대로 (nutanix/[id]/vms 의 vmid 와 같음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { decryptSecret } from '@/lib/crypto/secret'

import type { VmwAlarm, VmwDatastore, VmwHost, VmwMonitor, VmwVm } from '../vmware/monitor'
import { VmwareActionError, type ActionInput, type VmSnapshot } from '../vmware/actions'
import { credsOf, type HvConnRow, type HvProvider } from './types'

const V2 = '/PrismGateway/services/rest/v2.0'
const V1 = '/PrismGateway/services/rest/v1'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TASK_WAIT_MS = 90_000

/** Prism 이 돌려준 HTTP 오류 (상태 코드 + Prism 의 말) */
export class NutanixHttpError extends Error {
  constructor(message: string, readonly status: number, readonly detail: string) { super(message) }
}

type Ctx = { base: string; auth: string; insecureTLS: boolean }

function ctxOf(conn: HvConnRow): Ctx {
  const { user, password } = credsOf(conn.apiTokenEnc, decryptSecret, 'admin')
  return { base: conn.baseUrl.replace(/\/$/, ''), auth: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`, insecureTLS: conn.insecureTLS }
}

/** Prism 오류 본문에서 사람이 읽을 말 */
function prismMessage(text: string): string {
  try {
    const j = JSON.parse(text)
    return String(j?.message ?? j?.detailed_message ?? j?.error_detail ?? j?.message_list?.[0]?.message ?? j?.error ?? text).slice(0, 500)
  } catch {
    return text.slice(0, 500)
  }
}

/** REST 한 번 — Basic 인증, 압축 끔, 공용 TLS 확인(등록 CA·고정 지문), 30초 */
async function req(c: Ctx, method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<any> {
  const opts: Record<string, any> = {
    method,
    headers: { Authorization: c.auth, 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Encoding': 'identity' },
    signal: AbortSignal.timeout(30_000),
  }
  if (body !== undefined) opts.body = JSON.stringify(body)
  opts.dispatcher = (await import('@/lib/moavi/peertls/agents')).trustAgent() // 국가용 ③ — 공용 TLS 확인 (등록 CA·고정 지문)
  const res = await fetch(`${c.base}${path}`, opts)
  const text = await res.text().catch(() => '')
  if (!res.ok) {
    const detail = prismMessage(text)
    throw new NutanixHttpError(`Nutanix ${method} ${path.split('?')[0]}: ${res.status} ${detail}`, res.status, detail)
  }
  if (!text) return {}
  try { return JSON.parse(text) } catch { return {} }
}

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v))
const ents = (j: any): any[] => (Array.isArray(j?.entities) ? j.entities : [])

/** 전원 상태 → VMware 모양 */
export function powerOf(s: unknown): string {
  const p = str(s).toUpperCase()
  if (p === 'ON' || p === 'POWERED_ON') return 'poweredOn'
  if (p === 'OFF' || p === 'POWERED_OFF') return 'poweredOff'
  if (/SUSPEND|PAUS/.test(p)) return 'suspended'
  return 'unknown'
}

function toHost(h: any, cluster: string | null): VmwHost {
  const cores = num(h.num_cpu_cores)
  const cpuTotalMhz = num(h.cpu_capacity_in_hz) > 0 ? num(h.cpu_capacity_in_hz) / 1e6 : cores * 1000
  const memTotalBytes = num(h.memory_capacity_in_bytes)
  const st = h.stats ?? {}
  const state = str(h.state).toUpperCase()
  const hvState = str(h.hypervisor_state)
  const down = /OFFLINE|DOWN|UNREACHABLE|DISCONNECT|DETACH/.test(state) || /Disconnect|Unreachable|Down/i.test(hvState)
  const maintenance = h.host_in_maintenance_mode === true || h.host_maintenance_mode === true || /MAINTENANCE/.test(state) || /Maintenance/i.test(hvState)
  const boot = num(h.boot_time_in_usecs)
  const model = str(h.block_model_name)
  return {
    mor: str(h.uuid),
    name: str(h.name) || str(h.uuid),
    cluster,
    connection: down ? 'notResponding' : 'connected',
    power: down ? 'unknown' : 'poweredOn',
    maintenance,
    status: down ? 'crit' : h.is_degraded === true ? 'warn' : state && state !== 'NORMAL' && !maintenance ? 'warn' : 'ok',
    cpuUsedMhz: Math.round((num(st.hypervisor_cpu_usage_ppm) / 1e6) * cpuTotalMhz),
    cpuTotalMhz,
    cores,
    memUsedBytes: (num(st.hypervisor_memory_usage_ppm) / 1e6) * memTotalBytes,
    memTotalBytes,
    uptimeS: boot > 0 ? Math.max(0, Math.round(Date.now() / 1000 - boot / 1e6)) : 0,
    vendor: /^NX/i.test(model) ? 'Nutanix' : '',
    model,
    product: str(h.hypervisor_full_name) || (h.hypervisor_version ? `AHV ${str(h.hypervisor_version)}` : 'Nutanix AHV'),
  }
}

/** NGT → tools (켜져 있고 통신되면 running, 꺼진 VM·끊긴 NGT 는 notRunning, 정보 없으면 '') */
function toolsOf(v1: any, power: string): string {
  const ngt = v1?.nutanixGuestTools ?? v1?.nutanix_guest_tools
  if (!ngt || typeof ngt !== 'object') return ''
  const enabled = ngt.enabled === true || str(ngt.state).toUpperCase() === 'ENABLED'
  if (!enabled) return ''
  if (power !== 'poweredOn') return 'guestToolsNotRunning'
  const link = ngt.communicationLinkActive ?? ngt.communication_link_active ?? ngt.is_reachable
  if (link === false) return 'guestToolsNotRunning'
  return link === true || ngt.installedVersion || ngt.installed_version ? 'guestToolsRunning' : 'guestToolsNotRunning'
}

/** v2 설정 + v1 사용률을 uuid 로 합침 (CVM 은 뺌) */
function toVms(v2: any[], v1: any[], hostMhzPerCore: Map<string, number>, defaultMhz: number): VmwVm[] {
  const v1By = new Map<string, any>(v1.map(v => [str(v.uuid), v]))
  const v2By = new Map<string, any>(v2.map(v => [str(v.uuid), v]))
  const ids = [...new Set([...v2By.keys(), ...v1By.keys()])].filter(id => id && v1By.get(id)?.controllerVm !== true && v2By.get(id)?.is_controller_vm !== true)
  return ids.map(id => {
    const a = v2By.get(id) ?? {}
    const b = v1By.get(id) ?? {}
    const host = str(a.host_uuid || b.hostUuid)
    const vcpu = num(a.num_vcpus) * Math.max(1, num(a.num_cores_per_vcpu)) || num(b.numVCpus)
    const memMb = num(a.memory_mb) || Math.round(num(b.memoryCapacityInBytes) / 1048576)
    const power = powerOf(a.power_state || b.powerState)
    const cpuMaxMhz = vcpu * (hostMhzPerCore.get(host) ?? defaultMhz)
    const st = b.stats ?? {}
    const memPpm = num(st['guest.memory_usage_ppm'] ?? st.memory_usage_ppm ?? st.hypervisor_memory_usage_ppm)
    const disks = (Array.isArray(a.vm_disk_info) ? a.vm_disk_info : []).filter((d: any) => d?.is_cdrom !== true)
    const nicsV2 = Array.isArray(a.vm_nics) ? a.vm_nics : []
    const ips: string[] = Array.isArray(b.ipAddresses) && b.ipAddresses.length ? b.ipAddresses.map(str) : nicsV2.map((n: any) => str(n?.ip_address || n?.requested_ip_address)).filter(Boolean)
    const provisioned = disks.reduce((s: number, d: any) => s + num(d.size), 0) || num(b.diskCapacityInBytes)
    const usage = b.usageStats ?? {}
    return {
      mor: id,
      name: str(a.name || b.vmName) || id,
      host,
      power,
      cpuUsedMhz: power === 'poweredOn' ? Math.round((num(st.hypervisor_cpu_usage_ppm) / 1e6) * cpuMaxMhz) : 0,
      cpuMaxMhz,
      memUsedMb: power === 'poweredOn' ? Math.round((memPpm / 1e6) * memMb) : 0,
      memMb,
      vcpu,
      uptimeS: 0,
      guestOs: str(b.guestOperatingSystem),
      ip: ips[0] ?? '',
      tools: toolsOf(b, power),
      committed: num(usage['storage.usage_bytes'] ?? st.controller_user_bytes) || provisioned,
      provisioned,
      disks: disks.length || (Array.isArray(b.nutanixVirtualDisks) ? b.nutanixVirtualDisks.length : 0),
      nics: nicsV2.length || num(b.numNetworkAdapters),
      datastores: [...new Set<string>(disks.map((d: any) => str(d.storage_container_uuid)).filter(Boolean))],
    }
  }).sort((x, y) => x.name.localeCompare(y.name))
}

function toDatastore(c: any, hostIds: string[]): VmwDatastore {
  const u = c.usage_stats ?? {}
  const used = num(u['storage.usage_bytes'])
  const capacity = num(u['storage.capacity_bytes']) || num(c.max_capacity)
  const free = u['storage.free_bytes'] != null ? num(u['storage.free_bytes']) : Math.max(0, capacity - used)
  return { mor: str(c.storage_container_uuid), name: str(c.name) || str(c.storage_container_uuid), type: 'NutanixContainer', capacity, free, accessible: true, hosts: hostIds }
}

const ENTITY_TYPE: Record<string, string> = { vm: 'VirtualMachine', host: 'HostSystem', storage_container: 'Datastore', cluster: 'ClusterComputeResource', disk: 'HostSystem' }

/** 경보 제목의 {변수} 를 context 값으로 채움 */
function fillTitle(title: string, a: any): string {
  const keys: unknown[] = Array.isArray(a.context_types) ? a.context_types : []
  const vals: unknown[] = Array.isArray(a.context_values) ? a.context_values : []
  const ctx = new Map(keys.map((k, i) => [str(k), str(vals[i])]))
  return title.replace(/\{([A-Za-z0-9_]+)\}/g, (m, k) => ctx.get(k) ?? m)
}

function toAlarms(list: any[], nameOf: Map<string, string>, clusterName: string): VmwAlarm[] {
  const out: VmwAlarm[] = []
  for (const a of list) {
    const sev = str(a.severity)
    const status = sev === 'kCritical' ? 'red' : sev === 'kWarning' ? 'yellow' : null
    if (!status) continue
    const ent = (Array.isArray(a.affected_entities) ? a.affected_entities : [])[0] ?? {}
    const kind = str(ent.entity_type).toLowerCase()
    const entity = str(ent.uuid || ent.id)
    const keys: unknown[] = Array.isArray(a.context_types) ? a.context_types : []
    const vals: unknown[] = Array.isArray(a.context_values) ? a.context_values : []
    const ctxName = ['vm_name', 'host_name', 'container_name', 'cluster_name', 'entity_name'].map(k => keys.findIndex(x => str(x) === k)).filter(i => i >= 0).map(i => str(vals[i]))[0]
    const alarm = str(a.alert_type_uuid || a.id)
    const titled = fillTitle(str(a.alert_title), a)
    const msg = fillTitle(str(a.message), a)
    out.push({
      key: str(a.id) || `${alarm}.${entity}`,
      entityType: ENTITY_TYPE[kind] ?? (kind || 'ClusterComputeResource'),
      entity,
      entityName: str(ent.entity_name) || nameOf.get(entity) || ctxName || (kind === 'cluster' || !entity ? clusterName : entity),
      alarm,
      name: titled || msg || alarm,
      status,
      time: num(a.created_time_stamp_in_usecs) > 0 ? new Date(num(a.created_time_stamp_in_usecs) / 1000).toISOString() : '',
      acknowledged: a.acknowledged === true,
    })
  }
  return out.sort((x, y) => (x.status === y.status ? y.time.localeCompare(x.time) : x.status === 'red' ? -1 : 1))
}

/** v1 /vms 전부 (쪽 나눔) */
async function v1Vms(c: Ctx): Promise<any[]> {
  const out: any[] = []
  for (let page = 1; page <= 20; page++) {
    const j = await req(c, 'GET', `${V1}/vms?count=500&page=${page}`)
    const e = ents(j)
    out.push(...e)
    const total = num(j?.metadata?.grandTotalEntities ?? j?.metadata?.totalEntities)
    if (e.length < 500 || (total && out.length >= total)) break
  }
  return out
}

const settle = async <T>(p: Promise<T>): Promise<{ ok: true; v: T } | { ok: false; e: unknown }> => {
  try { return { ok: true, v: await p } } catch (e) { return { ok: false, e } }
}

/** 연결 하나의 현황 */
export async function readNutanixMonitor(conn: HvConnRow): Promise<VmwMonitor> {
  const c = ctxOf(conn)
  const [cluster, hostsR, v2VmsR, v1VmsR, ctrR, alertR] = await Promise.all([
    settle(req(c, 'GET', `${V2}/cluster`)),
    settle(req(c, 'GET', `${V2}/hosts`).then(ents)),
    settle(req(c, 'GET', `${V2}/vms?include_vm_disk_config=true&include_vm_nic_config=true`).then(ents)),
    settle(v1Vms(c)),
    settle(req(c, 'GET', `${V2}/storage_containers`).then(ents)),
    settle(req(c, 'GET', `${V2}/alerts?resolved=false&count=500`).then(ents)),
  ])
  // 인증 실패 등 모두 안 되면 화면이 오류를 보이도록 던짐
  if (!cluster.ok && !hostsR.ok && !v2VmsR.ok && !v1VmsR.ok) throw authError((hostsR as { e: unknown }).e, false)

  const clusterName = cluster.ok ? str(cluster.v?.name) : ''
  const hosts = (hostsR.ok ? hostsR.v : []).map(h => toHost(h, clusterName || null)).sort((a, b) => a.name.localeCompare(b.name))
  const perCore = new Map(hosts.filter(h => h.cores > 0).map(h => [h.mor, h.cpuTotalMhz / h.cores]))
  const avg = perCore.size ? [...perCore.values()].reduce((s, v) => s + v, 0) / perCore.size : 1000
  const vms = toVms(v2VmsR.ok ? v2VmsR.v : [], v1VmsR.ok ? v1VmsR.v : [], perCore, avg)
  const hostIds = hosts.map(h => h.mor)
  const datastores = (ctrR.ok ? ctrR.v : []).map(x => toDatastore(x, hostIds)).sort((a, b) => a.name.localeCompare(b.name))
  const nameOf = new Map<string, string>([...hosts.map(h => [h.mor, h.name] as const), ...vms.map(v => [v.mor, v.name] as const), ...datastores.map(d => [d.mor, d.name] as const)])
  const alarms = toAlarms(alertR.ok ? alertR.v : [], nameOf, clusterName)
  // 호스트에 걸린 경보는 상태에도 반영
  for (const h of hosts) {
    const mine = alarms.filter(a => a.entity === h.mor && !a.acknowledged)
    if (mine.some(a => a.status === 'red')) h.status = 'crit'
    else if (mine.length && h.status === 'ok') h.status = 'warn'
  }
  return { isVcenter: true, version: cluster.ok ? str(cluster.v?.version) : '', hosts, vms, datastores, alarms, fetchedAt: new Date().toISOString() }
}

/** HTTP·Prism 오류 → 알아듣는 말 */
function authError(e: unknown, en: boolean): Error {
  if (e instanceof NutanixHttpError && (e.status === 401 || e.status === 403)) {
    return new VmwareActionError(e.status === 401
      ? (en ? 'Prism rejected the account of this connection (wrong user or password).' : 'Prism 이 이 연결의 계정을 거절했습니다 (아이디·비밀번호 확인).')
      : (en ? 'The Prism account of this connection has no permission for this.' : '이 연결에 등록된 Prism 계정에 이 작업 권한이 없습니다.'), 'fault')
  }
  return e instanceof Error ? e : new Error(String(e))
}

const STATE_RE = /invalid[\s_]*(vm[\s_]*)?state|kInvalidVmState|InvalidState|power state|not allowed in (the )?current state|already (powered|on|off)/i

/** 작업 오류 → VmwareActionError */
export function toActionError(e: unknown, en: boolean): VmwareActionError {
  if (e instanceof VmwareActionError) return e
  if (e instanceof NutanixHttpError) {
    if (e.status === 401 || e.status === 403) return authError(e, en) as VmwareActionError
    if (e.status === 409 || STATE_RE.test(e.detail)) return new VmwareActionError(en ? 'The VM is not in a state that allows this.' : '지금 VM 상태에서는 할 수 없는 작업입니다.', 'state')
    if (e.status === 404) return new VmwareActionError(en ? 'Prism could not find that VM or snapshot.' : 'Prism 에서 그 VM 또는 스냅샷을 찾지 못했습니다.', 'fault')
    return new VmwareActionError(e.detail || e.message, 'fault')
  }
  if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) return new VmwareActionError(en ? 'Prism did not answer in time.' : 'Prism 이 제때 응답하지 않았습니다.', 'timeout')
  return new VmwareActionError(String((e as Error)?.message ?? e), 'fault')
}

/** v2 task 끝날 때까지 — 실패는 알아듣게, 시간이 다 되면 'running' */
async function waitTask(c: Ctx, task: string, en: boolean): Promise<'done' | 'running'> {
  if (!UUID.test(task)) return 'running'
  const until = Date.now() + TASK_WAIT_MS
  for (;;) {
    const t = await req(c, 'GET', `${V2}/tasks/${task}`)
    const s = str(t?.progress_status).toLowerCase()
    if (s === 'succeeded') return 'done'
    if (s === 'failed' || s === 'aborted') {
      const detail = str(t?.meta_response?.error_detail || t?.meta_response?.error_code || t?.message) || 'Nutanix task failed'
      if (STATE_RE.test(detail)) throw new VmwareActionError(en ? 'The VM is not in a state that allows this.' : '지금 VM 상태에서는 할 수 없는 작업입니다.', 'state')
      throw new VmwareActionError(detail, 'fault')
    }
    if (Date.now() >= until) return 'running'
    await new Promise(r => setTimeout(r, 1500))
  }
}

const taskOf = (j: any): string => str(j?.task_uuid ?? j?.taskUuid)

const TRANSITION: Partial<Record<ActionInput['action'], string>> = {
  powerOn: 'ON', shutdownGuest: 'ACPI_SHUTDOWN', rebootGuest: 'ACPI_REBOOT', suspend: 'SUSPEND', powerOff: 'OFF', reset: 'RESET',
}

/** VM 작업 하나 — 'done'(끝남) · 'running'(Prism 에서 아직 진행 중) */
export async function runNutanixAction(conn: HvConnRow, vm: string, input: ActionInput, en: boolean): Promise<'done' | 'running'> {
  if (!UUID.test(vm)) throw new VmwareActionError('bad vm id', 'input')
  const c = ctxOf(conn)
  const name = (input.name ?? '').trim().slice(0, 80)
  const snap = input.snapshot ?? ''
  try {
    const transition = TRANSITION[input.action]
    let j: any
    if (transition) {
      j = await req(c, 'POST', `${V2}/vms/${vm}/set_power_state`, { transition })
    } else {
      switch (input.action) {
        case 'snapshot':
          if (!name) throw new VmwareActionError(en ? 'Enter a snapshot name.' : '스냅샷 이름을 넣으세요.', 'input')
          j = await req(c, 'POST', `${V2}/snapshots`, { snapshot_specs: [{ vm_uuid: vm, snapshot_name: name }] })
          break
        case 'revertSnapshot':
          if (!UUID.test(snap)) throw new VmwareActionError('bad snapshot id', 'input')
          j = await req(c, 'POST', `${V2}/vms/${vm}/restore`, { snapshot_uuid: snap, restore_network_configuration: true })
          break
        case 'removeSnapshot':
          if (!UUID.test(snap)) throw new VmwareActionError('bad snapshot id', 'input')
          j = await req(c, 'DELETE', `${V2}/snapshots/${snap}`)
          break
        case 'clone':
          if (!name) throw new VmwareActionError(en ? 'Enter a name for the clone.' : '복제본 이름을 넣으세요.', 'input')
          j = await req(c, 'POST', `${V2}/vms/${vm}/clone`, { spec_list: [{ name }] })
          break
        default:
          throw new VmwareActionError('unknown action', 'input')
      }
    }
    const t = taskOf(j)
    return t ? await waitTask(c, t, en) : 'done'
  } catch (e) {
    throw toActionError(e, en)
  }
}

/** VM 의 스냅샷 (Nutanix 는 트리가 아니라 평평한 목록 — 깊이 0, 현재 표시 없음) */
export async function listNutanixSnapshots(conn: HvConnRow, vm: string): Promise<VmSnapshot[]> {
  if (!UUID.test(vm)) throw new VmwareActionError('bad vm id', 'input')
  const c = ctxOf(conn)
  try {
    const list = ents(await req(c, 'GET', `${V2}/snapshots?vm_uuid=${vm}`)).filter(s => !s.vm_uuid || str(s.vm_uuid) === vm)
    return list.map(s => ({
      mor: str(s.uuid),
      name: str(s.snapshot_name) || str(s.uuid),
      description: '',
      created: num(s.created_time) > 0 ? new Date(num(s.created_time) / 1000).toISOString() : '',
      current: false,
      depth: 0,
    })).sort((a, b) => a.created.localeCompare(b.created))
  } catch (e) {
    throw toActionError(e, false)
  }
}

export const nutanixProvider: HvProvider = {
  kind: 'nutanix',
  label: 'Nutanix AHV',
  capabilities: { clone: true, suspend: true, guestOps: true, replica: false },
  monitor: conn => readNutanixMonitor(conn),
  snapshots: (conn, vmId) => listNutanixSnapshots(conn, vmId),
  action: (conn, vmId, input, en) => runNutanixAction(conn, vmId, input, en),
}
