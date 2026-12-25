// MOAVI IP·MAC 관리 — VMware(vCenter·ESXi) 호스트·VM 의 네트워크 카드 주소 읽기 (읽기만, 설정 바꾸지 않음)
//  VM  : config.hardware.device 의 이더넷 카드(MAC · 포트 그룹) + guest.net(VMware Tools 가 알려 준 IP) → MAC 으로 합쳐 카드 하나당 하나
//        Tools 가 없으면 guest.net 이 비어 IP 없이 MAC · 네트워크만
//  호스트: config.network.vnic(vmk · 관리용, IP 있음) + config.network.pnic(vmnic · 물리 카드, 붙은 가상 스위치 이름)
//  id 는 readVmwareMonitor 의 hosts[].mor · vms[].mor 와 같은 MOR. 템플릿은 현황처럼 뺌
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { isSearchableIp } from '@/lib/net/ip'
import { decodeXmlText, nicDeviceRegex, parseNicDevices, soapResolvePortgroupNames } from '@/lib/vmware/soap'

import type { HvConnRow } from '../hv/types'
import { listAll, type RawObject } from '../vmware/monitor'
import { withVmwareSession } from '../vmware/service'
import type { HvAddresses, HvAddrHost, HvAddrVm, HvNic } from './types'

const text = (v: string | undefined) => decodeXmlText((v ?? '').trim())
/** 배열 속성의 맨 위 <tag>…</tag> 덩어리들 (속성 xsi:type 등 허용) */
const blocks = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].map(m => m[1])
/** 덩어리 안 <tag>값</tag> 의 값들 (자식 요소 없는 것만) */
const values = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, 'g'))].map(m => decodeXmlText(m[1].trim()))
const first = (xml: string, tag: string) => values(xml, tag)[0] ?? ''
/** 주소가 아닌 하위 설정(DNS 서버 · WINS · DHCP) 은 IP 를 찾기 전에 뺌 */
const strip = (xml: string, tags: string[]) => tags.reduce((s, t) => s.replace(new RegExp(`<${t}(?:\\s[^>]*)?>[\\s\\S]*?</${t}>`, 'g'), ''), xml)

/** MAC → AA:BB:CC:DD:EE:FF (형식이 아니면 '') */
export function normMac(v: string): string {
  const hex = (v ?? '').replace(/[^0-9a-fA-F]/g, '').toUpperCase()
  if (hex.length !== 12 || !/^[0-9A-F:.-]+$/i.test((v ?? '').trim())) return ''
  return hex.match(/../g)!.join(':')
}

/** 찾을 만한 IP 만 (루프백 · 링크 로컬 · 멀티캐스트 빼고), 접두사 길이 떼고, 중복 없이 */
export function cleanIps(ips: string[]): string[] {
  const out: string[] = []
  for (const raw of ips) {
    const ip = raw.trim().split('/')[0]
    if (ip && isSearchableIp(ip) && !out.includes(ip)) out.push(ip)
  }
  return out
}

export type GuestNic = { mac: string; ips: string[]; network: string; deviceKey: number | null }

/** guest.net (ArrayOfGuestNicInfo) → 카드마다 MAC · IP · 네트워크 · 장치 키(deviceConfigId) */
export function parseGuestNet(val: string): GuestNic[] {
  return blocks(val ?? '', 'GuestNicInfo').map(b => {
    const body = strip(b, ['dnsConfig', 'netBIOSConfig', 'dhcp'])
    // 맨 위 ipAddress[] 와 ipConfig 안 NetIpConfigInfoIpAddress(같은 이름 ipAddress 가 겹쳐 있음) 둘 다
    const key = first(b, 'deviceConfigId')
    return {
      mac: normMac(first(b, 'macAddress')),
      ips: cleanIps(values(body, 'ipAddress')),
      network: first(b, 'network'),
      deviceKey: key !== '' && Number.isInteger(Number(key)) ? Number(key) : null,
    }
  })
}

export type DeviceNic = { key: number | null; label: string; mac: string; network: string; portgroupKey?: string }

