'use client'

import { NetSearch, NetSelect, netCard, netHead, netRow, useNetText } from '@/components/moavi/enterprise/network/NetPanels'

// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'

import { useLocale } from 'next-intl'
import { useFlowTime } from './flowTime'

import { Box, Button, IconButton, Tab, Tabs, Tooltip, Typography, alpha, useMediaQuery, useTheme } from '@mui/material'

import { EDGE_CARD_TOOLTIP } from '@/app/(dashboard)/automation/network/components/microseg/FlowEdge'
import { EDGE_COLORS, type FlowFilters, type MapInput, type SeenPeriod } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'

import { textWidth } from './mapLabels'
import { PULSE_LIMITS, PULSE_UNZONED, buildFlowPulse, filterPulseInput, groupPorts, topCats, type PortCat, type PulseEnd, type PulseKind, type PulseLink, type PulseModel, type PulsePeer } from './flowPulse'
import { HEAD, pulseGrid, type GridLayout } from './pulseGrid'

import type { MicrosegVolume } from '@/lib/microseg/types'
import { PulseScale, usePulseDescription } from './PulseScale'
import { bundledObservations, pulseMetric, pulseReading } from './pulseVolume'
import { useNocMode } from './useNocMode'
import PulseNoc, { type NocContext } from './PulseNoc'
import PulseScene from './PulseScene'
import PulseViewport from './PulseViewport'
import { pairKey, pulseLayout } from './pulseLayout'

const TEXT = {
  ko: {
    title: '흐름 한눈에', empty: '그릴 영역이 없습니다. 영역을 만들고 VM 을 넣으면 실제 통신 흐름이 여기에 보입니다.',
    noFlow: '아직 허용 규칙도, 관찰된 흐름도 없습니다.', loadingVms: 'VM 을 읽는 중',
    external: '알 수 없음 / 외부', outside: '영역 밖', others: (n: number) => `다른 영역 ${n}개`, othersShort: '다른 영역', more: (n: number) => `+${n} 펼치기`, fold: '접기', ports: (n: number) => `포트 ${n}`,
    kind: { allowed: '허용됨', blocked: '차단됨', unprotected: '보호되지 않음' } as Record<PulseKind, string>,
    kindHint: { allowed: '허용 규칙 — 끝까지 갑니다', blocked: '방화벽이 막은 흐름 — 영역 경계 ✕ 에서 멈춥니다', unprotected: '관찰된 흐름 — 규칙이 없어 정책을 켜면 막힙니다' } as Record<PulseKind, string>,
    cat: { remote: '원격', web: '웹', db: 'DB', monitor: '감시', name: '이름·공유', other: '기타' } as Record<PortCat, string>,
    hits: (n: number) => `${n.toLocaleString()}회 관찰`, rules: 'VM 별 규칙', matrix: '행렬', unzoned: '영역 없는 게스트', unzonedHint: '어느 영역에도 들지 않은 켜진 VM — 마이크로세그멘테이션 규칙이 적용되지 않습니다', noZoneRule: '영역에 없어 규칙이 적용되지 않습니다', decide: '막힌 흐름에서 결정하기',
    zoneState: { allowed: '허용 흐름만 있음', blocked: '막힌 통신 있음', unprotected: '규칙 없는 흐름 있음' } as Record<PulseKind, string>, detail: '선택한 흐름', close: '선택 풀기', blockedBadge: (n: number) => `차단 ${n}`, vms: (n: number) => `VM ${n}`, outsideRules: '규칙 밖',
    zoomIn: '확대', zoomOut: '축소', fit: '화면에 맞춤', from: '출발', to: '도착', flowList: '흐름', noFlowShown: '고른 판정의 흐름이 없습니다', filterHint: '눌러서 이 판정만 보기 · 다시 누르면 모두',
    legend: { allowed: '허용됨 — 끝까지 감', blocked: '차단됨 — 영역 경계 ✕ 에서 멈춤', unprotected: '보호되지 않음 — 규칙 없음' } as Record<PulseKind, string>, border: '영역 테두리 = 그 영역의 가장 나쁜 흐름',
    noRules: '규칙 없음 — 들어오는 흐름은 모두 막힙니다', scan: '스캔 의심', scanNote: (n: number) => `포트 ${n}개를 두드렸습니다. 포트 스캔으로 보입니다.`,
    moreLinks: (n: number) => `선 ${n}개 더 — 통신 기록 › 막힌 통신에서 모두 볼 수 있습니다`, moreRules: (n: number) => `VM ${n}대 더`, moreEntries: (n: number) => `외 ${n}개`, plus: (n: number) => `+${n}`,
    pause: '움직임 멈춤', play: '움직임 다시', still: '움직임 줄이기 설정이 켜져 있어 멈춘 그림으로 보여 줍니다',
    region: '영역 사이 통신 흐름 그림', zoneHint: '누르면 영역 상세', vmHint: '누르면 이 VM 의 규칙·주소 설정', clickVm: 'VM 을 누르면 그 VM 의 규칙·주소 설정이 열립니다', focusZone: '이 영역만 보기', focusOff: '모든 영역 보기', focusing: (n: string) => `${n} 영역만 보는 중`,
    samePair: '같은 두 영역 사이 다른 흐름', lines: (n: number) => `선 ${n}`, zones: (n: number) => `영역 ${n}`, hover: '선을 누르면 상세 · 영역의 ◎ 로 그 영역만', none: '—', lastSeen: '최근 관찰',
  },
  en: {
    title: 'Flows at a glance', empty: 'No zone to draw. Create zones and add VMs: their real traffic shows here.',
    noFlow: 'No allowed rule and no observed flow yet.', loadingVms: 'Reading VMs',
    external: 'Unknown / external', outside: 'Outside zones', others: (n: number) => `${n} other zones`, othersShort: 'Other zones', more: (n: number) => `+${n} — show all`, fold: 'Show fewer', ports: (n: number) => `${n} ports`,
    kind: { allowed: 'Allowed', blocked: 'Blocked', unprotected: 'Unprotected' } as Record<PulseKind, string>,
    kindHint: { allowed: 'Allowed rule — goes through', blocked: 'Dropped by the firewall — stops at the zone edge ✕', unprotected: 'Observed, no rule: blocked once enforced' } as Record<PulseKind, string>,
    cat: { remote: 'Remote', web: 'Web', db: 'DB', monitor: 'Monitoring', name: 'Naming/shares', other: 'Other' } as Record<PortCat, string>,
    hits: (n: number) => `seen ${n.toLocaleString()} times`, rules: 'Rules per VM', matrix: 'Matrix', unzoned: 'Guests in no zone', unzonedHint: 'Running VMs in no zone: no micro-segmentation rule applies to them', noZoneRule: 'In no zone: no rule applies', decide: 'Decide in Blocked flows',
    zoneState: { allowed: 'Allowed flows only', blocked: 'Has blocked flows', unprotected: 'Has flows with no rule' } as Record<PulseKind, string>, detail: 'Selected flow', close: 'Clear selection', blockedBadge: (n: number) => `${n} blocked`, vms: (n: number) => `${n} VMs`, outsideRules: 'No rule',
    zoomIn: 'Zoom in', zoomOut: 'Zoom out', fit: 'Fit to view', from: 'From', to: 'To', flowList: 'Flows', noFlowShown: 'No flow of the verdicts picked', filterHint: 'Click to show this verdict only · again for all',
    legend: { allowed: 'Allowed — goes through', blocked: 'Blocked — stops at the zone edge ✕', unprotected: 'Unprotected — no rule' } as Record<PulseKind, string>, border: 'Zone outline = its worst flow',
    noRules: 'No rule — every inbound flow is blocked', scan: 'Likely scan', scanNote: (n: number) => `${n} ports were tried: this looks like a port scan.`,
    moreLinks: (n: number) => `${n} more lines — see them all in Blocked flows`, moreRules: (n: number) => `${n} more VMs`, moreEntries: (n: number) => `+${n} more`, plus: (n: number) => `+${n}`,
    pause: 'Pause motion', play: 'Resume motion', still: 'Reduced motion is on: the picture is still',
    region: 'Traffic between zones', zoneHint: 'Click for the zone', vmHint: 'Click for the rules and addresses of this VM', clickVm: 'Click a VM for its rules and addresses', focusZone: 'Show this zone only', focusOff: 'Show all zones', focusing: (n: string) => `Showing ${n} only`,
    samePair: 'Other flows between these two', lines: (n: number) => `${n} lines`, zones: (n: number) => `${n} zones`, hover: 'Click a line for details · ◎ on a zone to show it alone', none: '—', lastSeen: 'Last seen',
  },
}
type Text = (typeof TEXT)['ko']

/** 선 이름표: 포트 하나면 그 이름, 여럿이면 종류와 개수 ("DB·감시 7"), 아주 많으면 "포트 120" */
export function linkLabel(L: Pick<Text, 'cat' | 'ports'>, l: PulseLink): string {
  if (l.scan) return L.ports(l.services.length)
  if (l.services.length === 1) return l.services[0].text
  const cats = topCats(l.services)
  return `${cats.slice(0, 2).map(c => L.cat[c]).join('·')}${cats.length > 2 ? '+' : ''} ${l.services.length}`
}

