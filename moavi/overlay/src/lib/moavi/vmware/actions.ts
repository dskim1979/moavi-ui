// MOAVI VMware VM 관리 — 전원(켜기·게스트 종료·게스트 재시작·일시 정지·강제 끄기·리셋), 스냅샷(만들기·되돌리기·지우기), VMware 안 복제
//  vSphere 표준 API 호출만 (고객이 가진 vSphere 라이선스 안에서). 무료 ESXi 는 API 가 읽기 전용이라 RestrictedVersion 으로 거절됨 → 알아듣게 바꿔 알림
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { describeSoapFault, extractProp, soapCreateSnapshot, soapRemoveSnapshot, soapRequest, decodeXmlText, type SoapSession } from '@/lib/vmware/soap'

export const VM_ACTIONS = ['powerOn', 'shutdownGuest', 'rebootGuest', 'suspend', 'powerOff', 'reset', 'snapshot', 'revertSnapshot', 'removeSnapshot', 'clone'] as const
export type VmAction = typeof VM_ACTIONS[number]

export type VmSnapshot = { mor: string; name: string; description: string; created: string; current: boolean; depth: number }

const ENV = (inner: string) => `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:urn="urn:vim25"><soapenv:Body>${inner}</soapenv:Body></soapenv:Envelope>`
const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const MOR = /^[A-Za-z0-9_.:-]{1,80}$/

export class VmwareActionError extends Error {
  constructor(message: string, readonly code: 'restricted' | 'state' | 'fault' | 'input' | 'timeout') { super(message) }
}

/** SOAP 고장 → 알아듣는 말 */
export function faultMessage(xml: string, en: boolean): VmwareActionError | null {
  if (!/faultstring|<soapenv:Fault|<soap:Fault/i.test(xml)) return null
  if (/RestrictedVersion|prohibits execution/i.test(xml)) return new VmwareActionError(en ? 'This ESXi license (e.g. the free hypervisor) only allows reading through the API. Do it in the ESXi/vCenter client.' : '이 ESXi 라이선스(무료 버전 등)는 API 로 읽기만 허용합니다. ESXi·vCenter 화면에서 직접 하세요.', 'restricted')
  if (/InvalidPowerState|InvalidState/.test(xml)) return new VmwareActionError(en ? 'The VM is not in a state that allows this.' : '지금 VM 상태에서는 할 수 없는 작업입니다.', 'state')
  if (/ToolsUnavailable/.test(xml)) return new VmwareActionError(en ? 'VMware Tools is not running in the guest — use power off instead.' : '게스트에 VMware Tools 가 돌고 있지 않습니다 — 강제 끄기를 쓰세요.', 'state')
  if (/NoPermission/.test(xml)) return new VmwareActionError(en ? 'The VMware account of this connection has no permission for this.' : '이 연결에 등록된 VMware 계정에 이 작업 권한이 없습니다.', 'fault')
  return new VmwareActionError(describeSoapFault(xml) || 'vSphere fault', 'fault')
}

async function call(session: SoapSession, inner: string, en: boolean) {
  const res = await soapRequest(session.baseUrl, ENV(inner), session.cookie, session.insecureTLS)
  const f = faultMessage(res.text, en)
  if (f) throw f
  return res.text
}

