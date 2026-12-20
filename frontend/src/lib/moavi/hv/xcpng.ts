// MOAVI 다른 하이퍼바이저 통합 — XCP-ng 제공자 (풀 마스터 XAPI 직접 연결)
//  현황: host · host_metrics · VM · VM_metrics · VM_guest_metrics · SR · PBD · VBD · VDI 를 한 번에 읽고, CPU·메모리 사용량은 호스트마다 rrd_updates
//  CPU 는 MHz 대신 '코어 × 1000' 눈금 (화면은 used/total 비율만 씀). 경보는 지난 24시간 XAPI 메시지 중 우선순위 1(빨강)·2(노랑)
//  작업: 전원 · 게스트 종료/재시작 · 일시 정지 · 스냅샷 · 되돌리기 · 지우기 · XCP-ng 안 복제 (Xen Orchestra 연결은 XAPI 가 없어 안 됨)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { decryptSecret } from '@/lib/crypto/secret'
import { fetchWithInsecureTLS } from '@/lib/http/insecure-fetch'
import { XAPI_NULL_REF, XapiError, xapiCall, xapiDestroySnapshot, xapiLogin, xapiLogout, type XapiSession } from '@/lib/xcpng/xapi-client'
import type { VmwAlarm, VmwDatastore, VmwHost, VmwMonitor, VmwVm } from '../vmware/monitor'
import { VmwareActionError, type ActionInput, type VmSnapshot } from '../vmware/actions'
import { credsOf, type HvConnRow, type HvProvider } from './types'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const REF = /^OpaqueRef:[0-9a-fA-F-]{1,64}$/
const MIB = 1024 * 1024
/** CPU 눈금: 코어 하나 = 1000 */
const CORE = 1000

type Rec = Record<string, any>
type Recs = Record<string, Rec>

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const isRef = (r: unknown): r is string => typeof r === 'string' && r !== '' && r !== XAPI_NULL_REF

/** XAPI 날짜 ('20261204T01:02:03Z' · '2026-12-04T01:02:03Z') → ms, 없거나 1970 이면 0 */
export function xapiTime(v: unknown): number {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})T(\d{2}):?(\d{2}):?(\d{2})/.exec(String(v ?? ''))
  if (!m) return 0
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])
  return t > 86_400_000 ? t : 0
}
const xapiDate = (ms: number) => new Date(ms).toISOString().replace(/[-]|\.\d{3}/g, '')

/** VM_guest_metrics.networks → 첫 IPv4 ('0/ip', '0/ipv4/0' …) */
export function firstIpv4(networks: Record<string, string> | undefined): string {
  const keys = Object.keys(networks ?? {}).sort()
  for (const k of keys) {
    const v = String(networks![k] ?? '')
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v) && !v.startsWith('127.') && !v.startsWith('169.254.')) return v
  }
  return ''
}

/** rrd_updates XML → 열 이름(AVERAGE:vm:<uuid>:cpu0 …)마다 평균 (NaN 줄은 뺌) */
export function parseRrdUpdates(xml: string): Map<string, number> {
  const legend = [...(/<legend>([\s\S]*?)<\/legend>/.exec(xml)?.[1] ?? '').matchAll(/<entry>([^<]+)<\/entry>/g)].map(m => m[1].trim())
  const sum = new Array<number>(legend.length).fill(0), cnt = new Array<number>(legend.length).fill(0)
  for (const row of xml.matchAll(/<row>([\s\S]*?)<\/row>/g)) {
    const vals = [...row[1].matchAll(/<v>([^<]*)<\/v>/g)].map(m => Number(m[1]))
    vals.forEach((v, i) => { if (i < legend.length && Number.isFinite(v)) { sum[i] += v; cnt[i]++ } })
  }
  const out = new Map<string, number>()
  legend.forEach((k, i) => { if (cnt[i]) out.set(k, sum[i] / cnt[i]) })
  return out
}

/** 호스트 하나의 rrd_updates (호스트와 그 위에서 도는 VM) — 실패하면 빈 값 */
async function readRrd(s: XapiSession, baseUrl: string): Promise<Map<string, number>> {
  try {
    const start = Math.floor(Date.now() / 1000) - 120
    const res = await fetchWithInsecureTLS(`${baseUrl}/rrd_updates?start=${start}&cf=AVERAGE&host=true&session_id=${encodeURIComponent(s.ref)}`, {
      method: 'GET', signal: AbortSignal.timeout(10_000), insecureTLS: s.insecureTLS,
    })
    if (!res.ok) return new Map()
    return parseRrdUpdates(await res.text())
  } catch {
    return new Map()
  }
}

