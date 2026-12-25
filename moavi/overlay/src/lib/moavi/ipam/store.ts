// MOAVI IP 관리 — 서브넷과 IP 예약·할당 저장 (settings 'moavi_ipam' 한 행, provider 테넌트)
//  하이퍼바이저 설정은 바꾸지 않음 — MOAVI 안의 관리 대장. 실제 쓰임은 IP·MAC 관리 표와 견줘서 화면에 표시
//  같은 주소를 두 사람이 동시에 예약하지 않도록 이 서버 안에서 한 번에 하나씩 고침
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipam/ 로 복사합니다. 수정은 moavi/overlay 에서.

import crypto from 'crypto'

import { getSetting, setSetting } from '@/lib/db/settings'
import { bi } from '@/lib/moavi/i18n'

import { inCidr, intToIp, ipToInt, MIN_PREFIX, overlaps, parseCidr } from './cidr'
import type { IpamEntry, IpamSubnet, IpamVmRef } from './usage'

export const IPAM_SETTING_KEY = 'moavi_ipam'
export const IPAM_TENANT = 'default'
const MAX_SUBNETS = 500
const MAX_ENTRIES = 20000
const KINDS = new Set(['pve', 'vmware', 'hyperv', 'nutanix', 'xcpng'])

export type IpamState = { subnets: IpamSubnet[]; entries: IpamEntry[] }

export async function readIpam(): Promise<IpamState> {
  const v = await getSetting<Partial<IpamState>>(IPAM_SETTING_KEY, IPAM_TENANT).catch(() => null)
  return { subnets: Array.isArray(v?.subnets) ? v!.subnets! : [], entries: Array.isArray(v?.entries) ? v!.entries! : [] }
}

let chain: Promise<unknown> = Promise.resolve()
/** 읽고-고치고-쓰기를 한 번에 하나씩 */
function edit<T>(fn: (s: IpamState) => T | Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const s = await readIpam()
    const out = await fn(s)
    await setSetting(IPAM_SETTING_KEY, IPAM_TENANT, s)
    return out
  })
  chain = run.catch(() => undefined)
  return run
}

const text = (v: unknown, max: number) => String(v ?? '').replace(/[\r\n\t]/g, ' ').trim().slice(0, max)

function normMac(v: unknown): string | null {
  const s = String(v ?? '').trim().toLowerCase().replace(/-/g, ':')
  if (!s) return null
  if (!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(s)) throw bi('MAC 주소 형식이 올바르지 않습니다 (예: bc:24:11:aa:bb:cc)', 'Invalid MAC address (e.g. bc:24:11:aa:bb:cc)')
  return s
}

function vmRef(v: any): IpamVmRef | null {
  if (!v || typeof v !== 'object') return null
  const key = text(v.key, 200)
  const name = text(v.name, 120)
  const kind = String(v.kind ?? '')
  if (!key || !name || !KINDS.has(kind)) throw bi('할당할 VM 정보가 올바르지 않습니다', 'Invalid VM to assign')
  return { key, name, kind: kind as IpamVmRef['kind'], connId: text(v.connId, 120) }
}

type SubnetInput = { name?: string; cidr?: string; gateway?: string | null; vlan?: number | string | null; note?: string }

function cleanSubnet(input: SubnetInput, prev?: IpamSubnet) {
  const name = text(input.name ?? prev?.name, 80)
  if (!name) throw bi('서브넷 이름을 입력하세요', 'Enter a subnet name')
  const c = parseCidr(String(input.cidr ?? prev?.cidr ?? ''))
  if (!c) throw bi('서브넷 주소 형식이 올바르지 않습니다 (예: 192.168.10.0/24)', 'Invalid subnet (e.g. 192.168.10.0/24)')
  if (c.prefix < MIN_PREFIX) throw bi(`서브넷은 /${MIN_PREFIX} 보다 작아야 합니다`, `The subnet must be /${MIN_PREFIX} or smaller`)
  const gwRaw = input.gateway === undefined ? prev?.gateway ?? '' : String(input.gateway ?? '').trim()
  let gateway: string | null = null
  if (gwRaw) {
    if (ipToInt(gwRaw) === null || !inCidr(c, gwRaw)) throw bi('게이트웨이는 서브넷 안의 주소여야 합니다', 'The gateway must be an address inside the subnet')
    gateway = intToIp(ipToInt(gwRaw)!)
  }
  const vlanRaw = input.vlan === undefined ? prev?.vlan ?? null : input.vlan
  let vlan: number | null = null
  if (vlanRaw !== null && vlanRaw !== '' && vlanRaw !== undefined) {
    vlan = Number(vlanRaw)
    if (!Number.isInteger(vlan) || vlan < 1 || vlan > 4094) throw bi('VLAN 은 1~4094 사이여야 합니다', 'The VLAN must be between 1 and 4094')
  }
  return { name, cidr: c.text, gateway, vlan, note: text(input.note ?? prev?.note, 300), parsed: c }
}

