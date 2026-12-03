'use client'

// MOAVI DRS 부하 현황 조각 — 상태 줄(균형 눈금·자동화 수준·숫자), 권고 목록(골라서 적용), 균형 점수 24시간 추이
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/drs/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState } from 'react'

import { useLocale } from 'next-intl'
import useSWR from 'swr'

import { Box, Button, Checkbox, CircularProgress, Skeleton, Tooltip, Typography, alpha } from '@mui/material'

import { MOAVI_BLUE } from '../MoaviEnterpriseModule'
import { drsScoreSeries } from './drsModel'

export type DrsMode = 'manual' | 'partial' | 'automatic'

const GREEN = '#1D9E75'
const AMBER = '#EF9F27'
const RED = '#E24B4A'

const TEXT = {
  ko: {
    balance: '클러스터 균형', ifApplied: '권고 적용 시', estimate: '지금 사용량으로 옮겨 본 추정치', bad: '불균형', good: '균형', noRecs: '권고 없음',
    mode: '자동화 수준', modes: { manual: '수동', partial: '반자동', automatic: '자동' } as Record<DrsMode, string>,
    modeHint: { manual: '권고만 만들고 이동은 사람이', partial: '권고를 승인하면 이동', automatic: '권고대로 바로 이동' } as Record<DrsMode, string>,
    threshold: (v: number) => `불균형 기준 ${v}%p`, inherited: '전체 설정을 따름', saving: '저장 중…',
    pending: '대기 권고', running: '진행 중 이동', cpuSpread: 'CPU 편차', memSpread: '메모리 편차',
    recs: '이동 권고', apply: (n: number) => `선택 ${n}건 적용`, all: '모두 보기', vmPath: 'VM · 경로', effect: '효과', prio: '우선',
    prioText: { low: '낮음', medium: '보통', high: '높음', critical: '긴급' } as Record<string, string>,
    effectText: (v: number) => `편차 ${v > 0 ? '+' : ''}${v.toFixed(0)}%p`, noneRecs: '지금은 옮길 VM 이 없습니다 — 균형이 잘 맞습니다',
    trend: '균형 점수 24시간', trendEmpty: '기록이 아직 없습니다', now: '지금', moves: (n: number) => `이동 ${n}건`, ok: '성공', fail: '실패',
  },
  en: {
    balance: 'Cluster balance', ifApplied: 'If applied', estimate: 'estimated from current usage', bad: 'Unbalanced', good: 'Balanced', noRecs: 'no recommendations',
    mode: 'Automation level', modes: { manual: 'Manual', partial: 'Partial', automatic: 'Automatic' } as Record<DrsMode, string>,
    modeHint: { manual: 'recommend only, people move', partial: 'move once approved', automatic: 'move right away' } as Record<DrsMode, string>,
    threshold: (v: number) => `imbalance threshold ${v}%p`, inherited: 'follows the global setting', saving: 'Saving…',
    pending: 'Pending', running: 'Migrating', cpuSpread: 'CPU spread', memSpread: 'Memory spread',
    recs: 'Recommendations', apply: (n: number) => `Apply ${n} selected`, all: 'View all', vmPath: 'VM · route', effect: 'Effect', prio: 'Priority',
    prioText: { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' } as Record<string, string>,
    effectText: (v: number) => `spread ${v > 0 ? '+' : ''}${v.toFixed(0)}%p`, noneRecs: 'Nothing to move — the cluster is balanced',
    trend: 'Balance score, 24 h', trendEmpty: 'No history yet', now: 'now', moves: (n: number) => `${n} move${n === 1 ? '' : 's'}`, ok: 'done', fail: 'failed',
  },
}
const useText = () => TEXT[useLocale() === 'en' ? 'en' : 'ko']

const scoreColor = (s: number) => (s >= 80 ? GREEN : s >= 50 ? AMBER : RED)
const PRIO_COLOR: Record<string, string> = { critical: RED, high: RED, medium: AMBER, low: '#888780' }

const card = { border: 1, borderColor: 'divider', borderRadius: 3, bgcolor: 'background.paper', overflow: 'hidden' } as const

function CardHead({ icon, title, right }: { icon: string; title: string; right?: React.ReactNode }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 1.25, borderBottom: 1, borderColor: 'divider' }}>
      <i className={icon} style={{ fontSize: 18, color: MOAVI_BLUE }} aria-hidden='true' />
      <Typography sx={{ fontWeight: 600, fontSize: '0.9rem' }}>{title}</Typography>
      {right && <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1 }}>{right}</Box>}
    </Box>
  )
}