/** rrd 에서 'AVERAGE:vm:<uuid>:cpu0..N' 평균 (0~1), 없으면 null */
function vmCpu(rrd: Map<string, number>, uuid: string): number | null {
  const pre = `AVERAGE:vm:${uuid}:cpu`
  const vals = [...rrd.entries()].filter(([k]) => k.startsWith(pre) && /^\d+$/.test(k.slice(pre.length))).map(([, v]) => v)
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null
}

const POWER: Record<string, string> = { Running: 'poweredOn', Halted: 'poweredOff', Suspended: 'suspended', Paused: 'suspended' }
const ENTITY: Record<string, string> = { Host: 'HostSystem', VM: 'VirtualMachine', SR: 'Datastore' }
const SKIP_SR = new Set(['iso', 'udev'])

/** 메시지 이름 'HA_HOST_FAILED' → 'HA host failed' */
const prettyName = (n: string) => {
  const t = n.replace(/_/g, ' ').toLowerCase()
  return t.replace(/^\w/, c => c.toUpperCase()).replace(/\b(ha|vm|sr|cpu|vdi|pbd|pif|ntp|tls|dns|ip)\b/gi, w => w.toUpperCase())
}

export type XapiRecords = {
  pools: Recs; hosts: Recs; hostMetrics: Recs; hostCpus: Recs; vms: Recs; vmMetrics: Recs; guestMetrics: Recs
  srs: Recs; pbds: Recs; vbds: Recs; vdis: Recs; messages: Recs
}

