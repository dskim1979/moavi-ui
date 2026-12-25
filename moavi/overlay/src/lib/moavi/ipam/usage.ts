// MOAVI IP 관리 — 서브넷별 사용 현황 (등록한 예약·할당 + 지금 실제로 쓰이는 주소)
//  실제 주소는 IP·MAC 관리 표와 같은 자료(모든 하이퍼바이저의 노드·VM)에서 가져옴 — 화면에서 계산
//  문제 표시:
//   conflict     예약·할당한 주소를 다른 MAC / 다른 VM 이 쓰고 있음
//   dup          등록 안 된 주소를 둘 이상이 같이 씀
//   unregistered 쓰이고 있지만 예약·할당이 없음 (예약으로 등록할 수 있음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipam/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { compareIp, inCidr, ipToInt, nextFree, parseCidr, type Cidr } from './cidr'
import { INNER_BRIDGE_IPS, type IpMacData } from '../ipmac/rows'
import type { IpMacKind } from '../ipmac/kinds'

export type IpamSubnet = {
  id: string
  name: string
  cidr: string
  gateway: string | null
  vlan: number | null
  note: string
  createdAt: string
  createdBy: string
}

export type IpamVmRef = { key: string; name: string; kind: IpMacKind; connId: string }

export type IpamEntry = {
  id: string
  subnetId: string
  ip: string
  state: 'reserved' | 'assigned'
  /** 용도 (예: 웹서버 예정) */
  label: string
  mac: string | null
  vm: IpamVmRef | null
  note: string
  updatedAt: string
  updatedBy: string
}

/** 지금 실제로 쓰이는 주소 하나 */
export type IpamSeen = { ip: string; mac: string | null; ownerKey: string; owner: string; kind: IpMacKind; host: boolean; href: string }

export type IpamProblem = 'conflict' | 'dup' | 'unregistered' | null

export type IpamRow = { ip: string; entry: IpamEntry | null; seen: IpamSeen[]; problem: IpamProblem }

export type IpamSubnetView = {
  subnet: IpamSubnet
  cidr: Cidr | null
  rows: IpamRow[]
  size: number
  reserved: number
  assigned: number
  seenOnly: number
  problems: number
  free: number
  usedPct: number
  next: string | null
}

const normMac = (m: string | null | undefined) => (m ? m.toLowerCase().replace(/-/g, ':') : null)

/** IP·MAC 관리 자료 → 실제로 쓰이는 주소 목록 (지금 확인된 IP 만, VM 안 가상 브리지 기본 주소 빼고) */
export function seenFrom(data: IpMacData): IpamSeen[] {
  const out: IpamSeen[] = []
  const push = (ip: string, mac: string | null, o: { key: string; name: string; kind: IpMacKind; href: string }, host: boolean) => {
    if (INNER_BRIDGE_IPS.has(ip) || ipToInt(ip) === null) return
    out.push({ ip, mac: normMac(mac), ownerKey: o.key, owner: o.name, kind: o.kind, host, href: o.href })
  }
  for (const h of data.hosts) {
    const done = new Set<string>()
    for (const n of h.nics) for (const ip of n.ips) { push(ip, n.mac || null, h, true); done.add(ip) }
    for (const ip of h.ips) if (!done.has(ip)) push(ip, null, h, true)
  }
  for (const v of data.vms) {
    if (v.template) continue
    const done = new Set<string>()
    for (const n of v.nics) for (const ip of n.ips) { push(ip, n.mac || null, v, false); done.add(ip) }
    for (const ip of v.ips) if (!done.has(ip)) push(ip, v.macs.length === 1 ? v.macs[0] : null, v, false)
  }
  return out
}

function problemOf(entry: IpamEntry | null, seen: IpamSeen[]): IpamProblem {
  const owners = new Set(seen.map(s => s.ownerKey))
  if (entry) {
    if (seen.length === 0) return null
    const mac = normMac(entry.mac)
    if (mac && seen.some(s => s.mac && s.mac !== mac)) return 'conflict'
    if (entry.vm && seen.some(s => s.ownerKey !== entry.vm!.key)) return 'conflict'
    return null
  }
  if (owners.size > 1) return 'dup'
  return seen.length ? 'unregistered' : null
}