// ── 상태 줄 ────────────────────────────────────────────────────────────

function Kpi({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <Box>
      <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{label}</Typography>
      <Typography sx={{ fontSize: '1.15rem', fontWeight: 700, color: color || 'text.primary', fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
    </Box>
  )
}

export interface MoaviDrsStatusProps {
  scoreBefore: number
  scoreAfter: number
  applied: number
  mode: DrsMode
  /** 이 클러스터 설정이 없어 전체 설정을 따르는 중 */
  inherited?: boolean
  onModeChange?: (mode: DrsMode) => void
  saving?: boolean
  threshold?: number
  pending: number
  running: number
  memSpread: number
  cpuSpread: number
}

export function MoaviDrsStatus(p: MoaviDrsStatusProps) {
  const L = useText()
  const before = Math.round(p.scoreBefore)
  const after = Math.round(p.scoreAfter)

  return (
    <Box sx={{ ...card, display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1.4fr 1fr 1fr' } }} data-testid='drs-status'>
      {/* 균형 눈금 */}
      <Box sx={{ px: 2, py: 1.5 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
          <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.balance}</Typography>
          <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{p.applied ? L.ifApplied : L.noRecs}</Typography>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, my: 0.25 }}>
          <Typography sx={{ fontSize: '1.7rem', fontWeight: 700, color: scoreColor(before), lineHeight: 1.2 }} data-testid='drs-score'>{before}</Typography>
          <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>/ 100</Typography>
          {p.applied > 0 && after !== before && (
            <Tooltip title={L.estimate} arrow>
              <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
                <i className='ri-arrow-right-line' style={{ fontSize: 16, opacity: 0.6 }} aria-hidden='true' />
                <Typography sx={{ fontSize: '1.7rem', fontWeight: 700, color: scoreColor(after), lineHeight: 1.2 }} data-testid='drs-score-after'>{after}</Typography>
              </Box>
            </Tooltip>
          )}
        </Box>
        <Box sx={{ position: 'relative', height: 8, borderRadius: 4, mt: 1, background: `linear-gradient(90deg, ${RED}, ${AMBER} 45%, ${GREEN} 78%)` }}>
          <Box sx={{ position: 'absolute', left: `calc(${before}% - 1.5px)`, top: -4, width: 3, height: 16, borderRadius: 1, bgcolor: 'text.primary' }} />
          {p.applied > 0 && after !== before && (
            <Box sx={{ position: 'absolute', left: `calc(${after}% - 1.5px)`, top: -4, width: 3, height: 16, borderRadius: 1, border: `1.5px dashed ${MOAVI_BLUE}` }} />
          )}
        </Box>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 0.5 }}>
          <Typography sx={{ fontSize: '0.66rem', color: 'text.disabled' }}>{L.bad}</Typography>
          <Typography sx={{ fontSize: '0.66rem', color: 'text.disabled' }}>{L.good}</Typography>
        </Box>
      </Box>

      {/* 자동화 수준 */}
      <Box sx={{ px: 2, py: 1.5, borderLeft: { md: 1 }, borderTop: { xs: 1, md: 0 }, borderColor: { xs: 'divider', md: 'divider' } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.mode}</Typography>
          {p.saving && <CircularProgress size={11} />}
        </Box>
        <Box role='radiogroup' aria-label={L.mode} sx={{ display: 'flex', mt: 0.75, border: 1, borderColor: 'divider', borderRadius: 1.5, overflow: 'hidden' }}>
          {(['manual', 'partial', 'automatic'] as DrsMode[]).map(m => {
            const on = p.mode === m
            return (
              <Box
                key={m}
                component='button'
                type='button'
                role='radio'
                aria-checked={on}
                disabled={!p.onModeChange || p.saving}
                onClick={() => !on && p.onModeChange?.(m)}
                sx={{
                  flex: 1, py: 0.6, font: 'inherit', fontSize: '0.78rem', border: 0, cursor: p.onModeChange ? 'pointer' : 'default',
                  bgcolor: on ? MOAVI_BLUE : 'transparent', color: on ? '#fff' : 'text.secondary', fontWeight: on ? 600 : 400,
                  '&:not(:first-of-type)': { borderLeft: 1, borderColor: 'divider' },
                  '&:hover': on || !p.onModeChange ? {} : { bgcolor: 'action.hover' },
                }}
              >
                {L.modes[m]}
              </Box>
            )
          })}
        </Box>
        <Typography sx={{ fontSize: '0.7rem', color: 'text.secondary', mt: 0.75 }}>
          {L.modeHint[p.mode]}{p.inherited ? ` · ${L.inherited}` : ''}{p.threshold ? ` · ${L.threshold(p.threshold)}` : ''}
        </Typography>
      </Box>

      {/* 숫자 */}
      <Box sx={{ px: 2, py: 1.5, borderLeft: { md: 1 }, borderTop: { xs: 1, md: 0 }, borderColor: 'divider', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
        <Kpi label={L.pending} value={String(p.pending)} color={p.pending ? AMBER : undefined} />
        <Kpi label={L.running} value={String(p.running)} color={p.running ? MOAVI_BLUE : undefined} />
        <Kpi label={L.cpuSpread} value={`${p.cpuSpread.toFixed(0)}%p`} color={p.cpuSpread > 20 ? RED : undefined} />
        <Kpi label={L.memSpread} value={`${p.memSpread.toFixed(0)}%p`} color={p.memSpread > 20 ? RED : undefined} />
      </Box>
    </Box>
  )
}

// ── 권고 목록 ──────────────────────────────────────────────────────────

export interface DrsRecRow {
  id: string
  vmid: number
  vm_name?: string
  source_node: string
  target_node: string
  priority?: string | number
  effect: number | null
  note?: string
}

export function MoaviDrsRecList({ recs, onApply, onOpen, onShowAll, busy, max = 6 }: {
  recs: DrsRecRow[]
  onApply?: (ids: string[]) => void
  onOpen?: (id: string) => void
  onShowAll?: () => void
  busy?: boolean
  max?: number
}) {
  const L = useText()
  const ids = recs.map(r => r.id).join(',')
  // 목록이 바뀌면 (권고가 새로 오거나 빠지면) 전부 고른 상태로 — 그리는 중에 맞춤 (effect 로 한 번 더 그리지 않게)
  const [sel, setSel] = useState<{ ids: string; picked: Set<string> }>(() => ({ ids, picked: new Set(recs.map(r => r.id)) }))
  if (sel.ids !== ids) setSel({ ids, picked: new Set(ids ? ids.split(',') : []) })
  const picked = sel.ids === ids ? sel.picked : new Set(ids ? ids.split(',') : [])
  const setPicked = (f: (prev: Set<string>) => Set<string>) => setSel(prev => ({ ids: prev.ids, picked: f(prev.picked) }))
  const shown = recs.slice(0, max)
  const chosen = recs.filter(r => picked.has(r.id)).map(r => r.id)

  return (
    <Box sx={card} data-testid='drs-rec-list'>
      <CardHead
        icon='ri-list-check-3'
        title={`${L.recs} ${recs.length}`}
        right={<>
          {onShowAll && recs.length > max && <Button size='small' onClick={onShowAll} sx={{ textTransform: 'none' }}>{L.all}</Button>}
          {onApply && recs.length > 0 && (
            <Button
              size='small' variant='contained' disableElevation disabled={busy || chosen.length === 0}
              startIcon={busy ? <CircularProgress size={14} color='inherit' /> : <i className='ri-play-line' />}
              onClick={() => onApply(chosen)}
              sx={{ textTransform: 'none', bgcolor: MOAVI_BLUE }}
            >
              {L.apply(chosen.length)}
            </Button>
          )}
        </>}
      />
      {recs.length === 0 ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 2.5, color: 'text.secondary' }}>
          <i className='ri-checkbox-circle-line' style={{ fontSize: 18, color: GREEN }} aria-hidden='true' />
          <Typography sx={{ fontSize: '0.82rem' }}>{L.noneRecs}</Typography>
        </Box>
      ) : (
        <Box component='table' sx={{ width: '100%', borderCollapse: 'collapse', '& td, & th': { px: 1, py: 0.75, fontSize: '0.78rem', borderTop: 1, borderColor: 'divider', textAlign: 'left' }, '& th': { borderTop: 0, fontSize: '0.7rem', fontWeight: 500, color: 'text.secondary' } }}>
          <thead>
            <tr>
              <th style={{ width: 36 }} />
              <th>{L.vmPath}</th>
              <th style={{ width: 96 }}>{L.effect}</th>
              <th style={{ width: 64 }}>{L.prio}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(r => {
              const prio = typeof r.priority === 'number' ? (['low', 'medium', 'high', 'critical'][r.priority] || 'low') : (r.priority || 'low')
              const pc = PRIO_COLOR[prio] || PRIO_COLOR.low
              return (
                <Box component='tr' key={r.id} sx={{ '&:hover': { bgcolor: 'action.hover' } }}>
                  <td>
                    <Checkbox
                      size='small' sx={{ p: 0.25 }} checked={picked.has(r.id)}
                      inputProps={{ 'aria-label': `${r.vm_name || r.vmid}` }}
                      onChange={() => setPicked(prev => { const n = new Set(prev); n.has(r.id) ? n.delete(r.id) : n.add(r.id); return n })}
                    />
                  </td>
                  <Box component='td' onClick={onOpen ? () => onOpen(r.id) : undefined} sx={{ cursor: onOpen ? 'pointer' : 'default' }}>
                    <Box component='span' sx={{ fontWeight: 600 }}>{r.vm_name || r.vmid}</Box>
                    <Box component='span' sx={{ color: 'text.secondary' }}> {r.source_node} → {r.target_node}</Box>
                    {r.note && <Box component='span' sx={{ color: AMBER }}> · {r.note}</Box>}
                  </Box>
                  <Box component='td' sx={{ color: r.effect !== null && r.effect < 0 ? GREEN : 'text.secondary', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                    {r.effect === null ? '—' : L.effectText(r.effect)}
                  </Box>
                  <td>
                    <Box component='span' sx={{ fontSize: '0.68rem', fontWeight: 600, px: 0.9, py: 0.2, borderRadius: 5, color: pc, bgcolor: alpha(pc, 0.13), whiteSpace: 'nowrap' }}>
                      {L.prioText[prio] || prio}
                    </Box>
                  </td>
                </Box>
              )
            })}
          </tbody>
        </Box>
      )}
    </Box>
  )
}

// ── 균형 점수 24시간 ────────────────────────────────────────────────────

const historyFetcher = async (url: string) => {
  const r = await fetch(url)
  if (!r.ok) throw new Error(String(r.status))
  return r.json()
}

export function MoaviDrsTrend({ connectionId, migrations, now: nowProp }: {
  connectionId: string
  migrations: Array<{ connection_id: string; status: string; started_at: string; completed_at?: string }>
  now?: number
}) {
  const L = useText()
  // 5분 단위로 맞춘 시작 시각 — 매번 새 주소가 되어 다시 받지 않게
  const [now] = useState(() => nowProp ?? Date.now())
  const from = useMemo(() => new Date(Math.floor((now - 24 * 3600_000) / 300_000) * 300_000).toISOString(), [now])
  const { data, isLoading } = useSWR<any[]>(
    connectionId ? `/api/v1/orchestrator/metrics/${encodeURIComponent(connectionId)}/history?from=${encodeURIComponent(from)}` : null,
    historyFetcher, { refreshInterval: 300_000, revalidateOnFocus: false },
  )
  const series = useMemo(() => drsScoreSeries(Array.isArray(data) ? data : []), [data])
  const t0 = Date.parse(from)
  const t1 = Math.max(now, series.at(-1)?.t ?? now)
  const moves = migrations.filter(m => m.connection_id === connectionId && m.status !== 'running')
    .map(m => ({ t: Date.parse(m.completed_at || m.started_at), ok: m.status === 'completed' }))
    .filter(m => Number.isFinite(m.t) && m.t >= t0)

  const W = 320, H = 110, P = { l: 26, r: 8, t: 10, b: 20 }
  const x = (t: number) => P.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - P.l - P.r)
  const y = (s: number) => P.t + (1 - s / 100) * (H - P.t - P.b)
  const path = series.map((p, i) => `${i ? 'L' : 'M'} ${x(p.t).toFixed(1)} ${y(p.score).toFixed(1)}`).join(' ')
  const last = series.at(-1)

  return (
    <Box sx={card} data-testid='drs-trend'>
      <CardHead icon='ri-line-chart-line' title={L.trend} right={moves.length ? <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.moves(moves.length)}</Typography> : undefined} />
      <Box sx={{ px: 1, py: 1 }}>
        {isLoading ? <Skeleton variant='rounded' height={H} /> : series.length < 2 ? (
          <Box sx={{ height: H, display: 'grid', placeItems: 'center' }}>
            <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>{L.trendEmpty}</Typography>
          </Box>
        ) : (
          <svg viewBox={`0 0 ${W} ${H}`} width='100%' style={{ display: 'block' }} role='img' aria-label={L.trend}>
            {[100, 80, 50].map(v => (
              <g key={v}>
                <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke={v === 80 ? GREEN : 'currentColor'} strokeOpacity={v === 80 ? 0.5 : 0.1} strokeDasharray={v === 80 ? '3 3' : undefined} />
                <text x={P.l - 4} y={y(v) + 3} textAnchor='end' fontSize='9' fill='currentColor' opacity={0.5}>{v}</text>
              </g>
            ))}
            {moves.map((m, i) => (
              <line key={i} x1={x(m.t)} x2={x(m.t)} y1={P.t} y2={H - P.b} stroke={m.ok ? MOAVI_BLUE : RED} strokeOpacity={0.35} />
            ))}
            <path d={`${path} L ${x(last!.t).toFixed(1)} ${H - P.b} L ${x(series[0].t).toFixed(1)} ${H - P.b} Z`} fill={MOAVI_BLUE} fillOpacity={0.07} />
            <path d={path} fill='none' stroke={MOAVI_BLUE} strokeWidth={1.75} />
            {moves.map((m, i) => (
              <circle key={`c${i}`} cx={x(m.t)} cy={H - P.b} r={3} fill={m.ok ? MOAVI_BLUE : RED} />
            ))}
            <circle cx={x(last!.t)} cy={y(last!.score)} r={3.5} fill={scoreColor(last!.score)} />
            <text x={P.l} y={H - 4} fontSize='9' fill='currentColor' opacity={0.55}>−24h</text>
            <text x={W - P.r} y={H - 4} fontSize='9' textAnchor='end' fill='currentColor' opacity={0.7}>{L.now} {Math.round(last!.score)}</text>
          </svg>
        )}
      </Box>
    </Box>
  )
}