/** XAPI 레코드 + rrd 값 → VmwMonitor 모양 (시험하기 쉽게 따로) */
export function buildMonitor(r: XapiRecords, rrd: Map<string, number>, version: string, now = Date.now()): VmwMonitor {
  const pool = Object.values(r.pools)[0] ?? {}
  const poolName = String(pool.name_label ?? '').trim() || null
  const hostUuid = (ref: unknown) => (isRef(ref) ? r.hosts[ref]?.uuid : undefined) ?? ''
  const hostEntries = Object.entries(r.hosts)

  // 지난 24시간 메시지 → 경보 (먼저 만들어 상태에 씀)
  const nameByUuid = new Map<string, string>()
  for (const h of Object.values(r.hosts)) nameByUuid.set(h.uuid, h.name_label || h.uuid)
  for (const v of Object.values(r.vms)) nameByUuid.set(v.uuid, v.name_label || v.uuid)
  for (const sr of Object.values(r.srs)) nameByUuid.set(sr.uuid, sr.name_label || sr.uuid)
  const masterUuid = hostUuid(pool.master)
  const alarms: VmwAlarm[] = []
  for (const m of Object.values(r.messages)) {
    const prio = num(m.priority)
    if (prio !== 1 && prio !== 2) continue
    const isPool = m.cls === 'Pool'
    const entity = isPool ? masterUuid || String(m.obj_uuid ?? '') : String(m.obj_uuid ?? '')
    const ms = xapiTime(m.timestamp)
    alarms.push({
      key: String(m.uuid ?? `${m.name}.${entity}.${m.timestamp}`),
      entityType: ENTITY[isPool ? 'Host' : m.cls] ?? String(m.cls ?? ''),
      entity,
      entityName: isPool ? poolName || nameByUuid.get(entity) || entity : nameByUuid.get(entity) || entity,
      alarm: String(m.name ?? ''),
      name: prettyName(String(m.name ?? 'message')),
      status: prio === 1 ? 'red' : 'yellow',
      time: ms ? new Date(ms).toISOString() : '',
      acknowledged: false,
    })
  }
  alarms.sort((a, b) => (a.status === b.status ? b.time.localeCompare(a.time) : a.status === 'red' ? -1 : 1))
  const worst = new Map<string, 'red' | 'yellow'>()
  for (const a of alarms) if (worst.get(a.entity) !== 'red') worst.set(a.entity, a.status)

  // 호스트별 물리 CPU 이용률 (host_cpu 기본값)
  const cpuUtil = new Map<string, number[]>()
  for (const c of Object.values(r.hostCpus)) {
    if (!isRef(c.host)) continue
    const l = cpuUtil.get(c.host) ?? []
    l.push(num(c.utilisation))
    cpuUtil.set(c.host, l)
  }

  const hosts: VmwHost[] = hostEntries.map(([ref, h]): VmwHost => {
    const met = isRef(h.metrics) ? r.hostMetrics[h.metrics] : undefined
    const live = met ? met.live !== false : false
    const cores = num(h.cpu_info?.cpu_count) || (Array.isArray(h.host_CPUs) ? h.host_CPUs.length : 0)
    const utils = cpuUtil.get(ref) ?? []
    const rrdCpu = rrd.get(`AVERAGE:host:${h.uuid}:cpu_avg`)
    const util = rrdCpu ?? (utils.length ? utils.reduce((a, b) => a + b, 0) / utils.length : 0)
    const memTotal = num(met?.memory_total), memFree = num(met?.memory_free)
    const boot = num(h.other_config?.boot_time)
    const sw = h.software_version ?? {}
    const alarm = worst.get(h.uuid)
    return {
      mor: h.uuid,
      name: h.name_label || h.hostname || h.uuid,
      cluster: poolName,
      connection: !met ? 'disconnected' : live ? 'connected' : 'notResponding',
      power: live ? 'poweredOn' : 'unknown',
      maintenance: h.enabled === false,
      status: !live ? 'crit' : alarm === 'red' ? 'crit' : alarm === 'yellow' ? 'warn' : 'ok',
      cpuUsedMhz: Math.round(Math.min(1, Math.max(0, util)) * cores * CORE),
      cpuTotalMhz: cores * CORE,
      cores,
      memUsedBytes: Math.max(0, memTotal - memFree),
      memTotalBytes: memTotal,
      uptimeS: boot > 0 && live ? Math.max(0, Math.round(now / 1000 - boot)) : 0,
      vendor: String(h.bios_strings?.['system-manufacturer'] ?? ''),
      model: String(h.bios_strings?.['system-product-name'] ?? ''),
      product: [sw.product_brand || 'XenServer', sw.product_version, sw.build_number ? `build-${sw.build_number}` : ''].filter(Boolean).join(' '),
    }
  }).sort((a, b) => a.name.localeCompare(b.name))

  const srUuid = (ref: unknown) => (isRef(ref) ? r.srs[ref]?.uuid : undefined)
  const onlyHost = hosts.length === 1 ? hosts[0].mor : ''

  const vms: VmwVm[] = []
  for (const v of Object.values(r.vms)) {
    if (v.is_a_template || v.is_control_domain || v.is_a_snapshot) continue
    const power = POWER[v.power_state] ?? 'unknown'
    const on = power === 'poweredOn'
    const met = isRef(v.metrics) ? r.vmMetrics[v.metrics] : undefined
    const gm = isRef(v.guest_metrics) ? r.guestMetrics[v.guest_metrics] : undefined
    const vcpu = (on && num(met?.VCPUs_number)) || num(v.VCPUs_at_startup) || 1
    const memBytes = (on && num(met?.memory_actual)) || num(v.memory_dynamic_max) || num(v.memory_static_max)
    const cpu = on ? vmCpu(rrd, v.uuid) : null
    const freeKiB = rrd.get(`AVERAGE:vm:${v.uuid}:memory_internal_free`)
    const start = xapiTime(met?.start_time)
    // 게스트 도구: 켜져 있고 PV 드라이버(또는 게스트 에이전트가 보낸 값)가 보이면 도는 것
    const toolsSeen = !!gm && (gm.PV_drivers_detected === true || num(gm.PV_drivers_version?.major) > 0 || Object.keys(gm.networks ?? {}).length > 0)
    let disks = 0, committed = 0, provisioned = 0
    const ds = new Set<string>()
    for (const b of (v.VBDs ?? []) as string[]) {
      const vbd = r.vbds[b]
      if (!vbd || vbd.type !== 'Disk' || vbd.empty || !isRef(vbd.VDI)) continue
      disks++
      const vdi = r.vdis[vbd.VDI]
      if (!vdi) continue
      committed += num(vdi.physical_utilisation)
      provisioned += num(vdi.virtual_size)
      const su = srUuid(vdi.SR)
      if (su) ds.add(su)
    }
    vms.push({
      mor: v.uuid,
      name: v.name_label || v.uuid,
      host: hostUuid(v.resident_on) || hostUuid(v.affinity) || onlyHost,
      power,
      cpuUsedMhz: cpu === null ? 0 : Math.round(Math.min(1, Math.max(0, cpu)) * vcpu * CORE),
      cpuMaxMhz: vcpu * CORE,
      memUsedMb: on && freeKiB !== undefined ? Math.max(0, Math.round((memBytes - freeKiB * 1024) / MIB)) : 0,
      memMb: Math.round(memBytes / MIB),
      vcpu,
      uptimeS: on && start ? Math.max(0, Math.round((now - start) / 1000)) : 0,
      guestOs: String(gm?.os_version?.name || gm?.os_version?.distro || ''),
      ip: on ? firstIpv4(gm?.networks) : '',
      tools: on ? (toolsSeen ? 'guestToolsRunning' : 'guestToolsNotRunning') : 'guestToolsNotRunning',
      committed,
      provisioned,
      disks,
      nics: Array.isArray(v.VIFs) ? v.VIFs.length : 0,
      datastores: [...ds],
    })
  }
  vms.sort((a, b) => a.name.localeCompare(b.name))

  const datastores: VmwDatastore[] = []
  for (const sr of Object.values(r.srs)) {
    const size = num(sr.physical_size)
    if (!size || SKIP_SR.has(sr.type) || sr.content_type === 'iso') continue
    const pbds = ((sr.PBDs ?? []) as string[]).map(p => r.pbds[p]).filter(Boolean)
    datastores.push({
      mor: sr.uuid,
      name: sr.name_label || sr.uuid,
      type: String(sr.type ?? ''),
      capacity: size,
      free: Math.max(0, size - num(sr.physical_utilisation)),
      accessible: pbds.some(p => p.currently_attached === true),
      hosts: [...new Set(pbds.map(p => hostUuid(p.host)).filter(Boolean))],
    })
  }
  datastores.sort((a, b) => a.name.localeCompare(b.name))

  return { isVcenter: hosts.length > 1, version, hosts, vms, datastores, alarms, fetchedAt: new Date(now).toISOString() }
}

