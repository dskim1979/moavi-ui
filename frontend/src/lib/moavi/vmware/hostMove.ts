// MOAVI VMware 호스트 이동 (vMotion) — vCenter 안에서 켜진 VM 을 다른 ESXi 호스트(와 데이터스토어)로 옮김
//  1) 대상 고르기: 호스트마다 연결·유지보수·여유 메모리·vMotion 켜짐, 그 호스트에서 쓸 수 있는 데이터스토어와 여유 용량
//  2) 사전 검사: VirtualMachineProvisioningChecker.CheckRelocate_Task — 작업이 success 로 끝나도 결과에 error 가 있으면 막고, warning 은 보여 줌
//  3) 이동: VirtualMachine.RelocateVM_Task (spec 순서: datastore → pool → host). 다른 클러스터·단독 호스트로 갈 때만 대상 resourcePool 을 넣음
//  4) 진행: Task 의 info.state·progress·error. 끝나면 VM 의 runtime.host 가 대상과 같은지 다시 확인
//  vCenter(apiType=VirtualCenter) 에서만. ESXi 에 직접 연결한 경우는 대상이 아님. 검증: vCenter 7.0.3 (ESXi 7.0 U3 두 대, 공유 스토리지 없이)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { decodeXmlText, extractProp, soapRequest, type SoapSession } from '@/lib/vmware/soap'
import { parseHostVnics, parseNetConfigSelection } from '@/lib/vmware/vmkernel'

import { VmwareActionError, faultMessage } from './actions'
import { listAll, parseObjects, type RawObject } from './monitor'

const ENV = (inner: string) => `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:urn="urn:vim25"><soapenv:Body>${inner}</soapenv:Body></soapenv:Envelope>`
export const MOR_RE = /^[A-Za-z0-9_.:-]{1,80}$/

export type MoveHost = {
  mor: string
  name: string
  cluster: string | null
  computeResource: string
  pool: string
  connection: string
  maintenance: boolean
  memFreeBytes: number
  memTotalBytes: number
  vmotion: boolean
  current: boolean
  /** 고를 수 없는 이유 (비면 고를 수 있음) */
  blockers: Array<'current' | 'disconnected' | 'maintenance'>
  datastores: string[]
}
export type MoveDatastore = { mor: string; name: string; type: string; free: number; capacity: number; accessible: boolean }
export type MoveOptions = {
  vm: { mor: string; name: string; power: string; host: string; hostName: string; memMb: number; datastores: string[]; computeResource: string }
  hosts: MoveHost[]
  datastores: MoveDatastore[]
}
export type MoveTarget = { host: string; datastore: string }
export type CheckResult = { ok: boolean; errors: string[]; warnings: string[] }
export type MoveStatus = { status: 'running' | 'done' | 'error'; progress: number | null; error?: string; stale?: boolean }

const text = (v: string | undefined) => decodeXmlText((v ?? '').trim())
const num = (v: string | undefined) => { const n = Number((v ?? '').trim()); return Number.isFinite(n) ? n : 0 }
const morsOf = (v: string | undefined, type: string) => [...(v ?? '').matchAll(new RegExp(`<ManagedObjectReference[^>]*type="${type}"[^>]*>([^<]+)</ManagedObjectReference>`, 'g'))].map(m => m[1].trim())

/** vCLS(vSphere 클러스터 서비스) VM 은 vCenter 가 스스로 관리 — 옮기는 대상이 아님 */
export const isVclsVm = (name: string) => /^vCLS-/i.test(name.trim())

/** vMotion 이 켜진 호스트인지 — summary 의 vmotionEnabled 가 아니라 netConfig 의 nicType=vmotion 에 고른 VMkernel 이 있는지 */
export function vmotionEnabled(vnicXml: string, netConfigXml: string): boolean {
  const selected = parseNetConfigSelection(netConfigXml).get('vmotion') ?? []
  if (!selected.length) return false
  const vnics = parseHostVnics(vnicXml)
  // 어댑터 목록을 못 읽었으면 고른 것만으로 판단
  return !vnics.length || vnics.some(v => selected.includes(v.key) || selected.includes(v.device))
}