const touches = (l: PulseLink, focus: string) => {
  if (focus === `link:${l.id}`) return true
  if (focus.startsWith('vm:')) return l.fromVms.includes(focus.slice(3)) || l.toVms.includes(focus.slice(3))
  return [l.from, l.to].some(e => focus === (e.zone ? `zone:${e.zone}` : `end:${e.kind}`))
}

function peerText(L: Text, p: PulsePeer) {
  if (p.kind === 'external') return p.name ? `${L.external} ${p.name}` : L.external
  if (p.kind === 'outside') return L.outside
  if (p.kind === 'others') return L.othersShort
  if (p.kind === 'unzoned') return L.unzoned
  return p.name ?? '?'
}


const mapText = {
  ko: {
    ...TEXT.ko,
    lines: (n: number) => `흐름 ${n}개`,
    kind: { allowed: '허용', blocked: '막힘', unprotected: '적용하면 막힘' },
    legend: { allowed: '파란 실선 · 허용 규칙', blocked: '빨간 실선 · 막힌 곳에 ×', unprotected: '주황 점선 · 적용하면 막힘' },
    vms: (n: number) => `VM ${n}대`, blockedBadge: (n: number) => `수신 막힘 ${n}건`,
    noFlowShown: '현재 조건에 맞는 흐름이 없습니다.',
    moreLinks: (n: number) => `지도에서 생략한 흐름 ${n}개는 아래 목록에서 선택할 수 있습니다.`,
  },
  en: {
    ...TEXT.en,
    lines: (n: number) => `${n} flows`,
    kind: { allowed: 'Allowed', blocked: 'Blocked', unprotected: 'Would block' },
    legend: { allowed: 'Blue arrow · allowed rule', blocked: 'Red line · blocked at ×', unprotected: 'Orange dashes · blocked if enforced' },
    noFlowShown: 'No flows match the current filters.',
    moreLinks: (n: number) => `Select the ${n} remaining flows in the list below.`,
  },
}
export type PulseText = Text

type Props = {
  input: MapInput
  noc?: NocContext
  volume?: MicrosegVolume | null
  headerAction?: ReactNode
  emptyMessage?: string
  lead?: ReactNode
  onSelectZone?: (id: string) => void
  onSelectVm?: (id: string) => void
  onOpenObservation?: (id?: string) => void
  onClearPanel?: () => void
  hideSide?: boolean
  activeZone?: string
  targetKey?: string | null
  targetZone?: string | null
  filters?: FlowFilters
  onFilters?: (next: FlowFilters) => void
  period?: SeenPeriod
  onPeriod?: (next: SeenPeriod) => void
  now?: number
  compact?: boolean
  overview?: boolean
  onPickLink?: (link: PulseLink) => void
}

export default function MoaviFlowPulse(props: Props) {
  return props.compact ? <CompactPulse {...props} /> : <ZonePulse {...props} />
}

const kinds: PulseKind[] = ['allowed', 'blocked', 'unprotected']
const periods: SeenPeriod[] = ['all', '1h', '24h', '7d']
const pageSize = 30

function actions(setFocus: (key: string | null) => void) {
  const hoverProps = (id: string) => ({
    onMouseEnter: () => setFocus(id), onMouseLeave: () => setFocus(null), onFocus: () => setFocus(id), onBlur: () => setFocus(null),
  })
  const press = (fn: () => void) => ({
    onClick: fn, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn() } },
  })

  return { hoverProps, press }
}

function flowDetails(L: Text, setFocus: (key: string | null) => void, C: Record<PulseKind, string>, rowBg: string, endText: (end: PulseEnd) => string) {
  const { hoverProps, press } = actions(setFocus)
  const dot = (k: PulseKind, size = 8) => <Box component='span' sx={{ width: size, height: size, borderRadius: '50%', bgcolor: C[k], flexShrink: 0, display: 'inline-block' }} />
  // 포트를 종류별로 (종류마다 앞의 몇 개, 나머지는 +N)
  const portGroups = (l: PulseLink, each = 4) => (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 1.25, rowGap: 0.5, alignItems: 'baseline' }}>
      {groupPorts(l.services).map(g => (
        <Box key={g.cat} sx={{ display: 'contents' }}>
          <Typography variant='caption' color='text.secondary' sx={{ whiteSpace: 'nowrap' }}>{L.cat[g.cat]}</Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
            {g.items.slice(0, each).map(t => (
              <Box key={t} component='span' sx={{ px: 0.75, py: 0.1, borderRadius: '3px', fontSize: 11.5, bgcolor: rowBg, color: 'text.primary', whiteSpace: 'nowrap' }}>{t}</Box>
            ))}
            {g.items.length > each && <Box component='span' sx={{ px: 0.75, fontSize: 11.5, color: 'text.secondary' }}>{L.plus(g.items.length - each)}</Box>}
          </Box>
        </Box>
      ))}
    </Box>
  )
  const card = (l: PulseLink, showHits = true) => (
    <Box sx={{ p: 1.25, minWidth: 240 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.5 }}>
        {dot(l.kind)}
        <Typography variant='caption' sx={{ fontWeight: 600, color: 'text.secondary' }}>{L.kind[l.kind]}{l.scan ? ` · ${L.scan}` : ''}</Typography>
      </Box>
      <Typography variant='body2' sx={{ fontWeight: 600, mb: 0.75 }}>{endText(l.from)} → {endText(l.to)}</Typography>
      {portGroups(l, 3)}
      {showHits && l.hits !== null && <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mt: 0.75 }}>{L.hits(l.hits)}</Typography>}
    </Box>
  )

  return { hoverProps, dot, press, portGroups, card }
}

function pulseColors(dark: boolean) {
  const C = dark ? { allowed: '#519eff', blocked: '#ff586e', unprotected: '#ffb347' }
    : { allowed: '#2379ff', blocked: '#ef324d', unprotected: '#ef8900' }
  const tone = dark ? { allowed: '#79baff', blocked: '#ff889a', unprotected: '#ffc267' }
    : { allowed: '#075bd5', blocked: '#c81934', unprotected: '#934900' }
  return { C, tone }
}

