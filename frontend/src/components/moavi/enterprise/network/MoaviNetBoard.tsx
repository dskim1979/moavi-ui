'use client'

// MOAVI 현황 > 한눈에 보기 — 관제판 (리소스 화면과 같은 배치, 2026-12-29)
//  위에서 아래로: 한 줄 요약(막힌 통신 · 적용 대기 · 영역 들어오기 · VM 방화벽 · 이상 트래픽)
//   → 막힌 통신 추이(넓게) · 영역별 통신(가로 막대) → 막힌 통신 순위 표 · 분포 도넛(단추로 전환)
//   → 아래 탭: 실시간 막힌 통신 · 이상 트래픽 · 영역 현황
//  감시 줄에서 바로 허용 · 무시 (막힌 통신 화면과 같은 처리 · 같은 권한). 나머지 칸은 누르면 그 조건의 화면으로
//  숫자는 대시보드가 이미 읽은 정책 · 관찰 흐름(30초마다 새로 읽음)과 이상 트래픽 계산(sFlow, 1분마다)만 씀
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState, type ReactNode } from 'react'

import { useLocale } from 'next-intl'

import { Alert, Box, Button, ButtonBase, Skeleton, Typography, alpha, useTheme } from '@mui/material'

import type { MicrosegFlow, MicrosegSuggestion, MicrosegZone } from '@/lib/microseg/types'

import { netBoard, type BoardSlice, type BoardStates } from './netBoard'
import type { PortCat } from './flowPulse'
import { useAnomalies } from './traffic/MoaviAnomalyTab'
import type { AnomalyKind } from './traffic/anomalyModel'

