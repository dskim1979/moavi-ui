'use client'

import { useEffect, useState, useCallback } from 'react'

import {
  Box,
  Chip,
  CircularProgress,
  Drawer,
  IconButton,
  Stack,
  Typography,
  ToggleButtonGroup,
  ToggleButton,
} from '@mui/material'
import { useTranslations } from 'next-intl'

import type { VmIdentity } from '../types'
import type { RrdTimeframe, SeriesPoint } from '../../inventory/types'
import { fetchRrd, buildSeriesFromRrd } from '../../inventory/helpers'
import ResourceAreaChart, { type Series } from './ResourceAreaChart'
import { SectionCard } from './cockpit/ui'
import { COLORS } from '../constants'

type Props = {
  vm: VmIdentity | null
  onClose: () => void
}

const TIMEFRAME_OPTIONS: { label: string; value: RrdTimeframe }[] = [
  { label: '1h', value: 'hour' },
  { label: '24h', value: 'day' },
  { label: '7d', value: 'week' },
  { label: '30d', value: 'month' },
  { label: '1y', value: 'year' },
]

export default function VmDetailDrawer({ vm, onClose }: Props) {
  const t = useTranslations()
  const charts: { title: string; icon: string; percent?: boolean; lines: Series<SeriesPoint>[] }[] = [
    { title: t('resources.cpuUsage'), icon: 'ri-cpu-line', percent: true,
      lines: [{ key: 'cpuPct', color: COLORS.cpu, label: 'CPU' }] },
    { title: t('resources.memoryUsage'), icon: 'ri-ram-2-line', percent: true,
      lines: [{ key: 'ramPct', color: COLORS.ram, label: 'RAM' }] },
    { title: t('resources.networkIoDetail'), icon: 'ri-exchange-line', lines: [
      { key: 'netInBps', color: COLORS.info, label: t('resources.netIn') },
      { key: 'netOutBps', color: COLORS.network, label: t('resources.netOut') },
    ] },
    { title: t('resources.diskIoDetail'), icon: 'ri-hard-drive-2-line', lines: [
      { key: 'diskReadBps', color: COLORS.info, label: t('resources.diskRead') },
      { key: 'diskWriteBps', color: COLORS.network, label: t('resources.diskWrite') },
    ] },
  ]
  const [tf, setTf] = useState<RrdTimeframe>('hour')
  const [series, setSeries] = useState<SeriesPoint[]>([])
  const [loading, setLoading] = useState(false)

  const loadRrd = useCallback(async () => {
    if (!vm) return
    setLoading(true)
    try {
      const path = `/nodes/${vm.node}/${vm.type}/${vm.vmid}`
      const raw = await fetchRrd(vm.connId, path, tf)
      setSeries(buildSeriesFromRrd(raw))
    } catch (e) {
      console.error('Failed to fetch VM RRD:', e)
      setSeries([])
    } finally {
      setLoading(false)
    }
  }, [vm?.connId, vm?.node, vm?.type, vm?.vmid, tf])

  useEffect(() => {
    if (vm) void loadRrd()
  }, [vm, loadRrd])

  // Reset timeframe when VM changes
  useEffect(() => {
    setTf('hour')
  }, [vm?.id])

  return (
    <Drawer
      anchor="right"
      open={!!vm}
      onClose={onClose}
      PaperProps={{
        sx: { width: 'min(810px, 100%)', top: { sm: 16 }, maxHeight: { sm: 'calc(100dvh - 32px)' }, height: 'auto',
          borderRadius: { sm: '14px 0 0 14px' }, overflowWrap: 'anywhere' },
      }}
    >
      {vm && (
        <Box sx={{ minWidth: 0 }}>
          {/* Header */}
          <Stack
            direction="row"
            alignItems="center"
            justifyContent="space-between"
            sx={{ px: 2.5, py: 2, borderBottom: 1, borderColor: 'divider' }}
          >
            <Stack direction="row" alignItems="center" spacing={1.5}>
              <i className="ri-computer-line" style={{ fontSize: 22, color: COLORS.primary }} />
              <Box>
                <Typography variant="h6" fontWeight={700} sx={{ lineHeight: 1.3 }}>
                  {vm.name}
                </Typography>
                <Stack direction="row" spacing={0.5} alignItems="center">
                  <Chip
                    size="small"
                    label={vm.node}
                    sx={{ height: 20, fontSize: 10, fontWeight: 600 }}
                  />
                  <Typography variant="caption" color="text.secondary">
                    {String(vm.type).toUpperCase()} #{vm.vmid}
                  </Typography>
                </Stack>
              </Box>
            </Stack>
            <IconButton aria-label={t('common.close')} onClick={onClose} size="small">
              <i className="ri-close-line" style={{ fontSize: 20 }} />
            </IconButton>
          </Stack>

          <ToggleButtonGroup exclusive size="small" value={tf} aria-label={t('availability.periods.label')}
            onChange={(_, next) => { if (next) setTf(next) }} sx={{ m: '16px', flexWrap: 'wrap' }}>
            {TIMEFRAME_OPTIONS.map(opt => (
              <ToggleButton key={opt.value} value={opt.value} sx={{ px: '10px', py: '4px', textTransform: 'none' }}>
                {t(`availability.periods.${opt.label}`)}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>

          <Box sx={{ px: '18px', pb: '18px' }}>
            {loading ? (
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', py: 10 }}>
                <CircularProgress size={28} />
              </Box>
            ) : series.length === 0 ? (
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', py: 10 }}>
                <Typography variant="body2" color="text.secondary">{t('resources.noTrendData')}</Typography>
              </Box>
            ) : (
              <Box sx={{ display: 'grid', gap: '16px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))' }}>
                {charts.map(({ title, icon, lines, percent }) => (
                  <SectionCard key={title} title={title} icon={icon} flush
                    subtitle={!percent && lines.map(line => (
                      <Box key={line.key} component="span" sx={{ mr: '8px' }}>
                        <Box component="span" sx={{ display: 'inline-block', mr: '4px', width: 9, height: 9, bgcolor: line.color, borderRadius: '50%' }} />
                        {line.label}
                      </Box>
                    ))}>
                    <Box sx={{ height: 180 }}>
                      <ResourceAreaChart data={series} lines={lines} timeframe={tf} percent={percent} />
                    </Box>
                  </SectionCard>
                ))}
              </Box>
            )}
          </Box>
        </Box>
      )}
    </Drawer>
  )
}