/** 작업(Task) 끝날 때까지 — 끝나면 오류를 알아듣게, 시간이 다 되면 'running' */
async function waitTask(session: SoapSession, task: string, timeoutMs: number, en: boolean): Promise<'done' | 'running'> {
  const body = ENV(`<urn:RetrievePropertiesEx><urn:_this type="PropertyCollector">${session.propertyCollector}</urn:_this><urn:specSet><urn:propSet><urn:type>Task</urn:type><urn:pathSet>info.state</urn:pathSet><urn:pathSet>info.error</urn:pathSet></urn:propSet><urn:objectSet><urn:obj type="Task">${task}</urn:obj><urn:skip>false</urn:skip></urn:objectSet></urn:specSet><urn:options/></urn:RetrievePropertiesEx>`)
  const until = Date.now() + timeoutMs
  while (Date.now() < until) {
    await new Promise(r => setTimeout(r, 1500))
    const res = await soapRequest(session.baseUrl, body, session.cookie, session.insecureTLS)
    const state = extractProp(res.text, 'info.state').trim()
    if (state === 'success') return 'done'
    if (state === 'error') {
      const err = extractProp(res.text, 'info.error')
      const f = faultMessage(`<faultstring>${err}</faultstring>${err}`, en)
      throw f ?? new VmwareActionError(decodeXmlText(/<localizedMessage>([\s\S]*?)<\/localizedMessage>/.exec(err)?.[1] ?? 'vSphere task failed'), 'fault')
    }
  }
  return 'running'
}

const taskOf = (xml: string) => /<returnval type="Task">([^<]+)<\/returnval>/.exec(xml)?.[1]

/** VM 의 스냅샷 (트리를 펼쳐 깊이와 함께) */
export function parseSnapshots(snapshotVal: string, current: string): VmSnapshot[] {
  const out: VmSnapshot[] = []
  // VirtualMachineSnapshotTree: <snapshot>mor</snapshot> … <name> … <description> … <createTime> … <childSnapshotList>…
  let depth = 0
  const re = /<(\/?)(childSnapshotList|rootSnapshotList)\b[^>]*>|<snapshot\b[^>]*type="VirtualMachineSnapshot"[^>]*>([^<]+)<\/snapshot>|<name>([\s\S]*?)<\/name>|<description>([\s\S]*?)<\/description>|<createTime>([^<]+)<\/createTime>/g
  let cur: VmSnapshot | null = null
  for (const m of snapshotVal.matchAll(re)) {
    if (m[2]) { depth += m[1] ? -1 : 1; continue }
    if (m[3] !== undefined) { cur = { mor: m[3].trim(), name: '', description: '', created: '', current: m[3].trim() === current, depth: Math.max(0, depth - 1) }; out.push(cur); continue }
    if (!cur) continue
    if (m[4] !== undefined && !cur.name) cur.name = decodeXmlText(m[4].trim())
    else if (m[5] !== undefined && !cur.description) cur.description = decodeXmlText(m[5].trim())
    else if (m[6] !== undefined && !cur.created) cur.created = m[6].trim()
  }
  return out
}

export async function listSnapshots(session: SoapSession, vm: string): Promise<VmSnapshot[]> {
  if (!MOR.test(vm)) throw new VmwareActionError('bad vm id', 'input')
  const res = await soapRequest(session.baseUrl, ENV(`<urn:RetrievePropertiesEx><urn:_this type="PropertyCollector">${session.propertyCollector}</urn:_this><urn:specSet><urn:propSet><urn:type>VirtualMachine</urn:type><urn:pathSet>snapshot</urn:pathSet></urn:propSet><urn:objectSet><urn:obj type="VirtualMachine">${vm}</urn:obj><urn:skip>false</urn:skip></urn:objectSet></urn:specSet><urn:options/></urn:RetrievePropertiesEx>`), session.cookie, session.insecureTLS)
  const val = extractProp(res.text, 'snapshot')
  const current = /<currentSnapshot[^>]*>([^<]+)<\/currentSnapshot>/.exec(val)?.[1]?.trim() ?? ''
  return parseSnapshots(val, current)
}

export type ActionInput = { action: VmAction; name?: string; snapshot?: string; description?: string; memory?: boolean }

