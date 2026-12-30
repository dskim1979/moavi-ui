'use client'

// MOAVI 현황 > 한눈에 보기 — 관제판 (리소스 화면과 같은 배치, 2026-12-29)
//  위에서 아래로: 한 줄 요약(막힌 통신 · 적용 대기 · 영역 들어오기 · VM 방화벽 · 이상 트래픽)
//   → 막힌 통신 추이(넓게) · 영역별 통신(가로 막대) → 막힌 통신 순위 표 · 분포 도넛(단추로 전환)
//   → 아래 탭: 실시간 막힌 통신 · 이상 트래픽 · 영역 현황
//  감시 줄에서 바로 허용 · 무시 (막힌 통신 화면과 같은 처리 · 같은 권한). 나머지 칸은 누르면 그 조건의 화면으로
//  숫자는 대시보드가 이미 읽은 정책 · 관찰 흐름(30초마다 새로 읽음)과 이상 트래픽 계산(sFlow, 1분마다)만 씀
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState, type ReactNode } from 'react'

import { useLocale, useTimeZone, useTranslations } from 'next-intl'

import { Box, Button, ButtonBase, Skeleton, Typography, alpha, useTheme } from '@mui/material'

import type { MicrosegFlow, MicrosegSuggestion, MicrosegZone } from '@/lib/microseg/types'

import { Arrow } from './overview/Elements'
import { netBoard, type BoardSlice, type BoardStates } from './netBoard'
import { eventStamp, serverClock } from './networkDisplay'
import { useAnomalies } from './traffic/MoaviAnomalyTab'

const CAT_COLORS: Record<string, string> = { db: '#7860ce', web: '#e78a2d', remote: '#427ac8', monitor: '#d1a331', name: '#189e93', other: '#8493a8' }
const SLICE_FALLBACK = ['#3d8be0', '#ef8a3c', '#a3a3a3', '#f5c542', '#6aa5e8']

export type NetBoardProps = {
  connectionId?: string
  zones: MicrosegZone[]
  flows: MicrosegFlow[]
  suggestions: MicrosegSuggestion[]
  loading?: boolean
  policyError?: boolean
  observationsError?: boolean
  observationLimit?: number
  coverageError?: boolean
  coverage: { enabled: number; total: number } | null
  pendingChanges: number | null
  canWrite?: boolean
  onResolve?: (ids: string[], action: 'accept' | 'dismiss') => Promise<boolean>
  onOpenObservation: (focus?: { zoneId?: string; kind?: 'blocked' }) => void
  onOpenAnomaly?: (target?: { id: string; vmid?: number }) => void
  onOpenPolicy: () => void
  onOpenGuests?: () => void
  /** 시간대 그래프 (현황의 TrafficTimeline) */
  hero?: ReactNode
  records?: boolean
  recent?: MicrosegSuggestion[]
  endpointName?: (ip: string, connection: string) => string | undefined
  partial?: boolean
  recentError?: boolean
  recentLoading?: boolean
  onRule?: (ids: string[], live: boolean) => void
  timeline?: ReactNode
}

/** 업무 화면 패널: 연회색 머리 줄(42px) · 회색 테두리 (리소스 화면과 같은 규칙) */
function Panel({ title, sub, action, children, testid, sx }: { title: ReactNode; sub?: ReactNode; action?: ReactNode; children: ReactNode; testid?: string; sx?: object }) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  return (
    <Box data-testid={testid} sx={{ border: 1, borderColor: dark ? 'divider' : '#DFE5EE', borderRadius: 1.5, bgcolor: 'background.paper', display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, overflow: 'hidden', ...sx }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2.5, py: 1, minHeight: 42, flexWrap: 'wrap', flexShrink: 0, borderBottom: 1, borderColor: dark ? 'divider' : '#DFE5EE', bgcolor: dark ? alpha('#fff', 0.04) : '#F8FAFC', whiteSpace: 'nowrap' }}>
        <Typography component='div' sx={{ fontWeight: 700, fontSize: 14, lineHeight: 1.4 }}>{title}</Typography>
        <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1.25, fontSize: 12, color: 'text.secondary' }}>{sub}{action}</Box>
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column' }}>{children}</Box>
    </Box>
  )
}