const TEXT = {
  ko: {
    unavailable: '정책 또는 통신 기록을 불러오지 못했습니다. 연결 상태를 확인하고 다시 시도하세요.',
    unknown: '확인할 수 없음', actions: '처리', noDest: '목적 영역이 지정된 통신이 없습니다. 서비스 종류별 분포를 확인하세요.',
    rank: '막힌 통신 순위', rankSub: '보류 중 · 단위 회', byPair: '출발 → 목적', bySvc: '서비스 · 포트', none: '막힌 통신이 없습니다',
    dist: '막힌 통신 분포', distSub: '단위 회', byZone: '목적 영역별', byCat: '서비스 종류별', other: '기타',
    status: '현황', zones: '영역', vms: 'VM', kind: '구분', enforce: '적용', observe: '관찰', off: '꺼짐', inbound: '들어오기', outbound: '나가기', isolate: '구성원끼리 막음',
    fwOn: '방화벽 켜짐', fwOff: '방화벽 없음', total: '합계', pending: '적용 대기', changes: (n: number | null) => (n == null ? '—' : `${n}개`),
    zoneBars: '영역별 통신', allowFlows: '허용 흐름', blockedKinds: '막힌 통신 종류', noZones: '영역이 없습니다',
    time: '시간대', live: '실시간 막힌 통신 감시', liveSub: '마지막으로 본 순 · 30초마다 갱신', liveNone: '판단할 통신이 없습니다',
    isBlocked: '막힘', isWould: '적용하면 막힘', allow: '허용', dismiss: '무시', allowed: '허용함 · 적용 대기', dismissed: '무시함', all: '모두 보기',
    anomaly: '이상 트래픽 감시', anomalySub: 'sFlow · 최근 1시간', anomalyNone: '이상 트래픽 없음', anomalyOff: '이상 트래픽을 불러오지 못했습니다', anomalyLoading: '읽는 중…',
    kinds: { exfil: '유출 의심', scan: '스캔 의심', risky: '주의 포트', spike: '급증', drop: '급감', new: '새 연결' } as Record<AnomalyKind, string>,
    cat: { remote: '원격 관리', web: '웹', db: 'DB', monitor: '감시', name: '이름 · 공유', other: '기타' } as Record<PortCat, string>,
    times: (n: number) => `${n.toLocaleString()}회`, outside: '영역 밖', ago: (s: string) => s,
    sumBlocked: '막힌 통신', sumBlockedSub: (k: number) => `${k}종류 · 차단 및 적용 시 차단 예상`, unitHits: '회', unitKinds: '종류',
    sumPending: '적용 대기', sumPendingSub: (n: number | null) => (n ? '적용해야 Proxmox 에 반영됨' : '변경 요청 없음'), unitCount: '개',
    sumZones: '영역 들어오기', sumZonesOf: (n: number) => `/ ${n} 적용`, sumZonesSub: (o: number, f: number, e: number) => `관찰 ${o} · 꺼짐 ${f} · 나가기 막음 ${e}`,
    sumVms: 'VM 방화벽', sumVmsOf: (n: number | string) => `/ ${n} 켜짐`, sumVmsSub: (n: number | string) => `방화벽 없음 ${n}`,
    sumAnomaly: '이상 트래픽', unitCases: '건', trend: '막힌 통신 추이', allowShort: '허용', blockedShort: '막힘',
    colNo: '#', colPair: '출발 → 목적', colSvc: '서비스', colHits: '막힌 횟수', colTimes: '회', colTime: '시각', colFrom: '출발', colTo: '목적', colState: '상태', sum: '합계',
    tabLive: '실시간 막힌 통신', tabAnomaly: '이상 트래픽', tabStatus: '영역 현황', every30: '30초마다 갱신', seeAllLog: '통신 기록에서 모두 보기',
  },
  en: {
    unavailable: 'Could not load the policy or traffic records. Check the connection and try again.',
    unknown: 'Unavailable', actions: 'Actions', noDest: 'No traffic has a target zone. Check the split by service kind.',
    rank: 'Blocked traffic ranking', rankSub: 'pending · hits', byPair: 'From → to', bySvc: 'Service · port', none: 'Nothing blocked',
    dist: 'Blocked traffic split', distSub: 'hits', byZone: 'By target zone', byCat: 'By service kind', other: 'Other',
    status: 'Status', zones: 'Zones', vms: 'VMs', kind: 'Kind', enforce: 'Enforce', observe: 'Observe', off: 'Off', inbound: 'Inbound', outbound: 'Outbound', isolate: 'Members isolated',
    fwOn: 'Firewall on', fwOff: 'No firewall', total: 'Total', pending: 'Waiting to apply', changes: (n: number | null) => (n == null ? '—' : String(n)),
    zoneBars: 'Traffic by zone', allowFlows: 'Allowed flows', blockedKinds: 'Blocked kinds', noZones: 'No zone',
    time: 'Over time', live: 'Live blocked traffic', liveSub: 'latest first · refreshed every 30 s', liveNone: 'Nothing to decide',
    isBlocked: 'blocked', isWould: 'would block', allow: 'Allow', dismiss: 'Dismiss', allowed: 'allowed · waiting to apply', dismissed: 'dismissed', all: 'See all',
    anomaly: 'Anomalies', anomalySub: 'sFlow · last hour', anomalyNone: 'No anomaly', anomalyOff: 'Could not load anomalies', anomalyLoading: 'Loading…',
    kinds: { exfil: 'Possible exfiltration', scan: 'Possible scan', risky: 'Risky port', spike: 'Spike', drop: 'Drop', new: 'New connection' } as Record<AnomalyKind, string>,
    cat: { remote: 'Remote admin', web: 'Web', db: 'DB', monitor: 'Monitoring', name: 'Naming · shares', other: 'Other' } as Record<PortCat, string>,
    times: (n: number) => `${n.toLocaleString()}×`, outside: 'outside', ago: (s: string) => s,
    sumBlocked: 'Blocked traffic', sumBlockedSub: (k: number) => `${k} kinds · outside the allowed flows`, unitHits: 'hits', unitKinds: 'kinds',
    sumPending: 'Waiting to apply', sumPendingSub: (n: number | null) => (n ? 'reaches Proxmox once applied' : 'no change'), unitCount: '',
    sumZones: 'Zone inbound', sumZonesOf: (n: number) => `/ ${n} enforced`, sumZonesSub: (o: number, f: number, e: number) => `observe ${o} · off ${f} · outbound blocked ${e}`,
    sumVms: 'VM firewall', sumVmsOf: (n: number | string) => `/ ${n} on`, sumVmsSub: (n: number | string) => `no firewall ${n}`,
    sumAnomaly: 'Anomalies', unitCases: '', trend: 'Blocked traffic over time', allowShort: 'allowed', blockedShort: 'blocked',
    colNo: '#', colPair: 'From → to', colSvc: 'Service', colHits: 'Blocked hits', colTimes: 'hits', colTime: 'Time', colFrom: 'From', colTo: 'To', colState: 'State', sum: 'Total',
    tabLive: 'Live blocked traffic', tabAnomaly: 'Anomalies', tabStatus: 'Zone status', every30: 'refreshed every 30 s', seeAllLog: 'See all in the traffic log',
  },
}

const CAT_COLORS: Record<string, string> = { db: '#3d8be0', web: '#ef8a3c', remote: '#a3a3a3', monitor: '#f5c542', name: '#8b5cf6', other: '#6aa5e8' }
const SLICE_FALLBACK = ['#3d8be0', '#ef8a3c', '#a3a3a3', '#f5c542', '#6aa5e8']

