'use client'

import { useState } from 'react'

import { Box, ButtonBase, Stack, ToggleButton, ToggleButtonGroup, Typography, useTheme } from '@mui/material'
import { useTranslations } from 'next-intl'

import { GuestGlyph, NodeGlyph } from '@/components/ui/glyphs'

import type { ResourceThresholds, TopVm, VmIdentity } from '../../types'
import { formatBytes, parseResourceVmId } from '../../helpers'
import { EmptyState, SectionCard, UsageBar } from './ui'

type Metric = 'cpu' | 'ram'

// A bounded preview (the top 10 the overview computes); the inventory has the rest.
export default function TopConsumersCard({ topCpu, topRam, thresholds, onOpenVm }: {
  topCpu: TopVm[]
  topRam: TopVm[]
  thresholds: ResourceThresholds
  onOpenVm: (vm: VmIdentity) => void
}) {
  const t = useTranslations()
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const [metric, setMetric] = useState<Metric>('cpu')
  const rows = metric === 'cpu' ? topCpu : topRam
  const limits = metric === 'cpu' ? thresholds.cpu : thresholds.ram

  const open = (vm: TopVm) => {
    const { connId, type, node, vmid } = parseResourceVmId(vm.id)

    onOpenVm({ id: vm.id, name: vm.name, node, connId, type, vmid })
  }

  const row = {
    display: 'grid', gridTemplateColumns: '32px minmax(0, 1.4fr) minmax(0, 0.8fr) minmax(0, 0.8fr) minmax(0, 1.25fr)',
    alignItems: 'center', gap: '10px', px: '16px', minHeight: 35, textAlign: 'left', width: '100%',
    '@container (max-width: 520px)': {
      gridTemplateColumns: '24px minmax(0, 1fr) minmax(0, 1fr)', py: '6px',
      '& > :first-child': { gridRow: 'span 2' },
    },
  } as const

  return (
    <SectionCard
      icon="ri-fire-line"
      title={t('resources.overview.consumers')}
      subtitle={t('resources.overview.topTen')}
      flush
      action={(
        <ToggleButtonGroup size="small" exclusive value={metric} onChange={(_e, v: Metric | null) => v && setMetric(v)}>
          <ToggleButton value="cpu">CPU</ToggleButton>
          <ToggleButton value="ram">RAM</ToggleButton>
        </ToggleButtonGroup>
      )}
    >
      {rows.length === 0 ? (
        <EmptyState icon="ri-fire-line" text={t('resources.cockpit.noConsumers')} />
      ) : (
        <Stack divider={<Box sx={{ borderBottom: '1px solid', borderColor: 'divider' }} />}>
          <Box sx={{ ...row, fontSize: 12, color: 'text.secondary', bgcolor: 'action.hover', fontWeight: 600 }}>
            <span>{t('resources.overview.rank')}</span><span>{t('resources.overview.guest')}</span><span>{t('resources.node')}</span>
            <span>{t('resources.overview.assigned')}</span><span>{t('resources.cockpit.colUsage')}</span>
          </Box>
          {rows.map((vm, index) => {
            const { type } = parseResourceVmId(vm.id)

            return (
              <ButtonBase key={vm.id} onClick={() => open(vm)} sx={{ ...row, '&:hover, &:focus-visible': { bgcolor: 'action.hover' } }}>
                <Typography fontSize={13} color="text.secondary">{index + 1}</Typography>
                <Stack direction="row" gap="6px" alignItems="center">
                  <GuestGlyph type={type} status="running" dotBorder={theme.palette.background.paper} />
                  <Typography fontSize={13} fontWeight={600}>{vm.name}</Typography>
                </Stack>
                <Stack direction="row" alignItems="center" gap="4px">
                  <NodeGlyph status="online" dark={dark} dotBorder={theme.palette.background.paper} />
                  <Typography fontSize={13}>{vm.node}</Typography>
                </Stack>
                <Typography fontSize={13}>
                  {metric === 'cpu' ? `${vm.cpuAllocated} vCPU` : formatBytes(vm.ramAllocated)}
                </Typography>
                <UsageBar pct={metric === 'cpu' ? vm.cpu : vm.ram} warning={limits.warning} critical={limits.critical} width={150} />
              </ButtonBase>
            )
          })}
        </Stack>
      )}
    </SectionCard>
  )
}
