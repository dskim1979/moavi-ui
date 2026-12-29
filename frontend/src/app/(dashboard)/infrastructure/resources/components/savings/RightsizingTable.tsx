'use client'

import { useMemo, useState } from 'react'

import { Box, Chip, Skeleton, Stack, Table, TableBody, TableCell, TableHead, TableRow, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { useLocale, useTranslations } from 'next-intl'

import type { OverprovisioningData, VmIdentity } from '../../types'
import { sortCandidates, type RightsizingSort } from '../../algorithms/rightsizing'
import { COLORS } from '../../constants'
import { parseResourceVmId } from '../../helpers'
import { EmptyState, SectionCard } from '../cockpit/ui'

function Use({ pct, color }: { pct: number; color: string }) {
  return (
    <Stack direction="row" alignItems="center" spacing={0.75} sx={{ minWidth: 92 }}>
      <Box sx={{ flex: 1, height: 6, borderRadius: 3, bgcolor: 'action.hover', position: 'relative', overflow: 'hidden' }}>
        <Box sx={{ position: 'absolute', inset: 0, width: `${Math.min(100, Math.max(0, pct))}%`, bgcolor: color, borderRadius: 3 }} />
      </Box>
      <Typography variant="caption" sx={{ minWidth: 30, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{`${Math.round(pct)}%`}</Typography>
    </Stack>
  )
}

/**
 * MOAVI: running guests that could give back memory or vCPUs, biggest saving first,
 * with what to resize them to. A row opens the guest in the VM drawer.
 */
export default function RightsizingTable({ data, loading, onOpenVm }: {
  data: OverprovisioningData | null
  loading?: boolean
  onOpenVm: (vm: VmIdentity) => void
}) {
  const t = useTranslations()
  const locale = useLocale()
  const [sort, setSort] = useState<RightsizingSort>('ram')
  const vms = useMemo(() => sortCandidates(data?.topOverprovisioned ?? [], sort), [data, sort])
  const n = (value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value)
  const sumRam = vms.reduce((s, vm) => s + vm.potentialSavings.ramGB, 0)
  const sumCpu = vms.reduce((s, vm) => s + vm.potentialSavings.cpu, 0)
  const arrow = <Box component="span" sx={{ color: 'text.secondary', mx: 0.5 }}>→</Box>
  const to = (value: string) => <Box component="span" sx={{ color: COLORS.success, fontWeight: 800 }}>{value}</Box>

  return (
    <SectionCard
      id="cockpit-rightsizing"
      icon="ri-scissors-cut-line"
      title={t('resources.rightsizing.tableTitle')}
      action={(
        <>
          {vms.length > 0 && <Chip size="small" label={t('resources.rightsizing.count', { count: vms.length })} sx={{ height: 22, fontWeight: 700, bgcolor: 'rgba(245,158,11,0.12)', color: '#b45309' }} />}
          <ToggleButtonGroup size="small" exclusive value={sort} onChange={(_e, v: RightsizingSort | null) => v && setSort(v)} aria-label={t('resources.rightsizing.sortBy')} sx={{ height: 26 }}>
            <ToggleButton value="ram" sx={{ px: 1.25, py: 0, textTransform: 'none', fontSize: 12 }}>{t('resources.rightsizing.sortRam')}</ToggleButton>
            <ToggleButton value="cpu" sx={{ px: 1.25, py: 0, textTransform: 'none', fontSize: 12 }}>{t('resources.rightsizing.sortCpu')}</ToggleButton>
          </ToggleButtonGroup>
        </>
      )}
      flush
      fill
    >
      {loading ? (
        <Box sx={{ p: 2 }}><Skeleton variant="rectangular" height={260} /></Box>
      ) : vms.length === 0 ? (
        <EmptyState icon="ri-checkbox-circle-line" text={data ? t('resources.allVmsCorrectlySized') : t('resources.overprovisioningDataNotAvailable')} />
      ) : (
        <Box sx={{ overflowX: 'auto', flex: 1 }}>
          <Table size="small" sx={{ '& td, & th': { whiteSpace: 'nowrap' } }}>
            <TableHead>
              <TableRow>
                <TableCell>{t('resources.rightsizing.colVm')}</TableCell>
                <TableCell>{t('resources.rightsizing.colNode')}</TableCell>
                <TableCell>{t('resources.rightsizing.colRam')}</TableCell>
                <TableCell>{t('resources.rightsizing.colRamUse')}</TableCell>
                <TableCell align="right">{t('resources.rightsizing.colRamCut')}</TableCell>
                <TableCell>{t('resources.rightsizing.colCpu')}</TableCell>
                <TableCell>{t('resources.rightsizing.colCpuUse')}</TableCell>
                <TableCell align="right">{t('resources.rightsizing.colCpuCut')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {vms.map(vm => {
                const ids = vm.id ? parseResourceVmId(vm.id) : null

                return (
                  <TableRow
                    key={vm.id ?? vm.vmid}
                    hover={Boolean(ids)}
                    onClick={ids && vm.id ? () => onOpenVm({ id: vm.id!, name: vm.name, node: ids.node, connId: ids.connId, type: ids.type, vmid: ids.vmid }) : undefined}
                    sx={{ cursor: ids ? 'pointer' : 'default' }}
                  >
                    <TableCell>
                      <Typography variant="body2" fontWeight={700}>{vm.name}</Typography>
                      {vm.connName && <Typography variant="caption" color="text.secondary">{vm.connName}</Typography>}
                    </TableCell>
                    <TableCell>{vm.node}</TableCell>
                    <TableCell>{`${n(vm.ramAllocatedGB)} GB`}{arrow}{to(`${n(vm.recommendedRamGB)} GB`)}</TableCell>
                    <TableCell><Use pct={vm.ramUsedPct} color={COLORS.ram} /></TableCell>
                    <TableCell align="right" sx={{ color: COLORS.ram, fontWeight: 800 }}>{vm.potentialSavings.ramGB > 0 ? `−${n(vm.potentialSavings.ramGB)} GB` : '—'}</TableCell>
                    <TableCell>{vm.cpuAllocated}{arrow}{to(String(vm.recommendedCpu))}</TableCell>
                    <TableCell><Use pct={vm.cpuUsedPct} color={COLORS.cpu} /></TableCell>
                    <TableCell align="right" sx={{ color: COLORS.cpu, fontWeight: 800 }}>{vm.potentialSavings.cpu > 0 ? `−${vm.potentialSavings.cpu}` : '—'}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </Box>
      )}
      <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap sx={{ px: 2, py: 1.25, borderTop: 1, borderColor: 'divider' }}>
        <Typography variant="caption" color="text.secondary">{t('resources.rightsizing.method')}</Typography>
        {vms.length > 0 && (
          <Typography variant="caption" fontWeight={700} sx={{ ml: 'auto' }}>
            {t('resources.rightsizing.sum', { count: vms.length, ram: n(sumRam), cpu: sumCpu })}
          </Typography>
        )}
      </Stack>
    </SectionCard>
  )
}