/** 읽어 온 개체들 → 고를 수 있는 호스트·데이터스토어 (순수 함수) */
export function buildMoveOptions(vmObj: RawObject, hostObjs: RawObject[], crObjs: RawObject[], dsObjs: RawObject[]): MoveOptions {
  const vp = vmObj.props
  const vmHost = text(vp['runtime.host'])
  const crByMor = new Map(crObjs.map(o => [o.mor, o]))
  const hostCr = new Map(hostObjs.map(o => [o.mor, text(o.props.parent)]))
  const hosts: MoveHost[] = hostObjs.map(o => {
    const p = o.props
    const crMor = text(p.parent)
    const cr = crByMor.get(crMor)
    const connection = text(p['runtime.connectionState']) || 'unknown'
    const maintenance = text(p['runtime.inMaintenanceMode']) === 'true'
    const total = num(p['summary.hardware.memorySize'])
    const used = num(p['summary.quickStats.overallMemoryUsage']) * 1024 * 1024
    const blockers: MoveHost['blockers'] = []
    if (o.mor === vmHost) blockers.push('current')
    if (connection !== 'connected') blockers.push('disconnected')
    if (maintenance) blockers.push('maintenance')
    return {
      mor: o.mor,
      name: text(p.name) || o.mor,
      cluster: cr && cr.type === 'ClusterComputeResource' ? text(cr.props.name) || null : null,
      computeResource: crMor,
      pool: text(cr?.props.resourcePool),
      connection,
      maintenance,
      memFreeBytes: Math.max(0, total - used),
      memTotalBytes: total,
      vmotion: vmotionEnabled(p['config.network.vnic'] ?? '', p['config.virtualNicManagerInfo.netConfig'] ?? ''),
      current: o.mor === vmHost,
      blockers,
      datastores: morsOf(p.datastore, 'Datastore'),
    }
  }).sort((a, b) => Number(b.current) - Number(a.current) || a.name.localeCompare(b.name))
  const datastores: MoveDatastore[] = dsObjs.map(o => ({
    mor: o.mor,
    name: text(o.props['summary.name']) || o.mor,
    type: text(o.props['summary.type']),
    free: num(o.props['summary.freeSpace']),
    capacity: num(o.props['summary.capacity']),
    accessible: text(o.props['summary.accessible']) !== 'false',
  })).sort((a, b) => a.name.localeCompare(b.name))
  return {
    vm: {
      mor: vmObj.mor,
      name: text(vp.name) || vmObj.mor,
      power: text(vp['runtime.powerState']) || 'unknown',
      host: vmHost,
      hostName: hosts.find(h => h.mor === vmHost)?.name ?? vmHost,
      memMb: num(vp['config.hardware.memoryMB']),
      datastores: morsOf(vp.datastore, 'Datastore'),
      computeResource: hostCr.get(vmHost) ?? '',
    },
    hosts,
    datastores,
  }
}

/** 고른 호스트에서 쓸 수 있는 데이터스토어만 (접근 가능한 것) */
export function datastoresFor(opts: MoveOptions, hostMor: string): MoveDatastore[] {
  const h = opts.hosts.find(x => x.mor === hostMor)
  if (!h) return []
  const set = new Set(h.datastores)
  return opts.datastores.filter(d => set.has(d.mor) && d.accessible)
}

/** 대상이 이 목록에서 고를 수 있는 것인지 — 아니면 이유 */
export function validateTarget(opts: MoveOptions, t: MoveTarget): string | null {
  if (!MOR_RE.test(t.host) || !MOR_RE.test(t.datastore)) return 'input'
  const h = opts.hosts.find(x => x.mor === t.host)
  if (!h) return 'host'
  if (h.blockers.length) return h.blockers[0]
  if (!datastoresFor(opts, t.host).some(d => d.mor === t.datastore)) return 'datastore'
  return null
}