function ZonePulse({ input, volume, noc, filters: stored, onFilters, period: savedPeriod, onPeriod, now, activeZone, targetKey,
  targetZone, emptyMessage, headerAction, lead, hideSide, onClearPanel, onSelectZone, onSelectVm, onOpenObservation, onPickLink }: Props) {
  const tr = useNetText()
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const locale = useLocale()
  const { dateTime } = useFlowTime()
  const L = locale === 'ko' ? mapText.ko : mapText.en
  const { C, tone } = useMemo(() => pulseColors(dark), [dark])
  const rowBg = theme.palette.action.hover
  const [local, setLocal] = useState<FlowFilters>({ allowed: true, blocked: true, unprotected: true })
  const filters = stored ?? local
  const [localPeriod, setLocalPeriod] = useState<SeenPeriod>('all')
  const period = savedPeriod ?? localPeriod
  const [service, setService] = useState('')
  const [allZones, setAllZones] = useState(false)
  const [only, setOnly] = useState<PulseKind | null>(null)
  const [isolate, setZoneOnly] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [hoverFocus, setFocus] = useState<string | null>(null)
  const [legendOpen, setLegendOpen] = useState(false)
  const [showTop, setShowTop] = useState(false)
  const [paused, setPaused] = useState(false)
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)', { noSsr: true })
  const [panel, setPanel] = useState<'flows' | 'rules' | 'matrix' | 'scan' | 'ungroup'>('flows')
  const [query, setQuery] = useState('')
  const mode = useNocMode(!!noc)
  const [limit, setLimit] = useState(pageSize)
  const inspector = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const { guests, byKey } = useMemo(() => {
    const guests = [...(input.members?.values() ?? [])].flat().concat(input.unzoned ?? [])
    return { guests, byKey: new Map(guests.map(g => [g.key, g])) }
  }, [input.members, input.unzoned])
  const limits = useMemo(() => ({ ...PULSE_LIMITS, zones: allZones ? input.zones.length : PULSE_LIMITS.zones,
    vms: Infinity, links: Infinity, rules: Infinity, entries: Infinity }), [allZones, input.zones.length])
  const priority = useMemo(() => ({ zone: activeZone ?? targetZone, vm: targetKey }), [activeZone, targetZone, targetKey])
  const metric = pulseMetric(volume)
  const describeVolume = usePulseDescription(metric)
  const total = useMemo(() => buildFlowPulse(input, limits, undefined, priority, volume), [input, limits, priority, volume])
  const [openedAt] = useState(() => Date.now())
  const clock = period === 'all' ? 0 : now ?? openedAt
  const built = useMemo(() => {
    const filtered = filterPulseInput(input, service, period, clock)
    return filtered === input ? total : buildFlowPulse(filtered, limits, undefined, priority, volume)
  }, [input, service, period, clock, total, limits, priority, volume])
  const zoneById = useMemo(() => new Map(built.zones.map(z => [z.id, z])), [built])
  const zoneOnly = isolate && zoneById.has(isolate) ? isolate : null
  const openZone = expanded ? zoneById.get(expanded) : undefined
  const model = useMemo(() => {
    const visible = (k: PulseKind) => only ? only === k : filters[k]
    const links = built.links.filter(l => visible(l.kind) && (!zoneOnly || l.from.zone === zoneOnly || l.to.zone === zoneOnly))
    return { ...built, links, rules: built.rules.filter(r => !zoneOnly || r.zoneId === zoneOnly).map(r => ({
      ...r, entries: r.entries.filter(e => visible(e.kind)),
    })) }
  }, [built, filters, only, zoneOnly])
  const selLink = !hideSide && selected ? model.links.find(l => l.id === selected) : undefined
  const selectedExtra = selLink && model.links.indexOf(selLink) >= PULSE_LIMITS.links ? selLink : null
  const shownLinks = useMemo(() => {
    const lines = model.links.slice(0, PULSE_LIMITS.links)
    if (selectedExtra) lines[lines.length - 1] = selectedExtra
    return lines
  }, [model, selectedExtra])
  const layout = useMemo(() => pulseLayout({ ...model, links: shownLinks }, l =>
    l.services.length === 1 && l.services[0].port !== null ? String(l.services[0].port) : linkLabel(L, l)), [model, shownLinks, L])
  const focus = hoverFocus ?? (selLink ? 'link:' + selLink.id : activeZone ? 'zone:' + activeZone : targetKey ? 'vm:' + targetKey : null)
  const clear = () => {
    setLegendOpen(false)
    setSelected(null)
    setFocus(null)
    setShowTop(false)
    setExpanded(null)
    onClearPanel?.()
  }
  const pick = useCallback((id: string) => {
    onClearPanel?.()
    setShowTop(false)
    setExpanded(null)
    setSelected(selLink?.id === id ? null : id)
    setFocus(null)
    const link = model.links.find(l => l.id === id)
    if (link) onPickLink?.(link)
    if (window.matchMedia?.('(max-width: 1199px)').matches) {
      requestAnimationFrame(() => inspector.current?.scrollIntoView?.({ block: 'nearest' }))
    }
  }, [onClearPanel, selLink, model, onPickLink])
  const choose = useCallback((id: string) => {
    pick(id)
    requestAnimationFrame(() => inspector.current?.scrollIntoView?.({ block: 'nearest' }))
  }, [pick])
  const side = !hideSide && (!!selLink || showTop)
  const switchKind = (kind: PulseKind | null) => { setOnly(kind); setSelected(null) }
  const more = (count: number) => count > limit && (
    <Button size='small' onClick={() => setLimit(n => n + pageSize)}>{tr('더 보기', 'Show more')} (+{count - limit})</Button>
  )
  const zoneName = (id?: string) => (id === PULSE_UNZONED ? L.unzoned : zoneById.get(id ?? '')?.name ?? '')
  const endText = (e: PulseEnd) => (e.kind === 'zone' ? zoneName(e.zone) : e.kind === 'others' ? L.others(built.hiddenZones) : e.kind === 'external' ? L.external : L.outside)
  if (mode.open && noc) return <PulseNoc mode={mode} context={noc} input={input} model={model} layout={layout}
    metric={metric} L={L} colors={pulseColors(true).C} endText={endText} reduced={reduced} paused={paused} pause={setPaused}
    filtered={!!(noc.filtered || period !== 'all' || service || only || zoneOnly || kinds.some(k => !filters[k]))} />
  if (!built.zones.length) {
    return <Box sx={netCard}>
      <Box sx={netHead}>{lead}{headerAction}
        {noc && <Button onClick={mode.enter}>{tr('전체 화면', 'Full screen')} (F)</Button>}
      </Box>
      <Box sx={{ p: 3, color: 'text.secondary', textAlign: 'center' }}>{emptyMessage ?? L.empty}</Box>
    </Box>
  }
  const lit = (l: PulseLink) => !focus || touches(l, focus)
  const vmLit = (zoneId: string, key: string) => !focus || focus === `vm:${key}` || focus === `zone:${zoneId}` || model.links.some(l => touches(l, focus) && (l.fromVms.includes(key) || l.toVms.includes(key)))
  const { hoverProps, dot, press, portGroups, card } = flowDetails(L, setFocus, C, rowBg, endText)
  const top = showTop ? model.links.filter(l => l.hits != null).sort((a, b) => b.hits! - a.hits!).slice(0, 5) : []
  const vmAddresses = (keys: string[]) => keys.flatMap(key => {
    const guest = byKey.get(key)
    return guest?.ips.length ? [guest.name + ' · ' + guest.ips.join(', ')] : []
  })
  const pairOthers = selLink ? model.links.filter(l => l !== selLink && pairKey(l) === pairKey(selLink)) : []
  const vmNames = (keys: string[]) => keys.map(k => byKey.get(k)?.name).filter(Boolean)
  const matches = (fields: unknown[]) => fields.join(' ').toLowerCase().includes(query.trim().toLowerCase())
  const rows = panel !== 'flows' && panel !== 'scan' ? [] : model.links.filter(l => (panel !== 'scan' || l.scan) && (!query ||
    matches([endText(l.from), endText(l.to), ...l.services.map(s => s.text), ...[...l.fromVms, ...l.toVms].map(k => [byKey.get(k)?.name, byKey.get(k)?.ips].join(' '))])))
  const unassigned = panel === 'ungroup' ? (input.unzoned ?? []).filter(g => matches([g.name, g.node, g.ips])) : []
  const rulesShown = panel === 'rules' ? model.rules.filter(r => !query || matches([r.vm, r.zone, byKey.get(r.vmKey)?.ips, ...r.entries.map(e => e.service)])) : []
  const jump = (tab: 'scan' | 'ungroup') => {
    clear()
    switchKind(null)
    setQuery('')
    setLimit(pageSize)
    setPanel(tab)
    requestAnimationFrame(() => list.current?.scrollIntoView?.({ block: 'nearest' }))
  }
  const legend = <Box data-testid='pulse-legend' sx={{ ...netRow, gap: 1.5, color: 'text.secondary' }}>
    <strong><i className='ri-pulse-line' /> {L.lines(shownLinks.length)}</strong>
    <PulseScale metric={metric} />
    {dot('allowed')} VM
    <Tooltip open={legendOpen} onOpen={() => setLegendOpen(true)} onClose={() => setLegendOpen(false)} title={<>{kinds.map(k => <div key={k}>{L.legend[k]}</div>)}<div>{L.clickVm}</div><div>{L.hover}</div></>}>
      <Button size='small' onClick={() => setLegendOpen(true)} endIcon={<i className='ri-question-line'/>}>{tr('범례', 'Legend')}</Button>
    </Tooltip>
  </Box>
  const tools = <>
    <Button variant='outlined' size='small' color='inherit' startIcon={<i className='ri-list-ordered'/>}
      aria-pressed={showTop} onClick={() => { clear(); setShowTop(!showTop) }}>{tr('상위 흐름', 'Top flows')}</Button>
    {reduced ? <span data-testid='pulse-still'>{L.still}</span> : (
      <Tooltip title={paused ? L.play : L.pause}>
        <IconButton size='small' aria-label={paused ? L.play : L.pause} aria-pressed={paused} onClick={() => setPaused(!paused)}>
          <i className={paused ? 'ri-play-line' : 'ri-pause-line'} />
        </IconButton>
      </Tooltip>
    )}
  </>
  return (
    <Box data-testid='flow-pulse' onKeyDown={e => { if (e.key === 'Escape') { clear() } }} sx={{ minWidth: 0,
      '& .MuiAutocomplete-root': { maxWidth: '100%' },
      '& select, & input': { fontFamily: 'inherit' },
      '& :focus:not(:focus-visible)': { outline: 'none' },
      '& [tabindex]:not(svg *):focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 } }}>
      <Box sx={{ ...netCard, overflow: 'hidden' }}>
        <Box sx={{ ...netHead, gap: 1.5 }}>
          <i className='ri-node-tree' aria-hidden />
          <strong style={{ fontSize: 17 }}>{tr('흐름 지도', 'Flow map')}</strong>
          <span>{L.zones(input.zones.length)}</span>
          <span>{input.members ? L.vms(guests.length) : L.loadingVms}</span>
          {input.zones.length > PULSE_LIMITS.zones && <Button size='small' onClick={() => { clear(); setAllZones(!allZones) }}>
            {allZones ? tr('주요 영역 보기', 'Show main zones') : tr('전체 영역 보기', 'Show all zones')}
          </Button>}
          {zoneOnly && <Button size='small' onClick={() => setZoneOnly(null)} data-testid='pulse-zone-only'>
            {L.focusing(zoneName(zoneOnly))} · {L.focusOff}
          </Button>}
          <Box sx={{ ...netRow, ml: 'auto', maxWidth: '100%' }}>{lead}{headerAction}</Box>
        </Box>
        <Box sx={{ ...netHead, columnGap: 1.8, bgcolor: dark ? '#142946' : '#f8fbff', fontSize: 13 }}>
          {kinds.map(k => <Box key={k} sx={{ ...netRow, gap: .4 }}>
            <input type='checkbox' aria-label={L.kind[k]} checked={only ? only === k : filters[k]}
              style={{ margin: 0, height: 16, width: 16, accentColor: C[k], cursor: 'pointer' }}
              onChange={e => {
                const update = onFilters ?? setLocal
                const next = only ? { allowed: only === 'allowed', blocked: only === 'blocked', unprotected: only === 'unprotected' } : filters
                update({ ...next, [k]: e.target.checked })
                switchKind(null)
              }}/>
            <Tooltip title={L.kindHint[k] + ' · ' + L.filterHint}>
              <Button size='small' color='inherit' data-testid={'pulse-total-' + k} aria-pressed={only === k}
                sx={{ gap: .7, bgcolor: only === k ? 'action.selected' : undefined, fontWeight: 650, px: .4 }}
                onClick={() => { switchKind(only === k ? null : k); setPanel('flows') }}>
                <span style={{ width: 20, borderTop: '3px ' + (k === 'unprotected' ? 'dashed ' : 'solid ') + C[k] }}/>
                {L.kind[k]} <b style={{ color: tone[k], fontSize: 18 }}>{total.totals[k]}</b>
              </Button>
            </Tooltip>
          </Box>)}
          <Button size='small' color='inherit' data-testid='pulse-total-scan' aria-pressed={panel === 'scan'}
            startIcon={<i className='ri-radar-line'/>} onClick={() => jump('scan')}>{L.scan} <b style={{ marginLeft: 7, color: tone.blocked }}>{total.scans}</b></Button>
          <Button size='small' color='inherit' aria-pressed={panel === 'ungroup'} startIcon={<i className='ri-computer-line'/>}
            onClick={() => jump('ungroup')}>{tr('미배정', 'Unassigned')} {input.unzoned?.length ?? '—'}</Button>
          <Box sx={{ ...netRow, ml: 'auto' }}>
            <NetSelect label={tr('서비스', 'Service')} value={service} onChange={v => { setService(v); setSelected(null) }}
              options={[[ '', tr('모든 서비스', 'All services') ], ...Object.entries(L.cat)]} />
            <NetSelect label={tr('최근 관찰 기간', 'Last seen')} value={period}
              onChange={v => { (onPeriod ?? setLocalPeriod)(v as SeenPeriod); setSelected(null) }}
              options={periods.map((p, i): [string, string] => [p, tr(['전체 기간', '최근 1시간', '최근 24시간', '최근 7일'][i], ['Any time', 'Last hour', 'Last 24 hours', 'Last 7 days'][i])])} />
          </Box>
        </Box>
        <Box sx={{ display: 'grid', flex: 1, gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: side ? 'minmax(0,1fr) 306px' : 'minmax(0,1fr)' } }}>
          <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
            {openZone ? <Box sx={{ p: 2, minHeight: 340, bgcolor: 'action.hover' }}>
              <Box sx={{ ...netRow, mb: 2 }}>
                <Button size='small' data-testid={'pulse-more-' + openZone.id} onClick={() => setExpanded(null)} startIcon={<i className='ri-arrow-left-line'/>}>
                  {tr('지도로 돌아가기', 'Back to map')}
                </Button>
                <b>{zoneName(openZone.id)} · {L.vms(openZone.vms.length)}</b>
              </Box>
              <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: 'repeat(auto-fit,minmax(min(238px,100%),1fr))' }}>
                {openZone.vms.slice(0, limit).map(v => <Button key={v.key} data-testid={'pulse-vm-' + v.key} color='inherit'
                  onClick={() => onSelectVm?.(v.key)} disabled={!v.running || !onSelectVm}
                  sx={{ ...netCard, justifyContent: 'flex-start', textAlign: 'left', p: 1.5, gap: 1 }}>
                  <i className='ri-computer-line' style={{ color: v.running ? openZone.color : undefined }} />
                  <span><b>{v.name}</b><br/>{byKey.get(v.key)?.ips.join(', ')} · {byKey.get(v.key)?.node}
                    {!v.running && ' · ' + tr('중지됨', 'Stopped')}</span>
                </Button>)}
              </Box>
              {more(openZone.vms.length)}
            </Box> : <PulseViewport key={layout.width + '/' + layout.height} toggleFull={noc ? mode.enter : undefined} layout={layout} colors={C} clear={clear} legend={legend} tools={tools}>
              <PulseScene input={input} model={model} layout={layout} colors={C} L={L} focus={focus} hover={setFocus}
                selected={selLink?.id ?? null} active={lit} select={pick} still={paused || reduced} metric={metric}
                tooltip={l => <>{card(l, false)}<Box sx={{ px: 1.25, pb: 1.25, maxWidth: 340, fontSize: 13 }}>{describeVolume(l)}</Box></>}
                describe={l => L.kind[l.kind] + ' · ' + endText(l.from) + ' → ' + endText(l.to) + ' · ' + linkLabel(L, l) + ' · ' + describeVolume(l)}
                zoneOnly={zoneOnly} isolate={setZoneOnly} expand={id => { clear(); setLimit(pageSize); setExpanded(id) }}
                selectZone={onSelectZone && (id => { setSelected(null); setShowTop(false); if (id === activeZone) clear(); else onSelectZone(id) })}
                selectVm={onSelectVm && (id => { setSelected(null); setShowTop(false); setFocus(null); onSelectVm(id) })} />
            </PulseViewport>}
            {!model.links.length && <Box sx={{ px: 2, py: 1, fontSize: 13 }}>{total.links.length ? L.noFlowShown : L.noFlow}</Box>}
            {model.links.length > shownLinks.length && <Box sx={{ px: 2, py: 1, fontSize: 13 }} data-testid='pulse-more-links'>
              {L.moreLinks(model.links.length - shownLinks.length)}
            </Box>}
          </Box>
          {side && (
            <Box ref={inspector} sx={{ ...netCard, borderRadius: 0, overflowY: 'auto', maxHeight: 'clamp(400px, 58vh, 690px)' }} data-testid='pulse-side'>
              {!selLink && <>
                <Box sx={netHead}>{tr('관찰 횟수 상위 흐름', 'Most observed flows')}
                  <IconButton sx={{ ml: 'auto' }} size='small' aria-label={L.close} onClick={() => setShowTop(false)}><i className='ri-close-line'/></IconButton>
                </Box>
                {top.map(l => <Button key={l.id} fullWidth color="inherit" {...hoverProps(`link:${l.id}`)} onClick={() => pick(l.id)} sx={{ ...netRow, justifyContent: 'space-between', p: 1.5, fontSize: 13, textAlign: 'left', borderBottom: '1px solid var(--mui-palette-divider)' }}>
                  {dot(l.kind)} {endText(l.from)} → {endText(l.to)} <b>{L.hits(l.hits!)}</b>
                </Button>)}
                {!top.length && <Box sx={{ p: 2, fontSize: 13 }}>{tr('지도에서 연결선을 선택하세요.', 'Select a line on the map.')}</Box>}
              </>}
              {selLink && (
                <Box data-testid='pulse-detail' sx={{ p: 1.75, borderBottom: 1, borderColor: 'divider' }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                    <Box component='span' sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, px: 1, py: 0.25, borderRadius: '3px', bgcolor: alpha(C[selLink.kind], dark ? 0.18 : 0.1), color: tone[selLink.kind], fontSize: 12, fontWeight: 700 }}>
                      {dot(selLink.kind, 7)}{L.kind[selLink.kind]}
                    </Box>
                    <Typography variant='caption' color='text.secondary' sx={{ flex: 1, fontWeight: 600 }}>{L.detail}</Typography>
                    <Tooltip title={L.close}>
                      <IconButton size='small' aria-label={L.close} onClick={() => setSelected(null)}><i className='ri-close-line' style={{ fontSize: 16 }} /></IconButton>
                    </Tooltip>
                  </Box>
                  <Typography sx={{ fontWeight: 700, fontSize: 15 }}>
                    {endText(selLink.from)} <Box component='span' sx={{ color: 'text.disabled', mx: 0.5 }}>→</Box> {endText(selLink.to)}
                  </Typography>
                  <Typography variant='caption' color='text.secondary' component='div' sx={{ mt: 0.25 }}>
                    {[vmNames(selLink.fromVms).slice(0, 2).join(', '), vmNames(selLink.toVms).slice(0, 2).join(', ')].filter(Boolean).join(' → ')}
                    {selLink.hits !== null ? `${selLink.fromVms.length || selLink.toVms.length ? ' · ' : ''}${L.hits(selLink.hits)}` : ''}
                  </Typography>
                  {([['from', selLink.fromVms], ['to', selLink.toVms]] as const).map(([side, keys]) => {
                    const addresses = vmAddresses(keys)
                    return addresses.length > 0 && (
                      <Box key={side} sx={{ mt: 1, fontSize: 12, overflowWrap: 'anywhere' }}>
                        <b>{L[side]} · {tr('VM 주소', 'VM addresses')}</b>
                        {addresses.map((address, index) => <div key={index}>{address}</div>)}
                      </Box>
                    )
                  })}
                  {selLink.scan && (
                    <Box data-testid='pulse-scan-note' sx={{ mt: 1.25, p: 1, borderRadius: '3px', bgcolor: alpha(theme.palette.warning.main, dark ? 0.14 : 0.1), color: dark ? 'warning.light' : 'warning.dark', fontSize: 12, display: 'flex', gap: 1 }}>
                      <i className='ri-alarm-warning-line' />{L.scanNote(selLink.services.length)}
                    </Box>
                  )}
                  <Box sx={{ mt: 1.25 }}><Typography variant='caption'>{selLink.lastSeen ? L.lastSeen + ' · ' + dateTime(selLink.lastSeen)
                      : selLink.hits === null ? tr('허용 규칙만 있음', 'Rule only') : ''}</Typography>
                    {portGroups(selLink, Infinity)}</Box>
                  <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mt: 1 }}>{L.kindHint[selLink.kind]}</Typography>
                  {pairOthers.length > 0 && (
                    <Box data-testid='pulse-pair' sx={{ mt: 1.25, pt: 1, borderTop: 1, borderColor: 'divider' }}>
                      <Typography variant='caption' color='text.secondary' sx={{ fontWeight: 600 }}>{L.samePair}</Typography>
                      {pairOthers.map(x => (
                        <Box key={x.id} role='button' tabIndex={0} {...press(() => setSelected(x.id))} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.4, cursor: 'pointer', borderRadius: '3px', '&:hover': { bgcolor: 'action.hover' } }}>
                          {dot(x.kind, 7)}
                          <Typography variant='caption' noWrap sx={{ flex: 1, minWidth: 0 }}>{endText(x.from)} → {endText(x.to)}</Typography>
                          <Typography variant='caption' color={x.scan ? 'warning.main' : 'text.secondary'} noWrap>{x.scan ? `⚠ ${linkLabel(L, x)}` : linkLabel(L, x)}</Typography>
                        </Box>
                      ))}
                    </Box>
                  )}
                  <Box sx={{ display: 'flex', gap: 1, mt: 1.25, flexWrap: 'wrap' }}>
                    {onOpenObservation && selLink.kind !== 'allowed' && (
                      <Button size='small' variant='contained' disableElevation sx={{ textTransform: 'none', flex: 1 }} startIcon={<i className='ri-hand' />}
                        onClick={() => onOpenObservation(selLink.to.zone === PULSE_UNZONED ? undefined : selLink.to.zone)}>{L.decide}</Button>
                    )}
                    {selLink.to.zone && selLink.to.zone !== PULSE_UNZONED && (
                      <Button size='small' variant='outlined' color='inherit' sx={{ textTransform: 'none' }} startIcon={<i className='ri-focus-2-line' />}
                        onClick={() => setZoneOnly(selLink.to.zone!)}>{L.focusZone}</Button>
                    )}
                  </Box>
                </Box>
              )}
            </Box>)}
        </Box>
      </Box>
      {!hideSide && (<Box ref={list} sx={{ ...netCard, mt: 1.5 }}>
        <Box sx={netHead}>
          <Tabs value={panel} onChange={(_e, v) => { setPanel(v); setLimit(pageSize) }} variant='scrollable' sx={{ maxWidth: '100%', minHeight: 40, '& .MuiTab-root': { minHeight: 40, textTransform: 'none', fontWeight: 600, minWidth: 0 } }}>
            <Tab value='flows' label={`${L.flowList} ${model.links.length}`} />
            <Tab value='rules' label={L.rules} />
            <Tab value='scan' label={L.scan} />
            <Tab value='ungroup' label={L.unzoned} />
            <Tab value='matrix' label={L.matrix} />
          </Tabs>
          {panel !== 'matrix' && <NetSearch label={tr('영역, 주소, 서비스 검색', 'Zone, address, service')} value={query} onChange={v => { setQuery(v); setLimit(pageSize) }} />}
          {(panel === 'flows' || panel === 'scan') && <>
            <NetSelect label={tr('판정', 'Verdict')} value={only ?? ''} onChange={v => switchKind(v as PulseKind || null)} options={[[ '', tr('모든 판정', 'All verdicts') ], ...kinds.map((k): [string,string] => [k,L.kind[k]])]} />
          </>}
          {onOpenObservation && <Button size="small" onClick={() => onOpenObservation()}>{tr('막힌 통신 검토', 'Review blocked traffic')}</Button>}
        </Box>
        {panel === 'ungroup' && <Box sx={{ p: 1.5 }}>
          {unassigned.slice(0, limit).map(g => <Button key={g.key} disabled={!onSelectVm} onClick={() => onSelectVm?.(g.key)}>{g.name} · {g.node} · {g.ips.join(', ')}</Button>)}
          {more(unassigned.length)}
          {!unassigned.length && (input.unzoned ? tr('표시할 대상이 없습니다.', 'No matching guests.') : L.loadingVms)}
        </Box>}
        {(panel === 'flows' || panel === 'scan') && (
          <Box data-testid='pulse-flows'>
            {rows.length === 0 && <Typography variant='caption' color='text.secondary' sx={{ display: 'block', p: 2 }}>{total.links.length ? L.noFlowShown : L.noFlow}</Typography>}
            {rows.slice(0, limit).map((l, i) => (
              <Box key={l.id} {...hoverProps(`link:${l.id}`)} data-testid={`pulse-flow-row-${i}`} role='button' tabIndex={0} aria-pressed={selected === l.id} {...press(() => choose(l.id))}
                sx={{
                  display: 'flex', gap: 1.25, alignItems: 'flex-start', px: 1.75, py: 1, borderBottom: 1, borderColor: 'divider',
                  cursor: 'pointer', bgcolor: selected === l.id ? 'action.selected' : 'transparent', '&:hover': { bgcolor: 'action.hover' },
                  opacity: !focus || touches(l, focus) ? 1 : 0.45, transition: 'opacity .15s',
                }}>
                <Box sx={{ pt: '6px' }}>{dot(l.kind)}</Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant='body2' noWrap sx={{ fontWeight: 600 }}>{endText(l.from)} <Box component='span' sx={{ color: 'text.disabled' }}>→</Box> {endText(l.to)}</Typography>
                  <Typography variant='caption' color={l.scan ? 'warning.main' : 'text.secondary'} noWrap component='div' sx={{ fontWeight: l.scan ? 700 : 400 }}>
                    {l.scan ? `⚠ ${linkLabel(L, l)} · ${L.scan}` : l.services.length <= 2 ? l.services.map(s => s.text).join(', ') : linkLabel(L, l)}
                  </Typography>
                </Box>
                <Box sx={{ flex: 1, minWidth: 0, fontSize: 12, color: 'text.secondary' }}>
                  {[vmNames(l.fromVms).join(', '), vmNames(l.toVms).join(', ')].filter(Boolean).join(' → ')}
                  {l.lastSeen && <div>{dateTime(l.lastSeen)}</div>}
                </Box>
                <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                  <Typography variant='caption' color='text.secondary' sx={{ display: 'block' }}>{L.kind[l.kind]}</Typography>
                  {l.hits !== null && <Typography variant='caption' sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{l.hits.toLocaleString()}</Typography>}
                </Box>
              </Box>
            ))}
            {more(rows.length)}
          </Box>
        )}
        {panel === 'rules' && (
          <Box data-testid='pulse-rules'>
            {!rulesShown.length && <Box sx={{ p: 2 }}>{L.noFlowShown}</Box>}
            {rulesShown.slice(0, limit).map(r => (
              <Box key={r.vmKey} {...hoverProps(`vm:${r.vmKey}`)} data-testid={`pulse-rule-${r.vmKey}`}
                {...(onSelectVm && byKey.get(r.vmKey)?.status === 'running' ? { role: 'button', tabIndex: 0, ...press(() => onSelectVm(r.vmKey)) } : {})}
                sx={{ px: 1.75, py: 1, borderBottom: 1, borderColor: 'divider', opacity: !focus || vmLit(r.zoneId, r.vmKey) ? 1 : 0.45, transition: 'opacity .15s', '&:hover': { bgcolor: 'action.hover' } }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Box component='span' sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: r.zoneId === PULSE_UNZONED ? 'text.disabled' : r.color, flexShrink: 0 }} />
                  <Typography variant='body2' noWrap sx={{ fontWeight: 600, flex: 1, minWidth: 0 }}>{r.vm}</Typography>
                  <Typography variant='caption' color='text.secondary' noWrap>{r.zoneId === PULSE_UNZONED ? L.unzoned : r.zone}</Typography>
                </Box>
                {r.entries.length === 0 && <Typography variant='caption' color='text.secondary' sx={{ pl: 2 }}>{r.zoneId === PULSE_UNZONED ? L.noZoneRule : service || only || !filters.allowed ? L.noFlowShown : L.noRules}</Typography>}
                {r.entries.slice(0, PULSE_LIMITS.entries).map((e, ei) => (
                  <Box key={ei} sx={{ display: 'flex', alignItems: 'center', gap: 1, pl: 2, mt: 0.25 }}>
                    {dot(e.kind, 6)}
                    <Typography variant='caption' color='text.secondary' noWrap sx={{ flex: 1, minWidth: 0 }}>{peerText(L, e.peer)} → {r.vm}</Typography>
                    <Typography variant='caption' noWrap>{e.service}</Typography>
                  </Box>
                ))}
                {r.entries.length > PULSE_LIMITS.entries && <Typography variant='caption' color='text.secondary' sx={{ pl: 2 }}>{L.moreEntries(r.entries.length - PULSE_LIMITS.entries)}</Typography>}
              </Box>
            ))}
            {more(rulesShown.length)}
          </Box>
        )}
        {panel === 'matrix' && (
          <PulseMatrix model={model} L={L} choose={choose} setFocus={setFocus} />
        )}
      </Box>
      )}
    </Box>
  )
}

