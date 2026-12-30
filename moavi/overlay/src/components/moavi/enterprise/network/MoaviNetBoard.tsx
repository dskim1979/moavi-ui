'use client'

import { useContext, useEffect, useRef, useMemo, useState, type ReactNode } from 'react'

import { createPortal } from 'react-dom'
import { TAB } from '@/app/(dashboard)/automation/network/networkLink'
import { NetworkView, STATS, VMS, DECISIONS } from './NetworkShell'
import MoaviPathSearch from './MoaviPathSearch'
import { useLocale, useTranslations } from 'next-intl'

import { Alert, Chip, IconButton, Snackbar, Box, Button, ButtonBase, Skeleton, Typography, alpha, useTheme } from '@mui/material'

import type { MicrosegFlow, MicrosegSuggestion, MicrosegZone } from '@/lib/microseg/types'

import { cardStyle, controlHeight, DashboardMetric, headingStyle, metricsStyle, useDashboardStyle } from '../DashboardParts'
import { OverviewRange, OverviewTitle } from './OverviewTrend'
import { netBoard, type BoardSlice } from './netBoard'
import type { GuestCoverageRow } from '@/lib/firewall/guestCoverage'
import type { PolicyDiff } from '@/lib/microseg/pendingChanges'
import { zoneEgress } from '@/lib/microseg/types'
import MoaviBoardTable, { type BoardRow, type Field } from './MoaviBoardTable'
import MoaviNetWatch from './MoaviNetWatch'
import { PULSE_HOURS as hours, pulseService, portCat, type PortCat } from './flowPulse'
import { useAnomalies } from './traffic/MoaviAnomalyTab'
import type { Anomaly, AnomalyKind } from './traffic/anomalyModel'

const dashboardGap = '16px'
const TEXT = {
  ko: {
    unavailable: '정책 또는 통신 기록을 불러오지 못했습니다. 연결 상태를 확인하고 다시 시도하세요.',
    unknown: '확인할 수 없음',
    actions: '처리',
    noDest: '목적 영역이 지정된 통신이 없습니다. 서비스 종류별 분포를 확인하세요.',
    rank: '막힌 통신 순위',
    rankSub: '상위 5개 · 누적',
    byPair: '출발 → 목적',
    bySvc: '서비스 · 포트',
    none: '막힌 통신이 없습니다',
    dist: '막힌 통신 분포',
    byZone: '목적 영역별',
    byCat: '서비스 종류별',
    other: '기타',
    zones: '영역',
    vms: 'VM',
    enforce: '적용',
    observe: '관찰',
    off: '꺼짐',
    inbound: '들어오기',
    outbound: '나가기',
    isolate: '구성원끼리 막음',
    fwOn: '방화벽 켜짐',
    fwOff: '방화벽 없음',
    changes: (n: number | null) => (n == null ? '—' : `${n}개`),
    zoneBars: '영역별 통신',
    allowFlows: '허용 흐름',
    blockedKinds: '막힌 통신 종류',
    noZones: '영역이 없습니다',
    liveNone: '판단할 통신이 없습니다',
    isBlocked: '막힘',
    isWould: '적용하면 막힘',
    allow: '허용',
    dismiss: '무시',
    allowed: '허용함 · 적용 대기',
    dismissed: '무시함',
    all: '모두 보기',
    anomalySub: 'sFlow · 최근 1시간',
    anomalyNone: '이상 트래픽 없음',
    anomalyOff: '이상 트래픽을 불러오지 못했습니다',
    kinds: { exfil: '유출 의심', scan: '스캔 의심', risky: '주의 포트', spike: '급증', drop: '급감', new: '새 연결' } as Record<
      AnomalyKind,
      string
    >,
    cat: { remote: '원격 관리', web: '웹', db: 'DB', monitor: '감시', name: '이름 · 공유', other: '기타' } as Record<PortCat, string>,
    times: (n: number) => `${n.toLocaleString()}회`,
    outside: '영역 밖',
    sumBlocked: '막힌 통신',
    sumBlockedSub: (k: number) => `${k}종류 · 차단 및 적용 시 차단 예상`,
    sumPendingSub: (n: number | null) => (n ? '적용해야 Proxmox 에 반영됨' : '변경 요청 없음'),
    unitCount: '개',
    sumZones: '영역 들어오기',
    sumZonesOf: (n: number) => `/ ${n} 적용`,
    sumZonesSub: (o: number, f: number, e: number) => `관찰 ${o} · 꺼짐 ${f} · 나가기 막음 ${e}`,
    sumVms: 'VM 방화벽',
    sumVmsOf: (n: number | string) => `/ ${n} 켜짐`,
    sumVmsSub: (n: number | string) => `방화벽 없음 ${n}`,
    unitCases: '건',
    trend: '막힌 통신 추이',
    allowShort: '허용',
    blockedShort: '막힘',
    colNo: '#',
    colPair: '출발 → 목적',
    colSvc: '서비스',
    colHits: '막힌 횟수',
    colTimes: '회',
    colFrom: '출발',
    colTo: '목적',
    colState: '상태',
    sum: '합계',
    tabAnomaly: '이상 트래픽',
    tabStatus: '영역 현황',
    seeAllLog: '통신 기록에서 모두 보기',
  },
  en: {
    unavailable: 'Could not load the policy or traffic records. Check the connection and try again.',
    unknown: 'Unavailable',
    actions: 'Actions',
    noDest: 'No traffic has a target zone. Check the split by service kind.',
    rank: 'Blocked traffic ranking',
    rankSub: 'Top 5 · cumulative',
    byPair: 'From → to',
    bySvc: 'Service · port',
    none: 'Nothing blocked',
    dist: 'Blocked traffic split',
    byZone: 'By target zone',
    byCat: 'By service kind',
    other: 'Other',
    zones: 'Zones',
    vms: 'VMs',
    enforce: 'Enforce',
    observe: 'Observe',
    off: 'Off',
    inbound: 'Inbound',
    outbound: 'Outbound',
    isolate: 'Members isolated',
    fwOn: 'Firewall on',
    fwOff: 'No firewall',
    changes: (n: number | null) => (n == null ? '—' : String(n)),
    zoneBars: 'Traffic by zone',
    allowFlows: 'Allowed flows',
    blockedKinds: 'Blocked kinds',
    noZones: 'No zone',
    liveNone: 'Nothing to decide',
    isBlocked: 'blocked',
    isWould: 'would block',
    allow: 'Allow',
    dismiss: 'Dismiss',
    allowed: 'allowed · waiting to apply',
    dismissed: 'dismissed',
    all: 'See all',
    anomalySub: 'sFlow · last hour',
    anomalyNone: 'No anomaly',
    anomalyOff: 'Could not load anomalies',
    kinds: {
      exfil: 'Possible exfiltration',
      scan: 'Possible scan',
      risky: 'Risky port',
      spike: 'Spike',
      drop: 'Drop',
      new: 'New connection',
    } as Record<AnomalyKind, string>,
    cat: { remote: 'Remote admin', web: 'Web', db: 'DB', monitor: 'Monitoring', name: 'Naming · shares', other: 'Other' } as Record<
      PortCat,
      string
    >,
    times: (n: number) => `${n.toLocaleString()}×`,
    outside: 'outside',
    sumBlocked: 'Blocked traffic',
    sumBlockedSub: (k: number) => `${k} kinds · outside the allowed flows`,
    sumPendingSub: (n: number | null) => (n ? 'reaches Proxmox once applied' : 'no change'),
    unitCount: '',
    sumZones: 'Zone inbound',
    sumZonesOf: (n: number) => `/ ${n} enforced`,
    sumZonesSub: (o: number, f: number, e: number) => `observe ${o} · off ${f} · outbound blocked ${e}`,
    sumVms: 'VM firewall',
    sumVmsOf: (n: number | string) => `/ ${n} on`,
    sumVmsSub: (n: number | string) => `no firewall ${n}`,
    unitCases: '',
    trend: 'Blocked traffic over time',
    allowShort: 'allowed',
    blockedShort: 'blocked',
    colNo: '#',
    colPair: 'From → to',
    colSvc: 'Service',
    colHits: 'Blocked hits',
    colTimes: 'hits',
    colFrom: 'From',
    colTo: 'To',
    colState: 'State',
    sum: 'Total',
    tabAnomaly: 'Anomalies',
    tabStatus: 'Zone status',
    seeAllLog: 'See all in the traffic log',
  },
}

const CAT_COLORS: Record<string, string> = {
  db: '#3d8be0',
  web: '#ef8a3c',
  remote: '#a3a3a3',
  monitor: '#f5c542',
  name: '#8b5cf6',
  other: '#6aa5e8',
}
const SLICE_FALLBACK = ['#3d8be0', '#ef8a3c', '#a3a3a3', '#f5c542', '#6aa5e8']

