'use client'

import { createContext, type ReactNode } from 'react'
import { Box } from '@mui/material'
import { headingStyle, controlHeight } from '../DashboardParts'

export const OverviewRange = createContext<ReactNode>(null)
export const OverviewTitle = createContext('')

// 관찰 횟수는 정수 눈금만 쓴다. 꼭대기까지 필요한 칸만 남겨 낮은 값도 구분한다.
export function countAxis(peak: number, slots: number) {
  const target = Math.max(1, peak / slots)
  const base = 10 ** Math.floor(Math.log10(target))
  const step = [1, 2, 5, 10].find(n => n * base >= target)! * base
  const steps = Math.max(1, Math.ceil(peak / step))
  return { max: steps * step, steps }
}

export function OverviewTrend({ title, caption, controls, children }: {
  title: string; caption: ReactNode; controls: ReactNode; children: ReactNode
}) {
  return (
    <Box data-testid='timeline' sx={{
      '& .MuiTypography-caption, & .MuiChip-root': { color: 'var(--dash-sub)', fontSize: 13 },
      '&& .MuiToggleButton-root, && .MuiInputBase-root': { height: controlHeight, fontSize: 13, px: '10px' },
      '& .MuiToggleButton-root, & fieldset': { borderColor: 'var(--dash-control)' },
      '&& .MuiToggleButton-root.Mui-selected': { color: 'var(--dash-blue)', bgcolor: 'var(--dash-selected)' },
      '& [data-testid="timeline-legend"]': { justifyContent: 'center', py: '7px', '& .MuiChip-root': { border: 0 } },
      '& [data-testid="timeline-chart"]': { mt: '6px', '& > p': { p: '14px' } },
      '& svg[role="img"] text': { fill: 'var(--dash-sub)', fontSize: 13 },
    }}>
      <Box sx={{ ...headingStyle, minHeight: 50 }}>
        <i aria-hidden className='ri-line-chart-line' />{title}
        <Box sx={{ ml: 'auto' }}><OverviewRange.Consumer>{range => range}</OverviewRange.Consumer></Box>
      </Box>
      <Box data-testid='timeline-toggles' sx={{ px: 2, pt: 1, display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
        {caption}{controls}
      </Box>
      {children}
    </Box>
  )
}
