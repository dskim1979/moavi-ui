'use client'

import React from 'react'

import { useTranslations } from 'next-intl'
import { Box, Chip, Typography, useTheme } from '@mui/material'

import { widgetColors } from './themeColors'

function BackupRecentWidget({ data, loading }) {
  const t = useTranslations()
  const theme = useTheme()
  const isDark = theme.palette.mode === 'dark'
  const c = widgetColors(isDark)
  const pbs = data?.pbs || {}

  function timeAgo(ts) {
    if (!ts) return ''
    const now = Date.now() / 1000
    const diff = Math.floor(now - ts)

    if (diff < 60) return t('time.justNow')
    if (diff < 3600) return t('time.minutesAgo', { count: Math.floor(diff / 60) })
    if (diff < 86400) return t('time.hoursAgo', { count: Math.floor(diff / 3600) })

    return t('time.daysAgo', { count: Math.floor(diff / 86400) })
  }

  const recentErrors = pbs.recentErrors || []
  const backups24h = pbs.backups24h || {}

  // Creer une liste combinee de succes et erreurs
  const items = []

  // Ajouter les erreurs recentes
  recentErrors.forEach(err => {
    items.push({
      type: 'error',
      name: err.id || 'Unknown',
      taskType: err.type,
      time: err.time,
      server: err.server,
      status: err.status,
    })
  })

  // Stats globales si pas d'erreurs detaillees
  if (items.length === 0 && backups24h.total > 0) {
    return (
      <Box
        sx={{
          height: '100%',
          bgcolor: 'transparent',
          border: 0,
          borderRadius: 'var(--proxcenter-card-radius)', p: 2,
          display: 'flex', flexDirection: 'column', justifyContent: 'center',
        }}
      >
        <Box sx={{ textAlign: 'center' }}>
          <Typography variant='h4' sx={{ fontWeight: 800, color: backups24h.error > 0 ? 'var(--mui-palette-warning-main)' : 'var(--mui-palette-success-main)' }}>
            {backups24h.ok}/{backups24h.total}
          </Typography>
          <Typography variant='caption' sx={{ color: 'text.secondary' }}>
            {t('dashboard.widgets.backups')} (24h)
          </Typography>
        </Box>

        {backups24h.error > 0 && (
          <Box sx={{ mt: 2, p: 1.5, bgcolor: '#D9770622', borderRadius: 1, textAlign: 'center' }}>
            <Typography variant='body2' sx={{ color: 'var(--mui-palette-warning-main)', fontWeight: 700 }}>
              {backups24h.error} {t('jobs.failed').toLowerCase()}
            </Typography>
          </Box>
        )}

        {backups24h.error === 0 && (
          <Box sx={{ mt: 2, p: 1.5, bgcolor: '#16A34A22', borderRadius: 1, textAlign: 'center' }}>
            <Typography variant='body2' sx={{ color: 'var(--mui-palette-success-main)', fontWeight: 700 }}>
              {t('common.success')}
            </Typography>
          </Box>
        )}
      </Box>
    )
  }

  if (items.length === 0) {
    return (
      <Box
        sx={{
          height: '100%',
          bgcolor: 'transparent',
          border: 0,
          borderRadius: 'var(--proxcenter-card-radius)', p: 2,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}
      >
        <Typography variant='caption' sx={{ color: 'text.secondary' }}>{t('common.noData')}</Typography>
      </Box>
    )
  }

  return (
    <Box
      sx={{
        height: '100%',
        bgcolor: 'transparent',
        border: 0,
        borderRadius: 'var(--proxcenter-card-radius)', p: 1.5,
        overflow: 'auto',
      }}
    >
      {items.map((item, idx) => (
        <Box
          key={idx}
          sx={{
            py: 0.75,
            borderBottom: idx < items.length - 1 ? '1px solid' : 'none',
            borderColor: isDark ? '#2A4064' : '#DFE5EE' // MOAVI: 라이트에서도 보이는 행 선
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.25 }}>
            <Chip
              size='small'
              label={item.type === 'error' ? t('jobs.failed') : 'OK'}
              color={item.type === 'error' ? 'error' : 'success'}
              sx={{ height: 18, fontSize: '0.6429rem' }}
            />
            <Typography variant='caption' sx={{ fontWeight: 600, fontSize: '0.7857rem' }}>
              {item.name}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant='caption' sx={{ color: 'text.secondary', fontSize: '0.6429rem' }}>
              {item.taskType} {'\u2022'} {item.server} {'\u2022'} {timeAgo(item.time)}
            </Typography>
          </Box>
        </Box>
      ))}
    </Box>
  )
}

export default React.memo(BackupRecentWidget)