/** VirtualMachineRelocateSpec — 순서 datastore → pool → host. 다른 컴퓨트 리소스(클러스터·단독 호스트)로 갈 때만 pool */
export function relocateSpec(opts: MoveOptions, t: MoveTarget): string {
  const h = opts.hosts.find(x => x.mor === t.host)
  const pool = h && h.computeResource !== opts.vm.computeResource && MOR_RE.test(h.pool) ? h.pool : ''
  return `<urn:datastore type="Datastore">${t.datastore}</urn:datastore>` +
    (pool ? `<urn:pool type="ResourcePool">${pool}</urn:pool>` : '') +
    `<urn:host type="HostSystem">${t.host}</urn:host>`
}

/** CheckRelocate 결과(ArrayOfCheckResult) → 오류·경고 문장 */
export function parseCheckResult(resultXml: string): CheckResult {
  const msgs = (tag: 'error' | 'warning') => [...resultXml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map(m => {
    const b = m[1]
    const localized = /<localizedMessage>([\s\S]*?)<\/localizedMessage>/.exec(b)?.[1]
    const type = /<fault[^>]*xsi:type="(?:\w+:)?(\w+)"/.exec(b)?.[1]
    return text(localized) || type || tag
  })
  const errors = [...new Set(msgs('error'))]
  return { ok: errors.length === 0, errors, warnings: [...new Set(msgs('warning'))] }
}

const call = async (s: SoapSession, inner: string, en: boolean) => {
  const res = await soapRequest(s.baseUrl, ENV(inner), s.cookie, s.insecureTLS)
  const f = faultMessage(res.text, en)
  if (f) throw f
  return res.text
}
const taskOf = (xml: string) => /<returnval type="Task">([^<]+)<\/returnval>/.exec(xml)?.[1]
const needVcenter = (s: SoapSession, en: boolean) => {
  if (!s.isVcenter) throw new VmwareActionError(en ? 'Host move needs vCenter — an ESXi host connected directly cannot move VMs to another host.' : '호스트 이동은 vCenter 에서만 됩니다 — ESXi 에 직접 연결한 경우는 다른 호스트로 옮길 수 없습니다.', 'restricted')
}

const VM_PATHS = ['name', 'runtime.host', 'runtime.powerState', 'config.hardware.memoryMB', 'config.template', 'datastore']
const HOST_PATHS = ['name', 'parent', 'runtime.connectionState', 'runtime.inMaintenanceMode', 'summary.hardware.memorySize', 'summary.quickStats.overallMemoryUsage',
  'config.network.vnic', 'config.virtualNicManagerInfo.netConfig', 'datastore']
const DS_PATHS = ['summary.name', 'summary.type', 'summary.capacity', 'summary.freeSpace', 'summary.accessible']

async function readVm(s: SoapSession, vm: string, en: boolean): Promise<RawObject> {
  const xml = await soapRequest(s.baseUrl, ENV(`<urn:RetrievePropertiesEx><urn:_this type="PropertyCollector">${s.propertyCollector}</urn:_this><urn:specSet><urn:propSet><urn:type>VirtualMachine</urn:type>${VM_PATHS.map(p => `<urn:pathSet>${p}</urn:pathSet>`).join('')}</urn:propSet><urn:objectSet><urn:obj type="VirtualMachine">${vm}</urn:obj><urn:skip>false</urn:skip></urn:objectSet></urn:specSet><urn:options/></urn:RetrievePropertiesEx>`), s.cookie, s.insecureTLS)
  const o = parseObjects(xml.text)[0]
  if (!o) throw new VmwareActionError(en ? 'VM not found in vCenter.' : 'vCenter 에서 VM 을 찾지 못했습니다.', 'input')
  return o
}

/** 이동 창에 보일 것 — VM, 호스트, 데이터스토어 */
export async function readMoveOptions(s: SoapSession, vm: string, en: boolean): Promise<MoveOptions> {
  needVcenter(s, en)
  if (!MOR_RE.test(vm)) throw new VmwareActionError('bad vm id', 'input')
  const vmObj = await readVm(s, vm, en)
  if (text(vmObj.props['config.template']) === 'true') throw new VmwareActionError(en ? 'Templates cannot be moved.' : '템플릿은 옮길 수 없습니다.', 'input')
  if (isVclsVm(text(vmObj.props.name))) throw new VmwareActionError(en ? 'vCLS VMs are managed by vCenter and cannot be moved.' : 'vCLS VM 은 vCenter 가 관리하므로 옮길 수 없습니다.', 'input')
  const [hosts, crs, dss] = await Promise.all([
    listAll(s, 'HostSystem', HOST_PATHS),
    listAll(s, 'ComputeResource', ['name', 'resourcePool']),
    listAll(s, 'Datastore', DS_PATHS),
  ])
  return buildMoveOptions(vmObj, hosts, crs, dss)
}

/** ServiceContent 의 vmProvisioningChecker (vCenter 에서 'ProvChecker') */
async function provChecker(s: SoapSession): Promise<string> {
  const res = await soapRequest(s.baseUrl, ENV(`<urn:RetrieveServiceContent><urn:_this type="ServiceInstance">ServiceInstance</urn:_this></urn:RetrieveServiceContent>`), s.cookie, s.insecureTLS)
  const mor = /<vmProvisioningChecker[^>]*>([^<]+)<\/vmProvisioningChecker>/.exec(res.text)?.[1]?.trim()
  if (!mor || !MOR_RE.test(mor)) throw new VmwareActionError('vCenter did not report its provisioning checker', 'fault')
  return mor
}

/** 작업 정보 한 번 읽기 */
export async function readTask(s: SoapSession, task: string): Promise<{ state: string; progress: number | null; error: string; result: string; missing: boolean }> {
  // 없어진 작업은 vCenter 가 HTTP 500 + ManagedObjectNotFound 로 답함 (soapRequest 가 던짐)
  const res = await soapRequest(s.baseUrl, ENV(`<urn:RetrievePropertiesEx><urn:_this type="PropertyCollector">${s.propertyCollector}</urn:_this><urn:specSet><urn:propSet><urn:type>Task</urn:type><urn:pathSet>info</urn:pathSet></urn:propSet><urn:objectSet><urn:obj type="Task">${task}</urn:obj><urn:skip>false</urn:skip></urn:objectSet></urn:specSet><urn:options/></urn:RetrievePropertiesEx>`), s.cookie, s.insecureTLS)
    .catch((e: unknown) => { if (/ManagedObjectNotFound/.test(String((e as Error)?.message ?? e))) return { text: 'ManagedObjectNotFound' }; throw e })
  if (/ManagedObjectNotFound/.test(res.text)) return { state: '', progress: null, error: '', result: '', missing: true }
  return { ...parseTaskInfo(extractProp(res.text, 'info')), missing: false }
}

/** TaskInfo → 상태·진행률·오류·결과 (진행률은 없을 수 있음) */
export function parseTaskInfo(info: string): { state: string; progress: number | null; error: string; result: string } {
  const state = /<state>([^<]+)<\/state>/.exec(info)?.[1]?.trim() ?? ''
  const p = /<progress>(\d+)<\/progress>/.exec(info)?.[1]
  // 결과(CheckResult) 안에도 <error> 가 있어 실패한 작업에서만 읽음
  const err = state === 'error' ? /<error>([\s\S]*?)<\/error>/.exec(info)?.[1] ?? '<x/>' : ''
  const localized = /<localizedMessage>([\s\S]*?)<\/localizedMessage>/.exec(err)?.[1]
  const type = /<fault[^>]*xsi:type="(?:\w+:)?(\w+)"/.exec(err)?.[1]
  const result = /<result[^>]*>([\s\S]*)<\/result>/.exec(info)?.[1] ?? ''
  return { state, progress: p === undefined ? null : Math.min(100, Number(p)), error: err ? [text(localized), type].filter(Boolean).join(' — ') || 'vSphere task failed' : '', result }
}

/** 사전 검사 — 끝날 때까지 (최대 2분) */
export async function checkMove(s: SoapSession, vm: string, opts: MoveOptions, t: MoveTarget, en: boolean, pollMs = 1500): Promise<CheckResult> {
  needVcenter(s, en)
  const bad = validateTarget(opts, t)
  if (bad) throw new VmwareActionError(en ? `This target cannot be chosen (${bad}).` : `고를 수 없는 대상입니다 (${bad}).`, 'input')
  const checker = await provChecker(s)
  const task = taskOf(await call(s, `<urn:CheckRelocate_Task><urn:_this type="VirtualMachineProvisioningChecker">${checker}</urn:_this><urn:vm type="VirtualMachine">${vm}</urn:vm><urn:spec>${relocateSpec(opts, t)}</urn:spec></urn:CheckRelocate_Task>`, en))
  if (!task) throw new VmwareActionError('vCenter did not start the check', 'fault')
  const until = Date.now() + 120_000
  while (Date.now() < until) {
    await new Promise(r => setTimeout(r, pollMs))
    const info = await readTask(s, task)
    if (info.state === 'error') return { ok: false, errors: [info.error], warnings: [] }
    if (info.state === 'success') return parseCheckResult(info.result)
  }
  throw new VmwareActionError(en ? 'The pre-check did not finish within 2 minutes.' : '사전 검사가 2분 안에 끝나지 않았습니다.', 'timeout')
}

/** 이동 시작 — vSphere 작업 id 를 돌려줌 (기다리지 않음) */
export async function startMove(s: SoapSession, vm: string, opts: MoveOptions, t: MoveTarget, en: boolean): Promise<string> {
  needVcenter(s, en)
  const bad = validateTarget(opts, t)
  if (bad) throw new VmwareActionError(en ? `This target cannot be chosen (${bad}).` : `고를 수 없는 대상입니다 (${bad}).`, 'input')
  const task = taskOf(await call(s, `<urn:RelocateVM_Task><urn:_this type="VirtualMachine">${vm}</urn:_this><urn:spec>${relocateSpec(opts, t)}</urn:spec><urn:priority>defaultPriority</urn:priority></urn:RelocateVM_Task>`, en))
  if (!task) throw new VmwareActionError('vCenter did not start the move', 'fault')
  return task
}

/** 진행 상태 — 끝났으면 VM 이 대상 호스트에 있는지 다시 확인. 작업이 vCenter 에서 사라졌으면 VM 위치로 판단 */
export async function moveStatus(s: SoapSession, vm: string, task: string, host: string, en: boolean): Promise<MoveStatus> {
  if (!MOR_RE.test(task) || !MOR_RE.test(host) || !MOR_RE.test(vm)) throw new VmwareActionError('bad id', 'input')
  const info = await readTask(s, task)
  if (info.state === 'error') return { status: 'error', progress: info.progress, error: info.error }
  if (info.state === 'success' || info.missing) {
    const now = text((await readVm(s, vm, en)).props['runtime.host'])
    if (now === host) return { status: 'done', progress: 100 }
    return info.missing
      ? { status: 'error', progress: null, error: en ? 'The vSphere task is gone and the VM is not on the target host.' : 'vSphere 작업 기록이 없고 VM 이 대상 호스트에 없습니다.' }
      : { status: 'error', progress: 100, error: en ? 'The task finished but the VM is not on the target host.' : '작업은 끝났지만 VM 이 대상 호스트에 없습니다.' }
  }
  return { status: 'running', progress: info.progress }
}