/** XAPI 오류 → 알아듣는 말 */
export function xcpngError(e: unknown, en: boolean): VmwareActionError {
  if (e instanceof VmwareActionError) return e
  const code = e instanceof XapiError ? e.code : ''
  const msg = String((e as Error)?.message ?? e)
  if (code === 'VM_BAD_POWER_STATE' || code === 'OPERATION_NOT_ALLOWED' || code === 'OTHER_OPERATION_IN_PROGRESS' || code === 'VM_IS_TEMPLATE')
    return new VmwareActionError(en ? 'The VM is not in a state that allows this.' : '지금 VM 상태에서는 할 수 없는 작업입니다.', 'state')
  if (/^VM_MISSING_PV_DRIVERS|^VM_LACKS_FEATURE/.test(code))
    return new VmwareActionError(en ? 'The guest tools (Xen PV drivers / guest agent) are not running in the VM — use power off instead.' : '게스트에 도구(Xen PV 드라이버·게스트 에이전트)가 돌고 있지 않습니다 — 강제 끄기를 쓰세요.', 'state')
  if (/PERMISSION_DENIED|^RBAC/.test(code))
    return new VmwareActionError(en ? 'The XenServer account of this connection has no permission for this.' : '이 연결에 등록된 XenServer 계정에 이 작업 권한이 없습니다.', 'fault')
  if (code === 'SESSION_AUTHENTICATION_FAILED')
    return new VmwareActionError(en ? 'The XenServer login of this connection was refused — check the account and password.' : 'XenServer 로그인이 거절되었습니다 — 연결의 계정과 비밀번호를 확인하세요.', 'fault')
  if (code === 'HANDLE_INVALID' || code === 'UUID_INVALID')
    return new VmwareActionError(en ? 'The VM or snapshot no longer exists.' : 'VM 이나 스냅샷이 더 이상 없습니다.', 'input')
  if (/timed out|TimeoutError|aborted due to timeout/i.test(msg))
    return new VmwareActionError(en ? 'XenServer did not answer in time.' : 'XenServer 가 제때 답하지 않았습니다.', 'timeout')
  return new VmwareActionError(msg || 'XAPI error', 'fault')
}

/** 연결 하나로 XAPI 로그인 → 일 → 꼭 로그아웃 */
async function withXapi<T>(conn: HvConnRow, en: boolean, fn: (s: XapiSession) => Promise<T>): Promise<T> {
  if (conn.subType !== 'xapi')
    throw new VmwareActionError(en ? 'This needs a direct XAPI (pool master) connection — a Xen Orchestra connection cannot be used. Add the pool master as an XAPI connection.' : '풀 마스터 XAPI 로 직접 연결해야 합니다 — Xen Orchestra 연결로는 안 됩니다. 풀 마스터를 XAPI 연결로 추가하세요.', 'fault')
  const { user, password } = credsOf(conn.apiTokenEnc, decryptSecret, 'root')
  let s: XapiSession
  try {
    s = await xapiLogin(conn.baseUrl, user, password, conn.insecureTLS)
  } catch (e) {
    throw xcpngError(e, en)
  }
  try {
    return await fn(s)
  } catch (e) {
    throw xcpngError(e, en)
  } finally {
    await xapiLogout(s).catch(() => {})
  }
}

