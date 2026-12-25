// MOAVI VMware 모니터링 — 설정 > 연결에 등록된 VMware(vCenter·ESXi)에서 읽기만 함 (켜기·끄기 같은 조작 없음)
//  vSphere 표준 API(vim25)의 PropertyCollector 로 호스트·VM·데이터스토어 사용량과 걸려 있는 경보를 한 번에 읽음
//  필드는 vSphere 4.0 부터 있는 기본 항목 (summary.quickStats, summary.capacity/freeSpace, triggeredAlarmState)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { decodeXmlText, soapRequest, type SoapSession } from '@/lib/vmware/soap'
import { retrieveAllPropertiesEx } from '@/lib/vmware/pagination'

export type VmwHost = {
  mor: string
  name: string
  cluster: string | null
  connection: string // connected | disconnected | notResponding
  power: string // poweredOn | poweredOff | standBy | unknown
  maintenance: boolean
  status: 'ok' | 'warn' | 'crit' | 'unknown' // overallStatus: green / yellow / red / gray
  cpuUsedMhz: number
  cpuTotalMhz: number
  cores: number
  memUsedBytes: number
  memTotalBytes: number
  uptimeS: number
  vendor: string
  model: string
  product: string // VMware ESXi 8.0.3 build-…
}
export type VmwVm = {
  mor: string
  name: string
  host: string // HostSystem mor
  power: string
  cpuUsedMhz: number
  cpuMaxMhz: number
  memUsedMb: number
  memMb: number
  vcpu: number
  uptimeS: number
  guestOs: string
  ip: string
  tools: string // guestToolsRunning | guestToolsNotRunning | ''
  committed: number
  provisioned: number
  disks: number
  nics: number
  datastores: string[] // Datastore mor
}
export type VmwDatastore = { mor: string; name: string; type: string; capacity: number; free: number; accessible: boolean; hosts: string[] }
export type VmwAlarm = { key: string; entityType: string; entity: string; entityName: string; alarm: string; name: string; status: 'red' | 'yellow'; time: string; acknowledged: boolean; moaviAck?: { by: string; at: string } | null; moaviDeleted?: { by: string; at: string } | null }
export type VmwMonitor = { isVcenter: boolean; version: string; hosts: VmwHost[]; vms: VmwVm[]; datastores: VmwDatastore[]; alarms: VmwAlarm[]; fetchedAt: string }

const ENV = (inner: string) => `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:urn="urn:vim25" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><soapenv:Body>${inner}</soapenv:Body></soapenv:Envelope>`

export type RawObject = { type: string; mor: string; props: Record<string, string> }

/** RetrievePropertiesEx 응답 → 개체마다 { 종류, mor, 속성(원문) } */
export function parseObjects(xml: string): RawObject[] {
  const out: RawObject[] = []
  for (const m of xml.matchAll(/<objects>([\s\S]*?)<\/objects>/g)) {
    const block = m[1]
    const obj = /<obj type="([^"]+)">([^<]+)<\/obj>/.exec(block)
    if (!obj) continue
    const props: Record<string, string> = {}
    for (const p of block.matchAll(/<propSet>\s*<name>([^<]+)<\/name>\s*<val[^>]*>([\s\S]*?)<\/val>\s*<\/propSet>/g)) props[p[1]] = p[2]
    out.push({ type: obj[1], mor: obj[2], props })
  }
  return out
}

const num = (v: string | undefined) => {
  const n = Number((v ?? '').trim())
  return Number.isFinite(n) ? n : 0
}
const text = (v: string | undefined) => decodeXmlText((v ?? '').trim())
const STATUS: Record<string, VmwHost['status']> = { green: 'ok', yellow: 'warn', red: 'crit' }

/** triggeredAlarmState 값 → 경보 목록 (이름은 나중에 채움) */
export function parseAlarmStates(val: string): Array<Omit<VmwAlarm, 'name' | 'entityName'>> {
  const out: Array<Omit<VmwAlarm, 'name' | 'entityName'>> = []
  for (const m of val.matchAll(/<AlarmState[^>]*>([\s\S]*?)<\/AlarmState>/g)) {
    const b = m[1]
    const entity = /<entity type="([^"]+)">([^<]+)<\/entity>/.exec(b)
    const alarm = /<alarm type="Alarm">([^<]+)<\/alarm>/.exec(b)?.[1]
    const status = /<overallStatus>([^<]+)<\/overallStatus>/.exec(b)?.[1]
    if (!entity || !alarm || (status !== 'red' && status !== 'yellow')) continue
    out.push({
      key: /<key>([^<]+)<\/key>/.exec(b)?.[1] ?? `${alarm}.${entity[2]}`,
      entityType: entity[1], entity: entity[2], alarm, status,
      time: /<time>([^<]+)<\/time>/.exec(b)?.[1] ?? '',
      acknowledged: /<acknowledged>true<\/acknowledged>/.test(b),
    })
  }
  return out
}

