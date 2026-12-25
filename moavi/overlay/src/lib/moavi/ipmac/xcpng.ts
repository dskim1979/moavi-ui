// MOAVI IP·MAC 관리 — Citrix XenServer 주소 읽기 (풀 마스터 XAPI 직접 연결, 읽기만)
//  host · PIF · network · VM · VIF · VM_guest_metrics 를 get_all_records 로 한 번씩 → VM 수와 관계없이 호출 6번
//  id 는 현황(lib/moavi/hv/xcpng.ts)과 같게 host.uuid · VM.uuid, VM 의 hostId 도 같은 규칙(resident_on → affinity → 호스트가 하나면 그것)
//  VM IP 는 게스트 도구가 VM_guest_metrics.networks 에 알려 준 것만 ('<VIF device>/ip' · '/ipv4/n' · '/ipv6/n'), 켜진 VM 만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { decryptSecret } from '@/lib/crypto/secret'
import { isSearchableIp } from '@/lib/net/ip'
import { XAPI_NULL_REF, xapiCall, xapiLogin, xapiLogout, type XapiSession } from '@/lib/xcpng/xapi-client'
import { VmwareActionError } from '../vmware/actions'
import { xcpngError } from '../hv/xcpng'
import { credsOf, type HvConnRow } from '../hv/types'
import type { HvAddresses, HvAddrHost, HvAddrVm, HvNic } from './types'

type Rec = Record<string, any>
type Recs = Record<string, Rec>

export type XapiAddrRecords = { hosts: Recs; pifs: Recs; networks: Recs; vms: Recs; vifs: Recs; guestMetrics: Recs }

const isRef = (r: unknown): r is string => typeof r === 'string' && r !== '' && r !== XAPI_NULL_REF

/** 'aa:bb:cc:dd:ee:ff' · 'aa-bb-…' · 'aabbcc…' → 'AA:BB:CC:DD:EE:FF', 아니면 '' */
export function normMac(v: unknown): string {
  const hex = String(v ?? '').replace(/[:\-.\s]/g, '').toUpperCase()
  if (!/^[0-9A-F]{12}$/.test(hex) || /^0{12}$/.test(hex)) return ''
  return hex.match(/../g)!.join(':')
}

/** IP 목록 정리: '/24' 떼고, 루프백·링크 로컬 등 빼고, 중복 빼기 (순서 유지) */
export function cleanIps(list: unknown[]): string[] {
  const out: string[] = []
  for (const v of list) {
    const ip = String(v ?? '').trim().split('/')[0]
    if (ip && isSearchableIp(ip) && !out.includes(ip)) out.push(ip)
  }
  return out
}

/** VM_guest_metrics.networks → VIF device('0','1'…)마다 IP 목록 ('0/ip' 를 먼저, 그다음 ipv4 · ipv6 순서) */
export function guestIpsByDevice(networks: Record<string, unknown> | undefined): Map<string, string[]> {
  const raw = new Map<string, { k: string; v: unknown }[]>()
  for (const [k, v] of Object.entries(networks ?? {})) {
    const m = /^(\d+)\/(ip|ipv4\/\d+|ipv6\/\d+)$/.exec(k)
    if (!m) continue
    const l = raw.get(m[1]) ?? []
    l.push({ k: m[2], v })
    raw.set(m[1], l)
  }
  const rank = (k: string) => (k === 'ip' ? 0 : k.startsWith('ipv4') ? 1 : 2)
  const out = new Map<string, string[]>()
  for (const [dev, l] of raw) {
    l.sort((a, b) => rank(a.k) - rank(b.k) || a.k.localeCompare(b.k, undefined, { numeric: true }))
    const ips = cleanIps(l.map(x => x.v))
    if (ips.length) out.set(dev, ips)
  }
  return out
}

const devNum = (d: unknown) => {
  const n = Number(d)
  return Number.isFinite(n) ? n : 1e9
}

