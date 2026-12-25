// MOAVI IP·MAC 관리 — 표 계산 (네트워크 구성 화면의 'IP·MAC 관리' 탭)
//  노드(호스트) 아래에 VM 을 묶어 한눈에: 노드의 상태·IP·MAC, VM 의 상태·CPU·메모리·MAC·IP
//  Proxmox: /api/v1/inventory(노드 관리 IP·주소) + /api/v1/vms(VM 설정의 MAC·고정 IP, 게스트 에이전트 IP)
//   ※ Proxmox API 는 노드 MAC 을 주지 않음 → 노드는 IP 만
//  다른 하이퍼바이저: /api/v1/moavi/ipmac (VMware · Hyper-V · Nutanix · Citrix XenServer, 카드마다 MAC·IP·네트워크)
//  겹침: 서로 다른 VM·노드가 같은 MAC / 같은 IP 를 쓰는 경우. 템플릿은 켜지지 않으므로 뺌
//   vCenter 와 ESXi 를 둘 다 등록해 같은 VMware 호스트·VM 이 두 번 보이는 것은 겹침이 아님 (markOverlaps)
//   VM 안의 가상 브리지 기본 주소(도커 172.17.0.1 등)는 VM 마다 같아서 겹침으로 세지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { IpMacHvConn } from './merge'
import { KIND_LABEL, KIND_ORDER, kindOf, type IpMacKind } from './kinds'

export { KIND_LABEL, type IpMacKind }
export type IpMacStatus = 'running' | 'stopped' | 'paused' | 'unknown'
export type HostStatus = 'online' | 'offline' | 'maintenance' | 'unknown'

export type IpMacNic = { mac: string; ips: string[]; network: string; label: string; role?: 'mgmt' | 'phys' }

export type IpMacVm = {
  key: string
  kind: IpMacKind
  connId: string
  connectionName: string
  hostKey: string
  /** 화면에 보이는 번호 (Proxmox VMID). 다른 하이퍼바이저는 '' */
  vmid: string
  name: string
  guestType: 'qemu' | 'lxc' | 'vm'
  status: IpMacStatus
  template: boolean
  cpuPct: number | null
  memPct: number | null
  macs: string[]
  /** 지금 확인된 IP (설정 고정 IP 포함) */
  ips: string[]
  /** 마지막으로 확인된 IP — 지금은 확인 안 됨 (Proxmox) */
  staleIps: string[]
  /** 카드별 (다른 하이퍼바이저) — 없으면 MAC·IP 목록만 */
  nics: IpMacNic[]
  href: string
  dupMacs: string[]
  dupIps: string[]
}

export type IpMacHost = {
  key: string
  kind: IpMacKind
  connId: string
  connectionName: string
  name: string
  cluster: string | null
  status: HostStatus
  cpuPct: number | null
  memPct: number | null
  ips: string[]
  macs: string[]
  nics: IpMacNic[]
  href: string
  dupMacs: string[]
  dupIps: string[]
}

export type IpMacData = { hosts: IpMacHost[]; vms: IpMacVm[] }

export type IpMacGroup = { host: IpMacHost; vms: IpMacVm[]; total: number }

export type IpMacSummary = {
  hosts: number
  guests: number
  macs: number
  ips: number
  dupMacs: number
  dupIps: number
  noIp: number
}

// VM 안에서 도는 가상 브리지의 기본 게이트웨이 주소 — 여러 VM 에 똑같이 있어도 실제 충돌이 아님
//  도커(docker0) · libvirt(virbr0) · LXC(lxcbr0) · podman
export const INNER_BRIDGE_IPS = new Set(['172.17.0.1', '192.168.122.1', '10.0.3.1', '10.88.0.1'])

const MAC_HEX = /^[0-9a-f]{12}$/

/** MAC 비교용 열쇠: 구분자(: - .)를 빼고 소문자 */
export function macKey(raw: string): string {
  return String(raw || '').toLowerCase().replace(/[^0-9a-f]/g, '')
}

/** 표시용 MAC: AA:BB:CC:DD:EE:FF (형식이 아니면 그대로) */
export function formatMac(raw: string): string {
  const k = macKey(raw)
  return MAC_HEX.test(k) ? k.toUpperCase().match(/.{2}/g)!.join(':') : String(raw || '').toUpperCase()
}

