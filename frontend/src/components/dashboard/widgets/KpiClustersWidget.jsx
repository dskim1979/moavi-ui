'use client'

import React from 'react'

import { useLocale, useTranslations } from 'next-intl'
import { Box, Tooltip, Typography, useTheme } from '@mui/material'

import { widgetColors } from './themeColors'
import CircularGauge from './CircularGauge'
import { moaviText } from '@/lib/moavi/theme/readableColor'
import { otherHvText, useVmwareReading, useVmwareTotals } from '@/components/moavi/vmware/vmwareModel' // MOAVI: 다른 하이퍼바이저도 합쳐서

function KpiClustersWidget({ data, loading }) {
  const t = useTranslations()
  const theme = useTheme()
  const isDark = theme.palette.mode === 'dark'
  const c = widgetColors(isDark)
  const pve = data?.summary || {}
  const ko = useLocale() !== 'en'
  const vmw = useVmwareTotals() // MOAVI: 다른 하이퍼바이저 호스트도 노드 수에
  const reading = useVmwareReading()
  const summary = vmw ? { ...pve, nodes: (pve.nodes || 0) + vmw.hosts, nodesOnline: (pve.nodesOnline || pve.nodes || 0) + vmw.hosts - vmw.hostsDown, nodesOffline: (pve.nodesOffline || 0) + vmw.hostsDown } : pve
  const hasOffline = summary.nodesOffline > 0
  const color = hasOffline ? '#DC2626' : '#16A34A'

  // MOAVI: '그 외' 가 무엇 몇 대인지 — 마우스를 올리면
  const kinds = vmw?.kinds?.length ? vmw.kinds.map(k => `${k.name} ${k.hosts}`).join(' · ') : ''

  return (
    <Tooltip title={kinds}>
    <Box
      sx={{
        bgcolor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)',
        border: '1px solid', borderColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
        borderRadius: 'var(--proxcenter-card-radius)', p: 1.5, height: '100%',
        display: 'flex', alignItems: 'center', gap: 1.5,
      }}
    >
      <CircularGauge value={summary.nodesOnline || summary.nodes || 0} max={summary.nodes || 0} color={color} trackColor={c.surfaceSubtle} size='4em'>
        <Box component='span' sx={{ fontWeight: 800, fontSize: '0.9em', color: moaviText(color), lineHeight: 1 }}>{summary.nodesOnline || summary.nodes || 0}</Box>
        <Box component='span' sx={{ fontSize: '0.45em', color: 'text.secondary', fontWeight: 700 }}>/{summary.nodes || 0}</Box>
      </CircularGauge>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontSize: '0.7143rem', color: 'text.secondary', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5 }}>
          {t('inventory.clusters')} / {t('dashboard.widgets.nodes')}
        </Typography>
        <Typography sx={{ fontSize: '1.2857rem', fontWeight: 800, color: moaviText(color), lineHeight: 1.2, fontFamily: 'inherit', fontVariantNumeric: 'tabular-nums' }}>
          {summary.clusters || 0} / {summary.nodes || 0}
        </Typography>
        <Typography sx={{ fontSize: '0.7143rem', color: 'text.secondary' }}>
          {hasOffline ? `${summary.nodesOffline} ${t('common.offline').toLowerCase()}` : t('common.online')}
        </Typography>
        {(vmw || reading) && <Typography noWrap sx={{ fontSize: '0.7143rem', color: 'text.secondary' }}>{otherHvText(ko, pve.nodes || 0, vmw ? vmw.hosts : null, reading)}</Typography>}
      </Box>
    </Box>
    </Tooltip>
  )
}

export default React.memo(KpiClustersWidget)
