// MOAVI SDN 편집 — 존·VNet·서브넷 입력 검사와 Proxmox 로 보낼 값 (호출은 api/v1/moavi/sdn)
//  바꾼 내용은 Proxmox 에 '대기'로만 쌓이고, '적용'을 눌러야 서버에 반영됨
//  고객 vDC 가 쓰는 존·VNet 은 여기서 못 고침 (vDC 화면이 DB 와 함께 관리)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { z } from 'zod'

export const ZONE_TYPES = ['simple', 'vlan', 'qinq', 'vxlan', 'evpn'] as const
export type ZoneType = typeof ZONE_TYPES[number]

const SDN_ID = z.string().regex(/^[a-z][a-z0-9]{0,7}$/, 'id')
const NAME = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/)
const optional = <T extends z.ZodTypeAny>(s: T) => s.optional().nullable()

function ipv4(value: string): number | null {
  const parts = value.split('.')
  if (parts.length !== 4 || !parts.every(p => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) < 256)) return null

  return parts.reduce((n, p) => n * 256 + Number(p), 0)
}
export const isIp = (value: string) => ipv4(value) !== null || (/^[0-9A-Fa-f:]{2,39}$/.test(value) && value.includes(':') && URL.canParse(`http://[${value}]/`))

/** IPv4 서브넷의 범위. IPv6 는 null (안쪽인지는 Proxmox 가 검사) */
function range(cidr: string): { first: number; last: number } | null {
  const [address, bits] = cidr.split('/')
  const base = ipv4(address)
  if (base === null) return null
  const size = 2 ** (32 - Number(bits))

  return { first: base, last: base + size - 1 }
}
export function isNetworkCidr(value: string): boolean {
  const m = /^([^/]+)\/(\d{1,3})$/.exec(value)
  if (!m || !isIp(m[1])) return false
  const bits = Number(m[2])
  const base = ipv4(m[1])
  if (base === null) return bits >= 1 && bits <= 128

  return bits >= 1 && bits <= 32 && base % 2 ** (32 - bits) === 0
}

const zoneSchema = z.object({
  kind: z.literal('zone'), id: SDN_ID, type: z.enum(ZONE_TYPES),
  bridge: optional(NAME), tag: optional(z.number().int().min(1).max(4094)), peers: optional(z.array(z.string().refine(isIp, 'peers')).max(128)),
  controller: optional(NAME), vrfVxlan: optional(z.number().int().min(1).max(16777215)), exitNodes: optional(z.array(NAME).max(64)),
  mtu: optional(z.number().int().min(576).max(65520)), nodes: optional(z.array(NAME).max(128)), dhcp: optional(z.boolean()),
}).superRefine((z0, ctx) => {
  const need = (path: string, ok: boolean) => { if (!ok) ctx.addIssue({ code: 'custom', path: [path], message: path }) }
  if (z0.type === 'vlan' || z0.type === 'qinq') need('bridge', !!z0.bridge)
  if (z0.type === 'qinq') need('tag', !!z0.tag)
  if (z0.type === 'vxlan') need('peers', !!z0.peers?.length)
  if (z0.type === 'evpn') { need('controller', !!z0.controller); need('vrfVxlan', !!z0.vrfVxlan) }
})
const vnetSchema = z.object({
  kind: z.literal('vnet'), id: SDN_ID, zone: SDN_ID, tag: optional(z.number().int().min(1).max(16777215)),
  alias: optional(z.string().max(256).regex(/^[\p{L}\p{N}()\-_.:/ ]*$/u)), vlanAware: optional(z.boolean()), isolatePorts: optional(z.boolean()),
})
const subnetSchema = z.object({
  kind: z.literal('subnet'), vnet: SDN_ID, cidr: z.string().refine(isNetworkCidr, 'cidr'), gateway: optional(z.string().refine(isIp, 'gateway')), snat: optional(z.boolean()),
  dhcpStart: optional(z.string().refine(isIp, 'dhcpStart')), dhcpEnd: optional(z.string().refine(isIp, 'dhcpEnd')),
}).superRefine((s, ctx) => {
  const r = range(s.cidr)
  const inside = (v?: string | null) => { const n = v ? ipv4(v) : null; return !v || !r || (n !== null && n >= r.first && n <= r.last) }
  for (const key of ['gateway', 'dhcpStart', 'dhcpEnd'] as const) if (!inside(s[key])) ctx.addIssue({ code: 'custom', path: [key], message: key })
  const [a, b] = [ipv4(s.dhcpStart || ''), ipv4(s.dhcpEnd || '')]
  if (!!s.dhcpStart !== !!s.dhcpEnd || (a !== null && b !== null && a > b)) ctx.addIssue({ code: 'custom', path: ['dhcpEnd'], message: 'dhcpEnd' })
})