export function toHost(o: RawObject, clusterOf: Map<string, string | null>): VmwHost {
  const p = o.props
  const parent = text(p.parent)
  const mhz = num(p['summary.hardware.cpuMhz']), cores = num(p['summary.hardware.numCpuCores'])
  return {
    mor: o.mor,
    name: text(p.name) || o.mor,
    cluster: clusterOf.get(parent) ?? null,
    connection: text(p['runtime.connectionState']) || 'unknown',
    power: text(p['runtime.powerState']) || 'unknown',
    maintenance: text(p['runtime.inMaintenanceMode']) === 'true',
    // 단독 ESXi 는 상태를 계산하지 않아 늘 gray — 연결돼 켜져 있으면 정상으로 (vCenter 의 red/yellow 는 그대로)
    status: STATUS[text(p['summary.overallStatus'])]
      ?? (text(p['runtime.connectionState']) === 'connected' && text(p['runtime.powerState']) === 'poweredOn' ? 'ok' : 'unknown'),
    cpuUsedMhz: num(p['summary.quickStats.overallCpuUsage']),
    cpuTotalMhz: mhz * cores,
    cores,
    memUsedBytes: num(p['summary.quickStats.overallMemoryUsage']) * 1024 * 1024,
    memTotalBytes: num(p['summary.hardware.memorySize']),
    uptimeS: num(p['summary.quickStats.uptime']),
    vendor: text(p['summary.hardware.vendor']),
    model: text(p['summary.hardware.model']),
    product: text(p['summary.config.product.fullName']),
  }
}

export function toVm(o: RawObject): VmwVm {
  const p = o.props
  return {
    mor: o.mor,
    name: text(p.name) || o.mor,
    host: text(p['runtime.host']),
    power: text(p['runtime.powerState']) || 'unknown',
    cpuUsedMhz: num(p['summary.quickStats.overallCpuUsage']),
    cpuMaxMhz: num(p['summary.runtime.maxCpuUsage']),
    memUsedMb: num(p['summary.quickStats.guestMemoryUsage']),
    memMb: num(p['config.hardware.memoryMB']),
    vcpu: num(p['config.hardware.numCPU']),
    uptimeS: num(p['summary.quickStats.uptimeSeconds']),
    guestOs: text(p['config.guestFullName']),
    ip: text(p['guest.ipAddress']),
    tools: text(p['guest.toolsRunningStatus']),
    committed: num(p['summary.storage.committed']),
    provisioned: num(p['summary.storage.committed']) + num(p['summary.storage.uncommitted']),
    disks: num(p['summary.config.numVirtualDisks']),
    nics: num(p['summary.config.numEthernetCards']),
    datastores: [...(p.datastore ?? '').matchAll(/<ManagedObjectReference[^>]*type="Datastore"[^>]*>([^<]+)<\/ManagedObjectReference>/g)].map(m => m[1]),
  }
}

export function toDatastore(o: RawObject): VmwDatastore {
  const p = o.props
  return {
    mor: o.mor,
    name: text(p['summary.name']) || o.mor,
    type: text(p['summary.type']),
    capacity: num(p['summary.capacity']),
    free: num(p['summary.freeSpace']),
    accessible: text(p['summary.accessible']) !== 'false',
    hosts: [...(p.host ?? '').matchAll(/<key type="HostSystem">([^<]+)<\/key>/g)].map(m => m[1]),
  }
}

/** 한 종류 개체 전부 (ContainerView 로 훑고 바로 닫음) */
export async function listAll(session: SoapSession, type: string, paths: string[]): Promise<RawObject[]> {
  const send = (body: string) => soapRequest(session.baseUrl, body, session.cookie, session.insecureTLS)
  const view = await send(ENV(`<urn:CreateContainerView><urn:_this type="ViewManager">ViewManager</urn:_this><urn:container type="Folder">${session.rootFolder}</urn:container><urn:type>${type}</urn:type><urn:recursive>true</urn:recursive></urn:CreateContainerView>`))
  const ref = /<returnval type="ContainerView">([^<]+)<\/returnval>/.exec(view.text)?.[1]
  if (!ref) return []
  try {
    const body = ENV(`<urn:RetrievePropertiesEx><urn:_this type="PropertyCollector">${session.propertyCollector}</urn:_this><urn:specSet>` +
      `<urn:propSet><urn:type>${type}</urn:type>${paths.map(p => `<urn:pathSet>${p}</urn:pathSet>`).join('')}</urn:propSet>` +
      `<urn:objectSet><urn:obj type="ContainerView">${ref}</urn:obj><urn:skip>true</urn:skip>` +
      `<urn:selectSet xsi:type="urn:TraversalSpec"><urn:name>v</urn:name><urn:type>ContainerView</urn:type><urn:path>view</urn:path><urn:skip>false</urn:skip></urn:selectSet>` +
      `</urn:objectSet></urn:specSet><urn:options/></urn:RetrievePropertiesEx>`)
    return parseObjects(await retrieveAllPropertiesEx(send, body, session.propertyCollector))
  } finally {
    send(ENV(`<urn:DestroyView><urn:_this type="ContainerView">${ref}</urn:_this></urn:DestroyView>`)).catch(() => {})
  }
}

