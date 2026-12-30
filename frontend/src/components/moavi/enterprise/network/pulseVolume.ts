import type { MicrosegFlow, MicrosegSuggestion, MicrosegVolume } from '@/lib/microseg/types'
import { edgeVolumes } from '@/app/(dashboard)/automation/network/components/microseg/edgeVolume'
import type { PulseEnd, PulseKind, PulseLink } from './flowPulse'

// 화면 크기, 필터, 다른 선의 트래픽과 무관한 절대 기준. MB는 10⁶ 바이트.
export const PULSE_SCALE = {
  packets: [100, 1_000, 10_000],
  bytes: [1, 10, 100],
  hits: [10, 100, 1_000],
  steps: [
    { width: 1.5, dots: 1, seconds: 4 },
    { width: 3, dots: 2, seconds: 3.2 },
    { width: 5, dots: 3, seconds: 2.5 },
    { width: 8, dots: 4, seconds: 1.9 },
  ],
} as const

export type PulseMetric = 'packets' | 'bytes' | 'hits'
export type PulseSources = { kind: PulseKind; flows: MicrosegFlow[]; observed: MicrosegSuggestion[] }

export function pulseLevel(metric: PulseMetric, value: number | null) {
  return value == null ? 0 : PULSE_SCALE[metric].filter(bound => value >= bound).length
}

export function pulseMetric(volume?: MicrosegVolume | null): PulseMetric {
  if (!volume?.covered || !volume.buckets.length || !(Date.parse(volume.to) > Date.parse(volume.from))) return 'hits'
  return volume.buckets.some(b => b.packets > 0) ? 'packets' : 'bytes'
}

// 접힌 영역도 원래의 영역·서비스로 대조한다. 판정 필터를 적용하기 전에
// 기존 지도와 같은 기준으로 소유자를 정해야 숨긴 선의 값이 다른 선에 옮겨가지 않는다.
export function pulseVolumes(links: PulseLink[], sources: Map<string, PulseSources>,
  volume: MicrosegVolume, zoneName: (id: string) => string | undefined) {
  const end = (e: PulseEnd) => e.kind === 'outside' || e.kind === 'external' ? e.kind : 'zone:' + (e.zone ?? 'others')
  const edges = links.map(l => ({ id: l.id, source: end(l.from), target: end(l.to), data: sources.get(l.id) }))
  const since = Date.parse(volume.from)
  const minutes = (Date.parse(volume.to) - since) / 60_000
  const figures = edgeVolumes(edges, volume.buckets, zoneName, undefined, since)
  for (const link of links) {
    const result = figures.get(link.id)
    if (result?.rules.length) link.volume = { ...result.figure, minutes }
  }
}

export type ReadingInput = Pick<PulseLink, 'hits' | 'firstSeen' | 'lastSeen' | 'hours' | 'volume'>

// 작은 지도에서 합친 양방향 선은 같은 시간 구간에 누적 횟수를 한 번만 나눈다.
export function bundledObservations(links: PulseLink[]): ReadingInput {
  const total: ReadingInput = { hits: null, lastSeen: null, hours: links[0]?.hours }
  for (const link of links) {
    if (link.hits === null) continue
    total.hits = (total.hits ?? 0) + link.hits
    if (link.firstSeen && (!total.firstSeen || Date.parse(link.firstSeen) < Date.parse(total.firstSeen))) total.firstSeen = link.firstSeen
    if (link.lastSeen && (!total.lastSeen || Date.parse(link.lastSeen) > Date.parse(total.lastSeen))) total.lastSeen = link.lastSeen
  }
  return total
}

function hourlyHits(link: ReadingInput) {
  const hours = link.hours ?? (Date.parse(link.lastSeen ?? '') - Date.parse(link.firstSeen ?? '')) / 3_600_000
  return link.hits !== null && hours > 0 ? link.hits / hours : null
}

export function pulseReading(link: ReadingInput, metric: PulseMetric) {
  const v = link.volume
  const value = metric === 'hits' ? hourlyHits(link) : !v ? null : metric === 'bytes'
    ? v.bytes / 1_000_000 / v.minutes : v.packets > 0 ? v.packets / v.minutes : null
  const level = pulseLevel(metric, value)
  return { value, level, ...PULSE_SCALE.steps[level] }
}
