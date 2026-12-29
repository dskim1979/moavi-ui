'use client'

import type { ReactNode, Ref } from 'react'
import { Box } from '@mui/material'

import type { NetMetric } from './network/NetPanels'
import { cardStyle, controlHeight, dashboardGap, DashboardMetric, headingStyle, metricsStyle, useDashboardStyle } from './DashboardParts'

export function RecoveryMetrics({ items }: { items: NetMetric[] }) {
  return <Box sx={metricsStyle}>
    {items.map(item => {
      const bytes = item.icon === 'pulse-line' && typeof item.value === 'string' ? item.value.split(' ') : null
      return <DashboardMetric key={item.label} {...item} icon={'ri-' + item.icon}
        value={bytes ? bytes[0] : typeof item.value === 'number' ? item.value.toLocaleString() : item.value}
        unit={bytes?.[1]} problem={item.color === 'error.main' && Number(item.value) > 0} />
    })}
  </Box>
}

export function ViewButtons({ children }: { children: ReactNode }) {
  return <Box role='group' sx={{
    display: 'inline-flex', flexShrink: 0, border: '1px solid var(--dash-control)', borderRadius: '5px', overflow: 'hidden',
    '&& button': { border: 0, fontSize: 13, height: controlHeight - 2, whiteSpace: 'nowrap', borderRadius: 0,
      minWidth: 0, px: '10px', color: 'var(--dash-ink)', boxShadow: 'none', textTransform: 'none' },
    '&& button[aria-pressed=true]': { color: 'primary.contrastText', bgcolor: 'var(--dash-accent)' },
    '&& button:focus-visible': { outline: '2px solid currentColor', outlineOffset: -3 },
  }}>{children}</Box>
}

const column = { display: 'flex', flexDirection: 'column', minWidth: 0, gap: dashboardGap }

// 작은 화면에서는 목록 다음에 바로 선택한 그룹을 보여 준다.
export function RecoveryOverview({ summary, table, charts, children, detailsRef }: {
  summary: ReactNode; table: ReactNode; charts: ReactNode; children: ReactNode; detailsRef?: Ref<HTMLDivElement>
}) {
  const style = useDashboardStyle()
  return (
    <Box data-testid='drcards' sx={{ ...style, ...column }}>
      {summary}
      <Box sx={{
        display: 'grid', alignItems: 'start', gap: dashboardGap,
        gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: children ? 'minmax(0,1.58fr) minmax(454px,1fr)' : 'minmax(0,1fr)' },
        // 빈 스냅샷을 억지로 늘리지 않고 활동 목록의 첫 세 항목 뒤부터 스크롤한다.
        '&:has([data-empty-snapshots])': { '--activity-height': { lg: '99px' } },
      }}>
        <Box sx={{ ...column, display: { xs: 'contents', lg: 'flex' } }}>
          <Box sx={groupListStyle}>{table}</Box>
          <Box sx={{ order: 1, minWidth: 0 }}>{charts}</Box>
        </Box>
        {children && (
          <Box ref={detailsRef} tabIndex={detailsRef ? -1 : undefined} sx={{
            ...column, scrollMarginTop: 80,
            // 선택 표시는 목록에서만 강조한다. 오른쪽에는 한 그룹만 나온다.
            '--diagram-border': 'var(--dash-line)',
          }}>
            {children}
          </Box>
        )}
      </Box>
    </Box>
  )
}

export const chartStack = { ...column, '& > *': { minWidth: 0 } }

// 기존 목록의 검색·정렬·쪽 이동은 그대로 쓰고 이 화면 안에서만 크기와 색을 맞춘다.
const groupListStyle = {
  minWidth: 0,
  '& > div': cardStyle,
  '& > div > div:first-of-type': {
    ...headingStyle, py: 0, bgcolor: 'background.paper', color: 'var(--dash-ink)',
    '& > div': { flex: '1 1 310px', justifyContent: 'flex-end', gap: '7px', py: '4px' },
    '& input[type=search], & div:has(> input[type=search]):not(:has(select))': {
      maxWidth: 'clamp(130px,14vw,220px)', flex: '1 1 105px', minWidth: 105,
    },
    '& div:has(> input[type=search]):not(:has(select)) input[type=search]': { width: '100%' },
    '& input[type=search], & select': {
      height: controlHeight, borderColor: 'var(--dash-control)', borderRadius: '5px', px: '9px', color: 'var(--dash-ink)',
      '&::placeholder': { color: 'var(--dash-sub)', opacity: 1 },
    },
    '& select': { maxWidth: '135px' },
  },
  '& table': {
    minWidth: 0, fontSize: 14, color: 'var(--dash-ink)', letterSpacing: 'normal',
    '& th, & td': { px: '10px', py: '4px', borderColor: 'var(--dash-line)', letterSpacing: 'normal' },
    '& th, & th button': { fontSize: 13, fontWeight: 630, color: 'var(--dash-sub)', textTransform: 'none' },
    '& th': { height: 35, bgcolor: 'var(--dash-alt)', py: 0 },
    '& td': { height: 47, fontSize: 14 },
    '& tr:last-of-type td': { borderBottom: 0 },
    '& tr[aria-selected=true], & tr.Mui-selected': {
      bgcolor: 'var(--dash-selected)',
      '& td:first-of-type, & td:first-of-type button': { fontWeight: 700, color: 'var(--dash-blue)' },
    },
    '& td:first-of-type button': { fontSize: 14, p: 0 },
    '& td:last-of-type .MuiButton-root': { minWidth: 0, height: 30, px: '9px', fontSize: 13, whiteSpace: 'nowrap', borderRadius: '5px' },
  },
}
