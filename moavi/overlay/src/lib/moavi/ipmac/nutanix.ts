// MOAVI IP·MAC 관리 — Nutanix AHV 호스트·VM 의 MAC · IP 읽기 (읽기만)
//  접속은 하이퍼바이저 현황(lib/moavi/hv/nutanix.ts)과 같음: Prism Element REST v2.0, Basic 인증, 공용 TLS 확인
//  부르는 것: GET v2.0/hosts · GET v2.0/vms?include_vm_nic_config=true · GET v2.0/networks(이름 찾기, 실패해도 계속)
//  id 는 현황과 같은 Prism uuid (hosts[].mor · vms[].mor), VM 의 hostId 는 host_uuid (= vm.host)
//  해석 함수는 v3(spec/status.resources.nic_list) 모양도 받음 — 시험·Prism Central 응답 대비
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { decryptSecret } from '@/lib/crypto/secret'
import { isSearchableIp } from '@/lib/net/ip'

import { credsOf, type HvConnRow } from '../hv/types'
import { formatMac } from './rows'
import type { HvAddrHost, HvAddrVm, HvAddresses, HvNic } from './types'

const V2 = '/PrismGateway/services/rest/v2.0'

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v))
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : [])
const ents = (j: any): any[] => arr(j?.entities)

/** MAC → AA:BB:CC:DD:EE:FF, 형식이 아니면 '' (지어내지 않음) */
export function nutanixMac(raw: unknown): string {
  const m = formatMac(str(raw))
  return /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(m) ? m : ''
}

/** 검색할 만한 IP 만, 순서 유지 · 중복 제거 (루프백·링크 로컬 뺌) */
export function cleanIps(list: unknown[]): string[] {
  const out: string[] = []
  for (const v of list) {
    const ip = str(v).trim().split('/')[0]
    if (ip && isSearchableIp(ip) && !out.includes(ip)) out.push(ip)
  }
  return out
}

/** v2 카드 하나의 IP: 실제 보고된 값(ip_addresses · ip_address) 먼저, 없을 때만 요청한 값(requested_ip_address) */
function v2NicIps(n: any): string[] {
  const actual = cleanIps([...arr(n?.ip_addresses), n?.ip_address])
  return actual.length ? actual : cleanIps([n?.requested_ip_address])
}

/** v3 카드의 ip_endpoint_list → IP */
const v3Ips = (n: any): string[] => cleanIps(arr(n?.ip_endpoint_list).map((e: any) => e?.ip))

/** v3 VM 의 카드: status 쪽(실제 할당) 우선, 거기 IP 가 없으면 같은 MAC 의 spec 쪽 IP */
function v3Nics(v: any): HvNic[] {
  const st = arr(v?.status?.resources?.nic_list)
  const sp = arr(v?.spec?.resources?.nic_list)
  const list = st.length ? st : sp
  return list.map((n: any, i: number) => {
    const mac = nutanixMac(n?.mac_address)
    let ips = v3Ips(n)
    if (!ips.length && st.length) {
      const twin = sp.find((s: any) => mac && nutanixMac(s?.mac_address) === mac) ?? (sp.length === st.length ? sp[i] : undefined)
      if (twin) ips = v3Ips(twin)
    }
    return { mac, ips, network: str(n?.subnet_reference?.name), label: str(n?.name) || `NIC ${i + 1}` }
  })
}

