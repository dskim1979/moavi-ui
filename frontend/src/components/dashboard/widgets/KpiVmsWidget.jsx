'use client'

import React from 'react'

import { useLocale, useTranslations } from 'next-intl'
import { Box, Tooltip, Typography, useTheme } from '@mui/material'

import { widgetColors } from './themeColors'
import CircularGauge from './CircularGauge'
import { otherHvText, useVmwareReading, useVmwareTotals } from '@/components/moavi/vmware/vmwareModel' // MOAVI: 다른 하이퍼바이저도 합쳐서

function KpiVmsWidget({ data, loading }) {
  const t = useTranslations()
  const theme = useTheme()
  const isDark = theme.palette.mode === 'dark'
  const c = widgetColors(isDark)
  const primaryColor = theme.palette.primary.main
  const pve = data?.summary || {}
  const ko = useLocale() !== 'en'
  const vmw = useVmwareTotals() // MOAVI: 다른 하이퍼바이저 VM 도 합쳐서
  const reading = useVmwareReading()
  const summary = vmw ? { ...pve, vmsRunning: (pve.vmsRunning || 0) + vmw.vmsOn, vmsTotal: (pve.vmsTotal || 0) + vmw.vms } : pve

  // MOAVI: '그 외' 가 무엇 몇 대인지 — 마우스를 올리면
  const kinds = vmw?.kinds?.length ? vmw.kinds.map(k => `${k.name} ${k.vmsOn}/${k.vms}`).join(' · ') : ''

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
      <CircularGauge value={summary.vmsRunning || 0} max={summary.vmsTotal || 0} color={primaryColor} trackColor={c.surfaceSubtle} size='4em'>
        <Box component='span' sx={{ fontWeight: 800, fontSize: '0.9em', color: primaryColor, lineHeight: 1 }}>{summary.vmsRunning || 0}</Box>
        <Box component='span' sx={{ fontSize: '0.45em', color: 'text.secondary', fontWeight: 700 }}>/{summary.vmsTotal || 0}</Box>
      </CircularGauge>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontSize: '0.7143rem', color: 'text.secondary', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5 }}>
          {t('dashboard.widgets.vms')}
        </Typography>
        <Typography sx={{ fontSize: '1.2857rem', fontWeight: 800, color: primaryColor, lineHeight: 1.2, fontFamily: 'inherit', fontVariantNumeric: 'tabular-nums' }}>
          {summary.vmsRunning || 0} / {summary.vmsTotal || 0}
        </Typography>
        <Typography sx={{ fontSize: '0.7143rem', color: 'text.secondary' }}>
          {vmw || reading ? otherHvText(ko, `${pve.vmsRunning || 0}/${pve.vmsTotal || 0}`, vmw ? `${vmw.vmsOn}/${vmw.vms}` : null, reading) : `CPU ${summary.cpuPct || 0}% \u2022 RAM ${summary.ramPct || 0}%`}
        </Typography>
      </Box>
    </Box>
    </Tooltip>
  )
}

export default React.memo(KpiVmsWidget)
