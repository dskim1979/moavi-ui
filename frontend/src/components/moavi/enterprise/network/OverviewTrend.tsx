'use client'

import { createContext, type ReactNode } from 'react'
import { Box } from '@mui/material'
import { headingStyle, controlHeight } from '../DashboardParts'

export const OverviewTitle = createContext('')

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
      <Box sx={headingStyle}>
        <i aria-hidden className='ri-line-chart-line' />{title}
        <Box data-testid='timeline-toggles' sx={{ ml: 'auto', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          {caption}{controls}
        </Box>
      </Box>
      {children}
    </Box>
  )
}