const all = (s: XapiSession, cls: string) => xapiCall<Recs>(s, `${cls}.get_all_records`)

async function readMonitor(s: XapiSession): Promise<VmwMonitor> {
  const since = xapiDate(Date.now() - 24 * 3600_000)
  const [pools, hosts, hostMetrics, hostCpus, vms, vmMetrics, guestMetrics, srs, pbds, vbds, vdis, messages] = await Promise.all([
    all(s, 'pool'), all(s, 'host'), all(s, 'host_metrics'), all(s, 'host_cpu').catch((): Recs => ({})),
    all(s, 'VM'), all(s, 'VM_metrics'), all(s, 'VM_guest_metrics'),
    all(s, 'SR'), all(s, 'PBD'), all(s, 'VBD').catch((): Recs => ({})), all(s, 'VDI').catch((): Recs => ({})),
    xapiCall<Recs>(s, 'message.get_since', since).catch((): Recs => ({})),
  ])
  // rrd_updates 는 호스트마다 (그 호스트와 위의 VM 만 줌) — 마스터는 로그인한 주소, 나머지는 host.address
  const pool = Object.values(pools)[0] ?? {}
  const rrds = await Promise.all(Object.entries(hosts).map(([ref, h]) => {
    const met = isRef(h.metrics) ? hostMetrics[h.metrics] : undefined
    if (met && met.live === false) return Promise.resolve(new Map<string, number>())
    const addr = String(h.address ?? '')
    const url = ref === pool.master || !addr ? s.baseUrl : `https://${addr.includes(':') ? `[${addr}]` : addr}`
    return readRrd(s, url)
  }))
  const rrd = new Map<string, number>(rrds.flatMap(m => [...m.entries()]))
  const master = isRef(pool.master) ? hosts[pool.master] : undefined
  const sw = master?.software_version ?? {}
  const version = [sw.product_brand || 'XenServer', sw.product_version].filter(Boolean).join(' ')
  return buildMonitor({ pools, hosts, hostMetrics, hostCpus, vms, vmMetrics, guestMetrics, srs, pbds, vbds, vdis, messages }, rrd, version)
}

/** uuid 나 OpaqueRef → ref (형식이 틀리면 input) */
async function refOf(s: XapiSession, id: string, what: string): Promise<string> {
  if (REF.test(id)) return id
  if (UUID.test(id)) return xapiCall<string>(s, 'VM.get_by_uuid', id)
  throw new VmwareActionError(`bad ${what} id`, 'input')
}
const checkId = (id: string | undefined, what: string) => {
  if (!id || !(UUID.test(id) || REF.test(id))) throw new VmwareActionError(`bad ${what} id`, 'input')
  return id
}

/** Async.<method> 를 시작하고 timeoutMs 동안 지켜봄 — 끝나면 'done', 시간이 다 되면 'running' (작업은 XCP-ng 에서 계속) */
async function runTask(s: XapiSession, method: string, params: unknown[], timeoutMs: number): Promise<{ state: 'done' | 'running'; result: string }> {
  const task = await xapiCall<string>(s, `Async.${method}`, ...params)
  const until = Date.now() + timeoutMs
  for (;;) {
    const rec = await xapiCall<Rec>(s, 'task.get_record', task)
    if (rec.status === 'success') {
      await xapiCall(s, 'task.destroy', task).catch(() => {})
      return { state: 'done', result: /OpaqueRef:[0-9a-fA-F-]+/.exec(String(rec.result ?? ''))?.[0] ?? '' }
    }
    if (rec.status === 'failure' || rec.status === 'cancelled' || rec.status === 'cancelling') {
      const info: string[] = Array.isArray(rec.error_info) ? rec.error_info.map(String) : []
      await xapiCall(s, 'task.destroy', task).catch(() => {})
      throw new XapiError(info[0] || (rec.status === 'failure' ? 'TASK_FAILED' : 'TASK_CANCELLED'), info.slice(1))
    }
    if (Date.now() >= until) return { state: 'running', result: '' }
    await new Promise(r => setTimeout(r, 1500))
  }
}

