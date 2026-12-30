import type { IPPair } from '@/app/(dashboard)/automation/network/components/flows/flowSearch'
import type { TrafficLens } from '@/app/(dashboard)/automation/network/components/flows/useTrafficLens'
import { groupKeyOf, protoOf } from '@/lib/microseg/trafficLens'
import { serviceLabel } from '@/lib/network/serviceNames'
import { pairKey } from '../traffic/anomalyModel'

// 통신 기록의 기존 도표에서 요청하는 상위 개수. 현황의 전체 보기에는 적용하지 않는다.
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
  // 영역 기준에서 합산한 응답의 이상 판정과 원본 주소·포트도 상세에 보존한다.
  const keyOf = (src: string, dst: string, protocol: string) => [src, dst, protoOf(protocol)].join('|')
  const directions = new Map<string, IPPair[]>()
  if (lens) {
    for (const p of input) {
      const id = keyOf(p.src_ip, p.dst_ip, p.protocol)
      const group = directions.get(id) || []
      group.push(p)
      directions.set(id, group)
    }
  }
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
    const replies = 'replyBytes' in p && p.replyBytes ? directions.get(keyOf(p.dst_ip, p.src_ip, p.protocol)) : undefined
    const request = replies && directions.get(keyOf(p.src_ip, p.dst_ip, p.protocol))?.find((r) => r.dst_port === p.dst_port)
    const members = request ? [request, ...replies] : [p]
    for (const member of members) {
      flow.members.push(member)
      flow.anomaly ||= !!anomalyKeys?.has(pairKey(member))
      flow.selected ||= !!selected?.has(pairKey(member))
      flow.matched ||= !!matches?.(member)
    }
  }
  const byBytes = (a: TrafficFlow, b: TrafficFlow) => b.bytes - a.bytes
  const flows = [...grouped.values()]
    .filter((f) => !anomalyOnly || f.anomaly)
    .sort((a, b) => Number(b.selected) - Number(a.selected) || Number(b.anomaly) - Number(a.anomaly) || byBytes(a, b))
  const matched = flows.filter((f) => f.matched)
  // 검색은 해당 경로를 모두 보여 주고, 강조 모드에서는 비교 대상으로 상위 경로도 더한다.
  const kept = matches ? [...matched] : flows.slice(0, limit)
  if (matches && mode === 'highlight') kept.push(...flows.filter((f) => !f.matched).slice(0, limit))
  const shown = new Set(kept)
  return {
    sortedFlows: kept.sort(byBytes),
    matched,
    matchCount: matched.length,
    count: flows.length,
    omitted: flows.filter((f) => !shown.has(f)),
  }
}

export function unionPairs(top: IPPair[], extra: IPPair[]) {
  const seen = new Set(top.map(pairKey))
  return [...top, ...extra.filter((p) => !seen.has(pairKey(p)))]
}