const border = '1px solid var(--dash-line)'
const inputSx = { border: '1px solid var(--dash-control)', borderRadius: '5px', px: '9px', height: controlHeight, fontSize: 13, color: 'var(--dash-ink)', bgcolor: 'background.paper' }
type Range = keyof typeof hours
type Tab = 'vm' | 'live' | 'status' | 'history' | 'anomaly' | 'pending'
type Filters = { metric?: string; query?: string; status?: string; risk?: string; zone?: string; svc?: string; cat?: PortCat; ids?: string[] }
export type NetBoardProps = {
  range?: Range
  onRange?: (value: Range) => void
  rangeLock?: 'grouping' | 'unavailable' | null
  onOpenMap?: () => void
  onRefresh?: () => Promise<unknown>
  refreshing?: boolean
  refreshError?: boolean
  diff?: PolicyDiff | null
  connectionId?: string
  zones: MicrosegZone[]
  flows: MicrosegFlow[]
  suggestions: MicrosegSuggestion[]
  loading?: boolean
  unavailable?: boolean
  policyUnavailable?: boolean
  guestRows?: (Pick<GuestCoverageRow, 'name' | 'type' | 'vmid' | 'node' | 'enabled' | 'tags'> & { cluster: string })[]
  tagPrefix?: string
  coverage: { enabled: number; total: number; disabled?: number; unknown?: number } | null
  pendingChanges: number | null
  canWrite?: boolean
  onResolve?: (ids: string[], action: 'accept' | 'dismiss') => Promise<boolean>
  onOpenObservation: (focus?: { zoneId?: string; kind?: 'blocked' }) => void
  onOpenAnomaly?: () => void
  onOpenPolicy: () => void
  onOpenGuests?: () => void
  /** 시간대 그래프 (현황의 TrafficTimeline) */
  timeline?: ReactNode
}

