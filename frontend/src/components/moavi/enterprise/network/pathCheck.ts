// MOAVI 정책 및 경로 검색 — 이 통신이 지나가는지, 어디서 막히는지, 어떤 허용 흐름 때문인지 (화면과 분리 — 시험 대상)
//  정책(영역 · 허용 흐름)만으로 계산합니다. 서버에 묻지 않습니다.
//  지나는 곳: 출발 영역의 나가기 → (같은 영역이면 구성원끼리) → 도착 영역의 들어오기
//  상태가 꺼짐이면 그냥 지나감, 맞는 허용 흐름이 있으면 허용, 없으면 관찰은 기록만(적용하면 막힘) · 적용은 막힘
//  영역 예외(특정 VM 끼리)는 여기서 따지지 않습니다 — 화면에 그렇게 적습니다.
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { zoneEgress, type MicrosegFlow, type MicrosegZone } from '@/lib/microseg/types'

export type PathEnd = { zoneId?: string; ip?: string }
export type PathService = { proto: string; port: number | null }
export type HopVerdict = 'pass' | 'allow' | 'log' | 'block'
export type PathHop = { where: 'out' | 'members' | 'in'; zoneId: string; state: 'off' | 'observe' | 'enforce'; verdict: HopVerdict; flow?: MicrosegFlow }
export type PathResult = { verdict: 'pass' | 'would_block' | 'block'; hops: PathHop[] }

/** "tcp/5355", "udp 53", "443" (tcp), "icmp" → 프로토콜 · 포트. 알아볼 수 없으면 null */
export function parseService(text: string): PathService | null {
  const t = text.trim().toLowerCase()
  if (!t) return null
  const m = /^(tcp|udp|icmp|icmpv6)?\s*[/\s:]?\s*(\d{1,5})?$/.exec(t)
  if (!m || (!m[1] && !m[2])) return null
  const port = m[2] ? Number(m[2]) : null
  if (port !== null && (port < 1 || port > 65535)) return null
  return { proto: m[1] ?? 'tcp', port }
}

const ipNum = (ip: string): number | null => {
  const p = ip.trim().split('.')
  if (p.length !== 4) return null
  let n = 0
  for (const x of p) { if (!/^\d{1,3}$/.test(x) || Number(x) > 255) return null; n = n * 256 + Number(x) }
  return n
}

/** IPv4 주소가 CIDR(또는 주소 하나) 안에 있는지 */
export function ipIn(ip: string, cidr: string): boolean {
  const [base, bitsText] = cidr.trim().split('/')
  const a = ipNum(ip), b = ipNum(base)
  if (a === null || b === null) return false
  const bits = bitsText === undefined ? 32 : Number(bitsText)
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false
  if (bits === 0) return true
  const mask = 2 ** 32 - 2 ** (32 - bits)
  return (a & mask) >>> 0 === (b & mask) >>> 0
}

/** 허용 흐름의 포트 글("80", "80,443", "8000:8100", "8000-8100", 빈 글 = 모두)에 포트가 드는지 */
export function portIn(port: number | null, spec: string): boolean {
  const s = spec.trim()
  if (!s) return true
  if (port === null) return false
  return s.split(',').some(part => {
    const [lo, hi] = part.trim().split(/[:-]/).map(Number)
    if (!Number.isFinite(lo)) return false
    return hi === undefined || !Number.isFinite(hi) ? port === lo : port >= lo && port <= hi
  })
}

const protoIn = (proto: string, flowProto: string) => !flowProto || flowProto === 'any' || flowProto === proto

function endMatches(end: PathEnd, zoneId: string, cidr: string): boolean {
  if (zoneId) return end.zoneId === zoneId
  if (cidr) return !!end.ip && ipIn(end.ip, cidr)
  return true
}

const stateOf = (s: string): PathHop['state'] => (s === 'enforce' ? 'enforce' : s === 'observe' ? 'observe' : 'off')
const hopVerdict = (state: PathHop['state'], flow?: MicrosegFlow): HopVerdict => (state === 'off' ? 'pass' : flow ? 'allow' : state === 'observe' ? 'log' : 'block')

export function pathCheck(input: { zones: readonly MicrosegZone[]; flows: readonly MicrosegFlow[]; src: PathEnd; dst: PathEnd; service: PathService }): PathResult {
  const { zones, flows, src, dst, service } = input
  const zone = (id?: string) => (id ? zones.find(z => z.id === id) : undefined)
  const svcOk = (f: MicrosegFlow) => protoIn(service.proto, f.proto) && (service.proto.startsWith('icmp') || portIn(service.port, f.dport))
  const hops: PathHop[] = []

  const sz = zone(src.zoneId), dz = zone(dst.zoneId)
  if (sz && (!dz || dz.id !== sz.id)) {
    const state = stateOf(zoneEgress(sz))
    const flow = state === 'off' ? undefined : flows.find(f => f.src_zone_id === sz.id && endMatches(dst, f.dst_zone_id, f.dst_cidr) && svcOk(f))
    hops.push({ where: 'out', zoneId: sz.id, state, verdict: hopVerdict(state, flow), flow })
  }
  if (sz && dz && sz.id === dz.id) {
    const state = stateOf(dz.state)
    const verdict: HopVerdict = !dz.isolate_members || state === 'off' ? 'pass' : state === 'observe' ? 'log' : 'block'
    hops.push({ where: 'members', zoneId: dz.id, state, verdict })
  } else if (dz) {
    const state = stateOf(dz.state)
    const flow = state === 'off' ? undefined : flows.find(f => f.dst_zone_id === dz.id && endMatches(src, f.src_zone_id, f.src_cidr) && svcOk(f))
    hops.push({ where: 'in', zoneId: dz.id, state, verdict: hopVerdict(state, flow), flow })
  }

  const verdict = hops.some(h => h.verdict === 'block') ? 'block' : hops.some(h => h.verdict === 'log') ? 'would_block' : 'pass'
  return { verdict, hops }
}
