'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import useSWR from 'swr'
import { Skeleton } from '@mui/material'

import { computeDrsHealthScore } from '@/lib/utils/drs-health'
import { DrsScoreInfo } from './DrsInfo'
import { drsScoreSeries, type DrsClusterIn } from './drsModel'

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

const DAY = 86_400_000
const INTERVAL = 300_000

export function MoaviDrsTrend({ connectionId, cluster, migrations, onHistory, now: nowProp }: {
  connectionId: string
  cluster: DrsClusterIn & { collected_at?: string }
  migrations?: Array<{ connection_id: string; status: string; started_at: string; completed_at?: string; vm_name?: string }>
  onHistory: () => void
  now?: number
}) {
  const gradient = useId()
  const t = useTranslations('drsTrend')
  const common = useTranslations()
  const format = useFormatter()
  const [info, setInfo] = useState(false)
  const [cursor, setCursor] = useState<number | null>(null)
  const [now, setNow] = useState(() => nowProp ?? Date.now())
  useEffect(() => {
    if (nowProp != null) return
    const timer = setInterval(() => setNow(Date.now()), INTERVAL)
    return () => clearInterval(timer)
  }, [nowProp])
  const start = now - DAY
  const from = new Date(Math.floor(start / INTERVAL) * INTERVAL).toISOString()
  const { data, isLoading, error } = useSWR<Parameters<typeof drsScoreSeries>[0]>(
    connectionId ? `/api/v1/orchestrator/metrics/${encodeURIComponent(connectionId)}/history?from=${encodeURIComponent(from)}` : null,
    historyFetcher, { revalidateOnFocus: false, keepPreviousData: true },
  )
  const series = useMemo(() => drsScoreSeries(Array.isArray(data) ? data : [])
    .filter(p => p.t >= start && p.t <= now), [data, start, now])
  const last = series.at(-1)
  const moves = (migrations || []).filter(m => m.connection_id === connectionId && ['completed', 'failed'].includes(m.status))
    .map(m => ({ t: Date.parse(m.completed_at || m.started_at), name: m.vm_name, ok: m.status === 'completed' }))
    .filter(m => m.t >= start && m.t <= now)
  const done = moves.filter(m => m.ok).length
  const score = cluster.summary ? computeDrsHealthScore(cluster.summary, cluster.nodes).score : null
  const collected = Date.parse(cluster.collected_at || '')

  const clock = (time: number) => format.dateTime(time, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const stamp = (time: number) => format.dateTime(time, {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  })
  const [boxRef, W] = useWidth(640)
  const H = 161, P = { l: 39, r: 24, t: 10, b: 42 }
  const x = (time: number) => P.l + (time - start) / DAY * (W - P.l - P.r)
  const y = (s: number) => P.t + (1 - s / 100) * (H - P.t - P.b)
  const path = series.map((p, i) => `${i ? 'L' : 'M'} ${x(p.t).toFixed(1)} ${y(p.score).toFixed(1)}`).join(' ')
  const ticks = W > 710 ? 8 : W > 390 ? 4 : 2
  const point = cursor == null ? undefined : series[cursor]
  const title = common('drsOverview.scoreTrend')

  return <section id="drs-trend" tabIndex={-1} data-testid="drs-trend">
    <div className="da-head">
      <i className="ri-line-chart-line" /><h3>{title}</h3>
      <small>{t(migrations && migrations.length >= 200 ? 'limited' : 'period')}</small>
      <div className="da-end da-trend-key">
        <span>{t('baseline')}</span>
        <span>{t('done', { n: migrations ? done : '—' })}</span>
        <span>{t('failed', { n: migrations ? moves.length - done : '—' })}</span>
        <button className="da-link" onClick={onHistory}><i className="ri-history-line" />{common('drsOverview.history')}</button>
      </div>
    </div>
    <div className="da-trend-body">
      <div className="da-score">
        <small>{t('current')}</small>
        <strong>{score ?? '—'} <small>/ {t('points', { n: 100 })}</small></strong>
        {score == null ? <small>{common('drsDetail.missing')}</small> : <>
          <b style={{ color: score >= 85 ? 'var(--teal)' : score >= 60 ? 'var(--amber)' : 'var(--red)' }}>
            {common(score >= 85 ? 'drsPage.balanced' : score >= 60 ? 'drsPage.toOptimize' : 'drsPage.unbalanced')}
          </b>
          <button className="da-link" onClick={() => setInfo(true)}><i className="ri-information-line" />{common('drsDetail.scoreInfo')}</button>
        </>}
      </div>
      <div ref={boxRef} className="da-plot">
        {isLoading && !data ? <Skeleton variant="rounded" height={H} /> : error || !Array.isArray(data) ?
          <small role="alert">{t('error')}</small> : !last || series.length < 2 ? <small>{t('empty')}</small> : <>
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="group" aria-label={title}
            onPointerLeave={() => setCursor(null)}
            onPointerMove={e => {
              const left = e.currentTarget.getBoundingClientRect().left
              const pos = e.clientX - left
              setCursor(series.reduce((best, p, i) => Math.abs(x(p.t) - pos) < Math.abs(x(series[best].t) - pos) ? i : best, 0))
            }}>
            <defs><linearGradient id={gradient} x2="0" y2="1">
              <stop stopColor="#4b8ffc" stopOpacity={0.38} /><stop offset="1" stopColor="#4b8ffc" stopOpacity={0.02} />
            </linearGradient></defs>
            {[100, 80, 60, 40, 20, 0].map(v => <g key={v}>
              <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke={v === 80 ? 'currentColor' : 'var(--edge)'} strokeDasharray={v === 80 ? '5 5' : undefined} />
              <text x={P.l - 10} y={y(v) + 4} textAnchor="end">{v}</text>
            </g>)}
            <path d={`${path} L ${x(last.t)} ${y(0)} L ${x(series[0].t)} ${y(0)} Z`} fill={`url(#${gradient})`} />
            <path d={path} fill="none" stroke="var(--blue)" strokeWidth={2.6} strokeLinejoin="round" />
            <circle cx={x(last.t)} cy={y(last.score)} r={8} fill="var(--blue)" opacity=".22" />
            <circle cx={x(last.t)} cy={y(last.score)} r={5} fill="var(--blue)" stroke="var(--paper)" strokeWidth={2} />
            {Array.from({ length: ticks + 1 }, (_, i) => {
              const time = start + DAY * i / ticks
              return <text key={i} x={x(time)} y={H - 6} textAnchor="middle">
                {i === ticks ? t('now') : (i === 0 && W > 390 ? t('yesterday') + ' ' : '') + clock(time)}
              </text>
            })}
            {moves.map((m, i) => {
              const label = [stamp(m.t), m.name, common(m.ok ? 'drsPage.historyStatusCompleted' : 'drsPage.historyStatusFailed')].filter(Boolean).join(' · ')
              return <g key={i} transform={`translate(${x(m.t)} ${H - P.b + 11})`}
                role="button" tabIndex={0} aria-label={label} onClick={onHistory}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onHistory() } }}
                style={{ cursor: 'pointer', color: m.ok ? 'var(--teal)' : 'var(--red)' }}>
                <title>{label}</title>
                <path d={`M0 0V${P.t - H + P.b - 11}`} stroke="currentColor" opacity=".4" strokeDasharray="3 4" />
                <circle r="10" fill="transparent" />
                {m.ok ? <circle r="4" fill="currentColor" /> : <path d="M0 -6L6 0 0 6 -6 0Z" fill="currentColor" />}
              </g>
            })}
            {point && <circle cx={x(point.t)} cy={y(point.score)} r="5" fill="var(--blue)" />}
          </svg>
          <input className="da-sr" type="range" aria-label={title} min={0} max={series.length - 1}
            value={point ? cursor! : series.length - 1}
            aria-valuetext={stamp((point ?? last).t) + ' · ' + t('points', { n: (point ?? last).score })}
            onFocus={() => setCursor(series.length - 1)} onBlur={() => setCursor(null)}
            onChange={e => setCursor(Number(e.target.value))} />
          {point && <output style={{ left: Math.max(82, Math.min(W - 82, x(point.t))) }}>{stamp(point.t)} · {t('points', { n: point.score })}</output>}
        </>}
      </div>
    </div>
    {last && last.t !== collected && <div className="da-inline">
      {Number.isFinite(collected) && <small>{t('latest', { time: stamp(collected) })}</small>}
      <small>{t('history', { time: stamp(last.t) })} · {t('points', { n: last.score })}</small>
    </div>}
    {info && <DrsScoreInfo cluster={cluster} close={() => setInfo(false)} trend={() => document.getElementById('drs-trend')?.focus()} />}
  </section>
}
