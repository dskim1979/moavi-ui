'use client'

import {
  Box,
  Skeleton,
  Stack,
  Typography,
} from '@mui/material'
import { useTranslations } from 'next-intl'
import ResourceAreaChart from './ResourceAreaChart'
import type { NetworkMetrics } from '../types'
import { COLORS } from '../constants'
import { formatBytesPerSec } from '../helpers'
import { EmptyState, SectionCard } from './cockpit/ui'

export default function NetworkIoCard({ metrics, loading }: { metrics: NetworkMetrics | null; loading?: boolean }) {
  const t = useTranslations()

  return (
    <SectionCard icon="ri-exchange-line" title={t('resources.networkIo')} subtitle={t('resources.overview.recent')} fill>
      {loading ? <Skeleton height={220} /> : !metrics ? (
        <EmptyState icon="ri-exchange-line" text={t('resources.overview.empty')} />
      ) : (
        <>
          <Stack direction="row" gap="30px" flexWrap="wrap" sx={{ px: '6px' }}>
            {(['netIn', 'netOut'] as const).map(key => (
              <Box key={key}>
                <Typography variant="caption" color="text.secondary">
                  <Box component="span" sx={{ display: 'inline-block', mr: '6px', width: 9, height: 9, borderRadius: '50%',
                    bgcolor: key === 'netIn' ? COLORS.info : COLORS.network }} />{t(`resources.${key}`)}
                </Typography>
                <Typography fontSize={22} fontWeight={700}>{formatBytesPerSec(key === 'netIn' ? metrics.totalIn : metrics.totalOut)}</Typography>
              </Box>
            ))}
          </Stack>
          {!metrics.trends?.length ? <EmptyState icon="ri-line-chart-line" text={t('resources.noTrendData')} /> : (
            <Box sx={{ width: '100%', flex: 1, minHeight: 240, position: 'relative' }}>
              <Box sx={{ position: 'absolute', inset: 0 }}>
                <ResourceAreaChart data={metrics.trends} lines={[
                  { key: 'netin', label: t('resources.netIn'), color: COLORS.info },
                  { key: 'netout', label: t('resources.netOut'), color: COLORS.network },
                ]} />
              </Box>
            </Box>
          )}
        </>
      )}
    </SectionCard>
  )
}