export type NetBoardProps = {
  connectionId?: string
  zones: MicrosegZone[]
  flows: MicrosegFlow[]
  suggestions: MicrosegSuggestion[]
  loading?: boolean
  unavailable?: boolean
  policyUnavailable?: boolean
  coverage: { enabled: number; total: number } | null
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
  return today ? `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` : `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 업무 화면 패널: 연회색 머리 줄(42px) · 회색 테두리 (리소스 화면과 같은 규칙) */
function Panel({ title, sub, action, children, testid, sx }: { title: ReactNode; sub?: ReactNode; action?: ReactNode; children: ReactNode; testid?: string; sx?: object }) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  return (
    <Box data-testid={testid} sx={{ border: 1, borderColor: dark ? 'divider' : '#DFE5EE', borderRadius: 1.5, bgcolor: 'background.paper', display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, overflow: 'hidden',
      '@supports (grid-template-rows: subgrid)': {
        display: { lg: 'grid' }, gridRow: { lg: 'span 2' }, gridTemplateRows: 'subgrid', gridTemplateColumns: 'minmax(0, 1fr)', rowGap: 0,
      }, ...sx }}>
      <Box sx={{ display: 'flex', alignItems: 'center', columnGap: 1, rowGap: 0.5, flexWrap: 'wrap', px: 1.5, py: '4px', minHeight: 42, flexShrink: 0, borderBottom: 1, borderColor: dark ? 'divider' : '#DFE5EE', bgcolor: dark ? alpha('#fff', 0.04) : '#F8FAFC', whiteSpace: 'nowrap' }}>
        <Typography component='div' sx={{ fontWeight: 700, fontSize: 13.5 }}>{title}</Typography>
        <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, fontSize: 11.5, color: 'text.secondary' }}>{sub}{action}</Box>
      </Box>
      <Box sx={{ containerType: 'inline-size', flex: '1 0 auto', minWidth: 0, overflowX: 'auto', display: 'flex', flexDirection: 'column' }}>{children}</Box>
    </Box>
  )
}

/** 머리 줄 안의 작은 전환 단추 (26px) */
function Seg<T extends string>({ value, onChange, items, testid }: { value: T; onChange: (v: T) => void; items: [T, string][]; testid?: string }) {
  const theme = useTheme()
  return (
    <Box data-testid={testid} role='group' sx={{ display: 'inline-flex', border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden', height: 26 }}>
      {items.map(([k, label], i) => (
        <ButtonBase key={k} aria-pressed={value === k} onClick={() => onChange(k)} sx={{ px: 1.1, fontFamily: 'inherit', fontSize: 12, fontWeight: 600, borderLeft: i ? 1 : 0, borderColor: 'divider', color: value === k ? 'primary.main' : 'text.secondary', bgcolor: value === k ? alpha(theme.palette.primary.main, 0.1) : 'transparent' }}>{label}</ButtonBase>
      ))}
    </Box>
  )
}

/** 도넛 하나 + 옆 표 (목적 영역 / 서비스 종류를 단추로 바꿔 봄) */
function Donut({ slices, colorOf, labelOf, totalLabel }: { slices: BoardSlice[]; colorOf: (s: BoardSlice, i: number) => string; labelOf: (s: BoardSlice) => string; totalLabel: string }) {
  const theme = useTheme()
  const total = slices.reduce((n, s) => n + s.value, 0) || 1
  const r = 46, c = 2 * Math.PI * r
  let acc = 0
  const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n))
  return (
    // 칸 높이(옆 순위 표와 같음)에 맞춰 도넛을 키움 — 아래 빈자리 없이
    <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(110px, 38%) minmax(0, 1fr)', gap: 1, alignItems: 'center', flex: '1 0 auto',
      '@container (max-width: 375px)': { gridTemplateColumns: 'minmax(0, 1fr)', '& svg': { maxHeight: 142 } }, px: 2, py: 1.25 }}>
      <Box component='svg' viewBox='0 0 120 120' role='img' aria-hidden sx={{ width: '100%', height: '100%', maxHeight: 220, display: 'block' }}>
        {slices.map((s, i) => {
          const len = (s.value / total) * c
          const el = <circle key={s.key} cx={60} cy={60} r={r} fill='none' stroke={colorOf(s, i)} strokeWidth={18} strokeDasharray={`${len} ${c}`} strokeDashoffset={-acc} transform='rotate(-90 60 60)' />
          acc += len
          return el
        })}
        <text x={60} y={56} textAnchor='middle' fontSize={9} fill={theme.palette.text.secondary}>{totalLabel}</text>
        <text x={60} y={71} textAnchor='middle' fontSize={13} fontWeight={800} fill={theme.palette.text.primary}>{short(total)}</text>
      </Box>
      <Box component='table' sx={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, '& td': { py: 0.6, px: 0.5 }, '& td.n': { textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: 'text.secondary' } }}>
        <tbody>
          {slices.map((s, i) => (
            <tr key={s.key}>
              <td style={{ width: 14 }}><Box sx={{ width: 9, height: 9, borderRadius: 0.5, bgcolor: colorOf(s, i) }} /></td>
              <td style={{ overflowWrap: 'anywhere' }}>{labelOf(s)}</td>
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
  const dark = theme.palette.mode === 'dark'
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const b = useMemo(() => netBoard({ zones: p.zones, flows: p.flows, suggestions: p.suggestions }), [p.zones, p.flows, p.suggestions])
  const zoneById = useMemo(() => new Map(p.zones.map(z => [z.id, z])), [p.zones])
  const [done, setDone] = useState<Record<string, 'accept' | 'dismiss'>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [rankBy, setRankBy] = useState<'pair' | 'svc'>('pair')
  const [distBy, setDistBy] = useState<'zone' | 'cat'>('zone')
  const [tab, setTab] = useState<'live' | 'anomaly' | 'status'>('live')
  const anomalies = useAnomalies(p.connectionId, 3600, !!p.connectionId)

  const green = theme.palette.success.main, amber = theme.palette.warning.main, red = theme.palette.error.main, blue = theme.palette.primary.main
  const barBlue = '#3d8be0', barRed = '#e5534b'
  const line = dark ? 'divider' : '#DFE5EE'
  const headBg = dark ? alpha('#fff', 0.04) : '#F8FAFC'
  const zname = (id: string, fallback: string) => (id ? zoneById.get(id)?.name ?? id : fallback || L.outside)
  const zdot = (id: string) => { const c = id ? zoneById.get(id)?.color : undefined; return c ? <Box component='span' sx={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', bgcolor: c, mr: 0.6 }} /> : null }

  const resolve = async (ids: string[], key: string, action: 'accept' | 'dismiss') => {
    if (!p.onResolve) return
    setBusy(key)
    try { if (await p.onResolve(ids, action)) setDone(d => ({ ...d, [key]: action })) } finally { setBusy(null) }
  }
  /** 허용 · 무시 단추, 처리한 줄은 결과 글 */
  const decide = (ids: string[], key: string) => {
    const st = done[key]
    if (st) return <Typography sx={{ fontSize: 12, fontWeight: 700, color: st === 'accept' ? green : 'text.secondary', whiteSpace: 'nowrap' }}>{st === 'accept' ? L.allowed : L.dismissed}</Typography>
    if (!p.canWrite || !p.onResolve) return null
    return (
      <Box sx={{ display: 'flex', gap: 0.5, justifyContent: 'flex-end' }}>
        <Button size='small' variant='contained' disableElevation disabled={busy === key} onClick={e => { e.stopPropagation(); resolve(ids, key, 'accept') }} sx={{ textTransform: 'none', minWidth: 0, py: 0, px: 1, fontSize: 11.5 }}>{L.allow}</Button>
        <Button size='small' variant='outlined' disabled={busy === key} onClick={e => { e.stopPropagation(); resolve(ids, key, 'dismiss') }} sx={{ textTransform: 'none', minWidth: 0, py: 0, px: 1, fontSize: 11.5 }}>{L.dismiss}</Button>
      </Box>
    )
  }

  const tableSx = { width: '100%', borderCollapse: 'collapse', fontSize: 12.5,
    '& thead tr': { height: 32 }, '& th': { textAlign: 'left', color: 'text.secondary', fontWeight: 600, bgcolor: headBg, px: 1, py: 0.75, borderBottom: 1, borderColor: line, whiteSpace: 'nowrap' },
    '& td': { px: 1, py: 0.75, borderBottom: 1, borderColor: 'divider', verticalAlign: 'middle', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
    '& tbody tr': { cursor: 'pointer' }, '& tbody tr:hover td': { bgcolor: alpha(blue, 0.04) }, '& .num': { textAlign: 'right' } } as const
  const meter = (v: number, max: number) => (
    <Box sx={{ height: 6, minWidth: 60, bgcolor: alpha(theme.palette.text.primary, 0.07), borderRadius: 3, position: 'relative' }}>
      <Box sx={{ position: 'absolute', inset: 0, width: `${(v / Math.max(1, max)) * 100}%`, bgcolor: barRed, borderRadius: 3 }} />
    </Box>
  )

  const matrixSx = { width: '100%', borderCollapse: 'collapse', fontSize: 12, '& th': { bgcolor: headBg, fontWeight: 600, color: 'text.secondary', px: 0.75, py: 0.4, border: 1, borderColor: 'divider' }, '& td': { px: 0.75, py: 0.4, border: 1, borderColor: 'divider', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }, '& td:first-of-type': { textAlign: 'left' } }
  const stRow = (label: string, s: BoardStates) => (
    <tr><td>{label}</td><td style={{ color: s.enforce ? green : undefined, fontWeight: 700 }}>{s.enforce}</td><td style={{ color: s.observe ? amber : undefined, fontWeight: 700 }}>{s.observe}</td><td>{s.off}</td></tr>
  )

  const skeleton = <Box sx={{ p: 1.5 }}><Skeleton height={22} /><Skeleton height={22} /><Skeleton height={22} /></Box>
  const empty = (t: string) => <Typography sx={{ p: 1.5, fontSize: 12.5, color: 'text.secondary' }}>{t}</Typography>
  const iconCell = (icon: string, label: string) => (
    <Box sx={{ textAlign: 'center' }}><i className={icon} style={{ fontSize: 26, color: blue }} /><Typography sx={{ fontWeight: 700, fontSize: 12.5 }}>{label}</Typography></Box>
  )

  const unprotected = p.coverage ? Math.max(0, p.coverage.total - p.coverage.enabled) : null
  const anomalyList = anomalies.data?.anomalies ?? []

  // ── 1단: 한 줄 요약
  const cell = (key: string, icon: string, color: string, label: string, value: ReactNode, unit: ReactNode, sub: ReactNode, onClick?: () => void, extra?: ReactNode, hero = false) => (
    <ButtonBase key={key} data-testid={`board-sum-${key}`} onClick={onClick} disabled={!onClick} sx={{ display: 'block', textAlign: 'left', px: 2, py: 1.4, minWidth: 0, overflowWrap: 'anywhere', borderLeft: { md: '1px solid var(--mui-palette-divider)' }, borderTop: { xs: '1px solid var(--mui-palette-divider)', md: 0 }, borderColor: line, '&:first-of-type': { borderLeft: 0, borderTop: 0 }, background: hero ? `linear-gradient(90deg, ${alpha(red, dark ? 0.16 : 0.09)}, transparent)` : undefined, '&:hover': { bgcolor: alpha(blue, 0.04) } }}>
      <Typography component='div' sx={{ fontSize: 12, color: 'text.secondary', fontWeight: 600, display: 'flex', gap: 0.6, alignItems: 'center' }}><i className={icon} style={{ color }} />{label}</Typography>
      <Typography component='div' sx={{ fontSize: 28, fontWeight: 800, lineHeight: 1.15, mt: 0.4, fontVariantNumeric: 'tabular-nums', color: hero ? (dark ? 'error.light' : 'error.dark') : 'text.primary' }}>
        {value}<Box component='span' sx={{ fontSize: 13, fontWeight: 700, color: 'text.secondary', ml: 0.5 }}>{unit}</Box>
      </Typography>
      {extra}
      <Typography component='div' sx={{ fontSize: 12, color: 'text.secondary', mt: 0.3 }}>{sub}</Typography>
    </ButtonBase>
  )
  const nz = p.zones.length
  const zoneMix = nz > 0 && (
    <Box sx={{ display: 'flex', gap: 0.5, mt: 0.75 }} aria-hidden>
      {[[b.ingress.enforce, green], [b.ingress.observe, amber], [b.ingress.off, alpha(theme.palette.text.primary, 0.15)]].map(([n, c], i) => (n as number) > 0 && <Box key={i} sx={{ flex: n as number, height: 6, borderRadius: 3, bgcolor: c as string }} />)}
    </Box>
  )

  const zmax = Math.max(1, ...b.zoneBars.map(z => z.flows + z.blocked))
  const rmax = Math.max(1, ...b.pairs.map(r => r.hits)), smax = Math.max(1, ...b.services.map(r => r.hits))

  return (
    <Box data-testid='net-board' sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 1.25 }}>
      {p.unavailable && <Alert severity='warning'>{L.unavailable}</Alert>}
      {/* 1단: 한 줄 요약 */}
      <Box data-testid='board-summary' sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1.4fr 1fr 1fr 1fr 1fr' }, border: 1, borderColor: line, borderRadius: 1.5, bgcolor: 'background.paper', overflow: 'hidden' }}>
        {cell('blocked', 'ri-forbid-2-line', red, L.sumBlocked, p.unavailable ? '—' : p.loading ? '…' : b.totals.hits.toLocaleString(), L.unitHits, p.unavailable ? L.unknown : p.loading ? '…' : L.sumBlockedSub(b.totals.kinds), () => p.onOpenObservation({ kind: 'blocked' }), undefined, true)}
        {cell('pending', 'ri-upload-cloud-2-line', p.pendingChanges == null ? theme.palette.text.secondary : p.pendingChanges ? amber : green, L.sumPending, p.pendingChanges ?? '—', p.pendingChanges == null ? '' : L.unitCount, p.pendingChanges == null ? L.unknown : L.sumPendingSub(p.pendingChanges), p.onOpenPolicy)}
        {cell('zones', 'ri-layout-grid-line', blue, L.sumZones, p.policyUnavailable ? '—' : p.loading ? '…' : b.ingress.enforce, p.policyUnavailable || p.loading ? '' : L.sumZonesOf(nz), p.policyUnavailable ? L.unknown : p.loading ? '…' : L.sumZonesSub(b.ingress.observe, b.ingress.off, b.egress.enforce), p.onOpenPolicy, !p.policyUnavailable && !p.loading && zoneMix)}
        <Box data-testid='board-vms' sx={{ display: 'contents' }}>
          {cell('vms', 'ri-computer-line', blue, L.sumVms, p.coverage?.enabled ?? '—', p.coverage ? L.sumVmsOf(p.coverage.total) : '', unprotected == null ? L.unknown : L.sumVmsSub(unprotected), p.onOpenGuests)}
        </Box>
        {cell('anomaly', 'ri-radar-line', anomalies.error || anomalies.loading ? theme.palette.text.secondary : anomalyList.length ? red : green, L.sumAnomaly, anomalies.error ? '—' : anomalies.loading ? '…' : anomalyList.length, L.unitCases, anomalies.error ? L.anomalyOff : L.anomalySub, () => { setTab('anomaly'); p.onOpenAnomaly?.() })}
      </Box>

      {/* 2단: 막힌 통신 추이(넓게) · 영역별 통신 */}
      <Box sx={{ display: 'grid', gap: 1.25, gridTemplateRows: { lg: 'max-content 1fr' }, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1.9fr) minmax(0, 1fr)' } }}>
        {p.timeline && (
          <Panel title={L.trend} testid='board-time' sx={{ minHeight: { lg: 380 } }}>
            <Box sx={{ flex: '1 0 auto', display: 'flex', flexDirection: 'column', p: 1 }}>{p.timeline}</Box>
          </Panel>
        )}
        <Panel title={L.zoneBars} testid='board-zones' sx={{ minHeight: { lg: 380 }, gridColumn: p.timeline ? undefined : { lg: '1 / -1' } }}
          sub={<><Box component='span' sx={{ display: 'inline-block', width: 9, height: 9, bgcolor: barBlue, borderRadius: 0.5 }} />{L.allowFlows}<Box component='span' sx={{ display: 'inline-block', width: 9, height: 9, bgcolor: barRed, borderRadius: 0.5, ml: 0.5 }} />{L.blockedKinds}</>}>
          {p.unavailable ? empty(L.unknown) : p.loading ? skeleton : b.zoneBars.length === 0 ? empty(L.noZones) : (
            <Box sx={{ p: 1.5, overflow: 'auto', flex: '1 0 auto', display: 'flex', flexDirection: 'column', justifyContent: 'space-evenly' }}>
              {b.zoneBars.map(z => (
                <ButtonBase key={z.id} data-testid={`board-zone-${z.id}`} onClick={() => p.onOpenObservation({ zoneId: z.id })} title={`${z.name} · ${L.allowFlows} ${z.flows} · ${L.blockedKinds} ${z.blocked}`}
                  sx={{ width: '100%', fontFamily: 'inherit', display: 'grid', gridTemplateColumns: 'minmax(0, 35%) minmax(24px, 1fr) max-content', gap: 1, alignItems: 'center', my: 0.6, textAlign: 'left', fontSize: 12, borderRadius: 0.5, '&:hover': { color: 'primary.main' } }}>
                  <Box sx={{ overflowWrap: 'anywhere' }}><Box component='span' sx={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', bgcolor: z.color || blue, mr: 0.6 }} />{z.name}</Box>
                  <Box sx={{ display: 'flex', height: 12, borderRadius: 0.5, overflow: 'hidden', bgcolor: alpha(theme.palette.text.primary, 0.06) }}>
                    <Box sx={{ width: `${(z.flows / zmax) * 100}%`, bgcolor: barBlue }} />
                    <Box sx={{ width: `${(z.blocked / zmax) * 100}%`, bgcolor: barRed }} />
                  </Box>
                  <Box sx={{ textAlign: 'right', color: 'text.secondary', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{z.flows} · <Box component='span' sx={{ color: z.blocked ? (dark ? 'error.light' : 'error.dark') : undefined, fontWeight: z.blocked ? 700 : 400 }}>{z.blocked}</Box></Box>
                </ButtonBase>
              ))}
            </Box>
          )}
        </Panel>
      </Box>

      {/* 3단: 막힌 통신 순위 표 · 분포 도넛 */}
      <Box sx={{ display: 'grid', gap: 1.25, gridTemplateRows: { lg: 'max-content 1fr' }, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1.9fr) minmax(0, 1fr)' } }}>
        <Panel title={L.rank} testid='board-rank' sub={L.rankSub} sx={{ minHeight: { lg: 300 } }}
          action={<Seg<'pair' | 'svc'> testid='board-rank-by' value={rankBy} onChange={setRankBy} items={[['pair', L.byPair], ['svc', L.bySvc]]} />}>
          {p.unavailable ? empty(L.unknown) : p.loading ? skeleton : rankBy === 'pair' ? (b.pairs.length === 0 ? empty(L.none) : (
            <Box component='table' data-testid='board-rank-pairs' sx={{ ...tableSx, flex: '1 0 auto' }}>
              <thead><tr><th>{L.colNo}</th><th>{L.colPair}</th><th>{L.colSvc}</th><th style={{ width: '30%' }}>{L.colHits}</th><th className='num'>{L.colTimes}</th><th aria-label={L.actions} /></tr></thead>
              <tbody>
                {b.pairs.map((r, i) => (
                  <tr key={r.ids[0]} onClick={() => p.onOpenObservation({ zoneId: r.dstZone || undefined })}>
                    <td>{i + 1}</td>
                    <td>{zdot(r.srcZone)}{zname(r.srcZone, r.src)} → {zdot(r.dstZone)}{zname(r.dstZone, r.dst)}</td>
                    <td>{r.service}</td>
                    <td>{meter(r.hits, rmax)}</td>
                    <td className='num'>{r.hits.toLocaleString()}</td>
                    <td>{decide(r.ids, `pair:${r.ids.join(',')}`)}</td>
                  </tr>
                ))}
              </tbody>
            </Box>
          )) : (b.services.length === 0 ? empty(L.none) : (
            <Box component='table' data-testid='board-rank-services' sx={{ ...tableSx, flex: '1 0 auto' }}>
              <thead><tr><th>{L.colNo}</th><th>{L.bySvc}</th><th style={{ width: '45%' }}>{L.colHits}</th><th className='num'>{L.colTimes}</th></tr></thead>
              <tbody>
                {b.services.map((r, i) => (
                  <tr key={r.key} onClick={() => p.onOpenObservation({})}>
                    <td>{i + 1}</td><td style={{ fontWeight: 600 }}>{r.label}</td><td>{meter(r.hits, smax)}</td><td className='num'>{r.hits.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </Box>
          ))}
        </Panel>
        <Panel title={L.dist} testid='board-dist' sx={{ minHeight: { lg: 300 } }}
          action={<Seg<'zone' | 'cat'> testid='board-dist-by' value={distBy} onChange={setDistBy} items={[['zone', L.byZone], ['cat', L.byCat]]} />}>
          {p.unavailable ? empty(L.unknown) : p.loading ? skeleton : b.byCat.length === 0 ? empty(L.none) : distBy === 'zone' && !b.byZone.length ? empty(L.noDest) : distBy === 'zone'
            ? <Donut slices={b.byZone} colorOf={(s, i) => s.color || SLICE_FALLBACK[i % SLICE_FALLBACK.length]} labelOf={s => s.label || L.other} totalLabel={L.sum} />
            : <Donut slices={b.byCat} colorOf={s => CAT_COLORS[s.key] ?? '#94a3b8'} labelOf={s => L.cat[s.key as PortCat] ?? L.other} totalLabel={L.sum} />}
        </Panel>
      </Box>

      {/* 4단: 아래 탭 — 실시간 막힌 통신 · 이상 트래픽 · 영역 현황 */}
      <Box data-testid='board-tabs' sx={{ border: 1, borderColor: line, borderRadius: 1.5, bgcolor: 'background.paper', overflow: 'hidden' }}>
        <Box role='tablist' sx={{ display: 'flex', alignItems: 'stretch', gap: 0.25, minHeight: 42, flexWrap: 'wrap', px: 1, bgcolor: headBg, borderBottom: 1, borderColor: line }}>
          {([['live', L.tabLive, b.events.length, true], ['anomaly', L.tabAnomaly, anomalyList.length, anomalyList.length > 0], ['status', L.tabStatus, p.policyUnavailable ? '—' : nz, false]] as const).map(([k, label, n, hot]) => (
            <ButtonBase key={k} role='tab' aria-selected={tab === k} data-testid={`board-tab-${k}`} onClick={() => setTab(k)}
              sx={{ px: 1.5, minHeight: 40, fontFamily: 'inherit', fontSize: 13, fontWeight: 700, color: tab === k ? 'primary.main' : 'text.secondary', borderBottom: 2, borderColor: tab === k ? 'primary.main' : 'transparent', gap: 0.6 }}>
              {k === 'live' && <Box component='span' sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: red, '@keyframes moaviBlink': { '50%': { opacity: 0.25 } }, animation: 'moaviBlink 1.6s infinite', '@media (prefers-reduced-motion: reduce)': { animation: 'none' } }} />}
              {label}
              <Box component='span' sx={{ px: 0.75, borderRadius: 9, fontSize: 11, bgcolor: hot && n ? alpha(red, 0.12) : alpha(theme.palette.text.primary, 0.07), color: hot && n ? (dark ? 'error.light' : 'error.dark') : 'text.secondary' }}>{k === 'anomaly' && (anomalies.error || anomalies.loading) ? '—' : k === 'live' && (p.unavailable || p.loading) ? '—' : n}</Box>
            </ButtonBase>
          ))}
          <Box sx={{ ml: 'auto', alignSelf: 'center', fontSize: 11.5, color: 'text.secondary', display: 'flex', gap: 1, alignItems: 'center' }}>
            {tab === 'live' && <><span>{L.every30}</span><Button size='small' onClick={() => p.onOpenObservation({ kind: 'blocked' })} sx={{ textTransform: 'none', minWidth: 0, py: 0 }}>{L.seeAllLog}</Button></>}
            {tab === 'anomaly' && <><span>{L.anomalySub}</span>{p.onOpenAnomaly && <Button size='small' onClick={p.onOpenAnomaly} sx={{ textTransform: 'none', minWidth: 0, py: 0 }}>{L.all}</Button>}</>}
          </Box>
        </Box>
        <Box sx={{ maxHeight: 360, overflow: 'auto' }}>
          {tab === 'live' && (p.unavailable ? empty(L.unknown) : p.loading ? skeleton : b.events.length === 0 ? empty(L.liveNone) : (
            <Box component='table' data-testid='board-live' sx={tableSx}>
              <thead><tr><th style={{ width: 90 }}>{L.colTime}</th><th style={{ width: '18%' }}>{L.colFrom}</th><th style={{ width: 16 }} /><th style={{ width: '18%' }}>{L.colTo}</th><th>{L.colSvc}</th><th className='num'>{L.colTimes}</th><th>{L.colState}</th><th aria-label={L.actions} /></tr></thead>
              <tbody>
                {b.events.map(e => (
                  <tr key={e.id} data-testid='board-event' onClick={() => p.onOpenObservation({ zoneId: e.dstZone || undefined })}>
                    <td style={{ color: theme.palette.text.secondary }}>{stamp(e.lastSeen)}</td>
                    <td>{zdot(e.srcZone)}{zname(e.srcZone, e.src)}</td>
                    <td style={{ color: theme.palette.text.secondary, paddingLeft: 0, paddingRight: 0 }}>→</td>
                    <td>{zdot(e.dstZone)}{zname(e.dstZone, e.dst)}</td>
                    <td>{e.service}</td>
                    <td className='num'>{e.hits.toLocaleString()}</td>
                    <td><Box component='span' sx={{ px: 1, py: 0.1, borderRadius: 9, fontSize: 11.5, fontWeight: 700, bgcolor: alpha(e.blocked ? red : amber, 0.12), color: e.blocked ? (dark ? 'error.light' : 'error.dark') : (dark ? 'warning.light' : 'warning.dark') }}>{e.blocked ? L.isBlocked : L.isWould}</Box></td>
                    <td>{decide([e.id], e.id)}</td>
                  </tr>
                ))}
              </tbody>
            </Box>
          ))}
          {tab === 'anomaly' && (anomalies.error ? empty(L.anomalyOff) : anomalies.loading ? empty(L.anomalyLoading) : anomalyList.length === 0 ? empty(L.anomalyNone) : anomalyList.slice(0, 20).map(a => (
            <ButtonBase key={a.id} onClick={p.onOpenAnomaly} data-testid='board-anomaly-row' sx={{ width: '100%', display: 'flex', gap: 1, alignItems: 'flex-start', justifyContent: 'flex-start', px: 1.5, py: 0.75, borderBottom: 1, borderColor: 'divider', textAlign: 'left', '&:hover': { bgcolor: alpha(blue, 0.04) } }}>
              <i className='ri-alarm-warning-line' style={{ color: a.level === 'danger' ? red : a.level === 'warn' ? amber : theme.palette.text.secondary, marginTop: 2, flexShrink: 0 }} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: 12.5 }}>
                  <Box component='span' sx={{ fontWeight: 700, color: a.level === 'danger' ? red : a.level === 'warn' ? amber : 'text.primary', mr: 1 }}>{L.kinds[a.kind]}</Box>
                  {a.who}{a.target ? ` → ${a.target}` : ''}
                </Typography>
                {(a.service || a.count) && <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{[a.service, a.count ? `${a.count}` : ''].filter(Boolean).join(' · ')}</Typography>}
              </Box>
            </ButtonBase>
          )))}
          {tab === 'status' && (
            <Box data-testid='board-status' sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
              <ButtonBase onClick={p.onOpenPolicy} sx={{ display: 'grid', gridTemplateColumns: '60px 1fr', gap: 1.25, alignItems: 'center', p: 1.5, textAlign: 'left' }}>
                {iconCell('ri-shield-keyhole-line', L.zones)}
                {p.policyUnavailable ? empty(L.unknown) : <Box component='table' sx={matrixSx}>
                  <thead><tr><th>{L.kind}</th><th>{L.enforce}</th><th>{L.observe}</th><th>{L.off}</th></tr></thead>
                  <tbody>
                    {stRow(L.inbound, b.ingress)}
                    {stRow(L.outbound, b.egress)}
                    <tr><td>{L.isolate}</td><td style={{ color: b.isolated ? green : undefined, fontWeight: 700 }}>{b.isolated}</td><td>—</td><td>{nz - b.isolated}</td></tr>
                  </tbody>
                </Box>}
              </ButtonBase>
              <ButtonBase onClick={p.onOpenGuests} disabled={!p.onOpenGuests} sx={{ display: 'grid', gridTemplateColumns: '60px 1fr', gap: 1.25, alignItems: 'center', p: 1.5, textAlign: 'left', borderLeft: { md: '1px solid var(--mui-palette-divider)' }, borderColor: 'divider' }}>
                {iconCell('ri-computer-line', L.vms)}
                <Box component='table' sx={matrixSx}>
                  <thead><tr><th>{L.kind}</th><th>{L.fwOn}</th><th>{L.fwOff}</th><th>{L.total}</th></tr></thead>
                  <tbody>
                    <tr><td>{L.vms}</td><td style={{ color: green, fontWeight: 700 }}>{p.coverage?.enabled ?? '—'}</td><td style={{ color: unprotected ? red : undefined, fontWeight: 700 }}>{unprotected ?? '—'}</td><td>{p.coverage?.total ?? '—'}</td></tr>
                    <tr><td>{L.pending}</td><td colSpan={3} style={{ color: p.pendingChanges ? blue : undefined, fontWeight: 700 }}>{L.changes(p.pendingChanges)}</td></tr>
                  </tbody>
                </Box>
              </ButtonBase>
            </Box>
          )}
        </Box>
      </Box>
    </Box>
  )
}
