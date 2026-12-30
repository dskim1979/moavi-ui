'use client'

import { NetMetrics, NetSearch, NetSelect, netCard, netHead, netRow, useNetText } from '@/components/moavi/enterprise/network/NetPanels'

// MOAVI 흐름 한눈에 — 영역 사이 실제 통신을 관제 화면처럼
//  영역은 격자로 놓은 타일(색 머리띠 · VM 줄), 선은 영역 사이 통로를 따라 꺾여 감, 점이 움직임
//  허용(초록)은 끝까지 가고, 차단(파랑)은 목적지 영역 경계의 ✕ 에서 멈춤, 보호되지 않음(빨간 점선)은 끝까지 감
//  포트가 많아도: 선 위에는 포트 종류와 개수만 ("DB·감시 7"), 아주 많으면 "⚠ 포트 120" (스캔 의심), 상세에서 종류별로 묶어 보임
//  선 · VM · 영역에 마우스를 올리면 닿는 흐름만 진하게, 선을 누르면 오른쪽에 상세, 영역 하나만 볼 수도 있음
//  움직임 줄이기(prefers-reduced-motion)를 켰거나 멈춤을 누르면 점이 멈춘 그림
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'

import { useLocale } from 'next-intl'

import { Box, Button, IconButton, Tab, Tabs, Tooltip, Typography, alpha, useMediaQuery, useTheme } from '@mui/material'

import { EDGE_CARD_TOOLTIP } from '@/app/(dashboard)/automation/network/components/microseg/FlowEdge'
import { EDGE_COLORS, type FlowFilters, type MapInput } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'

import { textWidth } from './mapLabels'
import { PULSE_LIMITS, PULSE_UNZONED, buildFlowPulse, groupPorts, topCats, type PortCat, type PulseEnd, type PulseKind, type PulseLink, type PulseModel, type PulsePeer } from './flowPulse'
import { HEAD, VM_GAP, VM_H, pulseGrid, type GridLayout } from './pulseGrid'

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
    legend: { allowed: '허용됨 — 끝까지 감', blocked: '차단됨 — 영역 경계 ✕ 에서 멈춤', unprotected: '보호되지 않음 — 규칙 없음' } as Record<PulseKind, string>, weight: '선 굵기 = 관찰 횟수', border: '영역 테두리 = 그 영역의 가장 나쁜 흐름',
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
    legend: { allowed: 'Allowed — goes through', blocked: 'Blocked — stops at the zone edge ✕', unprotected: 'Unprotected — no rule' } as Record<PulseKind, string>, weight: 'Line width = times seen', border: 'Zone outline = its worst flow',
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

