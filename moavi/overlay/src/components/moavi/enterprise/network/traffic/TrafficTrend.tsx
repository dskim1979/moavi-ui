'use client'

import { useFlowTime } from '../flowTime'

import { useMemo } from 'react'
import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts'
import { Box } from '@mui/material'
import ChartContainer from '@/components/ChartContainer'
import { formatBytes } from '@/utils/format'
import { NetPanel, useNetText } from '../NetPanels'

type Sample = { time: number; total: number }

export default function TrafficTrend({ ids, samples }: { ids: number[]; samples: Map<number, Sample[]> }) {
  const tr = useNetText()
  const rows = useMemo(() => {
    const buckets = new Map<number, { time: number; value: number; count: number }>()
    for (const id of ids)
      for (const point of samples.get(id) ?? []) {
        if (!point.time || !Number.isFinite(point.total)) continue
        const row = buckets.get(point.time) ?? { time: point.time, value: 0, count: 0 }
        row.value += point.total
        row.count++
        buckets.set(point.time, row)
      }
    return [...buckets.values()].sort((a, b) => a.time - b.time)
  }, [ids, samples])
  const time = useFlowTime()
  const clock = (v: number) => time.clock(v * 1000, false)
  const rate = (v: number) => formatBytes(v) + '/s'
  return (
    <NetPanel title={tr('상위 VM 대역폭 추이', 'Top VM bandwidth')} icon="pulse-line">
      <Box sx={{ p: 1.5, fontSize: 12 }}>
        {rows.length ? (
          <>
            <Box sx={{ height: 178 }}>
              <ChartContainer>
                <AreaChart data={rows}>
                  <CartesianGrid vertical={false} stroke="var(--mui-palette-divider)" />
                  <XAxis dataKey="time" tickFormatter={clock} tick={{ fontSize: 11 }} minTickGap={20} />
                  <YAxis tickFormatter={rate} tick={{ fontSize: 11 }} width={82} />
                  <Tooltip
                    labelFormatter={(time) => clock(Number(time))}
                    formatter={(value) => rate(Number(value))}
                    contentStyle={{
                      background: 'var(--mui-palette-background-paper)',
                      border: '1px solid var(--mui-palette-divider)'
                    }}
                  />
                  <Area
                    dataKey="value"
                    name={tr('수신과 송신 합계', 'Received and sent')}
                    stroke="var(--mui-palette-primary-main)"
                    fill="var(--mui-palette-primary-main)"
                    fillOpacity={0.12}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ChartContainer>
            </Box>
            {tr('최근', 'Latest')} <b>{rate(rows[rows.length - 1].value)}</b> · {tr('최고', 'Peak')}{' '}
            <b>{rate(Math.max(...rows.map((r) => r.value)))}</b>
            <Box sx={{ mt: 1, color: 'text.secondary' }}>
              {tr(
                '통신량 상위 10대 중 시각별로 조회된 VM의 수신·송신 합계입니다.',
                'Sum of available samples per timestamp from the ten busiest VMs.'
              )}
            </Box>
          </>
        ) : (
          tr('표시할 전송 기록이 없습니다.', 'No transfer samples available.')
        )}
      </Box>
    </NetPanel>
  )
}