/** config.hardware.device → 이더넷 카드 (장치 순서 = Network adapter 1, 2 …), 분산 포트 그룹은 키만 */
export function parseDeviceNics(val: string): DeviceNic[] {
  const keys = [...(val ?? '').matchAll(nicDeviceRegex())].map(m => {
    const k = /<key>(-?\d+)<\/key>/.exec(m[2])?.[1]
    return k === undefined ? null : Number(k)
  })
  return parseNicDevices(val ?? '').map((n, i) => ({
    key: keys[i] ?? null,
    label: n.label,
    mac: normMac(n.macAddress),
    network: n.network,
    ...(n.portgroupKey && { portgroupKey: n.portgroupKey }),
  }))
}

/**
 * VM 카드 합치기 — 장치 목록이 기준(카드 하나당 하나), guest.net 은 MAC(없으면 deviceConfigId)으로 붙임
 *  네트워크: 분산 포트 그룹은 이름을 찾았으면 그 이름, 못 찾았으면 Tools 가 알려 준 이름, 그것도 없으면 장치 요약
 *  장치에 없는 게스트 카드: deviceConfigId 가 -1 이면 게스트 안쪽 인터페이스라 뺌, 그 밖에는 이름 없이 붙임
 */
export function mergeVmNics(devices: DeviceNic[], guest: GuestNic[], pgNames: Map<string, string> = new Map()): HvNic[] {
  const used = new Set<GuestNic>()
  const out: HvNic[] = devices.map(d => {
    const g = guest.find(x => !used.has(x) && d.mac && x.mac === d.mac)
      ?? guest.find(x => !used.has(x) && d.key !== null && x.deviceKey === d.key && (!x.mac || !d.mac))
    if (g) used.add(g)
    const pg = d.portgroupKey ? pgNames.get(d.portgroupKey) : undefined
    const network = d.portgroupKey ? (pg || g?.network || d.network) : (d.network || g?.network || '')
    return { mac: d.mac || g?.mac || '', ips: g?.ips ?? [], network, label: d.label }
  })
  for (const g of guest) {
    if (used.has(g) || g.deviceKey === -1 || (!g.mac && !g.ips.length)) continue
    out.push({ mac: g.mac, ips: g.ips, network: g.network, label: '' })
  }
  return out
}

export type HostVnic = HvNic & { portgroupKey?: string }

/** config.network.vnic (ArrayOfHostVirtualNic) → vmk 카드 (role 'mgmt'), 분산 스위치면 포트 그룹 키 */
export function parseHostVnics(val: string): HostVnic[] {
  return blocks(val ?? '', 'HostVirtualNic').map(b => {
    const spec = blocks(b, 'spec')[0] ?? ''
    const ip = blocks(spec, 'ip')[0] ?? ''
    const dvPort = blocks(spec, 'distributedVirtualPort')[0] ?? ''
    const pgKey = first(dvPort, 'portgroupKey')
    // spec.ip.ipAddress(IPv4) + spec.ip.ipV6Config.ipV6Address[].ipAddress
    return {
      mac: normMac(first(spec, 'mac')),
      ips: cleanIps(values(ip, 'ipAddress')),
      network: first(b.replace(spec, ''), 'portgroup') || first(spec, 'portgroup'),
      label: first(b, 'device'),
      role: 'mgmt' as const,
      ...(pgKey && { portgroupKey: pgKey }),
    }
  })
}

/** config.network.vswitch · proxySwitch → 물리 카드 키(key-vim.host.PhysicalNic-vmnic0)마다 붙은 스위치 이름 */
export function parseUplinks(vswitchVal: string, proxyVal: string): Map<string, string> {
  const out = new Map<string, string>()
  const add = (body: string, name: string) => {
    if (!name) return
    // spec 안에도 장치 이름이 있지만 맨 위 pnic[] (카드 키) 만 씀
    for (const k of values(body.replace(/<spec(?:\s[^>]*)?>[\s\S]*<\/spec>/, ''), 'pnic')) if (!out.has(k)) out.set(k, name)
  }
  for (const b of blocks(vswitchVal ?? '', 'HostVirtualSwitch')) add(b, first(b.replace(/<spec(?:\s[^>]*)?>[\s\S]*<\/spec>/, ''), 'name'))
  for (const b of blocks(proxyVal ?? '', 'HostProxySwitch')) add(b, first(b, 'dvsName'))
  return out
}

