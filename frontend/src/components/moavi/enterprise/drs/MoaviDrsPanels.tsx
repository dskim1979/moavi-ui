'use client'

// MOAVI DRS 균형 점수 24시간 추이 ('자세히 보기' 안) — 결론·막대·추천 목록은 MoaviDrsOverview
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/drs/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useId, useMemo, useRef, useState } from 'react'

import { useLocale, useTranslations } from 'next-intl'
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
const useText = () => TEXT[useLocale() === 'ko' ? 'ko' : 'en']

const scoreColor = (s: number) => (s >= 80 ? GREEN : s >= 50 ? AMBER : RED)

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

export function MoaviDrsTrend({ connectionId, migrations, onHistory, now: nowProp }: {
  connectionId: string
  migrations: Array<{ connection_id: string; status: string; started_at: string; completed_at?: string }>
  onHistory?: () => void
  now?: number
}) {
  const L = useText()
  const gradient = useId()
  const t = useTranslations()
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
  const H = 242, P = { l: 42, r: 36, t: 20, b: 50 }
  const x = (t: number) => P.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - P.l - P.r)
  const y = (s: number) => P.t + (1 - s / 100) * (H - P.t - P.b)
  const path = series.map((p, i) => `${i ? 'L' : 'M'} ${x(p.t).toFixed(1)} ${y(p.score).toFixed(1)}`).join(' ')
  const last = series.at(-1)

  return (
    <section id="drs-trend" tabIndex={-1} className="da-card" data-testid="drs-trend">
      <div className="da-head"><i className="ri-line-chart-line" /><h2>{t('drsOverview.scoreTrend')}</h2>
        <small className="da-end">{L.trend} · {L.hint}</small>
      </div>
      <div className="da-legend da-trend-key">
        <span>{t('drsPage.healthScore')}</span><span>{t('drsPage.historyCompleted')}</span><span>{t('drsPage.historyFailed')}</span>
      </div>
      <Box sx={{ px: 1, py: 1 }}><Box ref={boxRef}>
        {isLoading ? <Skeleton variant='rounded' height={H} /> : series.length < 2 ? (
          <Box sx={{ height: H, display: 'grid', placeItems: 'center' }}>
            <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>{L.trendEmpty}</Typography>
          </Box>
        ) : (
          <svg viewBox={`0 0 ${W} ${H}`} width='100%' height={H} style={{ display: 'block' }} role='img' aria-label={L.trend}>
            <defs><linearGradient id={gradient} x2="0" y2="1">
              <stop stopColor="#4b8ffc" stopOpacity={0.38} /><stop offset="1" stopColor="#4b8ffc" stopOpacity={0.02} />
            </linearGradient></defs>
            {[100, 80, 60, 40, 20, 0].map(v => (
              <g key={v}>
                <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke={v === 80 ? GREEN : 'currentColor'} strokeOpacity={v === 80 ? 0.5 : 0.1} strokeDasharray={v === 80 ? '3 3' : undefined} />
                <text x={P.l - 6} y={y(v) + 4} textAnchor='end' fontSize='11' fill='currentColor' opacity={0.8}>{v}</text>
              </g>
            ))}
            {moves.map((m, i) => (
              <line key={i} x1={x(m.t)} x2={x(m.t)} y1={P.t} y2={H - P.b} stroke={m.ok ? MOAVI_BLUE : RED} strokeOpacity={0.35} />
            ))}
            <path d={`${path} L ${x(last!.t).toFixed(1)} ${H - P.b} L ${x(series[0].t).toFixed(1)} ${H - P.b} Z`} fill={`url(#${gradient})`} />
            <path d={path} fill='none' stroke={MOAVI_BLUE} strokeWidth={2.5} />
            {moves.map((m, i) => (
              <circle key={`c${i}`} cx={x(m.t)} cy={H - P.b + 10} r={4} fill={m.ok ? MOAVI_BLUE : RED} />
            ))}
            <circle cx={x(last!.t)} cy={y(last!.score)} r={3.5} fill={scoreColor(last!.score)} />
            {(W > 430 ? [24, 18, 12, 6] : [24, 12]).map(n =>
              <text key={n} x={x(t1 - n / 24 * (t1 - t0))} y={H - 10} textAnchor="middle" fontSize="12" fill="currentColor">
                {t('drsOverview.hours', { n })}
              </text>)}
            <text x={W - P.r} y={H - 10} fontSize='11' textAnchor='end' fill='currentColor' opacity={0.7}>{L.now} {Math.round(last!.score)}</text>
          </svg>
        )}
      </Box></Box>
      <div className="da-inline da-trend-foot">
        <small>{t('drsOverview.baseline')}</small>
        <button className="da-link" onClick={onHistory}>{t('drsOverview.historyLink', { n: moves.length })}</button>
      </div>
    </section>
  )
}