const uniq = (list: string[]) => [...new Set(list.filter(Boolean))]
const macsOf = (list: string[]) => uniq(list.map(m => formatMac(String(m))).filter(m => macKey(m).length === 12))
const round1 = (n: number) => Math.round(n * 10) / 10

function powerOf(raw: string | undefined): IpMacStatus {
  const s = String(raw || '').toLowerCase()
  if (/^(running|poweredon|on)$/.test(s)) return 'running'
  if (/^(stopped|poweredoff|off|halted)$/.test(s)) return 'stopped'
  if (/(paused|suspend)/.test(s)) return 'paused'
  return 'unknown'
}

function hostStatusOf(status: string, maintenance = false): HostStatus {
  if (maintenance) return 'maintenance'
  const s = status.toLowerCase()
  if (s === 'online' || s === 'ok' || s === 'warn' || s === 'crit') return 'online'
  if (s === 'offline') return 'offline'
  return 'unknown'
}

/** 인벤토리에서 Proxmox VM 을 여는 주소 (상단 검색창과 같은 형식) */
export function inventoryHref(r: { vmid: string; connId: string; node: string; type: string }): string {
  const p = new URLSearchParams({ vmid: r.vmid, connId: r.connId, node: r.node, type: r.type })
  return `/infrastructure/inventory?${p.toString()}`
}

const selectHref = (type: string, id: string) => `/infrastructure/inventory?${new URLSearchParams({ selectType: type, selectId: id }).toString()}`

/* ------------------------------------------------------------------ */
/* Proxmox                                                             */
/* ------------------------------------------------------------------ */

export type PveInventory = {
  clusters?: Array<{
    id: string
    name: string
    nodes?: Array<{ node: string; status?: string; maintenance?: string; cpu?: number; mem?: number; maxmem?: number; ip?: string; ips?: string[] }>
  }>
}

export type PveGuest = {
  connId: string
  connectionName?: string
  node: string
  vmid: string | number
  name?: string
  type?: string
  status?: string
  template?: boolean
  cpu?: number
  ram?: number
  ips?: string[] | null
  macs?: string[] | null
  staleIps?: string[] | null
}

export function fromProxmox(inv: PveInventory | null | undefined, guests: PveGuest[] | null | undefined): IpMacData {
  const hosts: IpMacHost[] = []
  const connName = new Map<string, string>()
  for (const c of inv?.clusters ?? []) {
    connName.set(c.id, c.name)
    for (const n of c.nodes ?? []) {
      hosts.push({
        key: `pve:${c.id}:${n.node}`, kind: 'pve', connId: c.id, connectionName: c.name, name: n.node, cluster: null,
        status: hostStatusOf(n.status || 'unknown', n.maintenance === 'maintenance'),
        cpuPct: typeof n.cpu === 'number' ? round1(n.cpu * 100) : null,
        memPct: n.maxmem ? round1(((n.mem || 0) / n.maxmem) * 100) : null,
        // 관리 IP 를 맨 앞에
        ips: uniq([n.ip || '', ...(n.ips ?? [])]),
        macs: [], nics: [],
        href: selectHref('node', `${c.id}:${n.node}`),
        dupMacs: [], dupIps: [],
      })
    }
  }
  const vms: IpMacVm[] = (guests ?? []).map(g => {
    const stale = new Set((g.staleIps ?? []).map(String))
    const all = uniq((g.ips ?? []).map(String))
    const type = g.type === 'lxc' ? 'lxc' : 'qemu'
    const vmid = String(g.vmid ?? '')
    return {
      key: `pve:${g.connId}:${type}:${vmid}`, kind: 'pve', connId: g.connId,
      connectionName: g.connectionName || connName.get(g.connId) || g.connId,
      hostKey: `pve:${g.connId}:${g.node}`, vmid, name: g.name || vmid, guestType: type,
      status: powerOf(g.status), template: !!g.template,
      cpuPct: typeof g.cpu === 'number' ? g.cpu : null, memPct: typeof g.ram === 'number' ? g.ram : null,
      macs: macsOf((g.macs ?? []).map(String)),
      ips: all.filter(ip => !stale.has(ip)), staleIps: all.filter(ip => stale.has(ip)),
      nics: [],
      href: inventoryHref({ vmid, connId: g.connId, node: g.node, type }),
      dupMacs: [], dupIps: [],
    }
  })
  return { hosts, vms }
}

