import type { IPSet } from '@/lib/api/firewall'
import type { MicrosegSuggestion } from '@/lib/microseg/types'
import { gatewayCidr, isCidr, maskedCidr, singleHost } from '@/app/(dashboard)/automation/network/components/microseg/zoneForm'
import type { PolicyGuest } from '@/app/(dashboard)/automation/network/components/microseg/zoneModel'
import { ipIn, portIn } from '../pathCheck'
import type { FlowSides } from './flowAssist'

// Inventory addresses can carry the NIC prefix. Never expand it to the whole subnet.
export function vmAddresses(guest: PolicyGuest) {
  const hosts = (guest.ips ?? [])
    .map((ip) => singleHost(ip.split('/')[0]))
    .filter((ip): ip is string => !!ip && !/^(0\.|127\.|169\.254\.|::($|1$)|fe[89ab])/i.test(ip))
  return [...new Set(hosts.map(gatewayCidr))]
}

// A list with an exclusion or a reference cannot be flattened safely.
export function listAddresses(set?: IPSet) {
  if (!set?.members?.length || set.members.some((m) => m.nomatch)) return []
  const rows = set.members.map((m) => {
    const host = singleHost(m.cidr)
    if (host) return gatewayCidr(host)
    return isCidr(m.cidr) && !maskedCidr(m.cidr) ? m.cidr : ''
  })
  return rows.includes('') ? [] : [...new Set(rows)]
}

export const matchesService = (f: Pick<FlowSides, 'proto' | 'dport'>, s: Pick<MicrosegSuggestion, 'proto' | 'dport'>) =>
  (!f.proto || f.proto === 'any' || f.proto === s.proto) && portIn(s.dport ? Number(s.dport) : null, f.dport)

export function addressMatches(ip: string, cidr: string) {
  if (!ip || !cidr) return false
  if (!ip.includes(':')) return ipIn(ip, cidr)
  const host = singleHost(ip)
  if (!host || !isCidr(cidr)) return false
  const subnet = (value: string) => maskedCidr(value) ?? value
  const bits = cidr.split('/')[1]
  // Compare canonical IPv6 network prefixes with the existing form parser.
  const left = subnet(host + '/' + bits)
  const right = subnet(cidr)
  return singleHost(left.split('/')[0]) === singleHost(right.split('/')[0])
}

export function matchingObservations(
  rows: MicrosegSuggestion[],
  rules: FlowSides[],
  vmPair?: { left: string[]; right: string[]; proto: string; dport: string }
) {
  return rows.flatMap((row) => {
    const pairs = row.pairs?.length ? row.pairs : [row]
    return pairs
      .filter((pair) =>
        vmPair
          ? matchesService(vmPair, row) &&
            vmPair.left.some((address) => addressMatches(pair.src_ip, address)) &&
            vmPair.right.some((address) => addressMatches(pair.dst_ip, address))
          : rules.some(
              (f) =>
                matchesService(f, row) &&
                (f.src_zone_id ? f.src_zone_id === row.src_zone_id : addressMatches(pair.src_ip, f.src_cidr)) &&
                (f.dst_zone_id ? f.dst_zone_id === row.dst_zone_id : addressMatches(pair.dst_ip, f.dst_cidr))
            )
      )
      .map((pair) => ({ ...row, src_ip: pair.src_ip, dst_ip: pair.dst_ip, hits: pair.hits }))
  })
}