// 포인터가 이동할 때마다 큰 행렬을 다시 그리지 않는다.
const PulseMatrix = memo(function PulseMatrix({ model, L, choose, setFocus }: {
  model: PulseModel
  L: Text
  choose: (id: string) => void
  setFocus: (key: string | null) => void
}) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const { C, tone } = pulseColors(dark)
  const WARN = theme.palette.warning.main
  const rowBg = theme.palette.action.hover
  const { hoverProps, press } = actions(setFocus)
  const mzones = model.zones.filter(z => !z.unzoned)
  const cells = new Map<string, PulseLink[]>()
  for (const l of model.links) {
    const key = JSON.stringify([l.from.zone, l.to.zone])
    cells.set(key, [...(cells.get(key) ?? []), l])
  }
  const cellOf = (a: string, b: string) => cells.get(JSON.stringify([a, b])) ?? []
  return (
    <Box data-testid='pulse-matrix' sx={{ p: 1.5, overflowX: 'auto' }}>
      <Box component='table' sx={{ borderCollapse: 'separate', borderSpacing: '3px', fontSize: 11.5,
        '& th:first-child': { position: 'sticky', left: 0, zIndex: 1, bgcolor: 'background.paper' },
        '& td:focus-visible': { boxShadow: 'inset 0 0 0 2px currentColor' } }}>
        <thead>
          <tr>
            <Box component='th' sx={{ color: 'text.secondary', fontWeight: 500, textAlign: 'left', pr: 0.5 }}>{L.from} ╲ {L.to}</Box>
            {mzones.map(z => <Box component='th' key={z.id} scope='col' title={z.name} sx={{ fontWeight: 600, minWidth: 56, maxWidth: 104, overflowWrap: 'anywhere', color: 'text.secondary' }}>{z.name}</Box>)}
          </tr>
        </thead>
        <tbody>
          {mzones.map(a => (
            <tr key={a.id}>
              <Box component='th' scope='row' title={a.name} sx={{ textAlign: 'left', fontWeight: 600, pr: 0.5, minWidth: 80, maxWidth: 104, overflowWrap: 'anywhere' }}>{a.name}</Box>
              {mzones.map(b => {
                const ls = cellOf(a.id, b.id)
                const k = ls[0]?.kind
                if (!k) return <td key={b.id} data-testid={`pulse-cell-${a.id}-${b.id}`}
                  style={{ textAlign: 'center', color: theme.palette.text.disabled, background: a.id === b.id ? 'transparent' : rowBg }}>
                  {a.id === b.id ? '' : L.none}
                </td>
                const n = new Set(ls.flatMap(l => l.services.map(s => s.text))).size
                return (
                  <Box component='td' key={b.id} data-testid={`pulse-cell-${a.id}-${b.id}`} role='button' tabIndex={0}
                    {...press(() => choose(ls[0].id))} {...hoverProps('link:' + ls[0].id)}
                    aria-label={`${a.name} → ${b.name} · ${L.kind[k]} · ${n}`}
                    title={`${a.name} → ${b.name} · ${L.kind[k]} · ${n}`}
                    sx={{ width: 40, height: 30, textAlign: 'center', borderRadius: '3px', fontWeight: 700, cursor: 'pointer', fontVariantNumeric: 'tabular-nums',
                      bgcolor: alpha(C[k], dark ? 0.28 : 0.16), color: tone[k],
                      outline: ls.some(l => l.scan) ? `2px solid ${WARN}` : 'none' }}>
                    {n}
                  </Box>
                )
              })}
            </tr>
          ))}
        </tbody>
      </Box>
    </Box>
  )
})

