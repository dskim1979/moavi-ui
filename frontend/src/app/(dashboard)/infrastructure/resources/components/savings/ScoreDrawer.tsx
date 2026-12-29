'use client'

import { Box, Drawer, IconButton, Stack, Typography } from '@mui/material'
import { useTranslations } from 'next-intl'

import type { HealthScoreHistoryEntry, KpiData, PredictiveAlert } from '../../types'
import type { HealthScoreBreakdown } from '../../algorithms/healthScore'
import GlobalHealthScore from '../GlobalHealthScore'
import HealthTrendCard from '../cockpit/HealthTrendCard'

/** MOAVI: the score breakdown and its history, opened from the savings band. */
export default function ScoreDrawer({ open, onClose, score, kpis, alerts, breakdown, history }: {
  open: boolean
  onClose: () => void
  score: number
  kpis: KpiData | null
  alerts: PredictiveAlert[]
  breakdown: HealthScoreBreakdown | null
  history: HealthScoreHistoryEntry[]
}) {
  const t = useTranslations()

  return (
    <Drawer anchor="right" open={open} onClose={onClose} PaperProps={{ sx: { width: { xs: '100%', sm: 560 } } }}>
      <Stack direction="row" alignItems="center" sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
        <Typography variant="h6" fontWeight={700} sx={{ flex: 1 }}>{t('resources.infrastructureHealth')}</Typography>
        <IconButton aria-label={t('common.close')} onClick={onClose}><i className="ri-close-line" /></IconButton>
      </Stack>
      <Stack spacing={2} sx={{ p: 2 }}>
        <GlobalHealthScore score={score} kpis={kpis} alerts={alerts} breakdown={breakdown} />
        <Box><HealthTrendCard history={history} /></Box>
      </Stack>
    </Drawer>
  )
}
