'use client'

import { useId } from 'react'

import { useTheme } from '@mui/material'
import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts'

import ChartContainer from '@/components/ChartContainer'
import { formatBps, formatRrdTick, formatRrdTooltipTs } from '../../inventory/helpers'
import type { RrdTimeframe } from '../../inventory/types'

export type Series<T> = { key: keyof T & string; label: string; color: string }

/** The overview carries localized day labels, guest history carries timestamps. */
export default function ResourceAreaChart<T extends { t: number | string }>({ data, lines, timeframe, percent }: {
  data: T[]
  lines: Series<T>[]
  timeframe?: RrdTimeframe
  percent?: boolean
}) {
  const theme = useTheme()
  const id = useId()
  const tick = { fontSize: 11, fill: theme.palette.text.secondary }

  return (
    <ChartContainer>
      <AreaChart data={data} margin={{ left: 0, right: 20, top: 16, bottom: 5 }}>
        <CartesianGrid vertical={false} stroke={theme.palette.divider} strokeDasharray="3 3" />
        <defs>
          {lines.map(({ key, color }) => (
            <linearGradient key={key} id={id + key} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.32} />
              <stop offset="100%" stopColor={color} stopOpacity={0.02} />
            </linearGradient>
          ))}
        </defs>
        <XAxis dataKey="t" tick={tick} tickMargin={8} axisLine={false} tickLine={false} minTickGap={18}
          interval="preserveStartEnd" tickFormatter={timeframe ? v => formatRrdTick(Number(v), timeframe) : undefined} />
        <YAxis width={percent ? 46 : 76} tick={tick} tickMargin={8} axisLine={false} tickLine={false}
          domain={percent ? [0, 100] : [0, 'auto']} tickFormatter={v => percent ? v + '%' : formatBps(Number(v))} />
        <Tooltip contentStyle={{ background: theme.palette.background.paper, border: `1px solid ${theme.palette.divider}`, borderRadius: 8 }}
          labelFormatter={timeframe ? v => formatRrdTooltipTs(Number(v), timeframe) : undefined}
          formatter={v => percent ? Number(v).toFixed(1) + '%' : formatBps(Number(v))} />
        {lines.map(({ key, label, color }) => (
          <Area key={key} type="monotone" dataKey={key as any} name={label} stroke={color} fill={`url(#${id + key})`}
            strokeWidth={2} dot={data.length === 1} isAnimationActive={false} />
        ))}
      </AreaChart>
    </ChartContainer>
  )
}