/** VM 목록 해석 — v2(vm_nics) · v3(metadata/spec/status) 둘 다. CVM 은 뺌 */
export function parseNutanixVms(entities: any[], networkNames: Map<string, string> = new Map()): HvAddrVm[] {
  const out: HvAddrVm[] = []
  for (const v of entities) {
    if (!v || typeof v !== 'object') continue
    if (v.is_controller_vm === true || v.controllerVm === true) continue
    const v3 = !!(v.metadata || v.spec || v.status)
    if (v3) {
      const id = str(v.metadata?.uuid)
      if (!id) continue
      out.push({
        id,
        name: str(v.status?.name || v.spec?.name) || id,
        hostId: str(v.status?.resources?.host_reference?.uuid || v.spec?.resources?.host_reference?.uuid),
        nics: v3Nics(v),
      })
    } else {
      const id = str(v.uuid)
      if (!id) continue
      out.push({
        id,
        name: str(v.name) || id,
        hostId: str(v.host_uuid),
        nics: arr(v.vm_nics).map((n: any, i: number) => ({
          mac: nutanixMac(n?.mac_address),
          ips: v2NicIps(n),
          network: networkNames.get(str(n?.network_uuid)) ?? '',
          label: str(n?.name) || `NIC ${i + 1}`,
        })),
      })
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

/** 관리 카드 하나 (IP 가 쓸 만할 때만) */
function mgmtNic(ip: unknown, label: string): HvNic[] {
  const ips = cleanIps([ip])
  return ips.length ? [{ mac: '', ips, network: '', label, role: 'mgmt' }] : []
}

/** 호스트 목록 해석 — 하이퍼바이저 관리 IP('Host') + CVM IP('CVM'). IPMI 는 뺌. MAC 은 Prism 이 안 줘서 '' */
export function parseNutanixHosts(entities: any[]): HvAddrHost[] {
  const out: HvAddrHost[] = []
  for (const h of entities) {
    if (!h || typeof h !== 'object') continue
    const v3 = !!(h.metadata || h.spec || h.status)
    const id = str(v3 ? h.metadata?.uuid : h.uuid)
    if (!id) continue
    const r = v3 ? (h.status?.resources ?? h.spec?.resources ?? {}) : {}
    const hvIp = v3 ? r.hypervisor?.ip : h.hypervisor_address
    const cvmIp = v3 ? r.controller_vm?.ip : h.service_vmexternal_ip
    out.push({
      id,
      name: str(v3 ? h.status?.name || h.spec?.name : h.name) || id,
      nics: [...mgmtNic(hvIp, 'Host'), ...mgmtNic(cvmIp, 'CVM')],
    })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

/** v2 networks → uuid 별 이름 */
export function networkNameMap(entities: any[]): Map<string, string> {
  return new Map(entities.map(n => [str(n?.uuid), str(n?.name)] as const).filter(([k, v]) => k && v))
}

/** GET 한 번 — 현황과 같은 머리글·TLS 확인·30초 */
async function get(conn: HvConnRow, path: string): Promise<any> {
  const { user, password } = credsOf(conn.apiTokenEnc, decryptSecret, 'admin')
  const opts: Record<string, any> = {
    method: 'GET',
    headers: { Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`, Accept: 'application/json', 'Accept-Encoding': 'identity' },
    signal: AbortSignal.timeout(30_000),
  }
  opts.dispatcher = (await import('@/lib/moavi/peertls/agents')).trustAgent() // 국가용 ③ — 공용 TLS 확인 (등록 CA·고정 지문)
  const res = await fetch(`${conn.baseUrl.replace(/\/$/, '')}${path}`, opts)
  const text = await res.text().catch(() => '')
  if (!res.ok) throw new Error(`Nutanix GET ${path.split('?')[0]}: ${res.status} ${text.slice(0, 300)}`)
  if (!text) return {}
  try { return JSON.parse(text) } catch { return {} }
}

/** 연결 하나의 호스트·VM 주소 (실패하면 던짐, 네트워크 이름만은 못 읽어도 계속) */
export async function readNutanixAddresses(conn: HvConnRow): Promise<HvAddresses> {
  const [hosts, vms, nets] = await Promise.all([
    get(conn, `${V2}/hosts`).then(ents),
    get(conn, `${V2}/vms?include_vm_nic_config=true`).then(ents),
    get(conn, `${V2}/networks`).then(ents).catch(() => [] as any[]),
  ])
  return { hosts: parseNutanixHosts(hosts), vms: parseNutanixVms(vms, networkNameMap(nets)) }
}