export function subnetView(subnet: IpamSubnet, entries: IpamEntry[], seen: IpamSeen[]): IpamSubnetView {
  const cidr = parseCidr(subnet.cidr)
  const mine = entries.filter(e => e.subnetId === subnet.id)
  if (!cidr) return { subnet, cidr: null, rows: [], size: 0, reserved: 0, assigned: 0, seenOnly: 0, problems: 0, free: 0, usedPct: 0, next: null }
  const byIp = new Map<string, IpamRow>()
  for (const e of mine) byIp.set(e.ip, { ip: e.ip, entry: e, seen: [], problem: null })
  for (const s of seen) {
    if (!inCidr(cidr, s.ip)) continue
    const r = byIp.get(s.ip) ?? { ip: s.ip, entry: null, seen: [], problem: null }
    if (!r.seen.some(x => x.ownerKey === s.ownerKey && x.mac === s.mac)) r.seen.push(s)
    byIp.set(s.ip, r)
  }
  const rows = [...byIp.values()].map(r => ({ ...r, problem: problemOf(r.entry, r.seen) })).sort((a, b) => compareIp(a.ip, b.ip))
  const used = new Set(rows.map(r => ipToInt(r.ip)!))
  const gw = subnet.gateway ? ipToInt(subnet.gateway) : null
  if (gw !== null && inCidr(cidr, gw)) used.add(gw)
  const free = Math.max(0, cidr.size - used.size)
  return {
    subnet, cidr, rows,
    size: cidr.size,
    reserved: mine.filter(e => e.state === 'reserved').length,
    assigned: mine.filter(e => e.state === 'assigned').length,
    seenOnly: rows.filter(r => !r.entry).length,
    problems: rows.filter(r => r.problem === 'conflict' || r.problem === 'dup').length,
    free,
    usedPct: cidr.size ? Math.round(((cidr.size - free) / cidr.size) * 1000) / 10 : 0,
    next: nextFree(cidr, used, subnet.gateway),
  }
}

/** 주소가 들어가는 등록 서브넷 (가장 좁은 것) */
export function subnetOfIp(subnets: IpamSubnet[], ip: string): IpamSubnet | null {
  let best: { s: IpamSubnet; prefix: number } | null = null
  for (const s of subnets) {
    const c = parseCidr(s.cidr)
    if (c && inCidr(c, ip) && (!best || c.prefix > best.prefix)) best = { s, prefix: c.prefix }
  }
  return best?.s ?? null
}

/** CSV — 서브넷마다 주소 한 줄 */
export function ipamCsv(views: IpamSubnetView[], en: boolean): string {
  const t = (ko: string, e: string) => (en ? e : ko)
  const esc = (v: unknown) => {
    let s = String(v ?? '')
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const head = [t('서브넷', 'Subnet'), t('이름', 'Name'), 'IP', t('상태', 'State'), t('용도', 'Purpose'), 'MAC', t('할당한 VM', 'Assigned VM'), t('지금 쓰는 곳', 'In use by'), t('문제', 'Issue'), t('메모', 'Note')]
  const state = (r: IpamRow) => r.entry ? (r.entry.state === 'assigned' ? t('할당', 'Assigned') : t('예약', 'Reserved')) : t('등록 안 됨', 'Not registered')
  const prob = (p: IpamProblem) => p === 'conflict' ? t('다른 곳이 사용', 'Used by another') : p === 'dup' ? t('여럿이 같이 사용', 'Shared') : ''
  const lines = [head.map(esc).join(',')]
  for (const v of views) {
    for (const r of v.rows) {
      lines.push([v.subnet.cidr, v.subnet.name, r.ip, state(r), r.entry?.label ?? '', r.entry?.mac ?? '', r.entry?.vm?.name ?? '',
        r.seen.map(s => s.mac ? `${s.owner} (${s.mac})` : s.owner).join('\n'), prob(r.problem), r.entry?.note ?? ''].map(esc).join(','))
    }
  }
  return '\ufeff' + lines.join('\r\n') + '\r\n'
}