/** 머리 줄 안의 작은 전환 단추 (26px) */
function Seg<T extends string>({ value, onChange, items, testid }: { value: T; onChange: (v: T) => void; items: [T, string][]; testid?: string }) {
  const theme = useTheme()
  return (
    <Box data-testid={testid} role='group' sx={{ display: 'inline-flex', border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden', height: 26 }}>
      {items.map(([k, label], i) => (
        <ButtonBase key={k} aria-pressed={value === k} onClick={() => onChange(k)} sx={{ px: 1.1, fontSize: 12, fontWeight: 600, borderLeft: i ? 1 : 0, borderColor: 'divider', color: value === k ? (theme.palette.mode === 'dark' ? '#a5cdff' : '#144e9f') : 'text.secondary', bgcolor: value === k ? alpha('#4286e4', 0.14) : 'transparent' }}>{label}</ButtonBase>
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
  const locale = useLocale()
  const totalText = total.toLocaleString(locale, total > 9_999_999 ? { notation: 'compact', maximumFractionDigits: 1 } : {})
  return (
    // 칸 높이(옆 순위 표와 같음)에 맞춰 도넛을 키움 — 아래 빈자리 없이
    <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(100px, 42%) minmax(0, 1fr)', gap: 2, alignItems: 'center', flex: 1, minHeight: 0, px: 2, py: 1.25 }}>
      <Box component='svg' viewBox='0 0 120 120' role='img' aria-hidden sx={{ width: '100%', height: '100%', maxHeight: 220, display: 'block' }}>
        {slices.map((s, i) => {
          const len = (s.value / total) * c
          const el = <circle key={s.key} cx={60} cy={60} r={r} fill='none' stroke={colorOf(s, i)} strokeWidth={18} strokeDasharray={`${len} ${c}`} strokeDashoffset={-acc} transform='rotate(-90 60 60)' />
          acc += len
          return el
        })}
        <text x={60} y={56} textAnchor='middle' fontSize={9} fill={theme.palette.text.secondary}>{totalLabel}</text>
        <text x={60} y={71} textAnchor='middle' fontSize={totalText.length > 7 ? 10 : 13} fontWeight={800} fill={theme.palette.text.primary}><title>{total.toLocaleString(locale)}</title>{totalText}</text>
      </Box>
      <Box component='table' sx={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, '& td': { py: 0.6, px: 0.5 }, '& td.n': { textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: 'text.secondary' } }}>
        <tbody>
          {slices.map((s, i) => (
            <tr key={s.key}>
              <td style={{ width: 14 }}><Box sx={{ width: 9, height: 9, borderRadius: 0.5, bgcolor: colorOf(s, i) }} /></td>
              <td title={labelOf(s)} style={{ overflowWrap: 'anywhere' }}>{labelOf(s)}</td>
              <td className='n'>{(s.value / total).toLocaleString(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })}</td>
              <td className='n'>{s.value.toLocaleString(locale)}</td>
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
  const t = useTranslations('networkBoard')
  const locale = useLocale()
  const timeZone = useTimeZone()
  const clock = useMemo(() => serverClock(timeZone), [timeZone])
  const today = clock(Date.now()).date
  const one = useTranslations('networkOne')
  const recentById = useMemo(() => new Map(p.recent?.map(r => [r.id, r])), [p.recent])
  const b = useMemo(() => netBoard({ zones: p.zones, flows: p.flows, suggestions: p.suggestions, recent: p.recent }), [p.zones, p.flows, p.suggestions, p.recent])
  const zoneById = useMemo(() => new Map(p.zones.map(z => [z.id, z])), [p.zones])
  const [done, setDone] = useState<Record<string, 'accept' | 'dismiss'>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [rankBy, setRankBy] = useState<'pair' | 'svc'>('pair')
  const [distBy, setDistBy] = useState<'zone' | 'cat'>('zone')
  const [tab, setTab] = useState<'live' | 'anomaly' | 'status'>('live')
  const read = useTranslations('networkRead')
  const anomalies = useAnomalies(p.connectionId, 3600, !p.hero && !!p.connectionId && !!p.onOpenAnomaly)
  const warning = (message: string) => (
    <Typography role='status' sx={{ m: 'auto', p: 2, fontSize: 13, color: dark ? '#ffc374' : '#944300' }}>
      <i className='ri-alert-line' aria-hidden /> {message}
    </Typography>
  )
  const policyError = p.policyError ? read('policy') : ''
  const listError = policyError || (p.observationsError ? read('observations') : '')

  const liveError = p.recent ? (p.recentError ? read('observations') : '') : listError
  const liveLoading = p.recent ? p.recentLoading : p.loading
  const green = dark ? '#54dec1' : '#087359', amber = dark ? '#ffca75' : '#944900'
  const red = dark ? '#ff939d' : '#bd2d3c', blue = dark ? '#91bdff' : '#1455ae'
  const barBlue = dark ? '#69aafc' : '#347fd6', barRed = dark ? '#f28085' : '#d65560'
  const line = dark ? 'divider' : '#DFE5EE'
  const headBg = dark ? alpha('#fff', 0.04) : '#F8FAFC'
  const zname = (id: string, fallback: string) => (id ? zoneById.get(id)?.name ?? id : fallback || t('outside'))
  const zdot = (id: string) => { const c = id ? zoneById.get(id)?.color : undefined; return c ? <Box component='span' sx={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', bgcolor: c, mr: 0.6 }} /> : null }

  const endpoint = (id: string, side: 'src_ip' | 'dst_ip', fallback: string) => {
    const row = recentById.get(id)
    if (!row?.[side]) return fallback
    const name = p.endpointName?.(row[side], row.connection_id)
    return name ? <span title={row[side]}>{name} · {row[side]}</span> : row[side]
  }

  const resolve = async (ids: string[], key: string, action: 'accept' | 'dismiss') => {
    if (!p.onResolve) return
    setBusy(key)
    try { if (await p.onResolve(ids, action)) setDone(d => ({ ...d, [key]: action })) } finally { setBusy(null) }
  }
  /** 허용 · 무시 단추, 처리한 줄은 결과 글 */
  const decide = (ids: string[], key: string) => {
    const live = !key.startsWith('pair:')
    const sample = live ? recentById.get(ids[0]) : undefined
    const pending = sample ? p.suggestions.filter(s => s.connection_id === sample.connection_id && s.status === 'pending' &&
      s.kind === sample.kind && (s.direction || 'in') === (sample.direction || 'in') && s.proto === sample.proto && s.dport === sample.dport &&
      s.src_zone_id === sample.src_zone_id && s.dst_zone_id === sample.dst_zone_id &&
      (s.src_zone_id || s.src_ip === sample.src_ip) && (s.dst_zone_id || s.dst_ip === sample.dst_ip)).map(s => s.id) : ids
    const st = done[key]
    if (st) return <Typography sx={{ fontSize: 12, fontWeight: 700, color: st === 'accept' ? green : 'text.secondary', whiteSpace: 'nowrap' }}>{st === 'accept' ? t('allowed') : t('dismissed')}</Typography>
    if (!p.canWrite || !p.onResolve) return null
    return (
      <Box sx={{ display: 'flex', gap: 0.5, justifyContent: 'flex-end' }}>
        <Button size='small' variant='contained' disableElevation disabled={busy === key} onClick={e => { e.stopPropagation(); if (p.onRule) p.onRule(ids, live); else void resolve(ids, key, 'accept') }} sx={{ textTransform: 'none', minWidth: 36, minHeight: 24, py: 0, px: 1.25, fontSize: 12, whiteSpace: 'nowrap', bgcolor: '#185cb6', color: '#fff', '&:hover': { bgcolor: '#124e9f' } }}>{p.onRule ? one('allowRule') : t('allow')}</Button>
        <Button size='small' variant='outlined' disabled={busy === key || !pending.length} onClick={e => { e.stopPropagation(); if (!p.onRule || window.confirm(one('ignoreConfirm'))) void resolve(pending, key, 'dismiss') }} sx={{ textTransform: 'none', minWidth: 36, minHeight: 24, py: 0, px: 1.25, fontSize: 12, whiteSpace: 'nowrap', borderColor: alpha(blue, 0.55), color: blue }}>{t('dismiss')}</Button>
      </Box>
    )
  }

  const tableSx = { width: '100%', borderCollapse: 'collapse', fontSize: 13,
    '& thead tr': { height: 32 }, '& th': { textAlign: 'left', color: 'text.secondary', fontWeight: 600, bgcolor: headBg, px: 1.5, py: 1, borderBottom: 1, borderColor: line, whiteSpace: 'nowrap' },
    '& td': { px: 1.5, py: 1, borderBottom: 1, borderColor: 'divider', verticalAlign: 'middle', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
    '& tbody td:nth-of-type(2), & tbody td:nth-of-type(4)': { whiteSpace: 'normal', overflowWrap: 'anywhere' },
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
  const empty = (message: string) => <Typography sx={{ m: 'auto', p: 2, fontSize: 13, color: 'text.secondary' }}>{message}</Typography>
  const iconCell = (icon: string, label: string) => (
    <Box sx={{ textAlign: 'center' }}><i className={icon} style={{ fontSize: 26, color: blue }} /><Typography sx={{ fontWeight: 700, fontSize: 12.5 }}>{label}</Typography></Box>
  )

  const unprotected = p.coverage ? Math.max(0, p.coverage.total - p.coverage.enabled) : null
  const anomalyList = anomalies.data?.anomalies ?? []
  const shownAnomalies = anomalyList.slice(0, 20)
  const noSamples = !anomalyList.length && !anomalies.data?.talkersNow?.length && !anomalies.data?.pairsNow?.length
  const anomalyError = !p.onOpenAnomaly ? t('unavailable') : anomalies.error ? read('traffic') : ''
  const anomalyHint = anomalyError || (anomalies.loading ? t('anomalyLoading') : noSamples ? read('empty') : t('anomalySub'))
  const openFinding = (a?: typeof anomalyList[number]) => p.onOpenAnomaly?.(a ? { id: a.id, vmid: a.vmid } : undefined)
  const unknown = p.loading ? '…' : '—'

  // ── 1단: 한 줄 요약
  const cell = (key: string, icon: string, color: string, label: string, value: ReactNode, unit: ReactNode, sub: ReactNode, onClick?: () => void, extra?: ReactNode, hero = false) => (
    <ButtonBase key={key} data-testid={`board-sum-${key}`} onClick={onClick} disabled={!onClick} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start', textAlign: 'left', px: 2.5, py: 2, minWidth: 0, borderLeft: { md: '1px solid var(--mui-palette-divider)' }, borderTop: { xs: '1px solid var(--mui-palette-divider)', md: 0 }, borderColor: line, '&:first-of-type': { borderLeft: 0, borderTop: 0 }, background: hero ? `linear-gradient(90deg, ${alpha(red, dark ? 0.16 : 0.09)}, transparent)` : undefined, '&:hover': { bgcolor: alpha(blue, 0.04) } }}>
      <Typography component='div' sx={{ fontSize: 13, color: 'text.secondary', fontWeight: 700, display: 'flex', gap: 1, alignItems: 'center' }}><i className={icon} aria-hidden style={{ color, fontSize: 16 }} />{label}</Typography>
      <Typography component='div' sx={{ fontSize: 28, fontWeight: 800, lineHeight: 1.2, my: 0.5, overflowWrap: 'anywhere', fontVariantNumeric: 'tabular-nums', color: hero ? red : 'text.primary' }}>
        {typeof value === 'number' ? value.toLocaleString(locale) : value}{value !== '—' && value !== '…' && <Box component='span' sx={{ fontSize: 13, fontWeight: 700, color: 'text.secondary', ml: 0.5 }}>{unit}</Box>}
      </Typography>
      {extra}
      <Typography component='div' sx={{ fontSize: 12, color: 'text.secondary', mt: 'auto', overflowWrap: 'anywhere' }}>{sub}</Typography>
    </ButtonBase>
  )
  const nz = p.zones.length
  const zoneMix = nz > 0 && (
    <Box sx={{ display: 'flex', gap: 0.5, mb: 0.75 }} aria-hidden>
      {[[b.ingress.enforce, green], [b.ingress.observe, amber], [b.ingress.off, alpha(theme.palette.text.primary, 0.15)]].map(([n, c], i) => (n as number) > 0 && <Box key={i} sx={{ flex: n as number, height: 6, borderRadius: 3, bgcolor: c as string }} />)}
    </Box>
  )

  const zmax = Math.max(1, ...b.zoneBars.map(z => z.flows + z.blocked))
  const rmax = Math.max(1, ...b.pairs.map(r => r.hits)), smax = Math.max(1, ...b.services.map(r => r.hits))

  const linkRow = (open: () => void) => ({
    tabIndex: 0, onClick: open,
    onKeyDown: (e: React.KeyboardEvent<HTMLTableRowElement>) => {
      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault()
        open()
      }
    },
  })

  return (
    <Box data-testid='net-board' sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: p.hero ? '16px' : 2,
      '& :focus-visible': { outline: '2px solid', outlineColor: blue, outlineOffset: -2 },
      '& .MuiButton-text': { color: blue },
    }}>
      {/* 1단: 한 줄 요약 */}
      {!p.records && (p.hero ?? <Box data-testid='board-summary' sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1.4fr 1fr 1fr 1fr 1fr' }, border: 1, borderColor: line, borderRadius: 1.5, bgcolor: 'background.paper', overflow: 'hidden' }}>
        {cell('blocked', 'ri-forbid-2-line', red, t('sumBlocked'), listError || p.loading ? unknown : b.totals.hits.toLocaleString(locale), t('unitHits'), listError || (p.loading ? '…' : t('sumBlockedSub', { k: b.totals.kinds })), () => p.onOpenObservation({ kind: 'blocked' }), undefined, true)}
        {cell('pending', 'ri-upload-cloud-2-line', p.pendingChanges ? amber : green, t('pending'), p.policyError ? '—' : p.pendingChanges ?? unknown, t('unitCount'), policyError || (p.pendingChanges == null ? unknown : t(p.pendingChanges ? 'pendingSub' : 'noChanges')), p.onOpenPolicy)}
        {cell('zones', 'ri-layout-grid-line', blue, t('sumZones'), policyError || p.loading ? unknown : b.ingress.enforce, policyError || p.loading ? '' : t('sumZonesOf', { n: nz }), policyError || (p.loading ? '…' : t('sumZonesSub', { o: b.ingress.observe, f: b.ingress.off, e: b.egress.enforce })), p.onOpenPolicy, !policyError && zoneMix)}
        <Box data-testid='board-vms' sx={{ display: 'contents' }}>
          {cell('vms', 'ri-computer-line', blue, t('sumVms'), p.coverageError ? '—' : p.coverage?.enabled ?? unknown, p.coverageError || !p.coverage ? '' : t('sumVmsOf', { n: p.coverage.total }), p.coverageError ? read('coverage') : unprotected == null ? unknown : t('sumVmsSub', { n: unprotected }), p.onOpenGuests)}
        </Box>
        {cell('anomaly', 'ri-radar-line', anomalyError ? amber : anomalyList.length ? red : green, t('anomaly'), anomalyError ? '—' : anomalies.loading ? '…' : noSamples ? '—' : anomalyList.length, t('unitCases'), anomalyHint, p.onOpenAnomaly ? () => openFinding(anomalyList[0]) : undefined)}
      </Box>)}

      {!!p.observationLimit && !listError && !p.loading && (
        <Typography role='status' sx={{ color: amber, fontSize: 13 }}>{one('observationScope', { n: p.observationLimit })}</Typography>
      )}

      {!p.records && (
      <Box sx={{ display: 'grid', gap: '16px', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) minmax(0, 1.12fr)' } }}>
        {p.timeline && (
          <Panel title={t('trend')} testid='board-time' sx={{ minHeight: { lg: 380 } }}>
            <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', p: 1 }}>{p.timeline}</Box>
          </Panel>
        )}
        <Panel title={t('rank')} testid='board-rank' sub={one('cumulative')} sx={{ minHeight: { lg: 380 } }}
          action={<Seg<'pair' | 'svc'> testid='board-rank-by' value={rankBy} onChange={setRankBy} items={[['pair', t('byPair')], ['svc', t('bySvc')]]} />}>
          {listError ? warning(listError) : p.loading ? skeleton : rankBy === 'pair' ? (b.pairs.length === 0 ? empty(t('none')) : (
            <Box component='table' data-testid='board-rank-pairs' sx={{ ...tableSx, height: '100%' }}>
              <thead><tr><th>#</th><th>{p.hero || p.recent ? <>{t('colFrom')} <Arrow /> {t('colTo')}</> : t('byPair')}</th><th>{t('colSvc')}</th><th style={{ width: '16%' }}>{t('colHits')}</th><th className='num'>{t('unitHits')}</th><th aria-label={t('actions')} /></tr></thead>
              <tbody>
                {b.pairs.map((r, i) => (
                  <tr key={r.ids[0]} {...linkRow(() => p.onOpenObservation({ zoneId: r.dstZone || undefined }))}>
                    <td>{i + 1}</td>
                    <td>{zdot(r.srcZone)}{zname(r.srcZone, r.src)} {p.hero || p.recent ? <Arrow /> : '→'} {zdot(r.dstZone)}{zname(r.dstZone, r.dst)}</td>
                    <td>{r.service}</td>
                    <td>{meter(r.hits, rmax)}</td>
                    <td className='num'>{r.hits.toLocaleString(locale)}</td>
                    <td>{decide(r.ids, `pair:${r.ids.join(',')}`)}</td>
                  </tr>
                ))}
              </tbody>
            </Box>
          )) : (b.services.length === 0 ? empty(t('none')) : (
            <Box component='table' data-testid='board-rank-services' sx={{ ...tableSx, height: '100%' }}>
              <thead><tr><th>#</th><th>{t('bySvc')}</th><th style={{ width: '45%' }}>{t('colHits')}</th><th className='num'>{t('unitHits')}</th></tr></thead>
              <tbody>
                {b.services.map((r, i) => (
                  <tr key={r.key} {...linkRow(() => p.onOpenObservation({}))}>
                    <td>{i + 1}</td><td style={{ fontWeight: 600 }}>{r.label}</td><td>{meter(r.hits, smax)}</td><td className='num'>{r.hits.toLocaleString(locale)}</td>
                  </tr>
                ))}
              </tbody>
            </Box>
          ))}
          {p.hero && <Button size='small' onClick={() => p.onOpenObservation({})} sx={{ ml: 'auto', mr: 1, flexShrink: 0 }}>
            {one('seeRecords')} <Arrow />
          </Button>}
        </Panel>
      </Box>
      )}
      {!p.hero && <>
      <Box sx={{ display: 'grid', gap: '16px', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) minmax(0, 1.12fr)' } }}>
        <Panel title={t('zoneBars') + (nz > b.zoneBars.length ? ' · +' + (nz - b.zoneBars.length) : '')} testid='board-zones' sx={{ height: { lg: 380 } }}
          sub={<><Box component='span' sx={{ display: 'inline-block', width: 9, height: 9, bgcolor: barBlue, borderRadius: 0.5 }} />{t('allowFlows')}<Box component='span' sx={{ display: 'inline-block', width: 9, height: 9, bgcolor: barRed, borderRadius: 0.5, ml: 0.5 }} />{t('blockedKinds')}</>}>
          {listError ? warning(listError) : p.loading ? skeleton : b.zoneBars.length === 0 ? empty(t('noZones')) : (
            <Box sx={{ p: 1.5, overflow: 'auto', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-evenly' }}>
              {b.zoneBars.map(z => (
                <ButtonBase key={z.id} data-testid={`board-zone-${z.id}`} onClick={() => p.onOpenObservation({ zoneId: z.id })} title={`${z.name} · ${t('allowFlows')} ${z.flows} · ${t('blockedKinds')} ${z.blocked}`}
                  sx={{ width: '100%', display: 'grid', gridTemplateColumns: '84px 1fr 78px', gap: 1, alignItems: 'center', my: 0.6, textAlign: 'left', fontSize: 13, fontWeight: 600, minHeight: 24, flexShrink: 0, borderRadius: 0.5, '&:hover': { color: blue } }}>
                  <Box sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}><Box component='span' sx={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', bgcolor: z.color || blue, mr: 0.6 }} />{z.name}</Box>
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
        <Panel title={t('dist')} testid='board-dist' sx={{ height: { lg: 380 } }}
          action={<Seg<'zone' | 'cat'> testid='board-dist-by' value={distBy} onChange={setDistBy} items={[['zone', t('byZone')], ['cat', t('byCat')]]} />}>
          {listError ? warning(listError) : p.loading ? skeleton : (distBy === 'zone' ? !b.byZone.length : !b.byCat.length) ? empty(t('none')) : distBy === 'zone'
            ? <Donut slices={b.byZone} colorOf={(s, i) => s.color || SLICE_FALLBACK[i % SLICE_FALLBACK.length]} labelOf={s => s.key === '' ? one('unassigned') : s.label || t('other')} totalLabel={t('total')} />
            : <Donut slices={b.byCat} colorOf={s => CAT_COLORS[s.key] ?? '#94a3b8'} labelOf={s => t(s.key)} totalLabel={t('total')} />}
        </Panel>
      </Box>

      {/* 4단: 아래 탭 — 실시간 막힌 통신 · 이상 트래픽 · 영역 현황 */}
      <Box data-testid='board-tabs' sx={{ border: 1, borderColor: line, borderRadius: 1.5, bgcolor: 'background.paper', overflow: 'hidden' }}>
        <Box role='tablist' sx={{ display: 'flex', alignItems: 'stretch', gap: 0.5, minHeight: 42, flexWrap: 'wrap', px: 1.5, bgcolor: headBg, borderBottom: 1, borderColor: line }}>
          {([['live', t('live'), liveError || liveLoading ? null : b.events.length, true], ['anomaly', t('anomaly'), anomalyError || noSamples ? null : anomalyList.length, anomalyList.length > 0], ['status', t('tabStatus'), policyError || p.loading ? null : nz, false]] as const).map(([k, label, n, hot]) => (
            <ButtonBase key={k} role='tab' aria-selected={tab === k} data-testid={`board-tab-${k}`} onClick={() => setTab(k)}
              sx={{ px: 1.5, fontSize: 13, fontWeight: 700, color: tab === k ? blue : 'text.secondary', borderBottom: 2, borderColor: tab === k ? blue : 'transparent', gap: 0.6 }}>
              {k === 'live' && <Box component='span' sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: red, '@keyframes moaviBlink': { '50%': { opacity: 0.25 } }, animation: 'moaviBlink 1.6s infinite', '@media (prefers-reduced-motion: reduce)': { animation: 'none' } }} />}
              {label}
              <Box component='span' sx={{ px: 0.75, borderRadius: 9, fontSize: 12, bgcolor: hot && n ? alpha(red, 0.12) : alpha(theme.palette.text.primary, 0.07), color: hot && n ? (dark ? 'error.light' : 'error.dark') : 'text.secondary' }}>{n == null ? '—' : k === 'live' ? one('latest', { n }) : n}</Box>
            </ButtonBase>
          ))}
          <Box sx={{ ml: 'auto', alignSelf: 'center', fontSize: 12, color: 'text.secondary', display: 'flex', gap: 1, alignItems: 'center' }}>
            {tab === 'live' && <><span>{p.recent ? [one(p.partial ? 'partial' : 'hour'), one('everyMinute')].join(' · ') : t('every30')}</span><Button size='small' onClick={() => p.onOpenObservation({ kind: 'blocked' })} sx={{ textTransform: 'none', minWidth: 0, py: 0 }}>{t('seeAllLog')}</Button></>}
            {tab === 'anomaly' && <><span>{t('anomalySub')}{anomalyList.length > shownAnomalies.length && ' · +' + (anomalyList.length - shownAnomalies.length)}</span>{p.onOpenAnomaly && <Button size='small' onClick={() => openFinding()} sx={{ textTransform: 'none', minWidth: 0, py: 0 }}>{t('all')}</Button>}</>}
          </Box>
        </Box>
        <Box sx={{ maxHeight: 360, overflow: 'auto' }}>
          {tab === 'live' && (liveError ? warning(liveError) : liveLoading ? skeleton : b.events.length === 0 ? empty(t('liveNone')) : (
            <Box component='table' data-testid='board-live' sx={tableSx}>
              <thead><tr><th style={{ width: 110 }}>{t('colTime')}</th><th style={{ width: '18%' }}>{t('colFrom')}</th><th style={{ width: 16 }} /><th style={{ width: '18%' }}>{t('colTo')}</th><th>{t('colSvc')}</th><th className='num'>{t('unitHits')}</th><th>{t('colState')}</th><th aria-label={t('actions')} /></tr></thead>
              <tbody>
                {b.events.map(e => (
                  <tr key={e.id} data-testid='board-event' {...linkRow(() => p.onOpenObservation({ zoneId: e.dstZone || undefined }))}>
                    <td style={{ color: theme.palette.text.secondary }}>{eventStamp(e.lastSeen, clock, today)}</td>
                    <td>{zdot(e.srcZone)}{endpoint(e.id, 'src_ip', zname(e.srcZone, e.src))}</td>
                    <td style={{ color: theme.palette.text.secondary, paddingLeft: 0, paddingRight: 0 }}><Arrow /></td>
                    <td>{zdot(e.dstZone)}{endpoint(e.id, 'dst_ip', zname(e.dstZone, e.dst))}</td>
                    <td>{e.service}</td>
                    <td className='num'>{e.hits.toLocaleString(locale)}</td>
                    <td><Box component='span' sx={{ px: 1, py: 0.1, borderRadius: 9, fontSize: 12, fontWeight: 700, bgcolor: alpha(e.blocked ? red : amber, 0.12), color: e.blocked ? red : amber }}>{e.blocked ? t('isBlocked') : t('isWould')}</Box></td>
                    <td>{decide([e.id], e.id)}</td>
                  </tr>
                ))}
              </tbody>
            </Box>
          ))}
          {tab === 'anomaly' && (anomalyError ? warning(anomalyError) : anomalies.loading ? empty(t('anomalyLoading')) : noSamples ? empty(read('empty')) : anomalyList.length === 0 ? empty(t('anomalyNone')) : shownAnomalies.map(a => (
            <ButtonBase key={a.id} onClick={() => openFinding(a)} data-testid='board-anomaly-row' sx={{ width: '100%', display: 'flex', gap: 1, alignItems: 'flex-start', justifyContent: 'flex-start', px: 1.5, py: 0.75, borderBottom: 1, borderColor: 'divider', textAlign: 'left', '&:hover': { bgcolor: alpha(blue, 0.04) } }}>
              <i className='ri-alarm-warning-line' style={{ color: a.level === 'danger' ? red : a.level === 'warn' ? amber : theme.palette.text.secondary, marginTop: 2, flexShrink: 0 }} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: 12.5 }}>
                  <Box component='span' sx={{ fontWeight: 700, color: a.level === 'danger' ? red : a.level === 'warn' ? amber : 'text.primary', mr: 1 }}>{t(a.kind)}</Box>
                  {a.who}{a.target ? (p.recent ? <> <Arrow /> {a.target}</> : ` → ${a.target}`) : ''}
                </Typography>
                {(a.service || a.count) && <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{[a.service, a.count ? read(a.kind === 'new' ? 'pairs' : a.kind === 'risky' ? 'sources' : a.count === a.targets ? 'targets' : 'ports', { count: a.count }) : ''].filter(Boolean).join(' · ')}</Typography>}
              </Box>
            </ButtonBase>
          )))}
          {tab === 'status' && (
            <Box data-testid='board-status' sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
              {policyError ? warning(policyError) : p.loading ? skeleton : <ButtonBase onClick={p.onOpenPolicy} sx={{ display: 'grid', gridTemplateColumns: '60px 1fr', gap: 1.25, alignItems: 'center', p: 1.5, textAlign: 'left' }}>
                {iconCell('ri-shield-keyhole-line', t('zones'))}
                <Box component='table' sx={matrixSx}>
                  <thead><tr><th>{t('kind')}</th><th>{t('enforce')}</th><th>{t('observe')}</th><th>{t('off')}</th></tr></thead>
                  <tbody>
                    {stRow(t('inbound'), b.ingress)}
                    {stRow(t('outbound'), b.egress)}
                    <tr><td>{t('isolate')}</td><td style={{ color: b.isolated ? green : undefined, fontWeight: 700 }}>{b.isolated}</td><td>—</td><td>{nz - b.isolated}</td></tr>
                  </tbody>
                </Box>
              </ButtonBase>}
              {p.coverageError ? warning(read('coverage')) : <ButtonBase onClick={p.onOpenGuests} disabled={!p.onOpenGuests} sx={{ display: 'grid', gridTemplateColumns: '60px 1fr', gap: 1.25, alignItems: 'center', p: 1.5, textAlign: 'left', borderLeft: { md: '1px solid var(--mui-palette-divider)' }, borderColor: 'divider' }}>
                {iconCell('ri-computer-line', t('vms'))}
                <Box component='table' sx={matrixSx}>
                  <thead><tr><th>{t('kind')}</th><th>{t('fwOn')}</th><th>{t('fwOff')}</th><th>{t('total')}</th></tr></thead>
                  <tbody>
                    <tr><td>{t('vms')}</td><td style={{ color: green, fontWeight: 700 }}>{p.coverage?.enabled ?? '—'}</td><td style={{ color: unprotected ? red : undefined, fontWeight: 700 }}>{unprotected ?? '—'}</td><td>{p.coverage?.total ?? '—'}</td></tr>
                    <tr><td>{t('pending')}</td><td colSpan={3} style={{ color: p.pendingChanges ? blue : undefined, fontWeight: 700 }}>{p.pendingChanges == null ? '—' : t('changes', { n: p.pendingChanges })}</td></tr>
                  </tbody>
                </Box>
              </ButtonBase>}
            </Box>
          )}
        </Box>
      </Box>
      </>}
    </Box>
  )
}