// 한눈에 보기와 관제판은 방향을 묶은 기존 축소 지도를 유지한다.
function CompactPulse({ input, onSelectZone, filters, overview = false, onPickLink }: Props) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const L = TEXT[useLocale() !== 'ko' ? 'en' : 'ko']
  const still = useMediaQuery('(prefers-reduced-motion: reduce)', { noSsr: true })
  const [hoverFocus, setFocus] = useState<string | null>(null)
  // 누른 선은 고정 선택 (다시 누르거나 풀기) — 오른쪽에 상세
  const [selected, setSelected] = useState<string | null>(null)
  const focus = hoverFocus ?? (selected ? `link:${selected}` : null)
  const uid = useId().replace(/:/g, '')
  const pick = (id: string) => {
    setSelected(s => (s === id ? null : id))
    const l = onPickLink && built.links.find(x => x.id === id)
    if (l) onPickLink!(l)
  }
  const describeVolume = usePulseDescription('hits')
  const built = useMemo(() => buildFlowPulse(input), [input])
  const [zoneOnly, setZoneOnly] = useState<string | null>(null)
  const model: PulseModel = useMemo(() => {
    const shown = (l: PulseLink) => (!filters || filters[l.kind])
      && (!zoneOnly || l.from.zone === zoneOnly || l.to.zone === zoneOnly)
    if (!filters && !zoneOnly) return built
    const links = built.links.filter(shown)
    return { ...built, links, external: links.some(l => l.from.kind === 'external' || l.to.kind === 'external'), outside: links.some(l => l.from.kind === 'outside' || l.to.kind === 'outside') }
  }, [built, filters, zoneOnly])
  const lay: GridLayout = useMemo(() => pulseGrid(model, l => linkLabel(L, l), new Set(model.expandable), true), [model, L])
  // 확대 · 축소 · 이동: 그림 크기는 그대로 두고 안쪽만 옮김. 휠은 마우스 자리를 중심으로, 끌면 옮김, 단추는 가운데 중심.
  const [view, setView] = useState({ k: 1, x: 0, y: 0 })
  const svgRef = useRef<SVGSVGElement | null>(null)
  const drag = useRef<{ px: number; py: number; x: number; y: number; moved: boolean } | null>(null)
  const zoomAt = (f: number, cx: number, cy: number) => setView(v => {
    const k = Math.min(4, Math.max(0.4, v.k * f))
    const r = k / v.k
    return { k, x: cx - (cx - v.x) * r, y: cy - (cy - v.y) * r }
  })
  const toSvg = (clientX: number, clientY: number) => {
    const el = svgRef.current, m = typeof el?.getScreenCTM === 'function' ? el.getScreenCTM() : null
    if (!el || !m || typeof el.createSVGPoint !== 'function') return { x: clientX, y: clientY }
    const pt = el.createSVGPoint(); pt.x = clientX; pt.y = clientY
    const q = pt.matrixTransform(m.inverse())
    return { x: q.x, y: q.y }
  }
  const zoomBy = (f: number) => zoomAt(f, lay.width / 2, lay.height / 2)
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (overview && !e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const p = toSvg(e.clientX, e.clientY)
      zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, p.x, p.y)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  })

  // 다른 화면 · 도구 막대 범례와 같은 색: 보호되지 않음 빨강, 차단됨 파랑, 허용됨 초록 (스캔 의심은 주황)
  const C: Record<PulseKind, string> = dark
    ? { allowed: '#58d7ac', blocked: '#74b8ff', unprotected: '#ff8998' }
    : { allowed: EDGE_COLORS.allowed, blocked: EDGE_COLORS.blocked, unprotected: EDGE_COLORS.unprotected }
  const WARN = theme.palette.warning.main
  const ink = theme.palette.text.primary
  const sub = theme.palette.text.secondary
  const line = theme.palette.divider
  const paper = theme.palette.background.paper
  const canvas = dark ? alpha(theme.palette.common.black, 0.18) : alpha(theme.palette.common.black, 0.018)
  const tileBg = dark ? alpha(theme.palette.common.white, 0.035) : theme.palette.background.paper
  const rowBg = dark ? alpha(theme.palette.common.white, 0.05) : alpha(theme.palette.common.black, 0.03)
  const grid = dark ? alpha(theme.palette.common.white, 0.05) : alpha(theme.palette.common.black, 0.05)

  if (!built.zones.length) {
    return <Box sx={{ flex: 1, display: 'grid', placeItems: 'center', color: 'text.secondary', p: 3, textAlign: 'center' }}>{L.empty}</Box>
  }

  const zoneById = new Map(built.zones.map(z => [z.id, z]))
  const zoneName = (id?: string) => (id === PULSE_UNZONED ? L.unzoned : zoneById.get(id ?? '')?.name ?? '')
  const endText = (e: PulseEnd) => (e.kind === 'zone' ? zoneName(e.zone) : e.kind === 'others' ? L.others(built.hiddenZones) : e.kind === 'external' ? L.external : L.outside)
  const lit = (l: PulseLink) => !focus || touches(l, focus)
  const zoneLit = (id: string) => !focus || focus === `zone:${id}` || model.links.some(l => touches(l, focus) && (l.from.zone === id || l.to.zone === id))
  const { hoverProps, press, card } = flowDetails(L, setFocus, C, rowBg, endText)
  const bundleTip = (links: PulseLink[], description: string) => <Box>
    <Box sx={{ p: 1.25, fontSize: 13 }}>{description}</Box>
    {links.slice(0, 3).map(x => <Box key={x.id} sx={{ '& + &': { borderTop: 1, borderColor: 'divider' } }}>{card(x)}</Box>)}
    {links.length > 3 && <Typography variant='caption' color='text.secondary' sx={{ display: 'block', px: 1.25, pb: 1 }}>{L.moreEntries(links.length - 3)}</Typography>}
  </Box>
  const sideBox = (r: { x0: number; y0: number; x1: number; y1: number }, text: string, kind: string) => (
    <g {...hoverProps(`end:${kind}`)} style={{ opacity: !focus || model.links.some(l => touches(l, focus) && (l.from.kind === kind || l.to.kind === kind)) ? 1 : 0.35, transition: 'opacity .15s' }} data-testid={`pulse-${kind}`}>
      <rect x={r.x0} y={r.y0} width={r.x1 - r.x0} height={r.y1 - r.y0} rx={3} fill={tileBg} stroke={line} />
      <g transform={`translate(${(r.x0 + r.x1) / 2 - 8} ${r.y0 + 11})`} stroke={sub} strokeWidth={1.3} fill='none'>
        <circle cx={8} cy={8} r={7.5} />
        <path d='M0.5 8 H15.5 M8 0.5 C4 4 4 12 8 15.5 M8 0.5 C12 4 12 12 8 15.5' />
      </g>
      <text x={(r.x0 + r.x1) / 2} y={r.y1 - 13} fill={ink} fontSize={12} fontWeight={600} textAnchor='middle'>{text}</text>
    </g>
  )

  return (
    <Box sx={{ flex: 1, minWidth: 0, overflow: 'visible', minHeight: overview ? 0 : 380 }} data-testid='flow-pulse'>
      <Box sx={{ ...netCard, display: 'flex', flexDirection: 'column', minHeight: overview ? 0 : 380, ...(overview && { border: 0 }), overflow: 'hidden' }}>
        <Box sx={{ position: 'relative', flex: 1, minHeight: overview ? 285 : 280, display: 'flex', flexDirection: 'column' }}>
          <Box sx={{ position: 'absolute', right: overview ? 5 : 12, bottom: overview ? 5 : 12, zIndex: 2, display: 'flex', flexDirection: overview ? 'row' : 'column', bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
            <IconButton size='small' aria-label={L.zoomIn} onClick={() => zoomBy(1.25)}><i className='ri-add-line' /></IconButton>
            <IconButton size='small' aria-label={L.zoomOut} onClick={() => zoomBy(0.8)}><i className='ri-subtract-line' /></IconButton>
            <IconButton size='small' aria-label={L.fit} onClick={() => setView({ k: 1, x: 0, y: 0 })}><i className='ri-fullscreen-line' /></IconButton>
          </Box>
          <Box sx={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateRows: 'minmax(0, 1fr)', gridTemplateColumns: 'minmax(0, 1fr)', placeItems: 'center', overflow: 'hidden', p: overview ? '4px' : 1.5, bgcolor: canvas, backgroundImage: `radial-gradient(${grid} 1px, transparent 1px)`, backgroundSize: '22px 22px' }}>
            <svg
              role='group'
              aria-label={L.region}
              viewBox={`0 0 ${lay.width} ${lay.height}`}
              ref={svgRef}
              data-zoom={view.k === 1 && !view.x && !view.y ? 'fit' : view.k.toFixed(2)}
              style={{ width: '100%', height: '100%', maxWidth: lay.width * 1.4, maxHeight: lay.height * 1.4, display: 'block', margin: 'auto', fontFamily: 'inherit', cursor: drag.current?.moved ? 'grabbing' : 'grab', touchAction: 'none', userSelect: 'none' }}
              onPointerDown={e => { if (e.button !== 0) return; const p = toSvg(e.clientX, e.clientY); drag.current = { px: p.x, py: p.y, x: view.x, y: view.y, moved: false } }}
              onPointerMove={e => {
                const d = drag.current
                if (!d) return
                const p = toSvg(e.clientX, e.clientY)
                // svg 틀은 그대로라 누른 자리에서 움직인 거리가 곧 옮길 거리
                const dx = p.x - d.px, dy = p.y - d.py
                if (!d.moved && Math.hypot(dx, dy) < 4) return
                if (!d.moved) { d.moved = true; (e.currentTarget as Element).setPointerCapture?.(e.pointerId) }
                setView(v => ({ ...v, x: d.x + dx, y: d.y + dy }))
              }}
              onPointerUp={() => { const d = drag.current; setTimeout(() => { drag.current = null }, 0); if (d?.moved) setView(v => ({ ...v })) }}
              onPointerLeave={() => { if (drag.current && !drag.current.moved) drag.current = null }}
              onClickCapture={e => { if (drag.current?.moved) { e.stopPropagation(); e.preventDefault() } }}
            >
              <defs>
                {kinds.map(k => (
                  <marker key={k} id={`pulse-arrow-${uid}-${k}`} viewBox='0 0 10 10' refX={9} refY={5} markerUnits='userSpaceOnUse' markerWidth={10} markerHeight={10} orient='auto'>
                    <path d='M0,1 L9,5 L0,9 z' fill={C[k]} />
                  </marker>
                ))}
                {kinds.map(k => (
                  <marker key={`b${k}`} id={`pulse-back-${uid}-${k}`} viewBox='0 0 10 10' refX={9} refY={5} markerUnits='userSpaceOnUse' markerWidth={10} markerHeight={10} orient='auto-start-reverse'>
                    <path d='M0,1 L9,5 L0,9 z' fill={C[k]} />
                  </marker>
                ))}
              </defs>
              <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`} data-testid='pulse-viewport'>

              {/* 영역 타일: 색 머리띠 · 이름 · VM 수 · 차단 수, 아래 VM 줄 */}
              {built.zones.map(z => {
                const t = lay.tiles.get(z.id)
                if (!t) return null
                const w = t.x1 - t.x0, h = t.y1 - t.y0
                const zName = z.unzoned ? L.unzoned : z.name
                const clickable = !!onSelectZone && !z.unzoned
                const mine = built.links.filter(l => l.from.zone === z.id || l.to.zone === z.id)
                const state: PulseKind | null = mine.some(l => l.kind === 'unprotected') ? 'unprotected' : mine.some(l => l.kind === 'blocked') ? 'blocked' : mine.length ? 'allowed' : null
                const accent = z.unzoned ? sub : z.color
                return (
                  <g key={z.id} data-testid={`pulse-zone-${z.id}`} style={{ opacity: zoneLit(z.id) ? 1 : 0.5, transition: 'opacity .15s' }}>
                    <rect x={t.x0} y={t.y0} width={w} height={h} rx={3} fill={tileBg}
                      stroke={focus === `zone:${z.id}` ? accent : state && state !== 'allowed' ? alpha(C[state], 0.85) : line}
                      strokeWidth={state && state !== 'allowed' ? 1.6 : 1} strokeDasharray={z.unzoned ? '5 4' : undefined} data-state={state ?? 'none'} data-testid={`pulse-zone-box-${z.id}`} />
                    {/* 머리띠: 영역 색을 옅게 */}
                    <path d={`M${t.x0 + 1},${t.y0 + HEAD - 4} V${t.y0 + 14} Q${t.x0 + 1},${t.y0 + 1} ${t.x0 + 14},${t.y0 + 1} H${t.x1 - 14} Q${t.x1 - 1},${t.y0 + 1} ${t.x1 - 1},${t.y0 + 14} V${t.y0 + HEAD - 4} Z`} fill={alpha(accent, dark ? 0.14 : 0.09)} />
                    <g {...hoverProps(`zone:${z.id}`)} role={clickable ? 'button' : 'img'} tabIndex={clickable ? 0 : undefined}
                      aria-label={z.unzoned ? `${zName} — ${L.unzonedHint}` : `${zName} — ${L.zoneHint}`}
                      {...(clickable ? press(() => onSelectZone!(z.id)) : {})} style={{ cursor: clickable ? 'pointer' : 'default', outline: 'none' }}>
                      <title>{z.unzoned ? `${zName} — ${L.unzonedHint}` : `${zName}${state ? ` · ${L.zoneState[state]}` : ''} — ${L.zoneHint}`}</title>
                      <rect x={t.x0} y={t.y0} width={w - 34} height={HEAD - 4} fill='transparent' />
                      <circle cx={t.x0 + 17} cy={t.y0 + 18} r={5} fill={accent} />
                      <text x={t.x0 + 29} y={t.y0 + 23} fill={ink} fontSize={14} fontWeight={700}>{fitText(zName, 14, w - 70)}</text>
                      <text x={t.x0 + 29} y={t.y0 + 39} fill={sub} fontSize={11}>
                        {z.unknown ? '' : L.vms(z.vms.length + z.more)}
                        {z.blockedIn > 0 && <tspan fill={C.blocked} fontWeight={700} data-testid={`pulse-blocked-in-${z.id}`}>{`${z.unknown ? '' : '  ·  '}${L.blockedBadge(z.blockedIn)}`}</tspan>}
                        {z.unzoned && <tspan fill={C.unprotected} fontWeight={700}>{`  ·  ${L.outsideRules}`}</tspan>}
                      </text>
                    </g>
                    {!z.unzoned && (
                      <g role='button' tabIndex={0} aria-label={zoneOnly === z.id ? L.focusOff : L.focusZone} aria-pressed={zoneOnly === z.id} data-testid={`pulse-focus-${z.id}`}
                        {...press(() => setZoneOnly(o => (o === z.id ? null : z.id)))} style={{ cursor: 'pointer', outline: 'none' }}>
                        <title>{zoneOnly === z.id ? L.focusOff : L.focusZone}</title>
                        <circle cx={t.x1 - 20} cy={t.y0 + 22} r={11} fill={zoneOnly === z.id ? alpha(accent, 0.25) : 'transparent'} />
                        <circle cx={t.x1 - 20} cy={t.y0 + 22} r={6} fill='none' stroke={zoneOnly === z.id ? accent : sub} strokeWidth={1.4} />
                        <circle cx={t.x1 - 20} cy={t.y0 + 22} r={1.8} fill={zoneOnly === z.id ? accent : sub} />
                      </g>
                    )}
                  </g>
                )
              })}
              {lay.others && (
                <g {...hoverProps('end:others')} data-testid='pulse-others'>
                  <rect x={lay.others.x0} y={lay.others.y0} width={lay.others.x1 - lay.others.x0} height={lay.others.y1 - lay.others.y0} rx={3} fill='none' stroke={line} strokeDasharray='5 5' />
                  <text x={(lay.others.x0 + lay.others.x1) / 2} y={(lay.others.y0 + lay.others.y1) / 2 + 4} fill={sub} fontSize={12.5} textAnchor='middle'>{L.others(built.hiddenZones)}</text>
                </g>
              )}
              {lay.external && sideBox(lay.external, L.external, 'external')}
              {lay.outside && sideBox(lay.outside, L.outside, 'outside')}

              {/* 선 · 움직이는 점 · ✕ · 이름표 */}
              {lay.routes.map(({ link: l, links, back, d, start, end }, i) => {
                const color = C[l.kind]
                const fwd = links.filter(x => !back.includes(x))
                // 이 쪽으로 가는 흐름이 모두 막혔으면 점이 끝에서 사라지고 ✕, 하나라도 지나가면 화살표
                const fwdStops = fwd.every(x => x.kind === 'blocked')
                const backStops = back.length > 0 && back.every(x => x.kind === 'blocked')
                const anyLit = links.some(lit)
                const hot = links.some(x => focus === `link:${x.id}` || selected === x.id)
                const observations = bundledObservations(links)
                const { width: weight } = pulseReading(observations, 'hits')
                const description = describeVolume(observations)
                const dur = 2.4
                const cross = (p: { x: number; y: number }, k: string, warn: boolean) => (
                  <g key={k} transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`} data-testid='pulse-cross'>
                    {(warn || hot) && !still && (
                      <circle r={10} fill='none' stroke={warn ? WARN : C.blocked} strokeWidth={2}>
                        <animate attributeName='r' values='10;20' dur='1.6s' repeatCount='indefinite' />
                        <animate attributeName='opacity' values='0.7;0' dur='1.6s' repeatCount='indefinite' />
                      </circle>
                    )}
                    <circle r={9} fill={paper} stroke={C.blocked} strokeWidth={2} />
                    <path d='M-3.4,-3.4 L3.4,3.4 M3.4,-3.4 L-3.4,3.4' stroke={C.blocked} strokeWidth={2.2} strokeLinecap='round' />
                  </g>
                )
                const dots = (rev: boolean, stops: boolean, dc: string) => still
                  ? [<circle key={`s${rev}`} r={3.8} fill={dc} data-testid='pulse-dot-still' cx={(rev ? start : (lay.routes[i].pts[1] ?? end)).x} cy={(rev ? start : (lay.routes[i].pts[1] ?? end)).y} />]
                  : [0, 0.12, 0.24].flatMap((lag, j) => [0, dur / 2].map(begin => (
                    <circle key={`${rev}-${j}-${begin}`} r={[4, 3, 2.2][j]} fill={dc} opacity={[1, 0.5, 0.25][j]} data-testid={j === 0 ? 'pulse-dot' : undefined}>
                      <animateMotion dur={`${dur}s`} begin={`${-(begin + lag)}s`} repeatCount='indefinite' path={d} {...(rev ? { keyPoints: '1;0', keyTimes: '0;1', calcMode: 'linear' } : {})} />
                      {stops && <animate attributeName='opacity' values={`${[1, 0.5, 0.25][j]};${[1, 0.5, 0.25][j]};0`} keyTimes='0;0.9;1' dur={`${dur}s`} begin={`${-(begin + lag)}s`} repeatCount='indefinite' />}
                    </circle>
                  )))
                return (
                  <Tooltip key={l.id} title={bundleTip(links, description)} slotProps={EDGE_CARD_TOOLTIP} followCursor disableInteractive>
                    <g {...hoverProps(`link:${l.id}`)} tabIndex={0} role='button' aria-label={links.map(x => `${L.kind[x.kind]}: ${endText(x.from)} → ${endText(x.to)}, ${linkLabel(L, x)}`).join(' · ') + ' · ' + description}
                      {...press(() => pick(l.id))} aria-pressed={links.some(x => selected === x.id)}
                      data-testid={`pulse-link-${i}`} data-kind={l.kind} data-flows={links.length} data-scan={links.some(x => x.scan) || undefined} style={{ opacity: anyLit ? 1 : 0.1, transition: 'opacity .15s', outline: 'none', cursor: 'pointer' }}>
                      <path d={d} fill='none' stroke='transparent' strokeWidth={14} />
                      <path d={d} fill='none' stroke={color} vectorEffect='non-scaling-stroke' strokeWidth={weight} strokeOpacity={hot ? 1 : 0.75} strokeLinejoin='round' strokeLinecap='round'
                        strokeDasharray={l.kind === 'unprotected' ? '6 5' : undefined}
                        markerEnd={fwdStops ? undefined : `url(#pulse-arrow-${uid}-${fwd.find(x => x.kind !== 'blocked')!.kind})`}
                        markerStart={back.length && !backStops ? `url(#pulse-back-${uid}-${back.find(x => x.kind !== 'blocked')!.kind})` : undefined} />
                      {dots(false, fwdStops, C[fwd[0].kind])}
                      {back.length > 0 && dots(true, backStops, C[back[0].kind])}
                      {fwd.some(x => x.kind === 'blocked') && cross(end, 'e', fwd.some(x => x.scan))}
                      {back.some(x => x.kind === 'blocked') && cross(start, 's', back.some(x => x.scan))}
                    </g>
                  </Tooltip>
                )
              })}
              {/* 뒤에 그리는 굵은 선이 먼저 그린 이름표를 가리지 않도록 모두 위에 표시한다. */}
              {lay.routes.map(({ link: l, links, label, text }) => {
                if (!label) return null
                const scan = links.some(x => x.scan)
                const color = C[l.kind]
                const hot = links.some(x => focus === 'link:' + x.id || selected === x.id)
                return <Tooltip key={l.id} title={bundleTip(links, describeVolume(bundledObservations(links)))}
                  slotProps={EDGE_CARD_TOOLTIP} followCursor disableInteractive>
                  <g aria-hidden data-testid={scan ? 'pulse-scan-label' : 'pulse-label'} {...hoverProps('link:' + l.id)}
                    onClick={() => pick(l.id)} style={{ cursor: 'pointer', opacity: links.some(lit) ? 1 : .1 }}>
                    <rect x={label.x - label.w / 2} y={label.y - label.h / 2} width={label.w} height={label.h} rx={label.h / 2}
                      fill={scan ? (dark ? '#3a2a0c' : '#fff4e0') : paper} stroke={scan ? WARN : hot ? color : line} />
                    {scan
                      ? <text x={label.x} y={label.y + 4} fill={dark ? theme.palette.warning.light : theme.palette.warning.dark} fontSize={11.5} fontWeight={700} textAnchor='middle'>{`⚠ ${text}`}</text>
                      : <>
                        <circle cx={label.x - label.w / 2 + 10} cy={label.y} r={3.2} fill={color} />
                        <text x={label.x + 5} y={label.y + 4} fill={ink} fontSize={11.5} fontWeight={600} textAnchor='middle'>{text}</text>
                      </>}
                  </g>
                </Tooltip>
              })}
              </g>
            </svg>
          </Box>
        </Box>

        {/* 범례 */}
        <Box data-testid='pulse-legend' sx={{ display: 'flex', alignItems: 'center', gap: 2.5, flexWrap: 'wrap', px: 2, py: 1,
          ...(overview && { columnGap: '10px', rowGap: '3px', px: '10px', py: '6px',
            '& > div > svg': { width: 19 }, '& .MuiTypography-caption': { fontSize: 13, lineHeight: '19px' } }),
          borderTop: 1, borderColor: 'divider' }}>
          {kinds.map(k => (
            <Box key={k} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <svg width={30} height={14} viewBox="0 0 30 14" aria-hidden>
                {k === 'blocked' ? (
                  <>
                    <line x1={1} y1={7} x2={20} y2={7} stroke={C[k]} strokeWidth={2.2} />
                    <circle cx={23} cy={7} r={5.5} fill={paper} stroke={C[k]} strokeWidth={1.6} />
                  </>
                ) : (
                  <line x1={1} y1={7} x2={29} y2={7} stroke={C[k]} strokeWidth={2} strokeDasharray={k === 'unprotected' ? '5 4' : undefined} />
                )}
              </svg>
              <Typography variant='caption' color='text.secondary' title={overview ? L.legend[k] : undefined}>{overview ? L.kind[k] : L.legend[k]}</Typography>
            </Box>
          ))}
          <Typography component='div' variant='caption' color='text.secondary'><PulseScale metric='hits' /></Typography>
          <Box sx={{ flex: 1 }} />
          {!model.links.length && <Typography variant='caption' color='text.secondary'>{L.noFlow}</Typography>}
          {built.hiddenLinks > 0 && <Typography variant='caption' color='text.secondary' data-testid='pulse-more-links'>{L.moreLinks(built.hiddenLinks)}</Typography>}
          {!overview && <Typography variant='caption' color='text.secondary'>{L.border}</Typography>}
        </Box>
      </Box>
    </Box>
  )
}


/** 글자 폭에 맞춰 자름 (한글 · 영문 섞여도) */
function fitText(t: string, size: number, maxW: number) {
  if (textWidth(t, size) <= maxW) return t
  let n = t.length
  while (n > 1 && textWidth(`${t.slice(0, n)}…`, size) > maxW) n--
  return `${t.slice(0, n)}…`
}
