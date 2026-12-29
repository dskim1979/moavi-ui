'use client'

// MOAVI 현황 > 한눈에 보기 — 관제판
//  한 화면을 칸으로 나눠 봄: 막힌 통신 순위 · 분포 · 현황(영역 · VM) · 영역별 통신 · 실시간 막힌 통신 감시 · 이상 트래픽 감시
//  감시 줄에서 바로 허용 · 무시 (막힌 통신 화면과 같은 처리 · 같은 권한). 나머지 칸은 누르면 그 조건의 화면으로
//  숫자는 대시보드가 이미 읽은 정책 · 관찰 흐름(30초마다 새로 읽음)과 이상 트래픽 계산(sFlow, 1분마다)만 씀
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState, type ReactNode } from 'react'

import { useLocale } from 'next-intl'

import { Box, Button, ButtonBase, Skeleton, Typography, alpha, useTheme } from '@mui/material'

import type { MicrosegFlow, MicrosegSuggestion, MicrosegZone } from '@/lib/microseg/types'

import { netBoard, type BoardSlice, type BoardStates } from './netBoard'
import type { PortCat } from './flowPulse'
import { useAnomalies } from './traffic/MoaviAnomalyTab'
import type { AnomalyKind } from './traffic/anomalyModel'

const TEXT = {
  ko: {
    rank: '막힌 통신 순위', rankSub: '보류 중 · 단위 회', byPair: '출발 → 목적', bySvc: '서비스 · 포트', none: '막힌 통신이 없습니다',
    dist: '막힌 통신 분포', distSub: '단위 회', byZone: '목적 영역별', byCat: '서비스 종류별', other: '기타',
    status: '현황', zones: '영역', vms: 'VM', kind: '구분', enforce: '적용', observe: '관찰', off: '꺼짐', inbound: '들어오기', outbound: '나가기', isolate: '구성원끼리 막음',
    fwOn: '방화벽 켜짐', fwOff: '방화벽 없음', total: '합계', pending: '적용 대기', changes: (n: number | null) => (n == null ? '—' : `${n}개`),
    zoneBars: '영역별 통신', allowFlows: '허용 흐름', blockedKinds: '막힌 통신 종류', noZones: '영역이 없습니다',
    time: '시간대', live: '실시간 막힌 통신 감시', liveSub: '마지막으로 본 순 · 30초마다 새로', liveNone: '판단할 통신이 없습니다',
    isBlocked: '막힘', isWould: '적용하면 막힘', allow: '허용', dismiss: '무시', allowed: '허용함 · 적용 대기', dismissed: '무시함', all: '모두 보기',
    anomaly: '이상 트래픽 감시', anomalySub: 'sFlow · 최근 1시간', anomalyNone: '이상 트래픽 없음', anomalyOff: 'sFlow 를 설정하면 여기에 보입니다', anomalyLoading: '읽는 중…',
    kinds: { exfil: '유출 의심', scan: '스캔 의심', risky: '주의 포트', spike: '급증', drop: '급감', new: '새 연결' } as Record<AnomalyKind, string>,
    cat: { remote: '원격 관리', web: '웹', db: 'DB', monitor: '감시', name: '이름 · 공유', other: '기타' } as Record<PortCat, string>,
    times: (n: number) => `${n.toLocaleString()}회`, outside: '영역 밖', ago: (s: string) => s,
  },
  en: {
    rank: 'Blocked traffic ranking', rankSub: 'pending · hits', byPair: 'From → to', bySvc: 'Service · port', none: 'Nothing blocked',
    dist: 'Blocked traffic split', distSub: 'hits', byZone: 'By target zone', byCat: 'By service kind', other: 'Other',
    status: 'Status', zones: 'Zones', vms: 'VMs', kind: 'Kind', enforce: 'Enforce', observe: 'Observe', off: 'Off', inbound: 'Inbound', outbound: 'Outbound', isolate: 'Members isolated',
    fwOn: 'Firewall on', fwOff: 'No firewall', total: 'Total', pending: 'Waiting to apply', changes: (n: number | null) => (n == null ? '—' : String(n)),
    zoneBars: 'Traffic by zone', allowFlows: 'Allowed flows', blockedKinds: 'Blocked kinds', noZones: 'No zone',
    time: 'Over time', live: 'Live blocked traffic', liveSub: 'latest first · refreshed every 30 s', liveNone: 'Nothing to decide',
    isBlocked: 'blocked', isWould: 'would block', allow: 'Allow', dismiss: 'Dismiss', allowed: 'allowed · waiting to apply', dismissed: 'dismissed', all: 'See all',
    anomaly: 'Anomalies', anomalySub: 'sFlow · last hour', anomalyNone: 'No anomaly', anomalyOff: 'Set up sFlow to see them here', anomalyLoading: 'Loading…',
    kinds: { exfil: 'Possible exfiltration', scan: 'Possible scan', risky: 'Risky port', spike: 'Spike', drop: 'Drop', new: 'New connection' } as Record<AnomalyKind, string>,
    cat: { remote: 'Remote admin', web: 'Web', db: 'DB', monitor: 'Monitoring', name: 'Naming · shares', other: 'Other' } as Record<PortCat, string>,
    times: (n: number) => `${n.toLocaleString()}×`, outside: 'outside', ago: (s: string) => s,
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

function Panel({ title, sub, action, children, testid, sx }: { title: string; sub?: ReactNode; action?: ReactNode; children: ReactNode; testid?: string; sx?: object }) {
  const theme = useTheme()
  return (
    <Box data-testid={testid} sx={{ border: 1, borderColor: 'divider', borderRadius: 1.5, bgcolor: 'background.paper', display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, ...sx }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, py: 0.9, borderBottom: 1, borderColor: 'divider', bgcolor: alpha(theme.palette.text.primary, 0.03), borderRadius: '6px 6px 0 0' }}>
        <Typography sx={{ fontWeight: 700, fontSize: 13.5 }}>{title}</Typography>
        <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1, fontSize: 11.5, color: 'text.secondary' }}>{sub}{action}</Box>
      </Box>
      {/* 한 화면 배치: 칸 높이는 격자가 정하고, 넘치는 내용은 칸 안에서만 (막대 없는 얇은 넘김) */}
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', scrollbarWidth: 'none', '&::-webkit-scrollbar': { display: 'none' }, display: 'flex', flexDirection: 'column' }}>{children}</Box>
    </Box>
  )
}