/** config.network.pnic (ArrayOfPhysicalNic) → vmnic 카드 (role 'phys', IP 없음) */
export function parseHostPnics(val: string, uplinks: Map<string, string> = new Map()): HvNic[] {
  return blocks(val ?? '', 'PhysicalNic').map(b => ({
    mac: normMac(first(b, 'mac')),
    ips: [],
    network: uplinks.get(first(b, 'key')) ?? '',
    label: first(b, 'device'),
    role: 'phys' as const,
  }))
}

/** 호스트 개체 하나 → 주소 (portgroupKey 는 이름을 찾은 뒤 지움) */
export function toAddrHost(o: RawObject, pgNames: Map<string, string> = new Map()): HvAddrHost {
  const p = o.props
  const uplinks = parseUplinks(p['config.network.vswitch'] ?? '', p['config.network.proxySwitch'] ?? '')
  const vnics: HvNic[] = parseHostVnics(p['config.network.vnic'] ?? '').map(({ portgroupKey, ...n }) => ({
    ...n, network: n.network || (portgroupKey ? pgNames.get(portgroupKey) ?? '' : ''),
  }))
  return { id: o.mor, name: text(p.name) || o.mor, nics: [...vnics, ...parseHostPnics(p['config.network.pnic'] ?? '', uplinks)] }
}

/** VM 개체 하나 → 주소 */
export function toAddrVm(o: RawObject, pgNames: Map<string, string> = new Map()): HvAddrVm {
  const p = o.props
  return {
    id: o.mor,
    name: text(p.name) || o.mor,
    hostId: text(p['runtime.host']),
    nics: mergeVmNics(parseDeviceNics(p['config.hardware.device'] ?? ''), parseGuestNet(p['guest.net'] ?? ''), pgNames),
  }
}

const HOST_PATHS = ['name', 'config.network.vnic', 'config.network.pnic', 'config.network.vswitch', 'config.network.proxySwitch']
const VM_PATHS = ['name', 'runtime.host', 'config.template', 'config.hardware.device', 'guest.net']

/** 연결 하나의 호스트·VM 주소 — 실패하면 오류를 던짐 (호출자가 연결별로 처리) */
export async function readVmwareAddresses(conn: HvConnRow): Promise<HvAddresses> {
  return withVmwareSession(conn, async session => {
    const [hostObjs, vmObjs] = await Promise.all([
      listAll(session, 'HostSystem', HOST_PATHS),
      listAll(session, 'VirtualMachine', VM_PATHS),
    ])
    const vmList = vmObjs.filter(o => text(o.props['config.template']) !== 'true')
    // 분산 포트 그룹 이름 — 한 번에 찾음 (못 찾아도 주소는 그대로 보여 줌)
    const pgKeys = [
      ...vmList.flatMap(o => parseDeviceNics(o.props['config.hardware.device'] ?? '').flatMap(n => (n.portgroupKey ? [n.portgroupKey] : []))),
      ...hostObjs.flatMap(o => parseHostVnics(o.props['config.network.vnic'] ?? '').flatMap(n => (n.portgroupKey && !n.network ? [n.portgroupKey] : []))),
    ]
    const pgNames = pgKeys.length ? await soapResolvePortgroupNames(session, pgKeys).catch(() => new Map<string, string>()) : new Map<string, string>()
    return {
      hosts: hostObjs.map(o => toAddrHost(o, pgNames)).sort((a, b) => a.name.localeCompare(b.name)),
      vms: vmList.map(o => toAddrVm(o, pgNames)).sort((a, b) => a.name.localeCompare(b.name)),
    }
  })
}
