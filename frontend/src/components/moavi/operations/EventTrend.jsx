'use client'

import { useLocale, useTranslations } from 'next-intl'
import { useId, useMemo } from 'react'
import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts'
import { Box } from '@mui/material'
import ChartContainer from '@/components/ChartContainer'
import { Panel, clockOptions } from './Overview'


export function eventBuckets(rows, hours, now) {
  const step = (hours === 6 ? 15 : 5) * 60000
  const start = now - hours * 3600000
  const buckets = Array.from({ length: (hours * 3600000) / step }, (_, i) => ({
    from: start + i * step,
    to: start + (i + 1) * step,
    total: 0,
    error: 0,
    warning: 0
  }))
  for (const row of rows) {
    const bucket = buckets[Math.floor((Date.parse(row.ts) - start) / step)]
    if (!bucket) continue
    bucket.total++
    if (row.level === 'error' || row.level === 'warning') bucket[row.level]++
  }
  return buckets
}

export default function EventTrend({ rows, now, hours, setHours, slot, setSlot }) {
  const t = useTranslations()
  const locale = useLocale()
  const id = useId()
  const data = useMemo(() => eventBuckets(rows, hours, now), [rows, hours, now])
  const time = ms =>
    new Date(ms).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', ...clockOptions(locale) })
  const select = b => setSlot(slot?.from === b.from ? null : b)
  const labels = [t('common.total'), t('opsOverview.withErrors'), t('opsOverview.withWarnings')]
  const colors = ['var(--blue)', 'var(--red)', 'var(--amber)']
  const describe = b =>
    time(b.from) +
    ' – ' +
    time(b.to) +
    ' · ' +
    [t('common.total'), t('eventsPage.levelError'), t('eventsPage.levelWarning')]
      .map((text, i) => text + ' ' + [b.total, b.error, b.warning][i])
      .join(' · ')
  return (
    <Panel
      icon='ri-line-chart-line'
      title={t('opsOverview.trend')}
      extra={
        <>
          <small style={{ marginLeft: 0 }}>
            {t('opsOverview.minutes', { step: hours === 6 ? 15 : 5, count: data.reduce((sum, b) => sum + b.total, 0) })}
          </small>
          <div className='ops-segments'>
            {[6, 1].map(n => (
              <button
                key={n}
                aria-pressed={hours === n}
                onClick={() => {
                  setHours(n)
                  setSlot(null)
                }}
              >
                {t('opsOverview.hours', { hours: n })}
              </button>
            ))}
          </div>
        </>
      }
    >
      <ChartContainer height={143} sx={{ mt: 1.5 }}>
        <AreaChart data={data} margin={{ left: 14, right: 32, top: 16, bottom: 5 }}>
          <defs>
            <linearGradient id={id} x2='0' y2='1'>
              <stop stopColor='var(--blue)' stopOpacity={0.34} />
              <stop offset='1' stopColor='var(--blue)' stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke='var(--line)' strokeDasharray='4 4' />
          <XAxis
            dataKey='from'
            tickFormatter={time}
            tick={{ fontSize: 11, fill: 'var(--muted)' }}
            axisLine={false}
            tickLine={false}
            minTickGap={24}
          />
          <YAxis
            allowDecimals={false}
            width={38}
            tick={{ fontSize: 11, fill: 'var(--muted)' }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            cursor={false}
            content={({ payload }) =>
              payload?.[0] && (
                <Box sx={{ bgcolor: 'background.paper', boxShadow: 2, p: 1, borderRadius: 1 }}>
                  {describe(payload[0].payload)}
                </Box>
              )
            }
          />
          <Area
            dataKey='total'
            stroke='var(--blue)'
            fillOpacity={1}
            strokeWidth={2.5}
            fill={'url(#' + id + ')'}
            isAnimationActive={false}
            activeDot={false}
            dot={({ cx, cy, payload: b }) => (
              <g
                role='button'
                key={b.from}
                tabIndex={0}
                aria-label={describe(b)}
                aria-pressed={slot?.from === b.from}
                style={{ cursor: 'pointer' }}
                onClick={() => select(b)}
                onKeyDown={e => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault()
                    select(b)
                  }
                }}
              >
                <circle cx={cx} cy={cy} r={10} fill='transparent' />
                <circle
                  cx={cx}
                  cy={cy}
                  r={slot?.from === b.from ? 7 : b.error || b.warning ? 5 : 3.5}
                  stroke='var(--paper)'
                  strokeWidth={1.5}
                  fill={colors[b.error ? 1 : b.warning ? 2 : 0]}
                />
              </g>
            )}
          />
        </AreaChart>
      </ChartContainer>
      <Box sx={{ display: 'flex', justifyContent: 'center', gap: 2, py: 1 }}>
        {labels.map((label, i) => (
          <small key={label}>
            <span style={{ color: colors[i] }}>■ </span>
            {label}
          </small>
        ))}
      </Box>
    </Panel>
  )
}