/** 시각 — 오늘이면 시:분:초, 아니면 월-일 시:분 */
function stamp(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const p = (n: number) => String(n).padStart(2, '0')
  const today = new Date().toDateString() === d.toDateString()
  return today
    ? `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
    : `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function Panel({ icon, title, sub, action, children, testid }: {
  icon: string; title: ReactNode; sub?: ReactNode; action?: ReactNode; children: ReactNode; testid?: string
}) {
  return (
    <Box data-testid={testid} sx={{ ...cardStyle, display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ ...headingStyle, minHeight: 50 }}>
        <i className={icon} aria-hidden />{title}
        <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '7px',
          fontSize: 13, fontWeight: 550, color: 'var(--dash-sub)' }}>
          {sub}{action}
        </Box>
      </Box>
      <Box sx={{ containerType: 'inline-size', flex: '1 0 auto', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        {children}
      </Box>
    </Box>
  )
}

function Seg<T extends string>({
  value,
  onChange,
  items,
  testid,
}: {
  value: T
  onChange: (v: T) => void
  items: [T, string][]
  testid?: string
}) {
  return (
    <Box
      data-testid={testid}
      role='group'
      sx={{ display: 'inline-flex', border: 1, borderColor: 'var(--dash-control)', borderRadius: '5px', overflow: 'hidden', height: controlHeight }}
    >
      {items.map(([k, label], i) => (
        <ButtonBase
          key={k}
          aria-pressed={value === k}
          onClick={() => onChange(k)}
          sx={{
            px: '7px', whiteSpace: 'nowrap',
            fontFamily: 'inherit',
            fontSize: 13,
            fontWeight: 600,
            borderLeft: i ? 1 : 0,
            borderColor: 'divider',
            color: value === k ? 'var(--dash-blue)' : 'var(--dash-ink)',
            bgcolor: value === k ? 'var(--dash-selected)' : 'transparent',
          }}
        >
          {label}
        </ButtonBase>
      ))}
    </Box>
  )
}

/** 도넛 하나 + 옆 표 (목적 영역 / 서비스 종류를 단추로 바꿔 봄) */
function Donut({
  onPick,
  slices,
  colorOf,
  labelOf,
  totalLabel,
}: {
  onPick: (s: BoardSlice) => void
  slices: BoardSlice[]
  colorOf: (s: BoardSlice, i: number) => string
  labelOf: (s: BoardSlice) => string
  totalLabel: string
}) {
  const total = slices.reduce((n, s) => n + s.value, 0) || 1
  const r = 46,
    c = 2 * Math.PI * r
  let acc = 0
  const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n))
  return (
    <Box sx={{
      display: 'grid', gridTemplateColumns: 'minmax(94px, 38%) minmax(0, 1fr)',
      gap: '8px', alignItems: 'center', p: '12px 10px',
      '@container (max-width: 305px)': { gridTemplateColumns: 'minmax(0, 1fr)' },
    }}>
      <Box component='svg' viewBox='4 4 112 112' role='img' aria-hidden
        sx={{ width: '100%', aspectRatio: '1', maxWidth: 160, justifySelf: 'center', display: 'block' }}>
        {slices.map((s, i) => {
          const len = (s.value / total) * c
          const el = (
            <circle
              key={s.key}
              cx={60}
              cy={60}
              r={r}
              fill='none'
              stroke={colorOf(s, i)}
              strokeWidth={18}
              strokeDasharray={`${len} ${c}`}
              strokeDashoffset={-acc}
              transform='rotate(-90 60 60)'
            />
          )
          acc += len
          return el
        })}
        <text x={60} y={56} textAnchor='middle' fontSize={13} fill='var(--dash-sub)'>
          {totalLabel}
        </text>
        <text x={60} y={71} textAnchor='middle' fontSize={16} fontWeight={740} fill='var(--dash-ink)'>
          {short(total)}
        </text>
      </Box>
      <Box
        component='table'
        sx={{
          width: '100%',
          borderCollapse: 'collapse',
          fontSize: 13,
          '& td': { height: 36, px: '2px' },
          '& td.n': { textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: 'var(--dash-sub)' },
        }}
      >
        <tbody>
          {slices.map((s, i) => (
            <tr key={s.key}>
              <td style={{ width: 14 }}>
                <Box sx={{ width: 9, height: 9, borderRadius: '3px', bgcolor: colorOf(s, i) }} />
              </td>
              <td style={{ overflowWrap: 'anywhere' }}>
                {s.key === '__rest' ? (
                  labelOf(s)
                ) : (
                  <ButtonBase onClick={() => onPick(s)} sx={{ textAlign: 'left', font: 'inherit' }}>
                    {labelOf(s)}
                  </ButtonBase>
                )}
              </td>
              <td className='n'>{((s.value / total) * 100).toFixed(1)}%</td>
              <td className='n'>{s.value.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </Box>
    </Box>
  )
}

export default function MoaviNetBoard(p: NetBoardProps) {
  const theme = useTheme()
  const dashboard = useDashboardStyle()
  const dark = theme.palette.mode === 'dark'
  const en = useLocale() !== 'ko'
  const nt = useTranslations('networkLayout')
  const view = useContext(NetworkView)
  const stats = view?.value === STATS
  const listView = view?.value === VMS || view?.value === DECISIONS
  const [path, setPath] = useState(false)
  const [list, setList] = useState(false)
  const [selection, setSelection] = useState<string>()
  const t = (ko: string, english: string) => (en ? english : ko)
  const L = TEXT[en ? 'en' : 'ko']
  const [updated, setUpdated] = useState<number>()
  const [failure, setFailure] = useState(false)
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<{ item: MicrosegSuggestion; action: 'accept' | 'dismiss' }[]>([])
  const [notice, setNotice] = useState('')
  const [rankBy, setRankBy] = useState<'pair' | 'svc'>('pair')
  const [distBy, setDistBy] = useState<'zone' | 'cat'>('zone')
  const [tab, setTab] = useState<Tab>(view?.value === VMS ? 'vm' : view?.value === DECISIONS ? 'history' : 'live')
  const [filters, setFilters] = useState<Filters>({})
  const work = useRef<HTMLDivElement>(null)
  const change = (next: Tab, values: Filters = {}, scroll = false, row?: string) => {
    setList(true)
    setSelection(row)
    setTab(next)
    setFilters(values)
    if (scroll) window.requestAnimationFrame?.(() => work.current?.scrollIntoView?.({ block: 'start' }))
  }
  useEffect(() => {
    setList(false)
    setSelection(undefined)
    setFilters({})
    setTab(view?.value === VMS ? 'vm' : view?.value === DECISIONS ? 'history' : 'live')
  }, [view?.value])
  useEffect(() => {
    if (!p.refreshing && !p.refreshError && !p.loading && !p.unavailable) setUpdated(Date.now())
  }, [p.refreshing, p.refreshError, p.loading, p.unavailable, p.suggestions])
  const refresh = async () => {
    setFailure(false)
    try {
      await p.onRefresh?.()
    } catch {
      setFailure(true)
    }
  }
  const cutoff = p.range ? (updated ?? Date.now()) - hours[p.range] * 3600000 : 0
  const inRange = (s: MicrosegSuggestion) => !cutoff || Date.parse(s.last_seen) >= cutoff
  const pending = useMemo(() => {
    const resolved = new Map(history.map(({ item }) => [item.id, item.last_seen]))
    return p.suggestions.filter(
      (s) => s.status === 'pending' && resolved.get(s.id) !== s.last_seen && (!cutoff || Date.parse(s.last_seen) >= cutoff),
    )
  }, [p.suggestions, history, cutoff])
  const b = useMemo(
    () =>
      netBoard({ zones: p.zones, flows: p.flows, suggestions: pending }, { rank: 5, zones: p.zones.length, events: pending.length, slices: 5 }),
    [p.zones, p.flows, pending],
  )
  const zoneById = useMemo(() => new Map(p.zones.map((z) => [z.id, z])), [p.zones])
  const anomalies = useAnomalies(p.connectionId, 3600, !!p.connectionId)
  const anomalyList = anomalies.data?.anomalies ?? []
  const hasSamples = !!(anomalies.data?.talkersNow?.length || anomalies.data?.pairsNow?.length)
  const anomalyEmpty = hasSamples ? L.anomalyNone : nt('noSamples')
  const amber = theme.palette.warning.main,
    red = theme.palette.error.main,
    blue = theme.palette.primary.main
  const barBlue = blue,
    barRed = red
  const line = 'divider'
  const headBg = 'var(--dash-alt)'
  const zname = (id: string, fallback = '') => (id ? (zoneById.get(id)?.name ?? id) : fallback || L.outside)
  const zdot = (id: string) => {
    const c = id ? zoneById.get(id)?.color : undefined
    return c ? <Box component='span' sx={{ display: 'inline-block', width: 8, height: 8, borderRadius: '2px', bgcolor: c, mr: 0.6 }} /> : null
  }
  const resolve = async (ids: string[], action: 'accept' | 'dismiss') => {
    if (!p.canWrite || !p.onResolve || busy) return false
    const items = pending.filter((s) => ids.includes(s.id))
    setBusy(true)
    setFailure(false)
    try {
      if (await p.onResolve(ids, action)) {
        setHistory((old) => [...items.map((item) => ({ item, action })), ...old])
        setNotice(action === 'accept' ? L.allowed : L.dismissed)
        return true
      }
      setFailure(true)
    } catch {
      setFailure(true)
    } finally {
      setBusy(false)
    }
    return false
  }
  const decide = (ids: string[]) =>
    !p.canWrite || !p.onResolve ? (
      <span>{t('읽기 전용', 'Read only')}</span>
    ) : (
      <Box sx={{ display: 'flex', gap: '6px' }}>
        {(['accept', 'dismiss'] as const).map((action) => (
          <Button
            key={action}
            size='small'
            variant='outlined'
            color={action === 'accept' ? 'success' : 'inherit'}
            disabled={busy}
            onClick={(e) => {
              e.stopPropagation()
              void resolve(ids, action)
            }}
            sx={{
              minWidth: 49, height: controlHeight, px: en ? '8px' : 0, fontSize: 14, fontWeight: 630,
              letterSpacing: 'normal', whiteSpace: 'nowrap', textTransform: 'none', borderRadius: '5px',
              ...(!dark && !busy && (action === 'accept'
                ? { color: '#144F9F', borderColor: '#6589BC', bgcolor: '#F7FAFF', '&:hover': { bgcolor: '#EEF5FF' } }
                : { color: '#14243F', borderColor: '#8492A5' })),
            }}
          >
            {action === 'accept' ? L.allow : L.dismiss}
          </Button>
        ))}
      </Box>
    )
  const riskNames = [t('낮음', 'Low'), t('주의', 'Caution'), t('높음', 'High')]
  const severity = { danger: 2, warn: 1, info: 0 }
  const byPair = new Map<string, Anomaly>()
  if (!anomalies.error)
    for (const a of anomalyList)
      for (const key of a.pairKeys) {
        const k = key.toLowerCase()
        const prev = byPair.get(k)
        if (!prev || severity[prev.level] < severity[a.level]) byPair.set(k, a)
      }
  const match = (s: MicrosegSuggestion) => {
    if (!byPair.size || (s.connection_id && s.connection_id !== p.connectionId)) return
    return (s.pairs?.length ? s.pairs : [s])
      .map((pair) => byPair.get([pair.src_ip, pair.dst_ip, s.proto, s.dport].join('|').toLowerCase()))
      .filter((a): a is Anomaly => !!a)
      .sort((a, b) => severity[b.level] - severity[a.level])[0]
  }
  const riskLabel = t('위험도', 'Risk')
  const reason = t('탐지 사유', 'Detection')
  const field = (label: string, value: string | number, view?: ReactNode, numeric = false): Field => ({ label, value, view, numeric })
  const num = (label: string, n: number) => field(label, n, n.toLocaleString(), true)
  const badge = (a?: Anomaly) => {
    const n = a ? severity[a.level] : -1
    return field(
      riskLabel,
      n,
      n < 0 ? (
        '—'
      ) : (
        <Box
          component='span'
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 0.5,
            px: 0.8,
            py: 0.25,
            borderRadius: '3px',
            fontWeight: 700,
            bgcolor: alpha([blue, amber, red][n], 0.12),
            color: ['primary', 'warning', 'error'][n] + (dark ? '.light' : '.dark'),
          }}
        >
          <i aria-hidden className={['ri-information-line', 'ri-alert-line', 'ri-error-warning-line'][n]} />
          {riskNames[n]}
        </Box>
      ),
    )
  }
  const labels = {
    vm: L.sumVms,
    live: t('결정 대기', 'Awaiting decision'),
    anomaly: L.tabAnomaly,
    status: L.tabStatus,
    history: t('처리 내역', 'Decisions'),
    pending: t('정책 적용 대기', 'Pending policy changes'),
  }
  const historyRows = history.filter((h) => inRange(h.item))
  const isFlow = tab === 'live' || tab === 'history'
  const entries = tab === 'history' ? historyRows.map((h) => h.item) : pending
  const pendingRisks = pending.map(match)
  const risks = tab === 'history' ? entries.map(match) : pendingRisks
  const showRisk = risks.some(Boolean)
  const search = (...values: unknown[]) =>
    values
      .join(' ')
      .toLowerCase()
      .includes(filters.query?.trim().toLowerCase() ?? '')
  const riskOk = (a?: Anomaly) => !filters.risk || (!!a && riskNames[severity[a.level]] === filters.risk)
  const logLink = (zoneId?: string) => <Button onClick={() => p.onOpenObservation({ zoneId })}>{L.seeAllLog}</Button>
  const stateName = (s: string) => (s === 'enforce' ? L.enforce : s === 'observe' ? L.observe : L.off)
  const rows: BoardRow[] = []
  if (isFlow)
    entries.forEach((s, i) => {
      const a = risks[i]
      const src = s.src_ip || s.src_key,
        dst = s.dst_ip || s.dst_key || ''
      const from = zname(s.src_zone_id),
        to = zname(s.dst_zone_id)
      const svc = pulseService(s.proto, s.dport)
      const blocked = s.kind === 'blocked',
        state = blocked ? L.isBlocked : L.isWould
      const cat = portCat(parseInt(s.dport, 10) || null)
      if (
        !riskOk(a) ||
        (filters.status && filters.status !== state) ||
        (filters.zone && filters.zone !== s.dst_zone_id) ||
        (filters.svc && filters.svc !== svc) ||
        (filters.cat && filters.cat !== cat) ||
        (filters.ids && !filters.ids.includes(s.id)) ||
        !search(
          from,
          to,
          src,
          dst,
          svc,
          s.proto,
          state,
          L.cat[cat],
          a && L.kinds[a.kind],
          s.pairs?.map((pair) => pair.src_ip + ' ' + pair.dst_ip).join(' '),
        )
      )
        return
      rows.push({
        id: tab === 'history' ? JSON.stringify([s.id, s.last_seen]) : s.id,
        testid: tab === 'live' ? 'board-event' : undefined,
        highlight: a?.level === 'danger',
        recent: Date.parse(s.last_seen),
        fields: [
          ...(showRisk ? [badge(a), field(reason, a ? L.kinds[a.kind] : '—')] : []),
          field(
            t('출발 영역 · 주소', 'Source zone · address'),
            from + ' ' + src,
            <>
              {zdot(s.src_zone_id)}
              {from}　{src}
            </>,
          ),
          field(
            t('목적 영역 · 주소', 'Target zone · address'),
            to + ' ' + dst,
            <>
              →　{zdot(s.dst_zone_id)}
              {to}　{dst}
            </>,
          ),
          field(t('서비스 · 포트', 'Service / port'), svc),
          num(t('누적 횟수', 'Cumulative hits'), s.hits),
          field(
            t('통신 상태', 'Traffic state'),
            state,
            <Box component='span' sx={{ fontSize: 13, color: blocked ? 'var(--dash-error)' : dark ? 'warning.light' : 'warning.dark', fontWeight: 660 }}>
              <i className={blocked ? 'ri-forbid-2-line' : 'ri-eye-line'} /> {state}
            </Box>,
          ),
          field(t('마지막 관찰', 'Last observed'), Date.parse(s.last_seen) || 0, stamp(s.last_seen), true),
        ],
        extra: [
          field(t('프로토콜', 'Protocol'), s.proto),
          field(t('서비스 종류', 'Service kind'), L.cat[cat]),
          ...(zoneById.has(s.dst_zone_id)
            ? [field(t('목적 영역 들어오기', 'Target inbound'), stateName(zoneById.get(s.dst_zone_id)!.state))]
            : []),
          ...(zoneById.has(s.src_zone_id)
            ? [field(t('출발 영역 나가기', 'Source outbound'), stateName(zoneEgress(zoneById.get(s.src_zone_id)!)))]
            : []),
          ...(s.first_seen ? [field(t('첫 관찰', 'First observed'), new Date(s.first_seen).toLocaleString())] : []),
          ...(s.pairs ?? []).map((pair) => field(L.colPair, pair.src_ip + ' → ' + pair.dst_ip + ' · ' + L.times(pair.hits))),
        ],
        hint:
          tab === 'live' && p.canWrite && p.onResolve
            ? t(
                '허용하면 정책 초안에 흐름이 추가됩니다. 정책을 적용해야 통신이 열립니다. 무시하면 정책은 그대로 두고 결정 대기에서 제외합니다.',
                'Allow adds the flow to the draft. Apply the policy to open traffic. Dismiss removes it from the queue without changing the policy.',
              )
            : undefined,
        action: tab === 'live' ? decide([s.id]) : historyRows[i].action === 'accept' ? L.allow : L.dismiss,
        link: logLink(s.dst_zone_id),
      })
    })
  if (tab === 'anomaly')
    for (const a of anomalyList) {
      const who = a.who + (a.target ? ' → ' + a.target : '')
      if (!riskOk(a) || !search(who, a.srcIp, L.kinds[a.kind], a.service)) continue
      rows.push({
        id: a.id,
        testid: 'board-anomaly-row',
        highlight: a.level === 'danger',
        fields: [badge(a), field(reason, L.kinds[a.kind]), field(L.colPair, who), field(L.colSvc, a.service ?? '—')],
        extra: [
          ...(a.count != null ? [num(t('탐지 수', 'Count'), a.count)] : []),
          ...(a.bytes != null ? [num(t('통신량 (B)', 'Bytes'), a.bytes)] : []),
          ...(a.srcIp ? [field(L.colFrom, a.srcIp)] : []),
        ],
        link: p.onOpenAnomaly && <Button onClick={p.onOpenAnomaly}>{L.all}</Button>,
      })
    }
  const guestZones = new Map(p.zones.map((z) => [((p.tagPrefix ?? '') + z.name).toLowerCase(), z]))
  const byZone = new Map<string, { total: number; off: number }>()
  const guestLink = p.onOpenGuests && <Button onClick={p.onOpenGuests}>{t('방화벽 없는 VM 보기', 'Open unprotected guests')}</Button>
  if (tab === 'vm' || tab === 'status')
    for (const g of p.guestRows ?? []) {
      const zone = (g.tags ?? []).map((tag) => guestZones.get(tag.toLowerCase())).find(Boolean)
      if (zone) {
        const counts = byZone.get(zone.id) ?? { total: 0, off: 0 }
        counts.total++
        if (g.enabled === false) counts.off++
        byZone.set(zone.id, counts)
      }
      const name = [g.name, g.type, g.vmid].join(' ')
      const state = g.enabled == null ? L.unknown : g.enabled ? L.fwOn : L.fwOff
      if (tab !== 'vm' || (filters.metric && g.enabled !== false) || !search(name, zone?.name, g.node, state)) continue
      rows.push({
        id: [g.cluster, g.type, g.vmid].join('/'),
        fields: [field(L.vms, name), field(L.zones, zone?.name ?? L.outside), field(t('노드', 'Node'), g.node), field(L.sumVms, state)],
        link: guestLink,
      })
    }
  if (tab === 'status')
    for (const z of b.zoneBars) {
      const zone = zoneById.get(z.id)!
      if (!search(z.name)) continue
      rows.push({
        id: z.id,
        fields: [
          field(
            L.zones,
            z.name,
            <>
              {zdot(z.id)}
              {z.name}
            </>,
          ),
          field(L.inbound, stateName(zone.state)),
          field(L.outbound, stateName(zoneEgress(zone))),
          field(t('구성원끼리', 'Members'), zone.isolate_members ? L.isolate : t('서로 허용', 'Allowed')),
          num(L.allowFlows, z.flows),
          num(L.blockedKinds, z.blocked),
          ...(p.guestRows?.length && p.guestRows.length === p.coverage?.total
            ? [num(L.vms, byZone.get(z.id)?.total ?? 0), num(L.fwOff, byZone.get(z.id)?.off ?? 0)]
            : []),
        ],
        link: logLink(z.id),
      })
    }
  const changes: BoardRow[] = []
  if (p.diff) {
    const diff = p.diff
    const flows = new Map([...p.flows, ...diff.removedFlows].map((f) => [f.id, f]))
    const names = new Map([...p.zones, ...diff.removedZones].map((z) => [z.id, z.name]))
    const add = (id: string, name: string, what: string) =>
      changes.push({ id, fields: [field(t('대상', 'Target'), name), field(t('변경 내용', 'Change'), what)] })
    const verbs = { added: t('추가', 'Added'), changed: t('변경', 'Changed'), removed: t('삭제', 'Removed') }
    for (const [id, kind] of diff.flows) {
      const f = flows.get(id)
      add(
        'f' + id,
        f ? [names.get(f.src_zone_id) || f.src_cidr, '→', names.get(f.dst_zone_id) || f.dst_cidr, pulseService(f.proto, f.dport)].join(' ') : id,
        L.allowFlows + ' · ' + verbs[kind],
      )
    }
    for (const [id, kind] of diff.zones) add('z' + id, names.get(id) ?? id, L.zones + ' · ' + verbs[kind])
    for (const [id, kind] of diff.exceptions) add('e' + id, id, t('예외', 'Exception') + ' · ' + verbs[kind])
    if (diff.members) add('members', t('구성원', 'Members'), L.changes(diff.members))
    if (diff.prefix) add('prefix', t('태그 접두어', 'Tag prefix'), verbs.changed)
  }
  if (tab === 'pending') rows.push(...changes.filter((row) => search(...row.fields.map((f) => f.value))))
  const activateRow = (e: React.KeyboardEvent<HTMLTableRowElement>) => {
    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      e.currentTarget.click()
    }
  }
  const tableSx = {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: 13,
    '& thead tr': { height: 35 },
    '& tbody tr': { height: 42, cursor: 'pointer' },
    '& tr:last-child td': { borderBottom: 0 },
    '& th': {
      textAlign: 'left',
      color: 'var(--dash-sub)',
      fontWeight: 600,
      bgcolor: headBg,
      px: '5px',
      py: '3px',
      borderBottom: 1,
      borderColor: line,
      whiteSpace: 'nowrap',
    },
    '& td': {
      px: '5px',
      py: '3px',
      borderBottom: 1,
      borderColor: 'divider',
      verticalAlign: 'middle',
      fontVariantNumeric: 'tabular-nums',
      whiteSpace: 'nowrap',
    },
    '& td:nth-of-type(2)': { whiteSpace: 'normal', overflowWrap: 'anywhere', minWidth: 110 },
    '& tbody tr:hover td': { bgcolor: alpha(blue, 0.04) },
    '& .num': { textAlign: 'right' },
  } as const
  const meter = (v: number, max: number, color = barBlue) => (
    <Box sx={{ height: 6, minWidth: 34, bgcolor: alpha(theme.palette.text.primary, 0.07), borderRadius: '3px', position: 'relative' }}>
      <Box sx={{ position: 'absolute', inset: 0, width: `${(v / Math.max(1, max)) * 100}%`, background: `linear-gradient(90deg,${alpha(color, .52)},${color})`, borderRadius: '3px' }} />
    </Box>
  )

  const bar = (key: string, label: ReactNode, hits: number, max: number, index: number, click?: () => void, action?: ReactNode, percent?: string) => (
    <Box key={key} sx={{ display: 'flex', flexWrap: 'wrap', px: 2, py: 1, alignItems: 'center', gap: 1 }}>
      <ButtonBase disabled={!click} onClick={click} sx={{ display: 'block', textAlign: 'left', flex: '1 1 200px', minWidth: 0, fontSize: 13 }}>
        <Box sx={{ display: 'flex', gap: 1, mb: 1, fontWeight: 600, overflowWrap: 'anywhere', justifyContent: 'space-between' }}>
          <span>{label}</span><span>{percent} {L.times(hits)}</span>
        </Box>
        {meter(hits, max, [barBlue, '#008d82', '#8258df'][index % 3])}
      </ButtonBase>
      {action}
    </Box>
  )
  const distribution = distBy === 'zone' ? b.byZone : b.byCat
  const distributionTotal = distribution.reduce((sum, item) => sum + item.value, 0)
  const skeleton = (
    <Box role='status' aria-busy='true' aria-label={t('불러오는 중', 'Loading')} sx={{ p: 1.5 }}>
      <Skeleton height={22} />
      <Skeleton height={22} />
      <Skeleton height={22} />
    </Box>
  )
  const empty = (t: string) => <Typography sx={{ p: 1.5, fontSize: 13, color: 'var(--dash-sub)' }}>{t}</Typography>
  const unprotected = p.coverage ? (p.coverage.disabled ?? Math.max(0, p.coverage.total - p.coverage.enabled)) : null
  const nz = p.zones.length
  const blocked = pending.filter((s) => s.kind === 'blocked').length
  const counts = {
    vm: p.guestRows?.length,
    live: pending.length,
    anomaly: anomalyList.length,
    status: nz,
    history: historyRows.length,
    pending: p.pendingChanges,
  }
  const unavailable =
    tab === 'vm'
      ? !p.coverage
      : tab === 'anomaly'
        ? !!anomalies.error
        : tab === 'pending'
          ? p.pendingChanges == null
          : tab !== 'history' && p.unavailable
  const loading = tab === 'anomaly' ? anomalies.loading : p.loading
  const metric = (
    key: string,
    icon: string,
    label: string,
    value: ReactNode,
    unit: string,
    sub: ReactNode,
    onClick?: () => void,
  ) => {
    const active = filters.metric === label || (key === 'vms' && filters.metric === L.fwOff)
    const loading = key === 'anomaly' ? anomalies.loading : p.loading
    const problem = key === 'blocked' ? !missing && b.totals.hits > 0 : (key === 'live' || key === 'anomaly') && !!value
    return <DashboardMetric testid={'board-sum-' + key} {...{ label, active, problem, onClick }}
      icon={<Box component='span' aria-hidden sx={{
        display: 'grid', placeItems: 'center', width: 30, height: 30, flexShrink: 0,
        borderRadius: '50%', bgcolor: 'var(--metric)', color: dark ? '#0d1c31' : '#fff',
      }}><i className={icon} style={{ fontSize: 18 }} /></Box>}
      value={value ?? (loading ? '…' : '—')} unit={value != null ? unit : undefined}
      hint={value != null ? sub : key === 'anomaly' && anomalies.error ? L.anomalyOff : loading ? t('불러오는 중', 'Loading') : L.unknown} />
  }
  const missing = p.loading || p.unavailable
  const noAnomaly = anomalies.loading || !!anomalies.error
  const levels = [2, 1, 0].map((n) => pendingRisks.filter((a) => a && severity[a.level] === n).length)
  const sumRisk = levels.reduce((x, y) => x + y, 0)
  const highlightedPair = filters.ids && b.pairs.find((pair) => pair.ids.some((id) => filters.ids!.includes(id)))
  const pairLabel = highlightedPair
    ? [
        zname(highlightedPair.srcZone, highlightedPair.src),
        '→',
        zname(highlightedPair.dstZone, highlightedPair.dst),
        highlightedPair.service,
      ].join(' ')
    : L.rank
  const chipLabels = {
    metric: t('지표', 'Metric'),
    status: L.colState,
    risk: riskLabel,
    zone: L.colTo,
    svc: L.colSvc,
    cat: L.byCat,
    query: t('검색', 'Search'),
    ids: L.colPair,
  }
  const clear = t('전체 해제', 'Clear all')
  const chips = Object.keys(filters) as (keyof Filters)[]
  const filter = (key: keyof Filters, v: string) => {
    const next = { ...filters }
    if (v) Object.assign(next, { [key]: v })
    else delete next[key]
    setSelection(undefined)
    setFilters(next)
  }
  const select = (key: 'risk' | 'status', label: string, options: string[]) => (
    <Box
      component='select'
      aria-label={label}
      value={filters[key] ?? ''}
      onChange={(e) => filter(key, (e.target as HTMLSelectElement).value)}
      sx={inputSx}
    >
      <option value=''>
        {label} {t('전체', '(all)')}
      </option>
      {options.map((v) => (
        <option key={v}>{v}</option>
      ))}
    </Box>
  )
  const task = (
    <Box data-testid='board-tabs' ref={work} sx={{ ...cardStyle, scrollMarginTop: 90 }}>
      <Box sx={{ ...headingStyle, pl: '2px', pr: '8px', fontWeight: 500 }}>
        <Box role='tablist' sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mr: 'auto' }}>
          {(['live', 'anomaly', 'status', 'history', 'pending', 'vm'] as const).map((k) =>
            (k === 'pending' || k === 'vm') && tab !== k ? null : (
              <ButtonBase
                key={k}
                role='tab'
                aria-selected={tab === k}
                data-testid={'board-tab-' + k}
                onClick={() => change(k)}
                sx={{
                  fontWeight: 700,
                  fontSize: 14,
                  minHeight: 45,
                  px: '10px',
                  gap: 0.75,
                  borderBottom: '2px solid',
                  borderColor: tab === k ? 'primary.main' : 'transparent',
                  color: tab === k ? 'var(--dash-blue)' : 'var(--dash-sub)',
                }}
              >
                {k === 'live' && filters.metric === L.sumBlocked ? L.sumBlocked : labels[k]}
                <Box component='span' sx={{ fontVariantNumeric: 'tabular-nums' }}>
                  {(k === 'anomaly' ? noAnomaly : k !== 'history' && missing) ? '—' : (counts[k] ?? '—')}
                </Box>
              </ButtonBase>
            ),
          )}
        </Box>
        <Box
          component='input'
          type='search'
          aria-label={t('목록 검색', 'Search list')}
          placeholder={
            tab === 'vm'
              ? t('VM, 노드 검색', 'Search VM or node')
              : tab === 'status'
                ? t('영역 검색', 'Search zones')
                : tab === 'pending'
                  ? t('변경 내용 검색', 'Search changes')
                  : t('영역, 주소, 서비스 검색', 'Search zones, addresses, services')
          }
          value={filters.query ?? ''}
          onChange={(e) => filter('query', (e.target as HTMLInputElement).value)}
          sx={{ ...inputSx, width: 192, maxWidth: '100%', '&::placeholder': { color: 'var(--dash-sub)', opacity: 1 } }}
        />
        {(tab === 'anomaly' || (isFlow && (showRisk || filters.risk))) && select('risk', riskLabel, riskNames)}
        {isFlow && select('status', t('상태', 'State'), [L.isBlocked, L.isWould])}
        <Button size='small' onClick={() => p.onOpenObservation({ kind: 'blocked' })}>
          {t('통신 기록 전체', 'Traffic log')} ›
        </Button>
        <IconButton size='small' aria-label={nt('close')} onClick={() => {
          setList(false)
          setFilters({})
          if (listView) view?.navigate(TAB.dashboard)
        }}><i className='ri-close-line' /></IconButton>
      </Box>
      {!!chips.length && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, py: 0.75, flexWrap: 'wrap', borderBottom: border }}>
          {chips.map((k) => (
            <Chip
              key={k}
              size='small'
              color='primary'
              variant='outlined'
              sx={{ borderRadius: '3px' }}
              onDelete={() => filter(k, '')}
              label={
                chipLabels[k] +
                ' · ' +
                (k === 'zone' ? zname(filters.zone!) : k === 'cat' ? L.cat[filters.cat!] : k === 'ids' ? pairLabel : filters[k])
              }
            />
          ))}
          <Button size='small' onClick={() => setFilters({})}>
            {clear}
          </Button>
        </Box>
      )}
      {loading ? (
        skeleton
      ) : unavailable ? (
        empty(tab === 'anomaly' ? L.anomalyOff : L.unknown)
      ) : !rows.length ? (
        <Box role='status' sx={{ p: 2, display: 'grid', placeContent: 'center', textAlign: 'center', color: 'var(--dash-sub)' }}>
          {tab === 'vm' ? (
            <>
              {t('조건에 맞는 VM이 없습니다', 'No matching guests')}
              {guestLink}
            </>
          ) : chips.some((k) => k !== 'metric') ? (
            t('조건에 맞는 결과가 없습니다', 'No matching results')
          ) : tab === 'anomaly' ? (
            anomalyEmpty
          ) : tab === 'status' ? (
            L.noZones
          ) : tab === 'history' ? (
            t('이 화면에서 처리한 내역이 없습니다', 'No decisions in this view')
          ) : tab === 'pending' ? (
            L.sumPendingSub(0)
          ) : (
            L.liveNone
          )}
          {chips.length > 0 ? (
            <Button onClick={() => setFilters({})}>{clear}</Button>
          ) : (
            isFlow && (
              <Button onClick={() => change(tab === 'live' ? 'history' : 'live')}>{tab === 'live' ? labels.history : labels.live}</Button>
            )
          )}
        </Box>
      ) : (
        <MoaviBoardTable
          key={JSON.stringify([tab, filters, showRisk, p.range, selection])}
          initialSelection={selection}
          onCloseDetail={() => setSelection(undefined)}
          rows={rows}
          title={labels[tab]}
          testid={tab === 'live' ? 'board-live' : tab === 'status' ? 'board-status' : undefined}
          initial={tab === 'anomaly' || (isFlow && showRisk) ? 0 : tab === 'live' ? 5 : undefined}
          onPolicy={p.onOpenPolicy}
          footer={
            tab === 'vm' ? (
              guestLink
            ) : tab === 'anomaly' ? (
              <>
                {L.anomalySub}
                {p.onOpenAnomaly && (
                  <Button size='small' onClick={p.onOpenAnomaly}>
                    {L.all}
                  </Button>
                )}
              </>
            ) : tab === 'history' ? (
              t('현재 화면에서 처리한 항목', 'Decisions in this view')
            ) : tab === 'status' ? (
              <>
                {L.inbound} {L.enforce} {b.ingress.enforce} · {L.observe} {b.ingress.observe} · {L.off} {b.ingress.off}　{L.outbound} {L.enforce}{' '}
                {b.egress.enforce} · {L.observe} {b.egress.observe} · {L.off} {b.egress.off}　{L.isolate} {b.isolated}
              </>
            ) : tab === 'pending' ? (
              L.sumPendingSub(p.pendingChanges)
            ) : (
              t('마지막 관찰 기준 · 횟수는 누적값', 'Filtered by last observation · cumulative hits')
            )
          }
        />
      )}
    </Box>
  )
  const zmax = Math.max(1, ...b.zoneBars.map((z) => z.flows + z.blocked))
  const rmax = Math.max(1, ...b.pairs.map((r) => r.hits)),
    smax = Math.max(1, ...b.services.map((r) => r.hits))
  const choose = (k: Tab) => () => change(k, { metric: labels[k] })
  const refreshLabel = t('지금 새로 고침', 'Refresh now')
  const rangePicker = p.range && p.onRange && (
          <Box
            role='group'
            aria-label={t('조회 기간', 'Time range')}
            data-testid={p.rangeLock ? undefined : 'timeline-range-wrap'}
            sx={{ display: 'flex', border: '1px solid var(--dash-control)', overflow: 'hidden', borderRadius: '5px' }}
          >
            {(Object.keys(hours) as Range[]).map((k) => (
              <ButtonBase
                key={k}
                data-testid={p.rangeLock ? undefined : 'range-' + k}
                aria-pressed={k === p.range}
                onClick={() => p.onRange?.(k)}
                sx={{
                  fontSize: 13,
                  px: '10px',
                  height: controlHeight - 2,
                  fontWeight: 600, '& + button': { borderLeft: border },
                  bgcolor: p.range === k ? 'var(--dash-selected)' : 'background.paper',
                  color: p.range === k ? 'primary.main' : 'text.primary',
                }}
              >
                {en ? k : k === '7d' ? '7일' : hours[k] + '시간'}
              </ButtonBase>
            ))}
          </Box>
        )
  const clock = p.onRefresh && (
    <Box title={nt('updating')} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, fontSize: 12, color: 'text.secondary' }}>
      <i className='ri-time-line' />
      {updated ? nt('updated', { time: stamp(new Date(updated).toISOString()) }) : '—'}
    </Box>
  )
  const preview = (key: string, label: string, name: string, detail: string, count: string, color: string, click: () => void) => (
    <ButtonBase key={key} onClick={click} sx={{
      width: '100%', textAlign: 'left', display: 'grid', gridTemplateColumns: 'auto minmax(0,1fr) auto auto', gap: 1,
      flex: 1, px: '16px', py: 1, minHeight: 65, fontSize: 13, '&:hover': { bgcolor: 'action.hover' },
      '& + button': { borderTop: border }, overflowWrap: 'anywhere',
    }}>
      <Box component='span' sx={{ color, bgcolor: alpha(color, 0.1), fontWeight: 700, px: 1, py: 0.4, borderRadius: '5px', fontSize: 12 }}>{label}</Box>
      <Box component='span' sx={{ fontWeight: 650 }}>{name}
        <Box component='span' sx={{ display: 'block', fontSize: 12, fontWeight: 500, color: 'var(--dash-sub)' }}>{detail}</Box>
      </Box>
      <Box component='span' sx={{ color: 'var(--dash-sub)' }}>{count}</Box><i className='ri-arrow-right-s-line' />
    </ButtonBase>
  )
  const pair = { display: 'grid', gap: dashboardGap, gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: 'repeat(2,minmax(0,1fr))' } }
  const firewall = view?.status
  const [fw, inbound] = firewall?.label.split(' · ') ?? []
  const titleWithCount = (label: string, count?: number) => <>{label}
    {count != null && <Chip size='small' color='error' variant='outlined' label={count} sx={{ borderRadius: '6px' }} />}</>
  return (
    <Box
      data-testid='net-board'
      sx={{
        display: 'grid',
        ...dashboard,
        gridTemplateColumns: 'minmax(0,1fr)',
        gap: dashboardGap,
        '& .MuiTypography-caption': { fontSize: 13, color: 'var(--dash-sub)' },
        '& .MuiButton-root': { minHeight: controlHeight, fontSize: 14 },
        '& .MuiButton-root, & .MuiPaginationItem-root': { borderRadius: '5px', textTransform: 'none' },
        '& .MuiButtonBase-root:focus-visible, & tr:focus-visible': { outline: '2px solid var(--mui-palette-primary-main)', outlineOffset: -2 },
      }}
    >
      {view?.clock ? createPortal(clock, view.clock) : clock}
      {(listView || stats) && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography component='h2' sx={{ mr: 'auto', fontSize: 17, fontWeight: 700 }}>
          {stats ? nt('stats') : view?.value === VMS ? nt('vms') : nt('decisions')}
        </Typography>
        {!stats && rangePicker}
        {p.onRefresh && <IconButton size='small' aria-label={refreshLabel} disabled={p.refreshing} onClick={refresh}><i className='ri-refresh-line' /></IconButton>}
      </Box>}
      {path && <MoaviPathSearch zones={p.zones} flows={p.flows} suggestions={pending}
        canWrite={p.canWrite && !busy} onResolve={p.onResolve ? ids => resolve(ids, 'accept') : undefined}
        onOpenPolicy={p.onOpenPolicy} onClose={() => setPath(false)} />}
      {(p.unavailable || p.refreshError) && (
        <Alert severity='warning' action={p.onRefresh && <Button onClick={refresh}>{t('다시 시도', 'Retry')}</Button>}>
          {L.unavailable}
        </Alert>
      )}
      {failure && (
        <Alert severity='error' onClose={() => setFailure(false)}>
          {t('요청을 완료하지 못했습니다. 다시 시도하세요.', 'Request failed. Try again.')}
        </Alert>
      )}
      <Snackbar open={!!notice} message={notice} autoHideDuration={4000} onClose={() => setNotice('')} />
      {!listView && !stats && <Box data-testid='board-summary' sx={{
        ...metricsStyle, ...cardStyle, gap: 0, borderRadius: '13px',
        gridTemplateColumns: { xs: 'repeat(2,minmax(0,1fr))', md: 'repeat(3,minmax(0,1fr))', lg: '1.28fr repeat(5,minmax(0,1fr))' },
        '& [data-testid^="board-sum-"]': { border: 0, borderRadius: 0, boxShadow: 'none', justifyContent: 'center',
          borderLeft: border, minHeight: 130, px: '16px', py: '12px', gap: '6px',
          '& > div:first-of-type': { color: 'var(--dash-ink)', fontSize: 13 },
          '& > div:nth-of-type(2)': { color: 'var(--metric)', fontSize: 27 },
          '& > div:last-of-type': { fontSize: 12, lineHeight: 1.4 },
        },
        '& [data-testid="board-sum-vms"]': { '--metric': dark ? '#52daca' : '#007f77' },
        '& [data-testid="board-sum-zones"]': { '--metric': 'var(--dash-blue)' },
        '& [data-testid="board-sum-blocked"]': {
          '--metric': 'var(--dash-error)', containerType: 'inline-size',
          '& > div:nth-of-type(2)': { fontSize: 'clamp(17px, 13cqi, 27px)' },
        },
        '& [data-testid="board-sum-live"]': { '--metric': dark ? '#ffba62' : '#a35300' },
        '& [data-testid="board-sum-pending"]': { '--metric': dark ? '#c7abff' : '#7240c2' },
      }}>
        <ButtonBase onClick={p.onOpenPolicy} sx={{ position: 'relative', overflow: 'hidden', flexDirection: 'column', alignItems: 'start',
          textAlign: 'left', px: 2.5, gap: 2, fontWeight: 700, fontSize: 17, color: '#fff', minHeight: 125,
          background: firewall?.tone === 'warn' ? 'linear-gradient(115deg,#8b4208,#a2560a)' : 'linear-gradient(115deg,#1249bd,#126ddd)' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><i className='ri-shield-check-line' />{fw ?? nt('firewall')}</Box>
          <Box sx={{ fontSize: 13 }}>{inbound ?? (fw ? nt('policy') : nt('unavailable'))} ›</Box>
          <i aria-hidden className='ri-shield-line' style={{ position: 'absolute', fontSize: 100, right: -14, bottom: -15, opacity: 0.1 }} />
        </ButtonBase>
        <Box data-testid='board-vms' sx={{ display: 'contents' }}>
          {metric(
            'vms',
            'ri-computer-line',
            L.sumVms,
            p.coverage?.enabled,
            L.sumVmsOf(p.coverage?.total ?? 0),
            L.sumVmsSub(unprotected ?? 0) + (p.coverage?.unknown ? ' · ' + L.unknown + ' ' + p.coverage.unknown : ''),
            p.guestRows?.length ? () => change('vm', { metric: L.fwOff }) : p.onOpenGuests,
          )}
        </Box>
        {metric(
          'zones',
          'ri-layout-grid-line',
          L.sumZones,
          p.loading || p.policyUnavailable ? null : b.ingress.enforce,
          L.sumZonesOf(nz),
          L.sumZonesSub(b.ingress.observe, b.ingress.off, b.egress.enforce),
          () => change('status', { metric: L.sumZones }),
        )}

        {metric(
          'blocked',
          'ri-forbid-2-line',
          L.sumBlocked,
          missing ? null : b.totals.hits.toLocaleString(),
          t('회 누적', 'total hits'),
          L.isBlocked + ' ' + blocked + ' · ' + L.isWould + ' ' + (pending.length - blocked),
          () => change('live', { metric: L.sumBlocked }),
        )}

        {metric(
          'live',
          'ri-list-check-2',
          labels.live,
          missing ? null : pending.length,
          L.unitCases,
          sumRisk
            ? riskNames
                .map((name, i) => name + ' ' + levels[2 - i])
                .reverse()
                .join(' · ')
            : L.sumBlockedSub(b.totals.kinds),
          choose('live'),
        )}

        {metric(
          'pending',
          'ri-time-line',
          labels.pending,
          p.pendingChanges,
          L.unitCount,
          L.sumPendingSub(p.pendingChanges),
          choose('pending'),
        )}

      </Box>}
      {(list || listView) && task}
      {!listView && <>
      {!stats && <Box sx={{ ...pair, gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: 'minmax(0,1.8fr) minmax(320px,1fr)' } }}>
        <Panel icon='ri-flow-chart' title={nt('map')} action={
          <Button size='small' variant='outlined' onClick={() => setPath(true)} disabled={!!p.loading || !!p.policyUnavailable}
            startIcon={<i className='ri-route-line' />}>{nt('path')}</Button>
        }>
          {p.unavailable ? empty(L.unknown) : (
            <MoaviNetWatch mapOnly hours={p.range && hours[p.range]} zones={p.zones} flows={p.flows} suggestions={pending} loading={p.loading}
              onOpenObservation={p.onOpenObservation} onOpenMap={p.onOpenMap ?? p.onOpenPolicy}
              onZone={zone => change('live', { zone }, true)} />
          )}
          {p.onOpenMap && <Button size='small' data-testid='net-watch-map' sx={{ alignSelf: 'end', mr: 1 }} onClick={p.onOpenMap}>{nt('expand')} ›</Button>}
        </Panel>
        <Panel icon='ri-list-check-3' title={titleWithCount(labels.live, missing ? undefined : pending.length)} testid='board-queue'
          action={<>
            {p.onRefresh && <IconButton size='small' title={refreshLabel} aria-label={refreshLabel} disabled={p.refreshing} onClick={refresh}>
              <i className='ri-refresh-line' />
            </IconButton>}
            <Button size='small' onClick={() => p.onOpenObservation()}>{nt('all')} ›</Button>
          </>}>
          {p.loading ? skeleton : p.unavailable ? empty(L.unknown) : !b.events.length ? empty(L.liveNone) :
            b.events.slice(0, 5).map(e => preview(e.id, e.blocked ? L.isBlocked : L.isWould,
              zname(e.srcZone, e.src) + ' → ' + zname(e.dstZone, e.dst), e.service, L.times(e.hits),
              e.blocked ? (dark ? theme.palette.error.light : theme.palette.error.dark) : (dark ? theme.palette.warning.light : theme.palette.warning.dark),
              () => change('live', {}, false, e.id)))}
          <Box sx={{ display: 'flex', justifyContent: 'space-between', px: 1, borderTop: border }}>
            <Button size='small' onClick={() => change('live', {}, true)}>{nt('showList')}</Button>
            <Button size='small' onClick={() => view ? view.navigate(DECISIONS) : change('history')}>{labels.history} ›</Button>
          </Box>
        </Panel>
      </Box>}
      <Box sx={pair}>
        {p.timeline ? <Box sx={cardStyle} data-testid='board-time'>
          <OverviewRange.Provider value={rangePicker}>
            <OverviewTitle.Provider value={nt('blocked')}>{p.timeline}</OverviewTitle.Provider>
          </OverviewRange.Provider>
          {!stats && view && <Button size='small' sx={{ mx: 1.5 }} onClick={() => view.navigate(STATS)}>{nt('stats')} ›</Button>}
        </Box> : rangePicker}
        <Panel icon='ri-radar-line' title={titleWithCount(nt('suspect'), noAnomaly || (!hasSamples && !anomalyList.length) ? undefined : anomalyList.length)}
          testid='board-sum-anomaly' action={<>
            <Button size='small' onClick={choose('anomaly')}>{nt('showList')}</Button>
            {p.onOpenAnomaly && <Button size='small' onClick={p.onOpenAnomaly}>{nt('all')} ›</Button>}
          </>}>
          {anomalies.loading ? skeleton : anomalies.error ? empty(L.anomalyOff) : !anomalyList.length ? (
            <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center',
              textAlign: 'center', gap: '10px', p: '24px 16px', color: 'var(--dash-sub)' }}>
              <Box aria-hidden sx={{ display: 'grid', placeItems: 'center', borderRadius: '50%', width: 50, height: 50,
                bgcolor: 'var(--dash-selected)', color: hasSamples ? 'var(--dash-good)' : 'var(--dash-blue)' }}>
                <i className={hasSamples ? 'ri-shield-check-line' : 'ri-radar-line'} style={{ fontSize: 26 }} />
              </Box>
              <Box sx={{ color: 'var(--dash-ink)', fontWeight: 700, fontSize: 16 }}>{anomalyEmpty}</Box>
              <Box>{L.anomalySub}</Box>
              {anomalies.rules?.kinds.scan && anomalies.thresholds && <Box sx={{ mt: '8px', p: '12px 16px', borderRadius: '8px',
                bgcolor: 'var(--dash-alt)', fontSize: 13, lineHeight: 1.65 }}>
                <strong>{nt('scanCriteria')}</strong>
                <div>{nt('scanThreshold', { targets: anomalies.thresholds.scanTargets, ports: anomalies.thresholds.scanPorts })}</div>
              </Box>}
            </Box>
          ) :
            anomalyList.slice(0, 3).map(a => preview(a.id, L.kinds[a.kind], a.who, a.target ?? '', a.service ?? a.count?.toLocaleString() ?? '',
              a.level === 'danger' ? red : a.level === 'warn' ? (dark ? theme.palette.warning.light : theme.palette.warning.dark) : blue,
              () => change('anomaly', {}, false, a.id)))}
        </Panel>
      </Box>
      <Box sx={pair}>
        <Panel
          icon='ri-sort-desc'
          title={L.rank}
          testid='board-rank'
          sub={stats ? L.rankSub : undefined}
          action={
            <Seg<'pair' | 'svc'>
              testid='board-rank-by'
              value={rankBy}
              onChange={setRankBy}
              items={[
                ['pair', L.byPair],
                ['svc', L.bySvc],
              ]}
            />
          }
        >
          {p.unavailable ? (
            empty(L.unknown)
          ) : p.loading ? (
            skeleton
          ) : !stats ? (
            !b.pairs.length && !b.services.length ? empty(L.none) :
            <Box data-testid={rankBy === 'pair' ? 'board-rank-pairs' : 'board-rank-services'} sx={{ py: 1 }}>
              {rankBy === 'pair' ? b.pairs.map((r, i) => bar(r.ids[0],
                <>{zname(r.srcZone, r.src)} → {zname(r.dstZone, r.dst)} · {r.service}</>, r.hits, rmax, i,
                () => change('live', { ids: r.ids }, true), decide(r.ids))) :
                b.services.map((r, i) => bar(r.key, r.label, r.hits, smax, i, () => change('live', { svc: r.label }, true)))}
            </Box>
          ) : rankBy === 'pair' ? (
            b.pairs.length === 0 ? (
              empty(L.none)
            ) : (
              <Box component='table' data-testid='board-rank-pairs' sx={{ ...tableSx, flex: '1 0 auto' }}>
                <thead>
                  <tr>
                    <th>{L.colNo}</th>
                    <th>{L.colPair}</th>
                    <th>{L.colSvc}</th>
                    <th style={{ width: '30%' }}>{L.colHits}</th>
                    <th className='num'>{L.colTimes}</th>
                    <th style={{ textAlign: 'right' }}>{t('결정', 'Decision')}</th>
                  </tr>
                </thead>
                <tbody>
                  {b.pairs.map((r, i) => (
                    <tr key={r.ids[0]} tabIndex={0} onKeyDown={activateRow} onClick={() => change('live', { ids: r.ids }, true)}>
                      <td>{i + 1}</td>
                      <td>
                        {zdot(r.srcZone)}
                        {zname(r.srcZone, r.src)} → {zdot(r.dstZone)}
                        {zname(r.dstZone, r.dst)}
                      </td>
                      <td>{r.service}</td>
                      <td>{meter(r.hits, rmax)}</td>
                      <td className='num'>{r.hits.toLocaleString()}</td>
                      <td>{decide(r.ids)}</td>
                    </tr>
                  ))}
                </tbody>
              </Box>
            )
          ) : b.services.length === 0 ? (
            empty(L.none)
          ) : (
            <Box component='table' data-testid='board-rank-services' sx={{ ...tableSx, flex: '1 0 auto' }}>
              <thead>
                <tr>
                  <th>{L.colNo}</th>
                  <th>{L.bySvc}</th>
                  <th style={{ width: '45%' }}>{L.colHits}</th>
                  <th className='num'>{L.colTimes}</th>
                </tr>
              </thead>
              <tbody>
                {b.services.map((r, i) => (
                  <tr key={r.key} tabIndex={0} onKeyDown={activateRow} onClick={() => change('live', { svc: r.label }, true)}>
                    <td>{i + 1}</td>
                    <td style={{ fontWeight: 600 }}>{r.label}</td>
                    <td>{meter(r.hits, smax)}</td>
                    <td className='num'>{r.hits.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </Box>
          )}
        </Panel>
        <Panel
          icon='ri-pie-chart-line'
          title={L.dist}
          testid='board-dist'
          action={
            <Seg<'zone' | 'cat'>
              testid='board-dist-by'
              value={distBy}
              onChange={setDistBy}
              items={[
                ['zone', L.byZone],
                ['cat', L.byCat],
              ]}
            />
          }
        >
          {p.unavailable ? (
            empty(L.unknown)
          ) : p.loading ? (
            skeleton
          ) : b.byCat.length === 0 ? (
            empty(L.none)
          ) : distBy === 'zone' && !b.byZone.length ? (
            empty(L.noDest)
          ) : !stats ? (
            <Box sx={{ py: 1 }}>
              {distribution.map((item, i) => bar(item.key, distBy === 'zone' ? item.label || L.other : L.cat[item.key as PortCat],
                item.value, distributionTotal, i, item.key === '__rest' ? undefined :
                  () => change('live', distBy === 'zone' ? { zone: item.key } : { cat: item.key as PortCat }, true),
                undefined, ((item.value / distributionTotal) * 100).toFixed(1) + '%'))}
            </Box>
          ) : distBy === 'zone' ? (
            <Donut
              onPick={(s) => change('live', { zone: s.key }, true)}
              slices={b.byZone}
              colorOf={(s, i) => s.color || SLICE_FALLBACK[i % SLICE_FALLBACK.length]}
              labelOf={(s) => s.label || L.other}
              totalLabel={L.sum}
            />
          ) : (
            <Donut
              onPick={(s) => change('live', { cat: s.key as PortCat }, true)}
              slices={b.byCat}
              colorOf={(s) => CAT_COLORS[s.key] ?? '#94a3b8'}
              labelOf={(s) => L.cat[s.key as PortCat] ?? L.other}
              totalLabel={L.sum}
            />
          )}
        </Panel>
      </Box>
      {stats && <Panel
          icon='ri-bar-chart-box-line'
          title={L.zoneBars}
          testid='board-zones'
          sub={
            <>
              <Box component='span' sx={{ display: 'inline-block', width: 9, height: 9, bgcolor: barBlue, borderRadius: '3px' }} />
              {L.allowFlows}
              <Box component='span' sx={{ display: 'inline-block', width: 9, height: 9, bgcolor: barRed, borderRadius: '3px', ml: 0.5 }} />
              {L.blockedKinds}
            </>
          }
        >
          {p.unavailable ? (
            empty(L.unknown)
          ) : p.loading ? (
            skeleton
          ) : b.zoneBars.length === 0 ? (
            empty(L.noZones)
          ) : (
            <Box sx={{ p: 1.5, flex: '1 0 auto', display: 'flex', flexDirection: 'column', justifyContent: 'space-evenly' }}>
              {b.zoneBars.map((z) => (
                <ButtonBase
                  key={z.id}
                  data-testid={`board-zone-${z.id}`}
                  onClick={() => change('live', { zone: z.id }, true)}
                  title={`${z.name} · ${L.allowFlows} ${z.flows} · ${L.blockedKinds} ${z.blocked}`}
                  sx={{
                    width: '100%',
                    fontFamily: 'inherit',
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0, 24%) minmax(24px, 1fr) max-content',
                    gap: 1,
                    alignItems: 'center',
                    my: '4px',
                    textAlign: 'left',
                    fontSize: 13,
                    borderRadius: '3px',
                    '&:hover': { color: 'primary.main' },
                  }}
                >
                  <Box sx={{ overflowWrap: 'anywhere' }}>
                    <Box
                      component='span'
                      sx={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', bgcolor: z.color || blue, mr: 0.6 }}
                    />
                    {z.name}
                  </Box>
                  <Box
                    sx={{
                      display: 'flex',
                      height: 12,
                      borderRadius: '3px',
                      overflow: 'hidden',
                      bgcolor: alpha(theme.palette.text.primary, 0.06),
                    }}
                  >
                    <Box sx={{ width: `${(z.flows / zmax) * 100}%`, bgcolor: barBlue }} />
                    <Box sx={{ width: `${(z.blocked / zmax) * 100}%`, bgcolor: barRed }} />
                  </Box>
                  <Box sx={{ textAlign: 'right', color: 'var(--dash-sub)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                    {z.flows} ·{' '}
                    <Box
                      component='span'
                      sx={{ color: z.blocked ? (dark ? 'error.light' : 'error.dark') : undefined, fontWeight: z.blocked ? 700 : 400 }}
                    >
                      {z.blocked}
                    </Box>
                  </Box>
                </ButtonBase>
              ))}
            </Box>
          )}
        </Panel>}
      </>}
    </Box>
  )
}
