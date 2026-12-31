'use client'

import type { ReactNode } from 'react'
import { Box, ButtonBase, useTheme, type Theme } from '@mui/material'
import { useTranslations } from 'next-intl'

// 두 현황 화면 안에서만 사용한다. 배경과 경계는 사용자가 선택한 배경을 따른다.
export function useDashboardStyle() {
  const { palette: p } = useTheme()
  const dark = p.mode === 'dark'
  return {
    '--dash-ink': dark ? p.text.primary : '#14243F',
    '--dash-sub': dark ? p.text.secondary : '#465871',
    '--dash-line': dark ? p.divider : 'var(--light-bg-border, #E2E5E9)',
    '--dash-alt': dark ? p.action.hover : 'var(--light-bg-paper-alt, #FAFBFC)',
    '--dash-hover': dark ? p.action.hover : 'var(--light-bg-hover, #EBEDF0)',
    '--dash-blue': dark ? p.primary.light : '#1558B9',
    '--dash-accent': dark ? p.primary.main : '#2164D0',
    '--dash-selected': dark ? p.action.selected : '#EEF5FF',
    '--dash-error': dark ? p.error.light : '#B32636',
    '--dash-good': dark ? p.success.main : '#12664F',
    '--dash-control': dark ? p.divider : '#8492A5',
    color: 'var(--dash-ink)', fontVariantNumeric: 'tabular-nums', letterSpacing: 'normal',
    minWidth: 0, fontSize: 14, fontWeight: 500,
    '& button, & input, & select': { fontFamily: 'inherit', letterSpacing: 'normal', fontVariantNumeric: 'tabular-nums' },
  }
}

export const dashboardGap = '10px'
export const controlHeight = 32
export const cardStyle = {
  minWidth: 0, overflow: 'hidden', borderRadius: '8px', bgcolor: 'background.paper',
  border: '1px solid var(--dash-line)', boxShadow: (theme: Theme) =>
    theme.palette.mode === 'dark' ? 'none' : '0 1px 2px #13294b07',
}
export const headingStyle = {
  display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '7px', px: '14px',
  minHeight: 46, borderBottom: '1px solid var(--dash-line)', fontSize: 16, fontWeight: 710,
  '& > i': { color: 'var(--dash-blue)', fontSize: 18, flexShrink: 0 },
}
export const metricsStyle = {
  display: 'grid', gap: '8px',
  gridTemplateColumns: { xs: 'repeat(2,minmax(0,1fr))', md: 'repeat(3,minmax(0,1fr))', lg: 'repeat(6,minmax(0,1fr))' },
}

export function DashboardMetric({ label, icon, value, unit, hint, active, problem, onClick, testid }: {
  label: string; icon: ReactNode; value: ReactNode; unit?: string; hint?: ReactNode
  active?: boolean; problem?: boolean; onClick?: () => void; testid?: string
}) {
  const emphasis = problem ? 'var(--dash-error)' : active ? 'var(--dash-blue)' : undefined
  const style = {
    ...cardStyle, display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start',
    textAlign: 'left', gap: '4px', minHeight: 98, p: '9px 13px', overflowWrap: 'anywhere',
    '@media(max-width:1320px)': { px: '9px' },
    ...(active && { bgcolor: 'var(--dash-selected)', borderColor: 'var(--dash-accent)', boxShadow: 'inset 0 0 0 .5px var(--dash-accent)' }),
    ...(!active && onClick && { '&:hover': { bgcolor: 'var(--dash-hover)' } }),
    '&:focus-visible': { outline: '2px solid var(--dash-accent)', outlineOffset: -2 },
  }
  const body = <>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: 14, lineHeight: '20px',
      fontWeight: active ? 720 : 640, color: active ? 'var(--dash-blue)' : 'var(--dash-sub)' }}>
      {typeof icon === 'string' ? <i aria-hidden className={icon} style={{ color: emphasis, fontSize: 17 }} /> : icon}{label}
    </Box>
    <Box sx={{ color: emphasis ?? 'var(--dash-ink)', display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', fontWeight: 740, fontSize: 25, lineHeight: '31px', fontVariantNumeric: 'tabular-nums' }}>
      {value}{unit && <Box component='span' sx={{ ml: '4px', color: 'var(--dash-sub)', fontSize: 14, lineHeight: 1, fontWeight: 550 }}>{unit}</Box>}
    </Box>
    <Box sx={{ fontSize: 13, lineHeight: '19px', color: 'var(--dash-sub)' }}>{hint}</Box>
  </>
  return onClick
    ? <ButtonBase data-testid={testid} aria-pressed={active} onClick={onClick} sx={style}>{body}</ButtonBase>
    : <Box data-testid={testid} sx={style}>{body}</Box>
}

// 날짜 경계는 화면에 표시하는 시계와 같은 현지 시각으로 비교한다.
export function useDashboardClock() {
  const t = useTranslations('dashboardDisplay')
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  const pad = (n: number) => String(n).padStart(2, '0')
  return (ms: number, withDay = false) => {
    const d = new Date(ms)
    const time = pad(d.getHours()) + ':' + pad(d.getMinutes())
    if (!withDay) return time
    const day = d.toDateString() === today.toDateString() ? t('today')
      : d.toDateString() === yesterday.toDateString() ? t('yesterday') : (d.getMonth() + 1) + '/' + d.getDate()
    return day + ' ' + time
  }
}
