'use client'

// MOAVI DRS 균형 점수 24시간 추이 ('자세히 보기' 안) — 결론·막대·추천 목록은 MoaviDrsOverview
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/drs/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useRef, useState } from 'react'

import { useLocale } from 'next-intl'
import useSWR from 'swr'

import { Box, Skeleton, Typography } from '@mui/material'

import { MOAVI_BLUE } from '../MoaviEnterpriseModule'
import { drsScoreSeries } from './drsModel'

const GREEN = '#1D9E75'
const AMBER = '#EF9F27'
const RED = '#E24B4A'

const TEXT = {
  ko: {
    trend: '균형 점수 24시간', hint: '100점에 가까울수록 고르게 쓰임', trendEmpty: '기록이 아직 없습니다', now: '지금', moves: (n: number) => `이동 ${n}건`,
  },
  en: {
    trend: 'Balance score, 24 h', hint: 'closer to 100 is more even', trendEmpty: 'No history yet', now: 'now', moves: (n: number) => `${n} move${n === 1 ? '' : 's'}`,
  },
}
const useText = () => TEXT[useLocale() === 'en' ? 'en' : 'ko']

const scoreColor = (s: number) => (s >= 80 ? GREEN : s >= 50 ? AMBER : RED)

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

// ── 균형 점수 24시간 ────────────────────────────────────────────────────

/** 상자의 실제 폭 — 그림을 늘리지 않고 폭에 맞춰 그려 글자·선 굵기가 화면 크기와 무관하게 같음 */
function useWidth(initial: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(initial)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w > 0) setWidth(w) })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, width] as const
}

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

  const [boxRef, W] = useWidth(640)
  const H = 150, P = { l: 32, r: 10, t: 10, b: 22 }
  const x = (t: number) => P.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - P.l - P.r)
  const y = (s: number) => P.t + (1 - s / 100) * (H - P.t - P.b)
  const path = series.map((p, i) => `${i ? 'L' : 'M'} ${x(p.t).toFixed(1)} ${y(p.score).toFixed(1)}`).join(' ')
  const last = series.at(-1)

  return (
    <Box sx={card} data-testid='drs-trend'>
      <CardHead icon='ri-line-chart-line' title={L.trend} right={<Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.hint}{moves.length ? ` · ${L.moves(moves.length)}` : ''}</Typography>} />
      <Box sx={{ px: 1, py: 1 }}><Box ref={boxRef}>
        {isLoading ? <Skeleton variant='rounded' height={H} /> : series.length < 2 ? (
          <Box sx={{ height: H, display: 'grid', placeItems: 'center' }}>
            <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>{L.trendEmpty}</Typography>
          </Box>
        ) : (
          <svg viewBox={`0 0 ${W} ${H}`} width='100%' height={H} style={{ display: 'block' }} role='img' aria-label={L.trend}>
            {[100, 80, 50].map(v => (
              <g key={v}>
                <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke={v === 80 ? GREEN : 'currentColor'} strokeOpacity={v === 80 ? 0.5 : 0.1} strokeDasharray={v === 80 ? '3 3' : undefined} />
                <text x={P.l - 6} y={y(v) + 4} textAnchor='end' fontSize='11' fill='currentColor' opacity={0.5}>{v}</text>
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
            <text x={P.l} y={H - 4} fontSize='11' fill='currentColor' opacity={0.55}>−24h</text>
            <text x={W - P.r} y={H - 4} fontSize='11' textAnchor='end' fill='currentColor' opacity={0.7}>{L.now} {Math.round(last!.score)}</text>
          </svg>
        )}
      </Box></Box>
    </Box>
  )
}