/** 스냅샷이 이 VM 것인지 (다른 VM 스냅샷을 되돌리거나 지우지 않게) */
async function ownSnapshot(s: XapiSession, vmRef: string, id: string | undefined, en: boolean): Promise<string> {
  const ref = await refOf(s, checkId(id, 'snapshot'), 'snapshot')
  const rec = await xapiCall<Rec>(s, 'VM.get_record', ref)
  if (!rec.is_a_snapshot || rec.snapshot_of !== vmRef) throw new VmwareActionError(en ? 'That snapshot does not belong to this VM.' : '이 VM 의 스냅샷이 아닙니다.', 'input')
  return ref
}

async function runAction(s: XapiSession, vmId: string, input: ActionInput, en: boolean): Promise<'done' | 'running'> {
  const vm = await refOf(s, vmId, 'vm')
  const go = async (method: string, extra: unknown[], timeoutMs: number) => (await runTask(s, method, [vm, ...extra], timeoutMs)).state
  switch (input.action) {
    case 'powerOn': return go('VM.start', [false, false], 90_000)
    case 'powerOff': return go('VM.hard_shutdown', [], 90_000)
    case 'reset': return go('VM.hard_reboot', [], 90_000)
    case 'suspend': return go('VM.suspend', [], 5 * 60_000)
    // 게스트 종료·재시작: 도구가 없으면 몇 초 안에 거절됨 — 그만큼만 보고 나머지는 진행 중
    case 'shutdownGuest': await go('VM.clean_shutdown', [], 15_000); return 'running'
    case 'rebootGuest': await go('VM.clean_reboot', [], 15_000); return 'running'
    case 'snapshot': {
      const name = (input.name ?? '').trim().slice(0, 80)
      if (!name) throw new VmwareActionError(en ? 'Enter a snapshot name.' : '스냅샷 이름을 넣으세요.', 'input')
      const r = await runTask(s, 'VM.snapshot', [vm, name], 10 * 60_000)
      const desc = (input.description ?? '').slice(0, 500)
      if (r.state === 'done' && r.result && desc) await xapiCall(s, 'VM.set_name_description', r.result, desc).catch(() => {})
      return r.state
    }
    case 'revertSnapshot': {
      const snap = await ownSnapshot(s, vm, input.snapshot, en)
      return (await runTask(s, 'VM.revert', [snap], 10 * 60_000)).state
    }
    case 'removeSnapshot': {
      const snap = await ownSnapshot(s, vm, input.snapshot, en)
      await xapiDestroySnapshot(s, snap)
      return 'done'
    }
    case 'clone': {
      const name = (input.name ?? '').trim().slice(0, 80)
      if (!name) throw new VmwareActionError(en ? 'Enter a name for the clone.' : '복제본 이름을 넣으세요.', 'input')
      // 복제본은 꺼진 채로 둠 (켜지 않음)
      return go('VM.clone', [name], 10 * 60_000)
    }
    default: throw new VmwareActionError('unknown action', 'input')
  }
}

async function readSnapshots(s: XapiSession, vmId: string): Promise<VmSnapshot[]> {
  const vm = await refOf(s, vmId, 'vm')
  const refs = await xapiCall<string[]>(s, 'VM.get_snapshots', vm)
  const recs = await Promise.all((refs ?? []).map(r => xapiCall<Rec>(s, 'VM.get_record', r).then(rec => [r, rec] as const).catch(() => null)))
  return recs.filter((x): x is readonly [string, Rec] => !!x).map(([r, rec]) => {
    const t = xapiTime(rec.snapshot_time)
    return { mor: rec.uuid || r, name: rec.name_label || '', description: rec.name_description || '', created: t ? new Date(t).toISOString() : '', current: false, depth: 0 }
  }).sort((a, b) => a.created.localeCompare(b.created))
}

export const xcpngProvider: HvProvider = {
  kind: 'xcpng',
  label: 'XenServer',
  capabilities: { clone: true, suspend: true, guestOps: true, replica: true },
  monitor: conn => withXapi(conn, false, readMonitor),
  snapshots: async (conn, vmId) => {
    checkId(vmId, 'vm')
    return withXapi(conn, false, s => readSnapshots(s, vmId))
  },
  action: async (conn, vmId, input, en) => {
    checkId(vmId, 'vm')
    return withXapi(conn, en, s => runAction(s, vmId, input, en))
  },
}
