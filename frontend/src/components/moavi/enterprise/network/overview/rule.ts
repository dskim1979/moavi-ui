import { gatewayCidr, isIpAddress, validateFlowForm } from '@/app/(dashboard)/automation/network/components/microseg/zoneForm'
import type { MicrosegPolicy, MicrosegSuggestion } from '@/lib/microseg/types'
import type { FlowSaveValues } from '@/app/(dashboard)/automation/network/components/microseg/FlowDialog'
import type { ExceptionDraft } from '@/app/(dashboard)/automation/network/components/microseg/exceptionModel'
import type { Guest, Route } from './model'

export type Point = { kind: 'zone' | 'vm' | 'ip'; value: string }
export type Rule = { src: Point; dst: Point; proto: string; port: string; block: boolean }
export function blankRule(policy: MicrosegPolicy, src?: string): Rule {
  const ids = policy.zones.map((z) => z.id)
  const point = (id?: string): Point => (id ? { kind: 'zone', value: id } : { kind: 'ip', value: '' })
  return {
    src: point(src || ids[0]),
    dst: point(ids.find((i) => i !== (src || ids[0])) || ids[0]),
    proto: 'tcp',
    port: '',
    block: false,
  }
}
export function fromRow(s: MicrosegSuggestion, vm: Guest[], live: boolean): Rule {
  const point = (id: string, ip: string): Point => {
    if (!live && id) return { kind: 'zone', value: id }
    const matches = vm.filter((g) => g.connectionId === s.connection_id && g.ips?.some((a) => a.split('/')[0] === ip))
    return matches.length === 1 && live ? { kind: 'vm', value: matches[0].key } : { kind: 'ip', value: ip }
  }
  return { src: point(s.src_zone_id, s.src_ip), dst: point(s.dst_zone_id, s.dst_ip), proto: s.proto, port: s.dport, block: false }
}
export function pathRule(r: Route, block = false): Rule {
  const point = (e: Route['from']): Point =>
    e.zone && !e.zone.startsWith('@')
      ? { kind: 'zone', value: e.zone }
      : e.guest
        ? { kind: 'vm', value: e.guest.key }
        : { kind: 'ip', value: e.ip }
  return { src: point(r.from), dst: point(r.to), proto: r.proto, port: r.port, block }
}
export function validService(r: Rule) {
  return ['icmp', 'icmpv6'].includes(r.proto)
    ? !r.port
    : ['tcp', 'udp'].includes(r.proto) && /^[1-9]\d{0,4}$/.test(r.port) && +r.port <= 65535
}
export function validPoint(p: Point, policy: MicrosegPolicy, vm: Guest[]) {
  if (p.kind === 'zone') return policy.zones.some((z) => z.id === p.value)
  if (p.kind === 'vm') return vm.some((g) => g.key === p.value)
  return isIpAddress(p.value)
}
type DraftAction = {
  problem?: string
  exception?: ExceptionDraft
  zone?: string
  values?: FlowSaveValues
  remove?: MicrosegPolicy['flows'][number]
}

export function planRule(r: Rule, policy: MicrosegPolicy, vm: Guest[]): DraftAction {
  const guest = (p: Point) => (p.kind === 'vm' ? vm.find((g) => g.key === p.value) : undefined)
  const a = guest(r.src),
    b = guest(r.dst)
  if (!validService(r) || ![r.src, r.dst].every((p) => validPoint(p, policy, vm))) return { problem: 'invalid' } as const
  if (a && b && a.connectionId === b.connectionId && b.zone && !r.block && a.key !== b.key) {
    const ref = ({ type, vmid, name }: Guest) => ({ type, vmid, name })
    return {
      exception: {
        connectionId: a.connectionId,
        sources: [ref(a)],
        destinations: [ref(b)],
        services: [r.port ? r.proto + '/' + r.port : r.proto],
        comment: '',
      },
      zone: b.zone,
    }
  }
  if (r.src.kind !== 'zone' && r.dst.kind !== 'zone') return { problem: 'needZone' } as const
  const id = (p: Point) => (p.kind === 'zone' ? p.value : '')
  const cidr = (p: Point) => {
    if (p.kind === 'zone') return ''
    if (p.kind === 'ip') return gatewayCidr(p.value)
    const ips = [...new Set((guest(p)?.ips || []).map((i) => i.split('/')[0]).filter(isIpAddress))]
    return ips.length === 1 ? gatewayCidr(ips[0]) : ''
  }
  const values = {
    src_zone_id: id(r.src),
    dst_zone_id: id(r.dst),
    src_cidr: cidr(r.src),
    dst_cidr: cidr(r.dst),
    proto: r.proto,
    dport: r.port,
    origin: 'manual',
    comment: '',
  }
  if (Object.keys(validateFlowForm(values)).length) return { problem: 'needAddress' } as const
  const matches = policy.flows.filter(
    (f) =>
      f.proto === r.proto &&
      (f.dport || '') === r.port &&
      (['src_zone_id', 'src_cidr', 'dst_zone_id', 'dst_cidr'] as const).every((k) => (f[k] || '') === values[k]),
  )
  if (r.block) return matches.length === 1 ? { remove: matches[0] } : ({ problem: 'noExact' } as const)
  return matches.length ? ({ problem: 'duplicate' } as const) : { values }
}
export function matchingRoutes(r: Rule, rows: Route[]) {
  const matches = (p: Point, e: Route['from']) => p.value === (p.kind === 'zone' ? e.zone : p.kind === 'vm' ? e.guest?.key : e.ip)
  return rows.filter((e) => matches(r.src, e.from) && matches(r.dst, e.to) && e.port === r.port && e.proto === r.proto)
}
