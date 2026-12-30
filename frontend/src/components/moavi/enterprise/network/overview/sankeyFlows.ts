import type { IPPair } from '@/app/(dashboard)/automation/network/components/flows/flowSearch'
import type { TrafficLens } from '@/app/(dashboard)/automation/network/components/flows/useTrafficLens'
import { groupKeyOf } from '@/lib/microseg/trafficLens'
import { serviceLabel } from '@/lib/network/serviceNames'
import { pairKey } from '../traffic/anomalyModel'

export const MAX_FLOWS = 40

export type TrafficFlow = {
  srcIP: string
  dstIP: string
  service: string
  protocol: string
  port: number
  bytes: number
  packets: number
  matched: boolean
  anomaly: boolean
  selected: boolean
  members: IPPair[]
}

// v1.2.2 SankeyChart의 세 열 집계. 같은 주소라도 프로토콜·서비스가 다르면 별개로 남긴다.
export function sankeyFlows(
  pairs: IPPair[],
  lens: TrafficLens | null,
  anomalyKeys: ReadonlySet<string> | null,
  anomalyOnly: boolean,
  limit: number,
  matches?: (pair: IPPair) => boolean,
  mode: 'filter' | 'highlight' = 'filter',
  selected?: ReadonlySet<string>,
  endpointKey: (ip: string, vmid?: number) => string = (ip) => ip,
) {
  const grouped = new Map<string, TrafficFlow>()
  const endpoint = (ip: string, vmid?: number) => (lens ? groupKeyOf(lens.resolve(ip, vmid)) : endpointKey(ip, vmid))
  const input = matches && mode === 'filter' ? pairs.filter(matches) : pairs
  for (const p of lens ? lens.rows(input) : input) {
    const service = serviceLabel(p.protocol, p.dst_port || undefined)
    const srcIP = endpoint(p.src_ip, p.src_vmid)
    const dstIP = endpoint(p.dst_ip, p.dst_vmid)
    const key = [srcIP, p.protocol.toLowerCase(), p.dst_port, dstIP].join('|')
    let flow = grouped.get(key)
    if (!flow) {
      flow = {
        srcIP,
        dstIP,
        service,
        protocol: p.protocol,
        port: p.dst_port,
        bytes: 0,
        packets: 0,
        matched: false,
        anomaly: false,
        selected: false,
        members: [],
      }
      grouped.set(key, flow)
    }
    flow.bytes += p.bytes
    flow.packets += p.packets || 0
    flow.members.push(p)
    flow.anomaly ||= !!anomalyKeys?.has(pairKey(p))
    flow.selected ||= !!selected?.has(pairKey(p))
    flow.matched ||= !!matches?.(p)
  }
  const byBytes = (a: TrafficFlow, b: TrafficFlow) => b.bytes - a.bytes
  const flows = [...grouped.values()]
    .filter((f) => !anomalyOnly || f.anomaly)
    .sort((a, b) => Number(b.selected) - Number(a.selected) || Number(b.anomaly) - Number(a.anomaly) || byBytes(a, b))
  const matched = flows.filter((f) => f.matched)
  const kept = matches ? matched.slice(0, MAX_FLOWS) : flows.slice(0, Math.min(limit, MAX_FLOWS))
  if (matches && mode === 'highlight') kept.push(...flows.filter((f) => !f.matched).slice(0, Math.max(10, MAX_FLOWS - kept.length)))
  return { sortedFlows: kept.sort(byBytes), matched, matchCount: matched.length, count: flows.length }
}

export function unionPairs(top: IPPair[], extra: IPPair[]) {
  const seen = new Set(top.map(pairKey))
  return [...top, ...extra.filter((p) => !seen.has(pairKey(p)))]
}