/* ------------------------------------------------------------------ */
/* 다른 하이퍼바이저                                                     */
/* ------------------------------------------------------------------ */

function cleanNic(n: { mac?: string; ips?: string[]; network?: string; label?: string; role?: 'mgmt' | 'phys' }): IpMacNic {
  const mac = macKey(n.mac || '').length === 12 ? formatMac(n.mac || '') : ''
  return { mac, ips: uniq((n.ips ?? []).map(String)), network: n.network || '', label: n.label || '', ...(n.role ? { role: n.role } : {}) }
}

export function fromHv(conns: IpMacHvConn[] | null | undefined): IpMacData {
  const hosts: IpMacHost[] = []
  const vms: IpMacVm[] = []
  for (const c of conns ?? []) {
    const kind = kindOf(c.type)
    for (const h of c.hosts) {
      const nics = h.nics.map(cleanNic)
      hosts.push({
        key: `${kind}:${c.id}:${h.id}`, kind, connId: c.id, connectionName: c.name, name: h.name, cluster: h.cluster,
        status: hostStatusOf(h.status, h.maintenance), cpuPct: h.cpuPct, memPct: h.memPct,
        // 관리용 카드 IP 를 앞에
        ips: uniq([...nics.filter(n => n.role !== 'phys'), ...nics.filter(n => n.role === 'phys')].flatMap(n => n.ips)),
        macs: macsOf(nics.map(n => n.mac)),
        nics,
        href: selectHref('exthost', `${c.id}:${h.id}`),
        dupMacs: [], dupIps: [],
      })
    }
    for (const v of c.vms) {
      const nics = v.nics.map(cleanNic)
      vms.push({
        key: `${kind}:${c.id}:${v.id}`, kind, connId: c.id, connectionName: c.name,
        hostKey: `${kind}:${c.id}:${v.hostId}`, vmid: '', name: v.name, guestType: 'vm',
        status: powerOf(v.power), template: false, cpuPct: v.cpuPct, memPct: v.memPct,
        macs: macsOf(nics.map(n => n.mac)), ips: uniq(nics.flatMap(n => n.ips)), staleIps: [],
        nics,
        href: selectHref('extvm', `${c.id}:${v.id}`),
        dupMacs: [], dupIps: [],
      })
    }
  }
  return { hosts, vms }
}

/* ------------------------------------------------------------------ */
/* 겹침 · 요약                                                          */
/* ------------------------------------------------------------------ */

/** 다른 VM·노드와 같은 MAC·IP 표시 (data 를 그대로 고침) */
export function markOverlaps(data: IpMacData): IpMacData {
  const byMac = new Map<string, Set<string>>()
  const byIp = new Map<string, Set<string>>()
  const add = (m: Map<string, Set<string>>, k: string, who: string) => {
    if (!m.has(k)) m.set(k, new Set())
    m.get(k)!.add(who)
  }
  // vCenter 와 그 아래 ESXi 를 둘 다 연결로 등록하면 같은 호스트·VM 이 두 번 나옴 → 같은 것으로 셈
  //  VMware 호스트: 같은 이름 / VMware VM: 같은 ESXi 호스트 이름 + 같은 VM 이름 (MAC·IP 가 같을 때만 겹침에서 빠짐)
  const hostName = new Map(data.hosts.map(h => [h.key, h.name.toLowerCase()]))
  const who = (o: IpMacHost | IpMacVm) => {
    if (o.kind !== 'vmware') return o.key
    if ('hostKey' in o) return `vmware-vm|${hostName.get(o.hostKey) ?? o.hostKey}|${o.name.toLowerCase()}`
    return `vmware-host|${o.name.toLowerCase()}`
  }
  const owners = [...data.hosts, ...data.vms.filter(v => !v.template)]
  for (const o of owners) {
    for (const mac of o.macs) add(byMac, macKey(mac), who(o))
    for (const ip of [...o.ips, ...('staleIps' in o ? o.staleIps : [])]) if (!INNER_BRIDGE_IPS.has(ip)) add(byIp, ip.toLowerCase(), who(o))
  }
  for (const o of owners) {
    o.dupMacs = o.macs.filter(mac => (byMac.get(macKey(mac))?.size ?? 0) > 1)
    o.dupIps = [...o.ips, ...('staleIps' in o ? o.staleIps : [])].filter(ip => (byIp.get(ip.toLowerCase())?.size ?? 0) > 1)
  }
  return data
}

