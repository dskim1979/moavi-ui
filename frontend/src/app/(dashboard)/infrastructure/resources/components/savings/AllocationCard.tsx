'use client'

import { Box, Skeleton, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import { useLocale, useTranslations } from 'next-intl'

import type { OverprovisioningData } from '../../types'
import type { Recoverable } from '../../algorithms/rightsizing'
import { COLORS } from '../../constants'
import { SectionCard } from '../cockpit/ui'

// Allocation ratios past which a node is crowded (same scale as before the redesign).
const RAM_RATIO_WARN = 1.3
const CPU_RATIO_WARN = 4

function ratioColor(ratio: number, warn: number): string | undefined {
  if (ratio > warn) return COLORS.error
  if (ratio > warn * 0.85) return COLORS.warning

  return undefined
}

function Split({ title, physical, ratio, usedPct, color }: { title: string; physical: string; ratio: string; usedPct: number; color: string }) {
  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" sx={{ mb: 0.5 }}>
        <Typography variant="body2"><Box component="b" sx={{ color }}>{title}</Box>{` · ${physical}`}</Typography>
        <Typography variant="body2" fontWeight={700}>{ratio}</Typography>
      </Stack>
      <Box sx={{ display: 'flex', height: 20, borderRadius: 1, overflow: 'hidden' }}>
        <Box sx={{ width: `${usedPct}%`, bgcolor: color }} />
        <Box sx={{ flex: 1, bgcolor: alpha(color, 0.3) }} />
      </Box>
    </Box>
  )
}

/** MOAVI: allocated against physical, and how much of the allocation is idle. */
export default function AllocationCard({ data, recoverable, loading }: {
  data: OverprovisioningData | null
  recoverable: Recoverable | null
  loading?: boolean
}) {
  const t = useTranslations()
  const locale = useLocale()
  const n = (value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value)
  const r = (value: number, digits = 2) => `${value.toFixed(digits)} : 1`
  const nodes = [...(data?.perNode ?? [])].sort((a, b) => b.ramRatio - a.ramRatio)

  return (
    <SectionCard icon="ri-pie-chart-2-line" title={t('resources.rightsizing.allocTitle')} subtitle={t('resources.rightsizing.allocSub')} fill>
      {loading ? <Skeleton variant="rectangular" height={260} /> : !data || !recoverable ? (
        <Typography variant="body2" color="text.secondary">{t('resources.overprovisioningDataNotAvailable')}</Typography>
      ) : (
        <Stack spacing={1.75} sx={{ flex: 1, minHeight: 0 }}>
          <Split title={t('resources.rightsizing.memory')} physical={t('resources.rightsizing.physicalGb', { gb: n(data.ram.physical) })} ratio={t('resources.rightsizing.ratio', { ratio: r(recoverable.ramRatio) })} usedPct={recoverable.ramUsedPct} color={COLORS.ram} />
          <Split title="CPU" physical={t('resources.rightsizing.physicalCores', { cores: n(data.cpu.physical) })} ratio={t('resources.rightsizing.ratio', { ratio: r(data.cpu.ratio) })} usedPct={recoverable.cpuUsedPct} color={COLORS.cpu} />
          <Stack direction="row" spacing={1.5} sx={{ color: 'text.secondary' }}>
            <Typography variant="caption"><Box component="span" sx={{ display: 'inline-block', width: 9, height: 9, borderRadius: 0.5, bgcolor: 'text.secondary', mr: 0.5 }} />{t('resources.rightsizing.legendUsed')}</Typography>
            <Typography variant="caption"><Box component="span" sx={{ display: 'inline-block', width: 9, height: 9, borderRadius: 0.5, bgcolor: 'action.selected', mr: 0.5 }} />{t('resources.rightsizing.legendIdle')}</Typography>
          </Stack>
          {recoverable.ramGB > 0 && (
            <Box sx={{ px: 1.25, py: 1, borderRadius: 1, bgcolor: alpha(COLORS.ram, 0.08), border: 1, borderColor: alpha(COLORS.ram, 0.25) }}>
              <Typography variant="caption" component="div" sx={{ lineHeight: 1.6 }}>
                <i className="ri-lightbulb-line" aria-hidden style={{ marginRight: 4 }} />
                {t('resources.rightsizing.after', { before: r(recoverable.ramRatio), after: r(recoverable.ramRatioAfter) })}
              </Typography>
            </Box>
          )}
          {nodes.length > 0 && (
            <Box sx={{ flex: '1 1 0', minHeight: 160, overflowY: 'auto' }}>{/* MOAVI: 옆 표 높이만큼 채움 */}
              <Table size="small" stickyHeader>
                <TableHead>
                  <TableRow>
                    <TableCell>{t('resources.rightsizing.colNode')}</TableCell>
                    <TableCell align="right">{t('resources.rightsizing.colRamRatio')}</TableCell>
                    <TableCell align="right">{t('resources.rightsizing.colCpuRatio')}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {nodes.map(node => (
                    <TableRow key={`${node.connectionId ?? ''}:${node.name}`}>
                      <TableCell>{node.name}</TableCell>
                      <TableCell align="right" sx={{ fontWeight: 700, color: ratioColor(node.ramRatio, RAM_RATIO_WARN) }}>{r(node.ramRatio)}</TableCell>
                      <TableCell align="right" sx={{ color: ratioColor(node.cpuRatio, CPU_RATIO_WARN) }}>{r(node.cpuRatio, 1)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          )}
        </Stack>
      )}
    </SectionCard>
  )
}
