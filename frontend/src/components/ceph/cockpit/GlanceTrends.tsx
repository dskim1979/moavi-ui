'use client'

import { useMemo, useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { byteRateUnit, osdLatency, trendStateOf } from '@/lib/ceph/overview'
import { insertGaps, mergeHistoryAndLive, seriesFromHistory, seriesFromLive } from '@/lib/ceph/perfSeries'
import type { CephHistory } from '@/lib/orchestrator/client'
import type { CockpitTabProps } from './CephCockpit'
import { PerfChart, SlowestCard, type ChartSeries } from './PerformanceTab'
import { useCephHistory, useCephLastHour } from './hooks/useCephHistory'
import { TrendSlot } from './ui'
import { Detail, Head, Jump } from './GlanceParts'

const metrics = ['iops', 'throughput', 'latency', 'recovery'] as const
export type Metric = (typeof metrics)[number]
type Latency = { t: number; average: number | null; maximum: number | null; step: number }

// Inventory readings have their own timestamps. Never repeat them on the 5 second I/O timeline.
function useLatency(inventory: CockpitTabProps['inventory'], history: CephHistory | null, live: boolean) {
  const [session, setSession] = useState<Latency[]>([])
  const at = inventory.lastOkAt
  if (at !== null && inventory.inventory && session.at(-1)?.t !== at) {
    const sample = osdLatency(inventory.inventory.osds.list)
    setSession([...session, { t: at, step: 120000, average: sample?.avg ?? null, maximum: sample?.max ?? null }].slice(-60))
  }
  return useMemo(() => {
    const buckets = (history?.points ?? []).map(p => ({
      t: p.time * 1000,
      step: (history?.step || 60) * 1000,
      average: p.osd_lat_avg_ms ?? null,
      maximum: p.osd_lat_max_ms ?? null
    }))
    const samples = live ? session.filter(p => p.t >= (session.at(-1)?.t ?? 0) - 3600000) : []
    const points = [...buckets.filter(b => !samples.some(s => s.t >= b.t && s.t < b.t + b.step)), ...samples].sort(
      (a, b) => a.t - b.t
    )
    const rows: Latency[] = []
    for (const p of points) {
      const prev = rows.at(-1)
      if (prev && p.t - prev.t > 2.5 * Math.max(p.step, prev.step))
        rows.push({ ...prev, t: prev.t + 1, average: null, maximum: null })
      rows.push(p)
    }
    return rows
  }, [history, session, live])
}

export default function Trends({
  conn,
  enterprise,
  url,
  inventory,
  live,
  onNavigate,
  metric,
  select
}: CockpitTabProps & { metric: Metric; select: (m: Metric) => void }) {
  const [slow, setSlow] = useState(false)
  const t = useTranslations('cephCockpit')
  const format = useFormatter()
  const range = enterprise ? url.range : 'live'
  const { history, loading, error } = useCephHistory(conn, range, enterprise)
  const lastHour = useCephLastHour(conn, enterprise && range === 'live').history
  const state = trendStateOf(range, history, loading, error)
  const points = useMemo(
    () =>
      range === 'live'
        ? mergeHistoryAndLive(lastHour ? seriesFromHistory(lastHour) : [], seriesFromLive(live.buffer))
        : history
          ? seriesFromHistory(history)
          : [],
    [range, history, lastHour, live.buffer]
  )
  const rows = useMemo(() => insertGaps(points), [points])
  const latency = useLatency(inventory, range === 'live' ? lastHour : history, range === 'live')
  const caption = range === 'live' && lastHour?.points.length ? t('perf.live.captionHistory') : t(`range.${range}`)
  const period = t(`range.${range}`)
  const num = (v: number, digits = 0) => format.number(v, { maximumFractionDigits: digits })
  const rate = byteRateUnit(
    Math.max(0, ...points.map(p => (metric === 'recovery' ? p.recoveryBytes : Math.max(p.readBytes, p.writeBytes))))
  )
  const speed = (v: number) => num(v / rate.divisor, 1) + ' ' + rate.unit
  const ms = (v: number) => num(v, 2) + ' ms'
  const recovery = metric === 'recovery',
    lag = metric === 'latency',
    ops = metric === 'iops'
  const series: ChartSeries[] = [
    {
      key: lag ? 'average' : recovery ? 'recoveryBytes' : ops ? 'readOps' : 'readBytes',
      label: t(lag ? 'glance.average' : recovery ? 'perf.series.recovery' : 'perf.series.read'),
      color: 'var(--ca-line)',
      axis: 'left',
      value: lag ? ms : ops ? v => num(v) : speed
    },
    {
      key: lag ? 'maximum' : recovery ? 'pgsUnclean' : ops ? 'writeOps' : 'writeBytes',
      label: t(lag ? 'glance.max' : recovery ? 'perf.series.unclean' : 'perf.series.write'),
      color: recovery ? 'var(--ca-warn)' : 'var(--ca-line2)',
      axis: recovery ? 'right' : 'left',
      value: lag ? ms : recovery || ops ? v => num(v) : speed,
      dashed: true,
      dash: '5 3',
      bare: recovery
    }
  ]
  const data = lag ? latency : rows
  const enough = lag ? latency.filter(p => p.average !== null || p.maximum !== null).length >= 2 : points.length >= 2
  const idle = recovery && enough && points.every(p => p.recoveryBytes === 0 && p.pgsUnclean === 0)
  const title = t(`glance.${metric}`)
  const latest: Partial<Record<ChartSeries['key'], number | null>> = data.at(-1) ?? {}
  return (
    <section className='ca-card ca-trends' id='ceph-perf'>
      <Head icon='ri-line-chart-line' title={t('glance.trends')}>
        <div className='ca-switch' role='group' aria-label={t('glance.trends')}>
          {metrics.map(m => (
            <button key={m} aria-pressed={m === metric} onClick={() => select(m)}>
              {t(`glance.${m}`)}
            </button>
          ))}
        </div>
      </Head>
      <div className='ca-graph'>
        <TrendSlot state={state} period={period} enough={enough} t={t} height={190}>
          {!enough ? (
            <div className='ca-empty'>{t(lag ? 'glance.collecting' : 'perf.live.waiting')}</div>
          ) : idle ? (
            <div className='ca-empty'>{t('perf.recovery.idle')}</div>
          ) : (
            <>
              <div className='ca-keys'>
                {series.map(s => {
                  const v = latest[s.key]
                  return (
                    <span key={s.key}>
                      <i style={{ background: s.color }} />
                      {s.label} <b>{v == null ? '–' : s.value(v)}</b>
                      {ops ? ' IOPS' : ''}
                    </span>
                  )
                })}
              </div>
              <PerfChart
                rows={data}
                series={series}
                label={t('perf.chartLabel', { title, period })}
                left={
                  lag
                    ? { tick: ms }
                    : ops
                      ? { tick: v => num(v), integer: true }
                      : { tick: speed, divisor: rate.divisor, integer: rate.divisor === 1 }
                }
                right={recovery ? { tick: v => num(v), integer: true } : undefined}
              />
            </>
          )}
        </TrendSlot>
      </div>
      <div className='ca-foot'>
        {caption}
        <Jump onClick={() => setSlow(true)}>{t('glance.slow')}</Jump>
      </div>
      {slow && (
        <Detail title={t('glance.slow')} close={() => setSlow(false)}>
          <SlowestCard
            source={{ range, period, caption, state, points }}
            history={history}
            osds={inventory.inventory?.osds.list ?? []}
            inventory={inventory.inventory}
            onOpen={id => {
              setSlow(false)
              onNavigate({ tab: 'osd', item: { kind: 'osd', id } })
            }}
            onAll={() => {
              setSlow(false)
              onNavigate({ tab: 'osd' })
            }}
            t={t}
          />
        </Detail>
      )}
    </section>
  )
}