/** XAPI 레코드 → 주소 모양 (시험하기 쉽게 따로) */
export function buildXcpngAddresses(r: XapiAddrRecords): HvAddresses {
  const netName = (ref: unknown) => (isRef(ref) ? String(r.networks[ref]?.name_label ?? '').trim() : '')
  const hostUuid = (ref: unknown) => (isRef(ref) ? r.hosts[ref]?.uuid : undefined) ?? ''
  const hostEntries = Object.entries(r.hosts)

  // 호스트: 관리 PIF → mgmt, 물리 PIF → phys, 그 밖의 가상 PIF(VLAN · 본드)는 IP 가 있을 때만 mgmt 로
  const pifsByHost = new Map<string, Rec[]>()
  for (const p of Object.values(r.pifs)) {
    if (!isRef(p.host) || !r.hosts[p.host]) continue
    const l = pifsByHost.get(p.host) ?? []
    l.push(p)
    pifsByHost.set(p.host, l)
  }
  const hosts: HvAddrHost[] = hostEntries.map(([ref, h]): HvAddrHost => {
    const pifs = (pifsByHost.get(ref) ?? []).slice().sort((a, b) =>
      (b.management === true ? 1 : 0) - (a.management === true ? 1 : 0) ||
      String(a.device ?? '').localeCompare(String(b.device ?? ''), undefined, { numeric: true }) ||
      Number(a.VLAN ?? -1) - Number(b.VLAN ?? -1))
    const nics: HvNic[] = []
    for (const p of pifs) {
      const ips = cleanIps([p.IP, ...(Array.isArray(p.IPv6) ? p.IPv6 : [])])
      const mgmt = p.management === true
      const physical = p.physical === true
      if (!mgmt && !physical && !ips.length) continue
      const dev = String(p.device ?? '')
      const vlan = Number(p.VLAN ?? -1)
      nics.push({
        mac: normMac(p.MAC),
        ips,
        network: netName(p.network),
        label: vlan >= 0 && dev ? `${dev} VLAN ${vlan}` : dev,
        role: mgmt || !physical ? 'mgmt' : 'phys',
      })
    }
    // host.address(관리 IP)가 어느 PIF 에도 없으면 관리 카드에 붙임 (관리 카드가 없으면 하나 만듦)
    const addr = cleanIps([h.address])[0]
    if (addr && !nics.some(n => n.ips.includes(addr))) {
      const m = nics.find(n => n.role === 'mgmt')
      if (m) m.ips.unshift(addr)
      else nics.unshift({ mac: '', ips: [addr], network: '', label: '', role: 'mgmt' })
    }
    return { id: String(h.uuid ?? ''), name: h.name_label || h.hostname || h.uuid, nics }
  }).filter(h => h.id).sort((a, b) => a.name.localeCompare(b.name))

  const onlyHost = hosts.length === 1 ? hosts[0].id : ''

  // VM: 템플릿 · 컨트롤 도메인 · 스냅샷 빼기 (현황과 같게)
  const vms: HvAddrVm[] = []
  for (const v of Object.values(r.vms)) {
    if (v.is_a_template || v.is_control_domain || v.is_a_snapshot || !v.uuid) continue
    const on = v.power_state === 'Running'
    const gm = on && isRef(v.guest_metrics) ? r.guestMetrics[v.guest_metrics] : undefined
    const ipsByDev = guestIpsByDevice(gm?.networks)
    const vifs = ((Array.isArray(v.VIFs) ? v.VIFs : []) as string[])
      .map(ref => r.vifs[ref]).filter((x): x is Rec => !!x)
      .sort((a, b) => devNum(a.device) - devNum(b.device))
    const nics: HvNic[] = vifs.map(f => {
      const dev = String(f.device ?? '')
      return { mac: normMac(f.MAC), ips: ipsByDev.get(dev) ?? [], network: netName(f.network), label: dev ? `VIF ${dev}` : '' }
    })
    vms.push({
      id: String(v.uuid),
      name: v.name_label || v.uuid,
      hostId: hostUuid(v.resident_on) || hostUuid(v.affinity) || onlyHost,
      nics,
    })
  }
  vms.sort((a, b) => a.name.localeCompare(b.name))
  return { hosts, vms }
}

const all = (s: XapiSession, cls: string) => xapiCall<Recs>(s, `${cls}.get_all_records`)

async function readRecords(s: XapiSession): Promise<XapiAddrRecords> {
  const [hosts, pifs, networks, vms, vifs, guestMetrics] = await Promise.all([
    all(s, 'host'), all(s, 'PIF'), all(s, 'network'), all(s, 'VM'), all(s, 'VIF'), all(s, 'VM_guest_metrics'),
  ])
  return { hosts, pifs, networks, vms, vifs, guestMetrics }
}

/** 연결 하나의 호스트·VM 주소 — 현황과 같은 XAPI 직접 연결만 (Xen Orchestra 연결은 현황도 없음) */
export async function readXcpngAddresses(conn: HvConnRow): Promise<HvAddresses> {
  if (conn.subType !== 'xapi')
    throw new VmwareActionError('풀 마스터 XAPI 로 직접 연결해야 합니다 — Xen Orchestra 연결로는 안 됩니다. 풀 마스터를 XAPI 연결로 추가하세요.', 'fault')
  const { user, password } = credsOf(conn.apiTokenEnc, decryptSecret, 'root')
  let s: XapiSession
  try {
    s = await xapiLogin(conn.baseUrl, user, password, conn.insecureTLS)
  } catch (e) {
    throw xcpngError(e, false)
  }
  try {
    return buildXcpngAddresses(await readRecords(s))
  } catch (e) {
    throw xcpngError(e, false)
  } finally {
    await xapiLogout(s).catch(() => {})
  }
}