/** 경보 이름 (Alarm 개체의 info.name) */
async function alarmNames(session: SoapSession, mors: string[]): Promise<Map<string, string>> {
  const valid = [...new Set(mors)].filter(m => /^[A-Za-z0-9_.:-]+$/.test(m))
  if (!valid.length) return new Map()
  const body = ENV(`<urn:RetrievePropertiesEx><urn:_this type="PropertyCollector">${session.propertyCollector}</urn:_this><urn:specSet>` +
    `<urn:propSet><urn:type>Alarm</urn:type><urn:pathSet>info.name</urn:pathSet></urn:propSet>` +
    valid.map(m => `<urn:objectSet><urn:obj type="Alarm">${m}</urn:obj><urn:skip>false</urn:skip></urn:objectSet>`).join('') +
    `</urn:specSet><urn:options/></urn:RetrievePropertiesEx>`)
  try {
    const res = await soapRequest(session.baseUrl, body, session.cookie, session.insecureTLS)
    return new Map(parseObjects(res.text).map(o => [o.mor, text(o.props['info.name'])]))
  } catch {
    return new Map()
  }
}

const HOST_PATHS = ['name', 'parent', 'runtime.connectionState', 'runtime.powerState', 'runtime.inMaintenanceMode', 'summary.overallStatus',
  'summary.quickStats.overallCpuUsage', 'summary.quickStats.overallMemoryUsage', 'summary.quickStats.uptime', 'summary.hardware.cpuMhz',
  'summary.hardware.numCpuCores', 'summary.hardware.memorySize', 'summary.hardware.vendor', 'summary.hardware.model', 'summary.config.product.fullName', 'triggeredAlarmState']
const VM_PATHS = ['name', 'runtime.host', 'runtime.powerState', 'summary.quickStats.overallCpuUsage', 'summary.runtime.maxCpuUsage',
  'summary.quickStats.guestMemoryUsage', 'summary.quickStats.uptimeSeconds', 'config.hardware.memoryMB', 'config.hardware.numCPU', 'config.template', 'triggeredAlarmState',
  'config.guestFullName', 'guest.ipAddress', 'guest.toolsRunningStatus', 'summary.storage.committed', 'summary.storage.uncommitted',
  'summary.config.numVirtualDisks', 'summary.config.numEthernetCards', 'datastore']
const DS_PATHS = ['summary.name', 'summary.type', 'summary.capacity', 'summary.freeSpace', 'summary.accessible', 'host', 'triggeredAlarmState']

/** 연결 하나의 현황 전체 */
export async function readVmwareMonitor(session: SoapSession): Promise<VmwMonitor> {
  const [hostObjs, vmObjs, dsObjs, crObjs] = await Promise.all([
    listAll(session, 'HostSystem', HOST_PATHS),
    listAll(session, 'VirtualMachine', VM_PATHS),
    listAll(session, 'Datastore', DS_PATHS),
    session.isVcenter ? listAll(session, 'ComputeResource', ['name']).catch((): RawObject[] => []) : Promise.resolve([] as RawObject[]),
  ])
  // 클러스터만 이름으로 (단독 호스트의 ComputeResource 는 클러스터 아님)
  const clusterOf = new Map<string, string | null>(crObjs.map(o => [o.mor, o.type === 'ClusterComputeResource' ? text(o.props.name) : null]))
  const hosts = hostObjs.map(o => toHost(o, clusterOf)).sort((a, b) => a.name.localeCompare(b.name))
  const vms = vmObjs.filter(o => text(o.props['config.template']) !== 'true').map(toVm).sort((a, b) => a.name.localeCompare(b.name))
  const datastores = dsObjs.map(toDatastore).sort((a, b) => a.name.localeCompare(b.name))

  const nameOf = new Map<string, string>([...hosts.map(h => [h.mor, h.name] as const), ...vms.map(v => [v.mor, v.name] as const), ...datastores.map(d => [d.mor, d.name] as const)])
  const states = [...hostObjs, ...vmObjs, ...dsObjs].flatMap(o => parseAlarmStates(o.props.triggeredAlarmState ?? ''))
  const names = await alarmNames(session, states.map(s => s.alarm))
  const alarms: VmwAlarm[] = [...new Map(states.map(s => [s.key, s])).values()].map(s => ({
    ...s, name: names.get(s.alarm) || s.alarm, entityName: nameOf.get(s.entity) || s.entity,
  })).sort((a, b) => (a.status === b.status ? b.time.localeCompare(a.time) : a.status === 'red' ? -1 : 1))

  return { isVcenter: session.isVcenter, version: session.apiVersion, hosts, vms, datastores, alarms, fetchedAt: new Date().toISOString() }
}
