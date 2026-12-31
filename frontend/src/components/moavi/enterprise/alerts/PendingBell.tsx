'use client'

import type { MouseEventHandler } from 'react'
import { Badge, IconButton, Tooltip } from '@mui/material'
import { useTranslations } from 'next-intl'

export default function PendingBell({ counts, notices, partial, loading, onOpen }: {
  counts?: { total_active: number; critical: number }
  notices: number
  partial: boolean
  loading: boolean
  onOpen: MouseEventHandler<HTMLButtonElement>
}) {
  const t = useTranslations()
  const n = counts?.total_active
  const label = [
    t('navbar.notifications'),
    counts && t('alerts.inboxA.active') + ' ' + n,
    notices > 0 && t('alertRange.other', { n: notices }),
    partial ? t('alerts.inboxA.partial') : loading && t('common.loading'),
  ].filter(Boolean).join(' · ')
  return (
    <Tooltip title={label}>
      <IconButton size='small' aria-label={label} onClick={onOpen}>
        <Badge badgeContent={n || undefined} max={Number.MAX_SAFE_INTEGER} variant={!n && notices > 0 ? 'dot' : 'standard'}
          color={counts?.critical ? 'error' : 'warning'} invisible={!n && !notices}
          // 머리줄 아이콘을 가리지 않게 — 테마 기본(22px)보다 작은 배지
          sx={{ '& .MuiBadge-standard': { fontSize: '0.65rem', height: 16, minWidth: 16, padding: '0 4px' } }}>
          <i className='ri-notification-3-line' />
        </Badge>
      </IconButton>
    </Tooltip>
  )
}