/** VM 작업 하나 — 돌려주는 값: 'done'(끝남) · 'running'(vSphere 에서 아직 진행 중) */
export async function runVmAction(session: SoapSession, vm: string, input: ActionInput, en: boolean): Promise<'done' | 'running'> {
  if (!MOR.test(vm)) throw new VmwareActionError('bad vm id', 'input')
  const me = `<urn:_this type="VirtualMachine">${vm}</urn:_this>`
  const task = async (method: string, extra = '', timeoutMs = 90_000) => {
    const t = taskOf(await call(session, `<urn:${method}>${me}${extra}</urn:${method}>`, en))
    return t ? waitTask(session, t, timeoutMs, en) : 'done' as const
  }
  switch (input.action) {
    case 'powerOn': return task('PowerOnVM_Task')
    case 'powerOff': return task('PowerOffVM_Task')
    case 'reset': return task('ResetVM_Task')
    case 'suspend': return task('SuspendVM_Task')
    case 'shutdownGuest': await call(session, `<urn:ShutdownGuest>${me}</urn:ShutdownGuest>`, en); return 'running'
    case 'rebootGuest': await call(session, `<urn:RebootGuest>${me}</urn:RebootGuest>`, en); return 'running'
    case 'snapshot': {
      const name = (input.name ?? '').trim().slice(0, 80)
      if (!name) throw new VmwareActionError(en ? 'Enter a snapshot name.' : '스냅샷 이름을 넣으세요.', 'input')
      try {
        await soapCreateSnapshot(session, vm, esc(name), esc((input.description ?? '').slice(0, 500)), false, { timeoutMs: 10 * 60_000 })
      } catch (e) {
        const f = faultMessage(`<faultstring>${String((e as Error)?.message ?? '')}</faultstring>`, en)
        throw f ?? e
      }
      return 'done'
    }
    case 'revertSnapshot': {
      if (!input.snapshot || !MOR.test(input.snapshot)) throw new VmwareActionError('bad snapshot id', 'input')
      const t = taskOf(await call(session, `<urn:RevertToSnapshot_Task><urn:_this type="VirtualMachineSnapshot">${input.snapshot}</urn:_this></urn:RevertToSnapshot_Task>`, en))
      return t ? waitTask(session, t, 10 * 60_000, en) : 'done'
    }
    case 'removeSnapshot': {
      if (!input.snapshot || !MOR.test(input.snapshot)) throw new VmwareActionError('bad snapshot id', 'input')
      await soapRemoveSnapshot(session, input.snapshot, false, { timeoutMs: 30 * 60_000 })
      return 'done'
    }
    case 'clone': {
      if (!session.isVcenter) throw new VmwareActionError(en ? 'Cloning needs vCenter — a standalone ESXi host has no clone API.' : '복제는 vCenter 에서만 됩니다 — 단독 ESXi 에는 복제 기능이 없습니다.', 'restricted')
      const name = (input.name ?? '').trim().slice(0, 80)
      if (!name) throw new VmwareActionError(en ? 'Enter a name for the clone.' : '복제본 이름을 넣으세요.', 'input')
      const parent = extractProp(await call(session, `<urn:RetrievePropertiesEx><urn:_this type="PropertyCollector">${session.propertyCollector}</urn:_this><urn:specSet><urn:propSet><urn:type>VirtualMachine</urn:type><urn:pathSet>parent</urn:pathSet></urn:propSet><urn:objectSet><urn:obj type="VirtualMachine">${vm}</urn:obj><urn:skip>false</urn:skip></urn:objectSet></urn:specSet><urn:options/></urn:RetrievePropertiesEx>`, en), 'parent').trim()
      if (!MOR.test(parent)) throw new VmwareActionError(en ? 'Could not find the folder of the VM.' : 'VM 의 폴더를 찾지 못했습니다.', 'fault')
      // 같은 호스트·데이터스토어·폴더에, 꺼진 채로 (전체 복사라 오래 걸림 — 끝까지 기다리지 않음)
      const t = taskOf(await call(session, `<urn:CloneVM_Task>${me}<urn:folder type="Folder">${parent}</urn:folder><urn:name>${esc(name)}</urn:name><urn:spec><urn:location/><urn:template>false</urn:template><urn:powerOn>false</urn:powerOn></urn:spec></urn:CloneVM_Task>`, en))
      return t ? waitTask(session, t, 20_000, en) : 'done'
    }
  }
}