export const sdnItemSchema = z.union([zoneSchema, vnetSchema, subnetSchema])
export type SdnItem = z.infer<typeof sdnItemSchema>
export const sdnRemoveSchema = z.union([
  z.object({ kind: z.enum(['zone', 'vnet']), id: SDN_ID }),
  z.object({ kind: z.literal('subnet'), vnet: SDN_ID, subnetId: z.string().regex(/^[A-Za-z0-9.:-]{3,80}$/) }),
])

/** 이 종류에서 고칠 수 있는 값 → Proxmox 이름. undefined = 비움 */
function fields(item: SdnItem): Record<string, string | undefined> {
  const flag = (v?: boolean | null) => (v ? '1' : undefined)
  const num = (v?: number | null) => (v ? String(v) : undefined)
  const list = (v?: string[] | null) => (v?.length ? v.join(',') : undefined)
  if (item.kind === 'vnet') return { zone: item.zone, tag: num(item.tag), alias: item.alias || undefined, vlanaware: flag(item.vlanAware), 'isolate-ports': flag(item.isolatePorts) }
  if (item.kind === 'subnet') {
    return { gateway: item.gateway || undefined, snat: flag(item.snat), 'dhcp-range': item.dhcpStart ? `start-address=${item.dhcpStart},end-address=${item.dhcpEnd}` : undefined }
  }
  const common = { mtu: num(item.mtu), nodes: list(item.nodes) }
  if (item.type === 'vlan') return { ...common, bridge: item.bridge! }
  if (item.type === 'qinq') return { ...common, bridge: item.bridge!, tag: num(item.tag) }
  if (item.type === 'vxlan') return { ...common, peers: list(item.peers) }
  if (item.type === 'evpn') return { ...common, controller: item.controller!, 'vrf-vxlan': num(item.vrfVxlan), exitnodes: list(item.exitNodes) }

  return { ...common, dhcp: item.dhcp ? 'dnsmasq' : undefined }
}

/** 새로 만들 때. 같은 이름이 이미 있으면 Proxmox 가 거절함 */
export function createParams(item: SdnItem): URLSearchParams {
  const p = new URLSearchParams()
  if (item.kind === 'subnet') p.set('subnet', item.cidr)
  else p.set(item.kind, item.id)
  p.set('type', item.kind === 'zone' ? item.type : item.kind)
  for (const [k, v] of Object.entries(fields(item))) if (v !== undefined) p.set(k, v)

  return p
}

/** 고칠 때. 비운 값은 지금 있는 것만 delete 로 보냄 (없는 값을 지우라고 하면 Proxmox 가 거절) */
export function updateParams(item: SdnItem, current: Record<string, unknown>): URLSearchParams {
  const p = new URLSearchParams()
  const cleared: string[] = []
  for (const [k, v] of Object.entries(fields(item))) {
    if (v !== undefined) p.set(k, v)
    else if (current[k] !== undefined && current[k] !== null && current[k] !== '') cleared.push(k)
  }
  if (cleared.length) p.set('delete', cleared.join(','))

  return p
}

/** Proxmox 의 pending=1 응답을 '적용하면 될 모습'으로 합침 */
export function effective(row: Record<string, any>): Record<string, any> {
  const pending = row?.pending && typeof row.pending === 'object' ? row.pending : {}
  const merged: Record<string, any> = { ...row, ...pending }
  delete merged.pending
  for (const [k, v] of Object.entries(merged)) if (v === 'deleted' && k !== 'state') delete merged[k]

  return merged
}
