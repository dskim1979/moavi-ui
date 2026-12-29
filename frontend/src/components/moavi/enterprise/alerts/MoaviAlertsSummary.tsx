'use client'

import { useMemo } from 'react'

import { useLocale } from 'next-intl'
import { Box, Tooltip, Typography } from '@mui/material'
import { alpha, useTheme } from '@mui/material/styles'

import { hourlyBuckets, type InboxAlert } from './alertsModel'

export const SEV_COLOR = { critical: '#E24B4A', warning: '#EF9F27', info: '#378ADD' } as const

const TEXT = {
  ko: {
    critical: (n: number) => `긴급 ${n}건이 확인을 기다리고 있어요`,
    warning: (n: number) => `주의 ${n}건이 있어요`,
    info: (n: number) => `정보 알림 ${n}건`,
    quiet: '지금은 조용해요 — 확인할 알림이 없습니다',
    loading: '알림을 불러오는 중…',
    sub: (w: number, i: number, a: number) => `주의 ${w} · 정보 ${i} · 확인함 ${a}`,
    last24: '지난 24시간',
    hour: (h: string, n: number) => `${h} — ${n}건`,
  },
  en: {
    critical: (n: number) => `${n} critical alert${n === 1 ? '' : 's'} waiting`,
    warning: (n: number) => `${n} warning${n === 1 ? '' : 's'}`,
    info: (n: number) => `${n} info alert${n === 1 ? '' : 's'}`,
    quiet: 'All quiet — nothing to check',
    loading: 'Loading alerts…',
    sub: (w: number, i: number, a: number) => `Warning ${w} · Info ${i} · Acknowledged ${a}`,
    last24: 'Last 24 hours',
    hour: (h: string, n: number) => `${h} — ${n}`,
  },
}

export interface AlertsSummaryNumbers { total_active: number; critical: number; warning: number; info: number; acknowledged: number }

/** 알림 화면 맨 위 — 한 줄 상태, 등급 비율 막대, 지난 24시간 막대 */
export default function MoaviAlertsSummary({ summary, alerts, now, loading = false }: { summary: AlertsSummaryNumbers; alerts: InboxAlert[]; now?: number; loading?: boolean }) {
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const buckets = useMemo(() => hourlyBuckets(alerts, now), [alerts, now])
  const peak = Math.max(1, ...buckets.map(b => b.count))
  // 등급 수가 빠진 요약(예: 정보 수가 없는 응답)도 'undefined' 가 아니라 0 으로 보이게
  const { critical = 0, warning = 0, info = 0, acknowledged = 0 } = summary
  const sum = critical + warning + info
  const [title, dot] = critical > 0 ? [L.critical(critical), SEV_COLOR.critical]
    : warning > 0 ? [L.warning(warning), SEV_COLOR.warning]
    : info > 0 ? [L.info(info), SEV_COLOR.info]
    // still loading: no count yet, so not "all quiet" either
    : loading ? [L.loading, '#9E9E9E']
    : [L.quiet, '#1D9E75']

  return (
    <Box data-testid='alerts-summary' sx={{ border: 1, borderColor: 'divider', borderRadius: 3, bgcolor: 'background.paper', px: 2, py: 1.5, display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0,1fr) 240px' }, gap: 2, alignItems: 'center' }}>
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: dot, flexShrink: 0 }} />
          <Typography sx={{ fontSize: '0.95rem', fontWeight: 700 }} data-testid='alerts-summary-title'>{title}</Typography>
        </Box>
        <Typography sx={{ fontSize: '0.76rem', color: 'text.secondary', mt: 0.25, ml: 2.25 }}>{L.sub(warning, info, acknowledged)}</Typography>
        <Box sx={{ display: 'flex', height: 7, borderRadius: 1, overflow: 'hidden', mt: 1.25, bgcolor: 'action.hover' }} aria-hidden>
          {sum > 0 && (['critical', 'warning', 'info'] as const).map(k => {
            const n = { critical, warning, info }[k]
            return n > 0 ? <Box key={k} sx={{ width: `${(n / sum) * 100}%`, bgcolor: SEV_COLOR[k] }} /> : null
          })}
        </Box>
      </Box>
      <Box>
        <Typography sx={{ fontSize: '0.7rem', color: 'text.secondary', mb: 0.5 }}>{L.last24}</Typography>
        <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: '2px', height: 38 }} data-testid='alerts-24h'>
          {buckets.map(b => (
            <Tooltip key={b.start} title={L.hour(new Date(b.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), b.count)} disableInteractive>
              <Box sx={{
                flex: 1, minWidth: 0, borderRadius: '2px 2px 0 0',
                height: `${b.count ? Math.max(12, (b.count / peak) * 100) : 6}%`,
                bgcolor: b.worst ? (b.worst === 'info' ? alpha(SEV_COLOR.info, dark ? 0.6 : 0.45) : SEV_COLOR[b.worst]) : 'action.hover',
              }} />
            </Tooltip>
          ))}
        </Box>
      </Box>
    </Box>
  )
}