export function buildIpMac(...parts: IpMacData[]): IpMacData {
  return markOverlaps({ hosts: parts.flatMap(p => p.hosts), vms: parts.flatMap(p => p.vms) })
}

export function summarize(data: IpMacData): IpMacSummary {
  const macs = new Set<string>()
  const ips = new Set<string>()
  const dupMacs = new Set<string>()
  const dupIps = new Set<string>()
  let noIp = 0
  for (const o of [...data.hosts, ...data.vms]) {
    o.macs.forEach(m => macs.add(macKey(m)))
    ;[...o.ips, ...('staleIps' in o ? o.staleIps : [])].forEach(ip => ips.add(ip.toLowerCase()))
    o.dupMacs.forEach(m => dupMacs.add(macKey(m)))
    o.dupIps.forEach(ip => dupIps.add(ip.toLowerCase()))
  }
  for (const v of data.vms) if (!v.template && v.ips.length === 0 && v.staleIps.length === 0) noIp++
  return { hosts: data.hosts.length, guests: data.vms.length, macs: macs.size, ips: ips.size, dupMacs: dupMacs.size, dupIps: dupIps.size, noIp }
}

/* ------------------------------------------------------------------ */
/* 검색 · 묶기                                                          */
/* ------------------------------------------------------------------ */

export type IpMacFilter = {
  q?: string
  connId?: string
  kind?: IpMacKind | ''
  onlyDup?: boolean
  onlyNoIp?: boolean
}

type Addressed = { name: string; connectionName: string; macs: string[]; ips: string[]; staleIps?: string[]; nics: IpMacNic[] }

/**
 * 검색: MAC 은 구분자·대소문자 상관없이 일부만 맞아도(4글자 이상), IP 는 일부 문자열,
 * 그 밖에는 이름·VMID·연결 이름·네트워크 이름
 */
export function matches(o: Addressed & { vmid?: string }, rawQ: string): boolean {
  const q = rawQ.trim().toLowerCase()
  if (!q) return true
  const qMac = macKey(q)
  if (/^[0-9a-f:.\-]+$/.test(q) && qMac.length >= 4 && o.macs.some(m => macKey(m).includes(qMac))) return true
  if ([...o.ips, ...(o.staleIps ?? [])].some(ip => ip.toLowerCase().includes(q))) return true
  return [o.name, o.vmid ?? '', o.connectionName, ...o.nics.map(n => n.network)].some(v => String(v).toLowerCase().includes(q))
}

const isDup = (o: { dupMacs: string[]; dupIps: string[] }) => o.dupMacs.length > 0 || o.dupIps.length > 0
const isNoIp = (v: IpMacVm) => !v.template && v.ips.length === 0 && v.staleIps.length === 0

/**
 * 노드별로 묶기. 노드가 검색에 맞으면 그 노드의 VM 은 모두, 아니면 맞는 VM 만.
 * '겹침만'은 겹친 노드와 겹친 VM, 'IP 확인 안 됨만'은 그런 VM 이 있는 노드만
 */