export function addSubnet(input: SubnetInput, by: string): Promise<IpamSubnet> {
  return edit(s => {
    if (s.subnets.length >= MAX_SUBNETS) throw bi(`서브넷은 ${MAX_SUBNETS}개까지 등록할 수 있습니다`, `Up to ${MAX_SUBNETS} subnets can be registered`)
    const { parsed, ...v } = cleanSubnet(input)
    const clash = s.subnets.find(x => { const c = parseCidr(x.cidr); return c && overlaps(c, parsed) })
    if (clash) throw bi(`이미 등록한 서브넷(${clash.name} ${clash.cidr})과 겹칩니다`, `Overlaps the registered subnet ${clash.name} (${clash.cidr})`)
    const sub: IpamSubnet = { id: crypto.randomUUID(), ...v, createdAt: new Date().toISOString(), createdBy: by }
    s.subnets.push(sub)
    return sub
  })
}

export function updateSubnet(id: string, input: SubnetInput): Promise<IpamSubnet> {
  return edit(s => {
    const i = s.subnets.findIndex(x => x.id === id)
    if (i < 0) throw bi('서브넷을 찾지 못했습니다', 'Subnet not found')
    const { parsed, ...v } = cleanSubnet(input, s.subnets[i])
    const clash = s.subnets.find(x => { const c = parseCidr(x.cidr); return x.id !== id && c && overlaps(c, parsed) })
    if (clash) throw bi(`이미 등록한 서브넷(${clash.name} ${clash.cidr})과 겹칩니다`, `Overlaps the registered subnet ${clash.name} (${clash.cidr})`)
    const outside = s.entries.find(e => e.subnetId === id && !inCidr(parsed, e.ip))
    if (outside) throw bi(`예약한 ${outside.ip} 가 새 범위 밖입니다. 먼저 해제하세요`, `The reserved ${outside.ip} falls outside the new range. Release it first`)
    s.subnets[i] = { ...s.subnets[i], ...v }
    return s.subnets[i]
  })
}

export function removeSubnet(id: string): Promise<{ subnet: IpamSubnet; released: number }> {
  return edit(s => {
    const sub = s.subnets.find(x => x.id === id)
    if (!sub) throw bi('서브넷을 찾지 못했습니다', 'Subnet not found')
    const released = s.entries.filter(e => e.subnetId === id).length
    s.subnets = s.subnets.filter(x => x.id !== id)
    s.entries = s.entries.filter(e => e.subnetId !== id)
    return { subnet: sub, released }
  })
}

type EntryInput = { subnetId?: string; ip?: string; label?: string; mac?: string | null; vm?: any; note?: string }

/** 예약 (vm 을 주면 바로 할당) */
export function reserveIp(input: EntryInput, by: string): Promise<{ entry: IpamEntry; subnet: IpamSubnet }> {
  return edit(s => {
    if (s.entries.length >= MAX_ENTRIES) throw bi(`예약은 ${MAX_ENTRIES}개까지 할 수 있습니다`, `Up to ${MAX_ENTRIES} reservations are allowed`)
    const sub = s.subnets.find(x => x.id === input.subnetId)
    if (!sub) throw bi('서브넷을 찾지 못했습니다', 'Subnet not found')
    const c = parseCidr(sub.cidr)!
    const n = ipToInt(String(input.ip ?? ''))
    if (n === null || !inCidr(c, n)) throw bi(`IP 는 ${sub.cidr} 안의 주소여야 합니다`, `The IP must be inside ${sub.cidr}`)
    const ip = intToIp(n)
    if (ip === sub.gateway) throw bi('게이트웨이 주소는 예약할 수 없습니다', 'The gateway address cannot be reserved')
    if (s.entries.some(e => e.ip === ip)) throw bi(`${ip} 는 이미 예약·할당되어 있습니다`, `${ip} is already reserved or assigned`)
    const vm = vmRef(input.vm)
    const entry: IpamEntry = {
      id: crypto.randomUUID(), subnetId: sub.id, ip, state: vm ? 'assigned' : 'reserved',
      label: text(input.label, 120), mac: normMac(input.mac), vm, note: text(input.note, 300),
      updatedAt: new Date().toISOString(), updatedBy: by,
    }
    s.entries.push(entry)
    return { entry, subnet: sub }
  })
}

/** 용도·MAC·메모 고치기, VM 할당(vm) · 할당 풀기(vm: null → 예약으로) */
export function updateEntry(id: string, input: EntryInput, by: string): Promise<{ entry: IpamEntry; before: IpamEntry }> {
  return edit(s => {
    const i = s.entries.findIndex(e => e.id === id)
    if (i < 0) throw bi('예약을 찾지 못했습니다', 'Reservation not found')
    const before = s.entries[i]
    const vm = input.vm === undefined ? before.vm : vmRef(input.vm)
    const entry: IpamEntry = {
      ...before,
      label: input.label === undefined ? before.label : text(input.label, 120),
      mac: input.mac === undefined ? before.mac : normMac(input.mac),
      note: input.note === undefined ? before.note : text(input.note, 300),
      vm, state: vm ? 'assigned' : 'reserved',
      updatedAt: new Date().toISOString(), updatedBy: by,
    }
    s.entries[i] = entry
    return { entry, before }
  })
}

/** 해제 — 대장에서 지움 (VM 설정은 건드리지 않음) */
export function releaseIp(id: string): Promise<IpamEntry> {
  return edit(s => {
    const e = s.entries.find(x => x.id === id)
    if (!e) throw bi('예약을 찾지 못했습니다', 'Reservation not found')
    s.entries = s.entries.filter(x => x.id !== id)
    return e
  })
}