function Pie({ slices, colorOf, labelOf }: { slices: BoardSlice[]; colorOf: (s: BoardSlice, i: number) => string; labelOf: (s: BoardSlice) => string }) {
  const theme = useTheme()
  const total = slices.reduce((n, s) => n + s.value, 0)
  let a0 = -Math.PI / 2
  const arcs = slices.map((s, i) => {
    const a1 = a0 + (s.value / total) * Math.PI * 2
    const big = a1 - a0 > Math.PI ? 1 : 0
    const d = slices.length === 1
      ? 'M60 5 A55 55 0 1 1 59.99 5 Z'
      : `M60 60 L${60 + 55 * Math.cos(a0)} ${60 + 55 * Math.sin(a0)} A55 55 0 ${big} 1 ${60 + 55 * Math.cos(a1)} ${60 + 55 * Math.sin(a1)} Z`
    a0 = a1
    return <path key={s.key} d={d} fill={colorOf(s, i)} stroke={theme.palette.background.paper} strokeWidth={1.5} />
  })
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: 1.5, alignItems: 'center' }}>
      <svg viewBox='0 0 120 120' width={110} height={110} role='img' aria-hidden>{arcs}</svg>
      <Box component='table' sx={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, '& td': { py: 0.25, px: 0.5 }, '& td.n': { textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } }}>
        <tbody>
          {slices.map((s, i) => (
            <tr key={s.key}>
              <td style={{ width: 14 }}><Box sx={{ width: 9, height: 9, borderRadius: 0.5, bgcolor: colorOf(s, i) }} /></td>
              <td>{labelOf(s)}</td>
              <td className='n'>{((s.value / total) * 100).toFixed(1)} %</td>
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
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const b = useMemo(() => netBoard({ zones: p.zones, flows: p.flows, suggestions: p.suggestions }), [p.zones, p.flows, p.suggestions])
  const zoneById = useMemo(() => new Map(p.zones.map(z => [z.id, z])), [p.zones])
  const [done, setDone] = useState<Record<string, 'accept' | 'dismiss'>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const anomalies = useAnomalies(p.connectionId, 3600, !!p.connectionId)

  const green = theme.palette.success.main, amber = theme.palette.warning.main, red = theme.palette.error.main, blue = theme.palette.primary.main
  const barBlue = '#3d8be0', barRed = '#e57373'
  const zname = (id: string, fallback: string) => (id ? zoneById.get(id)?.name ?? id : fallback || L.outside)
  const zdot = (id: string) => { const c = id ? zoneById.get(id)?.color : undefined; return c ? <Box component='span' sx={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', bgcolor: c, mr: 0.6 }} /> : null }

  const resolve = async (ids: string[], key: string, action: 'accept' | 'dismiss') => {
    if (!p.onResolve) return
    setBusy(key)
    try { if (await p.onResolve(ids, action)) setDone(d => ({ ...d, [key]: action })) } finally { setBusy(null) }
  }

  const rankRows = (rows: { key: string; label: ReactNode; hits: number; onClick: () => void }[], testid: string) => {
    const max = Math.max(1, ...rows.map(r => r.hits))
    if (!rows.length) return <Typography sx={{ fontSize: 12.5, color: 'text.secondary', py: 1 }}>{L.none}</Typography>
    return (
      <Box data-testid={testid}>
        {rows.map(r => (
          <ButtonBase key={r.key} onClick={r.onClick} sx={{ width: '100%', display: 'grid', gridTemplateColumns: '1fr 76px', gap: 1, alignItems: 'center', my: 0.4, textAlign: 'left', borderRadius: 0.5, '&:hover .nm': { color: 'primary.main' } }}>
            <Box sx={{ minWidth: 0 }}>
              <Typography className='nm' sx={{ fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.label}</Typography>
              <Box sx={{ height: 11, bgcolor: alpha(theme.palette.text.primary, 0.07), borderRadius: 0.5, position: 'relative' }}>
                <Box sx={{ position: 'absolute', inset: 0, width: `${(r.hits / max) * 100}%`, bgcolor: barBlue, borderRadius: 0.5 }} />
              </Box>
            </Box>
            <Typography sx={{ fontSize: 11.5, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{r.hits.toLocaleString()}</Typography>
          </ButtonBase>
        ))}
      </Box>
    )
  }

  const vlabel = (t: string) => (
    <Box sx={{ writingMode: 'vertical-rl', fontSize: 11.5, fontWeight: 700, color: 'text.secondary', letterSpacing: 2, textAlign: 'center', borderRight: 1, borderColor: 'divider', px: 0.5 }}>{t}</Box>
  )

  const matrixSx = { width: '100%', borderCollapse: 'collapse', fontSize: 12, '& th': { bgcolor: alpha(theme.palette.text.primary, 0.04), fontWeight: 600, color: 'text.secondary', px: 0.75, py: 0.4, border: 1, borderColor: 'divider' }, '& td': { px: 0.75, py: 0.4, border: 1, borderColor: 'divider', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }, '& td:first-of-type': { textAlign: 'left' } }
  const stRow = (label: string, s: BoardStates) => (
    <tr><td>{label}</td><td style={{ color: s.enforce ? green : undefined, fontWeight: 700 }}>{s.enforce}</td><td style={{ color: s.observe ? amber : undefined, fontWeight: 700 }}>{s.observe}</td><td>{s.off}</td></tr>
  )

  const skeleton = <Box sx={{ p: 1.5 }}><Skeleton height={22} /><Skeleton height={22} /><Skeleton height={22} /></Box>
  const iconCell = (icon: string, label: string) => (
    <Box sx={{ textAlign: 'center' }}><i className={icon} style={{ fontSize: 26, color: blue }} /><Typography sx={{ fontWeight: 700, fontSize: 12.5 }}>{label}</Typography></Box>
  )

  const unprotected = p.coverage ? Math.max(0, p.coverage.total - p.coverage.enabled) : null
  const anomalyList = anomalies.data?.anomalies ?? []

  return (
    <Box data-testid='net-board' sx={{
      display: 'grid', gap: 1.25,
      gridTemplateColumns: { xs: '1fr', lg: '1.05fr 1fr 1.15fr' },
      // 한 화면: 머리(메뉴 · 탭) · 아래 작업 막대 빼고 남은 높이를 세 줄로 — 페이지 스크롤이 생기지 않게 (153 실측: 위 183px, 아래 막대 · 여백 65px)
      gridTemplateRows: { lg: 'minmax(0, 0.95fr) minmax(0, 0.95fr) minmax(0, 1.1fr)' },
      gridTemplateAreas: { lg: '"rank dist status" "rank dist zones" "live time anomaly"' },
      height: { lg: 'calc(100vh - 248px)' }, minHeight: { lg: 560 },
    }}>
      {/* 막힌 통신 순위 */}
      <Panel title={L.rank} sub={L.rankSub} testid='board-rank' sx={{ gridArea: { lg: 'rank' } }}>
        {p.loading ? skeleton : <>
          <Box sx={{ display: 'grid', gridTemplateColumns: '26px 1fr', borderBottom: 1, borderColor: 'divider' }}>
            {vlabel(L.byPair)}
            <Box sx={{ p: 1.25 }}>{rankRows(b.pairs.map(r => ({ key: r.ids[0], label: <>{zdot(r.srcZone)}{zname(r.srcZone, r.src)} → {zdot(r.dstZone)}{zname(r.dstZone, r.dst)} · {r.service}</>, hits: r.hits, onClick: () => p.onOpenObservation({ zoneId: r.dstZone || undefined }) })), 'board-rank-pairs')}</Box>
          </Box>
          <Box sx={{ display: 'grid', gridTemplateColumns: '26px 1fr' }}>
            {vlabel(L.bySvc)}
            <Box sx={{ p: 1.25 }}>{rankRows(b.services.map(r => ({ key: r.key, label: r.label, hits: r.hits, onClick: () => p.onOpenObservation({}) })), 'board-rank-services')}</Box>
          </Box>
        </>}
      </Panel>

      {/* 분포 */}
      <Panel title={L.dist} sub={L.distSub} testid='board-dist' sx={{ gridArea: { lg: 'dist' } }}>
        {p.loading ? skeleton : b.byZone.length === 0 ? <Typography sx={{ p: 1.5, fontSize: 12.5, color: 'text.secondary' }}>{L.none}</Typography> : <>
          <Box sx={{ p: 1.25, borderBottom: 1, borderColor: 'divider' }}>
            <Typography sx={{ fontSize: 12, fontWeight: 700, color: 'text.secondary', mb: 0.5 }}>{L.byZone}</Typography>
            <Pie slices={b.byZone} colorOf={(s, i) => s.color || SLICE_FALLBACK[i % SLICE_FALLBACK.length]} labelOf={s => s.label || L.other} />
          </Box>
          <Box sx={{ p: 1.25 }}>
            <Typography sx={{ fontSize: 12, fontWeight: 700, color: 'text.secondary', mb: 0.5 }}>{L.byCat}</Typography>
            <Pie slices={b.byCat} colorOf={s => CAT_COLORS[s.key] ?? '#94a3b8'} labelOf={s => L.cat[s.key as PortCat] ?? L.other} />
          </Box>
        </>}
      </Panel>

      {/* 현황 */}
      <Panel title={L.status} testid='board-status' sx={{ gridArea: { lg: 'status' } }}
        sub={<><Box component='span' sx={{ color: green, fontWeight: 700 }}>{L.enforce} {b.ingress.enforce}</Box><Box component='span' sx={{ color: amber, fontWeight: 700 }}>{L.observe} {b.ingress.observe}</Box><span>{L.off} {b.ingress.off}</span></>}>
        <ButtonBase onClick={p.onOpenPolicy} sx={{ display: 'grid', gridTemplateColumns: '60px 1fr', gap: 1.25, alignItems: 'center', p: 1.25, borderBottom: 1, borderColor: 'divider', textAlign: 'left' }}>
          {iconCell('ri-shield-keyhole-line', L.zones)}
          <Box component='table' sx={matrixSx}>
            <thead><tr><th>{L.kind}</th><th>{L.enforce}</th><th>{L.observe}</th><th>{L.off}</th></tr></thead>
            <tbody>
              {stRow(L.inbound, b.ingress)}
              {stRow(L.outbound, b.egress)}
              <tr><td>{L.isolate}</td><td style={{ color: b.isolated ? green : undefined, fontWeight: 700 }}>{b.isolated}</td><td>—</td><td>{p.zones.length - b.isolated}</td></tr>
            </tbody>
          </Box>
        </ButtonBase>
        <ButtonBase onClick={p.onOpenGuests} disabled={!p.onOpenGuests} sx={{ display: 'grid', gridTemplateColumns: '60px 1fr', gap: 1.25, alignItems: 'center', p: 1.25, textAlign: 'left' }}>
          {iconCell('ri-computer-line', L.vms)}
          <Box component='table' sx={matrixSx}>
            <thead><tr><th>{L.kind}</th><th>{L.fwOn}</th><th>{L.fwOff}</th><th>{L.total}</th></tr></thead>
            <tbody>
              <tr data-testid='board-vms'><td>{L.vms}</td><td style={{ color: green, fontWeight: 700 }}>{p.coverage?.enabled ?? '—'}</td><td style={{ color: unprotected ? red : undefined, fontWeight: 700 }}>{unprotected ?? '—'}</td><td>{p.coverage?.total ?? '—'}</td></tr>
              <tr><td>{L.pending}</td><td colSpan={3} style={{ color: p.pendingChanges ? blue : undefined, fontWeight: 700 }}>{L.changes(p.pendingChanges)}</td></tr>
            </tbody>
          </Box>
        </ButtonBase>
      </Panel>

      {/* 영역별 통신 */}
      <Panel title={L.zoneBars} testid='board-zones' sx={{ gridArea: { lg: 'zones' } }}
        sub={<><Box component='span' sx={{ display: 'inline-block', width: 9, height: 9, bgcolor: barBlue, borderRadius: 0.5 }} />{L.allowFlows}<Box component='span' sx={{ display: 'inline-block', width: 9, height: 9, bgcolor: barRed, borderRadius: 0.5, ml: 0.5 }} />{L.blockedKinds}</>}>
        {p.loading ? skeleton : b.zoneBars.length === 0 ? <Typography sx={{ p: 1.5, fontSize: 12.5, color: 'text.secondary' }}>{L.noZones}</Typography> : (() => {
          const max = Math.max(1, ...b.zoneBars.map(z => z.flows + z.blocked))
          const w = 420, h = 150, step = w / b.zoneBars.length, bw = Math.min(30, step * 0.6)
          return (
            <Box component='svg' viewBox={`0 0 ${w} ${h + 22}`} preserveAspectRatio='xMidYMid meet' sx={{ width: '100%', height: '100%', minHeight: 0, flex: 1, display: 'block', p: 1 }} role='img' aria-label={L.zoneBars}>
              {b.zoneBars.map((z, i) => {
                const x = i * step + (step - bw) / 2
                const hf = (z.flows / max) * (h - 8), hb = (z.blocked / max) * (h - 8)
                return (
                  <g key={z.id} style={{ cursor: 'pointer' }} onClick={() => p.onOpenObservation({ zoneId: z.id })} data-testid={`board-zone-${z.id}`}>
                    <title>{`${z.name} · ${L.allowFlows} ${z.flows} · ${L.blockedKinds} ${z.blocked}`}</title>
                    <rect x={x} y={h - hf - hb} width={bw} height={hb} fill={barRed} />
                    <rect x={x} y={h - hf} width={bw} height={hf} fill={barBlue} />
                    <text x={x + bw / 2} y={h + 15} fontSize={10.5} textAnchor='middle' fill={theme.palette.text.secondary}>{z.name.length > 9 ? `${z.name.slice(0, 8)}…` : z.name}</text>
                  </g>
                )
              })}
              <line x1={0} y1={h} x2={w} y2={h} stroke={theme.palette.divider} />
            </Box>
          )
        })()}
      </Panel>

      {/* 실시간 막힌 통신 감시 */}
      <Panel title={L.live} sub={L.liveSub} testid='board-live' sx={{ gridArea: { lg: 'live' } }}
        action={<Button size='small' onClick={() => p.onOpenObservation({ kind: 'blocked' })} sx={{ textTransform: 'none', minWidth: 0, py: 0 }}>{L.all}</Button>}>
        <Box>
          {p.loading ? skeleton : b.events.length === 0 ? <Typography sx={{ p: 1.5, fontSize: 12.5, color: 'text.secondary' }}>{L.liveNone}</Typography> : b.events.map(e => {
            const st = done[e.id]
            return (
              <Box key={e.id} data-testid='board-event' sx={{ display: 'flex', gap: 1, alignItems: 'center', px: 1.5, py: 0.75, borderBottom: 1, borderColor: 'divider', '&:hover': { bgcolor: alpha(blue, 0.04) } }}>
                <i className='ri-search-line' style={{ color: theme.palette.text.secondary }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontSize: 12.5 }}>
                    <Box component='span' sx={{ color: 'text.secondary', fontVariantNumeric: 'tabular-nums', mr: 1 }}>{stamp(e.lastSeen)}</Box>
                    <Box component='span' sx={{ fontWeight: 700, color: e.blocked ? red : amber, mr: 1 }}>{e.blocked ? L.isBlocked : L.isWould}</Box>
                    {zdot(e.srcZone)}{zname(e.srcZone, e.src)} → {zdot(e.dstZone)}{zname(e.dstZone, e.dst)}
                  </Typography>
                  <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{e.service} · {L.times(e.hits)}</Typography>
                </Box>
                {st ? (
                  <Typography sx={{ fontSize: 12, fontWeight: 700, color: st === 'accept' ? green : 'text.secondary', whiteSpace: 'nowrap' }}>{st === 'accept' ? L.allowed : L.dismissed}</Typography>
                ) : p.canWrite && p.onResolve ? (
                  <Box sx={{ display: 'flex', gap: 0.5, flexShrink: 0 }}>
                    <Button size='small' variant='contained' disableElevation disabled={busy === e.id} onClick={() => resolve([e.id], e.id, 'accept')} sx={{ textTransform: 'none', minWidth: 0, py: 0.1 }}>{L.allow}</Button>
                    <Button size='small' variant='outlined' disabled={busy === e.id} onClick={() => resolve([e.id], e.id, 'dismiss')} sx={{ textTransform: 'none', minWidth: 0, py: 0.1 }}>{L.dismiss}</Button>
                  </Box>
                ) : null}
              </Box>
            )
          })}
        </Box>
      </Panel>

      {/* 시간대 — 대시보드가 그린 시간대 그래프를 그대로 넣음 */}
      {p.timeline && (
        <Panel title={L.time} testid='board-time' sx={{ gridArea: { lg: 'time' } }}>
          <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', p: 1 }}>{p.timeline}</Box>
        </Panel>
      )}

      {/* 이상 트래픽 감시 */}
      <Panel title={L.anomaly} sub={L.anomalySub} testid='board-anomaly' sx={{ gridArea: { lg: 'anomaly' } }}
        action={p.onOpenAnomaly ? <Button size='small' onClick={p.onOpenAnomaly} sx={{ textTransform: 'none', minWidth: 0, py: 0 }}>{L.all}</Button> : null}>
        <Box>
          {anomalies.error ? <Typography sx={{ p: 1.5, fontSize: 12.5, color: 'text.secondary' }}>{L.anomalyOff}</Typography>
            : anomalies.loading ? <Typography sx={{ p: 1.5, fontSize: 12.5, color: 'text.secondary' }}>{L.anomalyLoading}</Typography>
            : anomalyList.length === 0 ? <Typography sx={{ p: 1.5, fontSize: 12.5, color: 'text.secondary' }}>{L.anomalyNone}</Typography>
            : anomalyList.slice(0, 20).map(a => (
              <ButtonBase key={a.id} onClick={p.onOpenAnomaly} data-testid='board-anomaly-row' sx={{ width: '100%', display: 'flex', gap: 1, alignItems: 'flex-start', justifyContent: 'flex-start', px: 1.5, py: 0.75, borderBottom: 1, borderColor: 'divider', textAlign: 'left', '&:hover': { bgcolor: alpha(blue, 0.04) } }}>
                <i className='ri-alarm-warning-line' style={{ color: a.level === 'danger' ? red : a.level === 'warn' ? amber : theme.palette.text.secondary, marginTop: 2, flexShrink: 0 }} />
                {/* MOAVI: ButtonBase 는 기본이 가운데 정렬 — 줄마다 글 길이에 따라 들쭉날쭉하던 것을 왼쪽으로 */}
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontSize: 12.5 }}>
                    <Box component='span' sx={{ fontWeight: 700, color: a.level === 'danger' ? red : a.level === 'warn' ? amber : 'text.primary', mr: 1 }}>{L.kinds[a.kind]}</Box>
                    {a.who}{a.target ? ` → ${a.target}` : ''}
                  </Typography>
                  {(a.service || a.count) && <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{[a.service, a.count ? `${a.count}` : ''].filter(Boolean).join(' · ')}</Typography>}
                </Box>
              </ButtonBase>
            ))}
        </Box>
      </Panel>
    </Box>
  )
}