/** `onOpenObservation`: 막힌 흐름(관찰) 탭을 그 영역으로 엶 — 차단 · 보호 안 됨 흐름을 허용할지 정하는 곳 */
/** `filters`: 도구 막대의 '흐름' 체크박스 — 끈 종류의 선은 그리지 않음 (합계는 그대로) */
/** `compact`: 현황의 작은 지도 — 영역 머리만, 옆 목록 · 합계 줄 없이, 높이 고정 (선을 누르면 `onPickLink`) */
export default function MoaviFlowPulse({ input, onSelectZone, onSelectVm, onOpenObservation, filters, compact = false, overview = false, onPickLink, hideSide = false, headerAction }: { /** 머리줄 오른쪽에 둘 단추 (흐름 지도의 '정책 및 경로 검색') */ headerAction?: ReactNode; input: MapInput; onSelectZone?: (zoneId: string) => void; onSelectVm?: (vmKey: string) => void; hideSide?: boolean; onOpenObservation?: (zoneId?: string) => void; filters?: FlowFilters; compact?: boolean; overview?: boolean; onPickLink?: (link: PulseLink) => void }) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const L = TEXT[useLocale() !== 'ko' ? 'en' : 'ko']
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)', { noSsr: true })
  const [paused, setPaused] = useState(false)
  const still = reduced || paused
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
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const toggle = (zoneId: string) => setExpanded(prev => {
    const next = new Set(prev)
    if (next.has(zoneId)) next.delete(zoneId)
    else next.add(zoneId)
    return next
  })
  const built = useMemo(() => buildFlowPulse(input, PULSE_LIMITS, expanded), [input, expanded])
  // 판정 필터 (요약을 누름) · 도구 막대 체크박스 · 영역 하나만: 고른 선만 그림 — 합계는 그대로
  const [only, setOnly] = useState<PulseKind | null>(null)
  const [zoneOnly, setZoneOnly] = useState<string | null>(null)
  const model: PulseModel = useMemo(() => {
    const shown = (l: PulseLink) => (only ? l.kind === only : true) && (!filters || filters[l.kind])
      && (!zoneOnly || l.from.zone === zoneOnly || l.to.zone === zoneOnly)
    if (!only && !filters && !zoneOnly) return built
    const links = built.links.filter(shown)
    return { ...built, links, external: links.some(l => l.from.kind === 'external' || l.to.kind === 'external'), outside: links.some(l => l.from.kind === 'outside' || l.to.kind === 'outside') }
  }, [built, only, filters, zoneOnly])
  const lay: GridLayout = useMemo(() => pulseGrid(model, l => linkLabel(L, l), new Set(model.expandable), compact), [model, L, compact])
  const [panel, setPanel] = useState<'flows' | 'rules' | 'matrix' | 'scan' | 'ungroup'>('flows')
  const tr = useNetText()
  const [query, setQuery] = useState('')
  const [service, setService] = useState('')
  const inspector = useRef<HTMLDivElement>(null)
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
  const C: Record<PulseKind, string> = { allowed: EDGE_COLORS.allowed, blocked: EDGE_COLORS.blocked, unprotected: EDGE_COLORS.unprotected }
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
  const vmNames = (keys: string[]) => keys.map(k => built.zones.flatMap(z => z.vms).find(v => v.key === k)?.name).filter(Boolean) as string[]
  const lit = (l: PulseLink) => !focus || touches(l, focus)
  const zoneLit = (id: string) => !focus || focus === `zone:${id}` || model.links.some(l => touches(l, focus) && (l.from.zone === id || l.to.zone === id))
  const vmLit = (zoneId: string, key: string) => !focus || focus === `vm:${key}` || focus === `zone:${zoneId}` || model.links.some(l => touches(l, focus) && (l.fromVms.includes(key) || l.toVms.includes(key)))
  const hoverProps = (id: string) => ({
    onMouseEnter: () => setFocus(id), onMouseLeave: () => setFocus(null), onFocus: () => setFocus(id), onBlur: () => setFocus(null),
  })
  const dot = (k: PulseKind, size = 8) => <Box component='span' sx={{ width: size, height: size, borderRadius: '50%', bgcolor: C[k], flexShrink: 0, display: 'inline-block' }} />
  const press = (fn: () => void) => ({
    onClick: fn, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn() } },
  })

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
  const card = (l: PulseLink) => (
    <Box sx={{ p: 1.25, minWidth: 240 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.5 }}>
        {dot(l.kind)}
        <Typography variant='caption' sx={{ fontWeight: 600, color: 'text.secondary' }}>{L.kind[l.kind]}{l.scan ? ` · ${L.scan}` : ''}</Typography>
      </Box>
      <Typography variant='body2' sx={{ fontWeight: 600, mb: 0.75 }}>{endText(l.from)} → {endText(l.to)}</Typography>
      {portGroups(l, 3)}
      {l.hits !== null && <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mt: 0.75 }}>{L.hits(l.hits)}</Typography>}
    </Box>
  )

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

  const kinds: PulseKind[] = ['allowed', 'blocked', 'unprotected']
  const selLink = selected ? built.links.find(l => l.id === selected) ?? null : null
  // 같은 두 곳 사이의 다른 흐름 (지도에서는 한 선)
  const pairOthers = selLink ? lay.routes.find(r => r.links.some(x => x.id === selLink.id))?.links.filter(x => x.id !== selLink.id) ?? [] : []
  // 행렬: 출발 영역 × 도착 영역, 칸은 가장 나쁜 판정의 색과 포트 수
  const mzones = built.zones.filter(z => !z.unzoned)
  const cellOf = (a: string, b: string) => built.links.filter(l => l.from.zone === a && l.to.zone === b)
  const worst = (ls: PulseLink[]): PulseKind | null => (ls.some(l => l.kind === 'blocked') ? 'blocked' : ls.some(l => l.kind === 'unprotected') ? 'unprotected' : ls.length ? 'allowed' : null)

  const guests = [...(input.members?.values() ?? [])].flat().concat(input.unzoned ?? [])
  const byKey = new Map(guests.map(g => [g.key, g]))
  const matches = (fields: unknown[]) => fields.join(' ').toLowerCase().includes(query.trim().toLowerCase())
  const rows = model.links.filter(l => (panel !== 'scan' || l.scan) && (!service || l.services.some(s => s.cat === service))
    && matches([endText(l.from), endText(l.to), ...l.services.map(s => s.text), ...[...l.fromVms, ...l.toVms].map(k => [byKey.get(k)?.name, byKey.get(k)?.ips].join(' '))]))
  const top = model.links.filter(l => l.hits != null).sort((a,b) => b.hits! - a.hits!).slice(0,5)
  const choose = (id: string) => {
    pick(id)
    inspector.current?.scrollIntoView?.({ block: 'nearest' })
  }
  const switchKind = (kind: PulseKind | null) => { setOnly(kind); setSelected(null) }
  const vmAddresses = (keys: string[]) => keys.flatMap(key => {
    const guest = byKey.get(key)
    return guest?.ips.length ? [guest.name + ' · ' + guest.ips.join(', ')] : []
  })
  const unassigned = (input.unzoned ?? []).filter(g => matches([g.name, g.node, g.ips]))
  const rulesShown = built.rules.filter(r => matches([r.vm, r.zone, byKey.get(r.vmKey)?.ips, ...r.entries.map(e => e.service)]))

  return (
    <Box sx={{ flex: 1, minWidth: 0, p: compact ? 0 : 1.5, overflow: 'visible', minHeight: compact && !overview ? 380 : 0 }} data-testid='flow-pulse'>
      {!compact && <NetMetrics items={[
        { label: tr('보안 영역', 'Security zones'), value: input.zones.length, icon: 'layout-grid-line' },
        ...kinds.filter(k => k !== 'unprotected' || built.totals[k] > 0).map(k => ({
          label: L.kind[k], value: built.totals[k], hint: L.kindHint[k], color: C[k], active: only === k,
          icon: k === 'allowed' ? 'shield-check-line' : k === 'blocked' ? 'forbid-line' : 'eye-line',
          testid: 'pulse-total-' + k, onClick: () => { switchKind(only === k ? null : k); setPanel('flows') },
        })),
        { label: L.scan, value: built.scans, testid: 'pulse-total-scan', icon: 'alarm-warning-line', color: 'warning.main', active: panel === 'scan', onClick: () => { switchKind(null); setPanel('scan') } },
        { label: tr('가상 머신', 'Virtual machines'), value: input.members ? guests.length : '—', hint: L.unzoned + ' · ' + (input.unzoned?.length ?? '—'), icon: 'computer-line', active: panel === 'ungroup', onClick: () => setPanel('ungroup') },
      ]} />}
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: compact || hideSide ? 'minmax(0,1fr)' : 'minmax(0,1fr) 320px' } }}>
      <Box sx={{ ...netCard, display: 'flex', flexDirection: 'column', minHeight: overview ? 0 : compact ? 380 : 440, ...(overview && { border: 0 }), overflow: 'hidden' }}>
        <Box sx={{ ...netHead, display: compact ? 'none' : 'flex' }}>
          {L.title}
          <Box sx={{ flex: '1 1 auto', minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 1, px: 1.5, py: 0.75, overflowWrap: 'anywhere' }}>
            {zoneOnly && (
              <Button size='small' variant='outlined' color='inherit' startIcon={<i className='ri-focus-2-line' />} onClick={() => setZoneOnly(null)} data-testid='pulse-zone-only' sx={{ textTransform: 'none' }}>
                {L.focusing(zoneName(zoneOnly))} · {L.focusOff}
              </Button>
            )}
            {headerAction}
            <Typography variant='caption' color='text.secondary' sx={{ display: { xs: 'none', lg: 'block' } }}>{onSelectVm && !compact ? `${L.clickVm} · ` : ''}{L.zones(built.zones.filter(z => !z.unzoned).length)} · {L.lines(lay.routes.length)}</Typography>
            {reduced ? (
              <Typography variant='caption' color='text.secondary' data-testid='pulse-still'>{L.still}</Typography>
            ) : (
              <Tooltip title={paused ? L.play : L.pause}>
                <IconButton size='small' aria-label={paused ? L.play : L.pause} aria-pressed={paused} onClick={() => setPaused(p => !p)}>
                  <i className={paused ? 'ri-play-line' : 'ri-pause-line'} style={{ fontSize: 18 }} />
                </IconButton>
              </Tooltip>
            )}
          </Box>
        </Box>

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
                        {compact ? (z.unknown ? '' : L.vms(z.vms.length + z.more)) : z.unknown ? L.loadingVms : L.vms(z.vms.length + z.more)}
                        {z.blockedIn > 0 && <tspan fill={C.blocked} fontWeight={700} data-testid={`pulse-blocked-in-${z.id}`}>{`${compact && z.unknown ? '' : '  ·  '}${L.blockedBadge(z.blockedIn)}`}</tspan>}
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
                    {!compact && z.vms.map((v, i) => {
                      const y = t.y0 + HEAD + i * (VM_H + VM_GAP)
                      const hit = built.links.some(l => l.kind !== 'allowed' && l.toVms.includes(v.key))
                      return (
                        <g key={v.key} {...hoverProps(`vm:${v.key}`)} tabIndex={0} role={onSelectVm ? 'button' : 'img'} aria-label={`${zName} · ${v.name}${v.ip ? ` · ${v.ip}` : ''}${onSelectVm ? ` — ${L.vmHint}` : ''}`}
                          {...(onSelectVm ? press(() => onSelectVm(v.key)) : {})}
                          style={{ opacity: vmLit(z.id, v.key) ? 1 : 0.6, transition: 'opacity .15s', outline: 'none', cursor: onSelectVm ? 'pointer' : 'default' }} data-testid={`pulse-vm-${v.key}`}>
                          <title>{`${zName} · ${v.name}${v.ip ? ` · ${v.ip}` : ''}${onSelectVm ? ` — ${L.vmHint}` : ''}`}</title>
                          <rect x={t.x0 + 10} y={y} width={w - 20} height={VM_H} rx={3} fill={focus === `vm:${v.key}` ? alpha(accent, 0.16) : rowBg}
                            stroke={hit ? alpha(C.blocked, 0.5) : 'none'} />
                          <circle cx={t.x0 + 23} cy={y + VM_H / 2} r={3.5} fill={v.running ? C.allowed : sub} />
                          <text x={t.x0 + 34} y={y + VM_H / 2 + 4} fill={ink} fontSize={12} fontWeight={600}>{fitText(v.name, 12, v.ip && w > 200 ? w - 130 : w - 50)}</text>
                          {v.ip && w > 200 && <text x={t.x1 - 18} y={y + VM_H / 2 + 4} fill={sub} fontSize={10.5} textAnchor='end' style={{ fontVariantNumeric: 'tabular-nums' }}>{v.ip}</text>}
                        </g>
                      )
                    })}
                    {!compact && built.expandable.includes(z.id) && (
                      <text x={(t.x0 + t.x1) / 2} y={t.y0 + HEAD + z.vms.length * (VM_H + VM_GAP) + 12} fill={theme.palette.primary.main} fontSize={12} fontWeight={600} textAnchor='middle'
                        role='button' tabIndex={0} style={{ cursor: 'pointer' }} data-testid={`pulse-more-${z.id}`} {...press(() => toggle(z.id))}>
                        {z.more > 0 ? L.more(z.more) : L.fold}
                      </text>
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
              {lay.routes.map(({ link: l, links, back, d, start, end, label, quiet, text }, i) => {
                const color = C[l.kind]
                const fwd = links.filter(x => !back.includes(x))
                // 이 쪽으로 가는 흐름이 모두 막혔으면 점이 끝에서 사라지고 ✕, 하나라도 지나가면 화살표
                const fwdStops = fwd.every(x => x.kind === 'blocked')
                const backStops = back.length > 0 && back.every(x => x.kind === 'blocked')
                const anyLit = links.some(lit)
                const hot = links.some(x => focus === `link:${x.id}` || selected === x.id)
                const hits = links.reduce((s, x) => s + (x.hits ?? 0), 0)
                // 선 굵기: 관찰 횟수가 많을수록 조금 굵게
                const weight = 1.8 + (hits ? Math.min(2.4, Math.log10(hits + 1) * 0.75) : 0) + (hot ? 1 : 0)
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
                const showLabel = label && (!quiet || hot)
                return (
                  <Tooltip key={l.id} title={<Box>{links.slice(0, 3).map(x => <Box key={x.id} sx={{ '& + &': { borderTop: 1, borderColor: 'divider' } }}>{card(x)}</Box>)}{links.length > 3 && <Typography variant='caption' color='text.secondary' sx={{ display: 'block', px: 1.25, pb: 1 }}>{L.moreEntries(links.length - 3)}</Typography>}</Box>} slotProps={EDGE_CARD_TOOLTIP} followCursor disableInteractive>
                    <g {...hoverProps(`link:${l.id}`)} tabIndex={0} role='button' aria-label={links.map(x => `${L.kind[x.kind]}: ${endText(x.from)} → ${endText(x.to)}, ${linkLabel(L, x)}`).join(' · ')}
                      {...press(() => pick(l.id))} aria-pressed={links.some(x => selected === x.id)}
                      data-testid={`pulse-link-${i}`} data-kind={l.kind} data-flows={links.length} data-scan={l.scan || undefined} style={{ opacity: anyLit ? 1 : 0.1, transition: 'opacity .15s', outline: 'none', cursor: 'pointer' }}>
                      <path d={d} fill='none' stroke='transparent' strokeWidth={14} />
                      <path d={d} fill='none' stroke={color} strokeWidth={weight} strokeOpacity={hot ? 1 : 0.75} strokeLinejoin='round' strokeLinecap='round'
                        strokeDasharray={l.kind === 'unprotected' ? '6 5' : undefined}
                        markerEnd={fwdStops ? undefined : `url(#pulse-arrow-${uid}-${fwd.find(x => x.kind !== 'blocked')!.kind})`}
                        markerStart={back.length && !backStops ? `url(#pulse-back-${uid}-${back.find(x => x.kind !== 'blocked')!.kind})` : undefined} />
                      {dots(false, fwdStops, C[fwd[0].kind])}
                      {back.length > 0 && dots(true, backStops, C[back[0].kind])}
                      {fwd.some(x => x.kind === 'blocked') && cross(end, 'e', fwd.some(x => x.scan))}
                      {back.some(x => x.kind === 'blocked') && cross(start, 's', back.some(x => x.scan))}
                      {showLabel && (
                        <g data-testid={l.scan ? 'pulse-scan-label' : 'pulse-label'}>
                          <rect x={label.x - label.w / 2} y={label.y - label.h / 2} width={label.w} height={label.h} rx={label.h / 2}
                            fill={l.scan ? (dark ? '#3a2a0c' : '#fff4e0') : paper} stroke={l.scan ? WARN : hot ? color : line} />
                          {l.scan
                            ? <text x={label.x} y={label.y + 4} fill={dark ? theme.palette.warning.light : theme.palette.warning.dark} fontSize={11.5} fontWeight={700} textAnchor='middle'>{`⚠ ${text}`}</text>
                            : <>
                              <circle cx={label.x - label.w / 2 + 10} cy={label.y} r={3.2} fill={color} />
                              <text x={label.x + 5} y={label.y + 4} fill={ink} fontSize={11.5} fontWeight={600} textAnchor='middle'>{text}</text>
                            </>}
                        </g>
                      )}
                    </g>
                  </Tooltip>
                )
              })}
              </g>
            </svg>
          </Box>
        </Box>

        {/* 범례 */}
        <Box data-testid='pulse-legend' sx={{ display: 'flex', alignItems: 'center', gap: 2.5, flexWrap: 'wrap', px: 2, py: 1,
          ...(overview && { columnGap: '10px', rowGap: '3px', px: '10px', py: '6px',
            '& svg': { width: 19 }, '& .MuiTypography-caption': { fontSize: 13, lineHeight: '19px' } }),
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
          {!overview && <Typography variant='caption' color='text.secondary'>{L.weight}</Typography>}
          <Box sx={{ flex: 1 }} />
          {!model.links.length && <Typography variant='caption' color='text.secondary'>{only ? L.noFlowShown : L.noFlow}</Typography>}
          {built.hiddenLinks > 0 && <Typography variant='caption' color='text.secondary' data-testid='pulse-more-links'>{L.moreLinks(built.hiddenLinks)}</Typography>}
          {!overview && <Typography variant='caption' color='text.secondary'>{L.border}</Typography>}
        </Box>
      </Box>

      {/* 오른쪽에 상위 흐름 또는 선택한 흐름의 상세를 표시 */}
      {/* MOAVI: 오른쪽에 VM·영역 패널이 열려 있으면 흐름 목록은 접어 지도를 넓게 (세 칸이면 지도가 너무 작아짐) */}
      {!compact && (
      <Box ref={inspector} sx={{ ...netCard, display: hideSide ? 'none' : 'block', minWidth: 0 }} data-testid='pulse-side'>
        {!selLink && <>
          <Box sx={netHead}>{tr('관찰 횟수 상위 흐름', 'Most observed flows')}</Box>
          {top.map(l => <Button key={l.id} fullWidth color="inherit" onClick={() => pick(l.id)} sx={{ ...netRow, justifyContent: 'space-between', p: 1.5, fontSize: 13, textAlign: 'left', borderBottom: '1px solid var(--mui-palette-divider)' }}>
            {dot(l.kind)} {endText(l.from)} → {endText(l.to)} <b>{L.hits(l.hits!)}</b>
          </Button>)}
          {!top.length && <Box sx={{ p: 2, fontSize: 13 }}>{tr('지도에서 연결선을 선택하세요.', 'Select a line on the map.')}</Box>}
        </>}
        {selLink && (
          <Box data-testid='pulse-detail' sx={{ p: 1.75, borderBottom: 1, borderColor: 'divider' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
              <Box component='span' sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, px: 1, py: 0.25, borderRadius: '3px', bgcolor: alpha(C[selLink.kind], dark ? 0.18 : 0.1), color: C[selLink.kind], fontSize: 12, fontWeight: 700 }}>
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
              <Box data-testid='pulse-scan-note' sx={{ mt: 1.25, p: 1, borderRadius: '3px', bgcolor: alpha(WARN, dark ? 0.14 : 0.1), color: dark ? 'warning.light' : 'warning.dark', fontSize: 12, display: 'flex', gap: 1 }}>
                <i className='ri-alarm-warning-line' />{L.scanNote(selLink.services.length)}
              </Box>
            )}
            <Box sx={{ mt: 1.25 }}>{portGroups(selLink)}</Box>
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
                  onClick={() => onOpenObservation(selLink.to.zone)}>{L.decide}</Button>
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
      {!compact && !hideSide && (<Box sx={{ ...netCard, mt: 1.5 }}>
        <Box sx={netHead}>
          <Tabs value={panel} onChange={(_e, v) => setPanel(v)} variant='scrollable' sx={{ maxWidth: '100%', minHeight: 40, '& .MuiTab-root': { minHeight: 40, textTransform: 'none', fontWeight: 600, minWidth: 0 } }}>
            <Tab value='flows' label={`${L.flowList} ${model.links.length + built.hiddenLinks}`} />
            <Tab value='rules' label={L.rules} />
            <Tab value='scan' label={L.scan} />
            <Tab value='ungroup' label={L.unzoned} />
            <Tab value='matrix' label={L.matrix} />
          </Tabs>
          {panel !== 'matrix' && <NetSearch label={tr('영역, 주소, 서비스 검색', 'Zone, address, service')} value={query} onChange={setQuery} />}
          {(panel === 'flows' || panel === 'scan') && <>
            <NetSelect label={tr('판정', 'Verdict')} value={only ?? ''} onChange={v => switchKind(v as PulseKind || null)} options={[[ '', tr('모든 판정', 'All verdicts') ], ...kinds.map((k): [string,string] => [k,L.kind[k]])]} />
            <NetSelect label={tr('서비스', 'Service')} value={service} onChange={setService} options={[[ '', tr('모든 서비스', 'All services') ], ...Object.entries(L.cat)]} />
          </>}
          {onOpenObservation && <Button size="small" onClick={() => onOpenObservation()}>{tr('막힌 통신 검토', 'Review blocked traffic')}</Button>}
        </Box>
        {panel === 'ungroup' && <Box sx={{ p: 1.5 }}>
          {unassigned.map(g => <Button key={g.key} disabled={!onSelectVm} onClick={() => onSelectVm?.(g.key)}>{g.name} · {g.node} · {g.ips.join(', ')}</Button>)}
          {!unassigned.length && (input.unzoned ? tr('표시할 대상이 없습니다.', 'No matching guests.') : L.loadingVms)}
        </Box>}
        {(panel === 'flows' || panel === 'scan') && (
          <Box data-testid='pulse-flows'>
            {rows.length === 0 && <Typography variant='caption' color='text.secondary' sx={{ display: 'block', p: 2 }}>{model.links.length || only ? L.noFlowShown : L.noFlow}</Typography>}
            {rows.map((l, i) => (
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
                  {l.lastSeen && <div>{new Date(l.lastSeen).toLocaleString()}</div>}
                </Box>
                <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                  <Typography variant='caption' color='text.secondary' sx={{ display: 'block' }}>{L.kind[l.kind]}</Typography>
                  {l.hits !== null && <Typography variant='caption' sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{l.hits.toLocaleString()}</Typography>}
                </Box>
              </Box>
            ))}
            {built.hiddenLinks > 0 && <Typography variant='caption' color='text.secondary' sx={{ display: 'block', px: 1.75, py: 1 }}>{L.moreLinks(built.hiddenLinks)}</Typography>}
          </Box>
        )}
        {panel === 'rules' && (
          <Box data-testid='pulse-rules'>
            {!rulesShown.length && <Box sx={{ p: 2 }}>{L.noRules}</Box>}
            {rulesShown.map(r => (
              <Box key={r.vmKey} {...hoverProps(`vm:${r.vmKey}`)} data-testid={`pulse-rule-${r.vmKey}`}
                sx={{ px: 1.75, py: 1, borderBottom: 1, borderColor: 'divider', opacity: !focus || vmLit(r.zoneId, r.vmKey) ? 1 : 0.45, transition: 'opacity .15s', '&:hover': { bgcolor: 'action.hover' } }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Box component='span' sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: r.zoneId === PULSE_UNZONED ? 'text.disabled' : r.color, flexShrink: 0 }} />
                  <Typography variant='body2' noWrap sx={{ fontWeight: 600, flex: 1, minWidth: 0 }}>{r.vm}</Typography>
                  <Typography variant='caption' color='text.secondary' noWrap>{r.zoneId === PULSE_UNZONED ? L.unzoned : r.zone}</Typography>
                </Box>
                {r.entries.length === 0 && <Typography variant='caption' color='text.secondary' sx={{ pl: 2 }}>{r.zoneId === PULSE_UNZONED ? L.noZoneRule : L.noRules}</Typography>}
                {r.entries.map((e, ei) => (
                  <Box key={ei} sx={{ display: 'flex', alignItems: 'center', gap: 1, pl: 2, mt: 0.25 }}>
                    {dot(e.kind, 6)}
                    <Typography variant='caption' color='text.secondary' noWrap sx={{ flex: 1, minWidth: 0 }}>{peerText(L, e.peer)} → {r.vm}</Typography>
                    <Typography variant='caption' noWrap>{e.service}</Typography>
                  </Box>
                ))}
                {r.more > 0 && <Typography variant='caption' color='text.secondary' sx={{ pl: 2 }}>{L.moreEntries(r.more)}</Typography>}
              </Box>
            ))}
            {built.moreRules > 0 && <Typography variant='caption' color='text.secondary' sx={{ display: 'block', px: 1.75, py: 1 }}>{L.moreRules(built.moreRules)}</Typography>}
          </Box>
        )}
        {panel === 'matrix' && (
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
                      const k = worst(ls)
                      const n = ls.reduce((s, l) => s + l.services.length, 0)
                      return (
                        <Box component='td' key={b.id} data-testid={`pulse-cell-${a.id}-${b.id}`} role={k ? 'button' : undefined} tabIndex={k ? 0 : undefined}
                          {...(k ? press(() => pick(ls.find(l => l.kind === k)!.id)) : {})} {...(k ? hoverProps(`link:${ls.find(l => l.kind === k)!.id}`) : {})}
                          aria-label={k ? `${a.name} → ${b.name} · ${L.kind[k]} · ${n}` : undefined}
                          title={k ? `${a.name} → ${b.name} · ${L.kind[k]} · ${n}` : undefined}
                          sx={{ width: 40, height: 30, textAlign: 'center', borderRadius: '3px', fontWeight: 700, cursor: k ? 'pointer' : 'default', fontVariantNumeric: 'tabular-nums',
                            bgcolor: a.id === b.id ? 'transparent' : k ? alpha(C[k], dark ? 0.28 : 0.16) : rowBg, color: k ? C[k] : 'text.disabled',
                            outline: ls.some(l => l.scan) ? `2px solid ${WARN}` : 'none' }}>
                          {a.id === b.id ? '' : k ? n : L.none}
                        </Box>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </Box>
          </Box>
        )}
      </Box>
      )}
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