export function groupIpMac(data: IpMacData, f: IpMacFilter = {}): IpMacGroup[] {
  const byHost = new Map<string, IpMacVm[]>()
  for (const v of data.vms) {
    if (!byHost.has(v.hostKey)) byHost.set(v.hostKey, [])
    byHost.get(v.hostKey)!.push(v)
  }
  const hosts = [...data.hosts]
  // 노드를 모르는 VM (노드 목록을 못 읽음) — 노드 이름만으로 자리 만들기
  const known = new Set(hosts.map(h => h.key))
  for (const [hostKey, vms] of byHost) {
    if (known.has(hostKey)) continue
    const v = vms[0]
    hosts.push({
      key: hostKey, kind: v.kind, connId: v.connId, connectionName: v.connectionName, name: hostKey.split(':').slice(2).join(':') || '-',
      cluster: null, status: 'unknown', cpuPct: null, memPct: null, ips: [], macs: [], nics: [], href: '', dupMacs: [], dupIps: [],
    })
  }

  const out: IpMacGroup[] = []
  for (const h of hosts) {
    if (f.connId && h.connId !== f.connId) continue
    if (f.kind && h.kind !== f.kind) continue
    const all = (byHost.get(h.key) ?? []).slice().sort((a, b) =>
      (Number(a.vmid) - Number(b.vmid)) || a.name.localeCompare(b.name))
    const hostHit = !!f.q && matches(h, f.q)
    let vms = hostHit ? all : all.filter(v => matches(v, f.q || ''))
    if (f.onlyDup) vms = vms.filter(isDup)
    if (f.onlyNoIp) vms = vms.filter(isNoIp)
    const keepHost =
      (f.onlyDup ? isDup(h) || vms.length > 0 : f.onlyNoIp ? vms.length > 0 : !f.q || hostHit || vms.length > 0)
    if (!keepHost) continue
    out.push({ host: h, vms, total: all.length })
  }
  return out.sort((a, b) =>
    KIND_ORDER.indexOf(a.host.kind) - KIND_ORDER.indexOf(b.host.kind) ||
    a.host.connectionName.localeCompare(b.host.connectionName) ||
    a.host.name.localeCompare(b.host.name, undefined, { numeric: true }))
}

/* ------------------------------------------------------------------ */
/* CSV                                                                 */
/* ------------------------------------------------------------------ */

function csvCell(v: string): string {
  // 엑셀이 수식으로 읽지 않게 = + - @ 로 시작하면 앞에 작은따옴표
  const s = /^[=+\-@]/.test(v) ? `'${v}` : v
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/**
 * CSV — 대상(노드 · VM) 하나에 한 줄. MAC · 현재 IP · 마지막 확인 IP · 네트워크 · 겹친 주소를 열로 나누고,
 * 여러 개면 한 칸 안에서 줄을 바꿈 (엑셀에서 '텍스트 줄 바꿈'으로 보임). 노드가 바뀔 때마다 빈 줄 하나.
 * 맨 앞 BOM 으로 엑셀이 한글을 바르게 읽음
 */
export function ipMacCsv(groups: IpMacGroup[], en = false): string {
  const head = en
    ? ['Hypervisor', 'Connection', 'Node', 'Type', 'Name', 'VMID', 'Status', 'CPU %', 'Memory %', 'MAC address', 'IP address', 'Last seen IP', 'Network', 'Overlapping address']
    : ['하이퍼바이저', '연결', '노드', '구분', '이름', 'VMID', '상태', 'CPU %', '메모리 %', 'MAC 주소', 'IP 주소', '마지막 확인 IP', '네트워크', '겹친 주소']
  const ST: Record<string, string> = en
    ? { online: 'online', offline: 'offline', maintenance: 'maintenance', running: 'running', stopped: 'stopped', paused: 'paused', unknown: 'unknown' }
    : { online: '온라인', offline: '오프라인', maintenance: '점검 중', running: '실행 중', stopped: '중지됨', paused: '일시 중지', unknown: '모름' }
  const NL = '\n'
  const join = (xs: string[]) => [...new Set(xs.filter(Boolean))].join(NL)
  const num = (n: number | null) => (n == null ? '' : String(Math.round(n * 10) / 10))
  const nets = (nics: IpMacNic[]) => join(nics.map(n => n.network))
  const dup = (o: { dupMacs: string[]; dupIps: string[] }) => join([...o.dupMacs, ...o.dupIps])
  const lines: string[][] = [head]
  groups.forEach(({ host: h, vms }, i) => {
    if (i > 0) lines.push([])
    lines.push([KIND_LABEL[h.kind], h.connectionName, h.name, en ? 'Node' : '노드', h.name, '', ST[h.status] ?? h.status,
      num(h.cpuPct), num(h.memPct), join(h.macs), join(h.ips), '', nets(h.nics), dup(h)])
    for (const v of vms) {
      const type = v.template ? (en ? 'Template' : '템플릿') : v.guestType === 'lxc' ? (en ? 'Container' : '컨테이너') : 'VM'
      lines.push([KIND_LABEL[v.kind], v.connectionName, h.name, type, v.name, v.vmid, ST[v.status] ?? v.status,
        num(v.cpuPct), num(v.memPct), join(v.macs), join(v.ips), join(v.staleIps), nets(v.nics), dup(v)])
    }
  })
  return '\ufeff' + lines.map(l => l.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
