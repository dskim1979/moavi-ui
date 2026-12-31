'use client'

import { useMemo, useState } from 'react'
import {
  Box,
  Skeleton,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  useTheme,
} from '@mui/material'
import { useLocale, useTranslations } from 'next-intl'
import { XAxis, YAxis, Tooltip as RTooltip, CartesianGrid, ReferenceArea, ReferenceLine, ComposedChart, Line, Area } from 'recharts'
import ChartContainer from '@/components/ChartContainer'

import { getDateLocale } from '@/lib/i18n/date'
import type { ResourceTrend } from '../types'
import { COLORS } from '../constants'
import { HISTORY_WINDOW_DAYS, effectiveWindow, isHistoryWindowDays, isWindowUseful, type HistoryWindowDays } from '../algorithms/historyWindow'
import { EmptyState, SectionCard } from './cockpit/ui'

export default function ProjectionChart({ data, loading, period, windowDays, availableDays, onWindowDaysChange, compact, children }: {
  compact?: boolean
  children?: React.ReactNode
  data: ResourceTrend[]
  loading?: boolean
  period?: { start: string | null; end: string | null; daysCount: number } | null
  windowDays?: HistoryWindowDays
  // Days of history the overview returned, before the window is applied
  availableDays?: number
  onWindowDaysChange?: (days: HistoryWindowDays) => void
}) {
  const theme = useTheme()
  const t = useTranslations()
  const dateLocale = getDateLocale(useLocale())
  const [selectedResource, setSelectedResource] = useState<'all' | 'cpu' | 'ram' | 'storage'>('all')

  const historicalCount = Math.max(0, data.length - 30)
  // Date labels repeat when the history covers a full year. Anchor the marker by index.
  const points = useMemo(() => data.map((point, index) => ({ ...point, index })), [data])
  const series = [
    { key: 'cpu', name: 'CPU', projection: t('resources.cpuProjected') },
    { key: 'ram', name: 'RAM', projection: t('resources.ramProjected') },
    { key: 'storage', name: t('resources.storageLabel'), projection: t('resources.storageProjected') },
  ] as const
  const historyDays = availableDays ?? Number.POSITIVE_INFINITY
  const shortHistory = HISTORY_WINDOW_DAYS.some(days => !isWindowUseful(days, historyDays))

  const formatPeriod = () => {
    if (!period || !period.start || !period.end) return ''
    const startDate = new Date(period.start)
    const endDate = new Date(period.end)
    const formatOptions: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }
    return `${startDate.toLocaleDateString(dateLocale, formatOptions)} → ${endDate.toLocaleDateString(dateLocale, formatOptions)}`
  }

  // MOAVI: same card header as the rest of the page; the window choice sits in it.
  const windowChoice = windowDays !== undefined && onWindowDaysChange && (
    <ToggleButtonGroup
      value={effectiveWindow(windowDays, historyDays)}
      exclusive
      onChange={(_, v) => { if (isHistoryWindowDays(v)) onWindowDaysChange(v) }}
      size="small"
      aria-label={t('resources.historyWindow')}
      title={shortHistory ? t('resources.historyAvailable', { days: availableDays ?? 0 }) : t('resources.historyWindow')}
      sx={{ height: 26 }}
    >
      {HISTORY_WINDOW_DAYS.map(days => (
        <ToggleButton key={days} value={days} disabled={!isWindowUseful(days, historyDays)} sx={{ px: 1.25, py: 0, textTransform: 'none', fontSize: 12 }}>{`${days}${t('resources.daysUnit')}`}</ToggleButton>
      ))}
    </ToggleButtonGroup>
  )

  return (
    <SectionCard
      icon="ri-line-chart-line"
      title={t('resources.evolutionProjections')}
      action={windowChoice}
      flush
    >
      {loading ? <Skeleton variant="rectangular" height={220} /> : !data.length ? (
        <EmptyState icon="ri-line-chart-line" text={t('resources.noTrendData')} />
      ) : (
        <>
          <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap="4px" sx={{ px: '16px', pt: '8px' }}>
            <Typography variant="caption" color="text.secondary">
              {period?.start && `(${formatPeriod()}, ${period.daysCount}${t('resources.daysUnit')})`}
            </Typography>
            <ToggleButtonGroup value={selectedResource} exclusive onChange={(_, v) => v && setSelectedResource(v)} size="small">
              <ToggleButton value="all">{t('resources.filterAll')}</ToggleButton>
              {series.map(({ key, name }) => (
                <ToggleButton key={key} value={key}>
                  <Box sx={{ width: 9, height: 9, bgcolor: COLORS[key], borderRadius: '50%', mr: '5px' }} />{name}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Stack>
          <Box sx={{ height: compact ? 188 : 252, width: '100%', position: 'relative' }}>
            {historicalCount > 0 && (
              <Typography variant="caption" color="text.secondary" sx={{ position: 'absolute', right: 26, top: 0 }}>
                {t('resources.forecastCard.title', { days: 30 })} →
              </Typography>
            )}
            <ChartContainer>
              <ComposedChart data={points} margin={{ top: 24, right: 26, bottom: 6, left: 6 }}>
                <defs>
                  {series.map(({ key }) => (
                    <linearGradient key={key} id={key + 'Grad'} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={COLORS[key]} stopOpacity={0.32} />
                      <stop offset="100%" stopColor={COLORS[key]} stopOpacity={0.02} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid vertical={false} stroke={theme.palette.divider} strokeDasharray="3 3" />
                <XAxis dataKey="index" tickFormatter={i => data[i]?.t ?? ''} tick={{ fontSize: 11, fill: theme.palette.text.secondary }} tickMargin={9}
                  minTickGap={20} interval="preserveStartEnd" tickLine={false} axisLine={false} />
                <YAxis domain={[0, 100]} width={46} tick={{ fontSize: 11, fill: theme.palette.text.secondary }}
                  tickFormatter={v => `${v}%`} tickLine={false} axisLine={false} />
                <RTooltip contentStyle={{ background: theme.palette.background.paper, border: `1px solid ${theme.palette.divider}`, borderRadius: 8 }}
                  labelFormatter={i => data[Number(i)]?.t ?? ''} formatter={v => `${Number(v).toFixed(1)}%`} />
                <ReferenceLine y={90} stroke={COLORS.error} strokeDasharray="5 5" strokeOpacity={0.5} />
                {historicalCount > 0 && (
                  <ReferenceArea x1={historicalCount - 1} x2={data.length - 1} fill={COLORS.info} fillOpacity={0.08} />
                )}
                {historicalCount > 0 && <ReferenceLine x={historicalCount - 1} stroke={theme.palette.text.secondary} strokeDasharray="3 3" />}
                {series.filter(({ key }) => selectedResource === 'all' || selectedResource === key).map(({ key, name, projection }) => [
                  <Area key={key} type="monotone" dataKey={key} name={name} stroke={COLORS[key]} strokeWidth={2} fill={`url(#${key}Grad)`} dot={false} />,
                  <Line key={key + 'Projection'} type="monotone" dataKey={key + 'Projection'} name={projection} stroke={COLORS[key]} strokeWidth={2} strokeDasharray="6 4" dot={false} />,
                ])}
              </ComposedChart>
            </ChartContainer>
          </Box>
          {children}
        </>
      )}
    </SectionCard>
  )
}
