'use client'

import { useMemo, useState } from 'react'

import Link from 'next/link'

import { Box, Chip, Skeleton, Stack, Table, TableBody, TableCell, TableHead, TableRow, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material'
import { useLocale, useTranslations } from 'next-intl'

import type { OverprovisioningData, VmIdentity } from '../../types'
import { sortCandidates, type RightsizingSort } from '../../algorithms/rightsizing'
import { moaviText } from '@/lib/moavi/theme/readableColor'
import { tableLayout } from '../cockpit/tableLayout'
import { COLORS } from '../../constants'
import { parseResourceVmId } from '../../helpers'
import { EmptyState, SectionCard } from '../cockpit/ui'

function Use({ pct, color }: { pct: number; color: string }) {
  return (
    <Stack direction="row" alignItems="center" spacing={0.75} sx={{ minWidth: 52 }}>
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
export default function RightsizingTable({ data, loading, onOpenVm, policyNote, moreHref, useLabel }: {
  data: OverprovisioningData | null
  loading?: boolean
  onOpenVm: (vm: VmIdentity) => void
  /** MOAVI: 판단 정책 한 줄 — 있으면 고정 계산식 안내 대신 */
  policyNote?: string
  /** MOAVI: 줄일 수 있는 VM 화면 (판단 정책·근거·전체 목록) */
  moreHref?: string
  /** MOAVI: 사용률 열 이름 — 판단 정책의 판단 값(p95 등)과 같게 */
  useLabel?: string
}) {
  const t = useTranslations()
  const locale = useLocale()
  const [sort, setSort] = useState<RightsizingSort>('ram')
  const vms = useMemo(() => sortCandidates(data?.topOverprovisioned ?? [], sort), [data, sort])
  const n = (value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value)
  const sumRam = vms.reduce((s, vm) => s + vm.potentialSavings.ramGB, 0)
  const sumCpu = vms.reduce((s, vm) => s + vm.potentialSavings.cpu, 0)
  const arrow = <Box component="span" sx={{ color: 'text.secondary', mx: 0.5 }}>→</Box>
  const to = (value: string) => <Box component="span" sx={{ color: 'text.primary', fontWeight: 800 }}>{value}</Box>

  const labels = [
    t('resources.overview.connection'), t('resources.node'), t('resources.overview.gb'), useLabel || t('resources.cockpit.colUsage'),
    t('resources.overview.cut'), 'vCPU', useLabel || t('resources.cockpit.colUsage'), t('resources.overview.cut'),
  ]

  return (
    <SectionCard
      id="cockpit-rightsizing"
      icon="ri-scissors-cut-line"
      title={t('resources.rightsizing.tableTitle')}
      subtitle={vms.length > 0 && <Chip size="small" label={t('resources.rightsizing.count', { count: vms.length })} sx={{ height: 22, fontWeight: 700, bgcolor: 'action.selected', color: 'primary.main' }} />}
      action={(
          <ToggleButtonGroup size="small" exclusive value={sort} onChange={(_e, v: RightsizingSort | null) => v && setSort(v)} aria-label={t('resources.rightsizing.sortBy')} sx={{ height: 26 }}>
            <ToggleButton value="ram" sx={{ px: 1.25, py: 0, textTransform: 'none', fontSize: 12 }}>{t('resources.rightsizing.sortRam')}</ToggleButton>
            <ToggleButton value="cpu" sx={{ px: 1.25, py: 0, textTransform: 'none', fontSize: 12 }}>{t('resources.rightsizing.sortCpu')}</ToggleButton>
          </ToggleButtonGroup>
      )}
      flush
      fill
    >
      {loading ? (
        <Box sx={{ p: 2 }}><Skeleton variant="rectangular" height={260} /></Box>
      ) : vms.length === 0 ? (
        <EmptyState icon="ri-checkbox-circle-line" text={data ? t('resources.allVmsCorrectlySized') : t('resources.overprovisioningDataNotAvailable')} />
      ) : (
        <Box sx={{ flex: 1 }}>
          <Table size="small" sx={tableLayout(labels, 740)}>
            <TableHead>
              <TableRow>
                {labels.map((label, i) => <TableCell align={i === 4 || i === 7 ? 'right' : 'left'} key={i}>{label}</TableCell>)}
              </TableRow>
            </TableHead>
            <TableBody>
              {vms.map(vm => {
                const ids = vm.id ? parseResourceVmId(vm.id) : null

                return (
                  <TableRow
                    key={vm.id ?? vm.vmid}
                    hover={Boolean(ids)}
                    tabIndex={ids ? 0 : undefined}
                    onKeyDown={e => {
                      if (ids && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault()
                        e.currentTarget.click()
                      }
                    }}
                    onClick={ids && vm.id ? () => onOpenVm({ id: vm.id!, name: vm.name, node: ids.node, connId: ids.connId, type: ids.type, vmid: ids.vmid }) : undefined}
                    sx={{ cursor: ids ? 'pointer' : 'default', '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 } }}
                  >
                    <TableCell><Box>
                      <Typography variant="body2" fontWeight={700}>{vm.name}{vm.vmid ? <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 0.5 }}>#{vm.vmid}</Typography> : null}</Typography>
                      {vm.connName && <Typography variant="caption" color="text.secondary">{vm.connName}</Typography>}
                    </Box></TableCell>
                    <TableCell>{vm.node}</TableCell>
                    <TableCell><span>{n(vm.ramAllocatedGB)}{arrow}{to(n(vm.recommendedRamGB))}</span></TableCell>
                    <TableCell><Use pct={vm.ramUsedPct} color={COLORS.ram} /></TableCell>
                    <TableCell align="right" sx={{ color: moaviText(COLORS.ram), fontWeight: 800 }}>{vm.potentialSavings.ramGB > 0 ? `${n(vm.potentialSavings.ramGB)} GB` : '—'}</TableCell>
                    <TableCell><span>{vm.cpuAllocated}{arrow}{to(String(vm.recommendedCpu))}</span></TableCell>
                    <TableCell><Use pct={vm.cpuUsedPct} color={COLORS.info} /></TableCell>
                    <TableCell align="right" sx={{ color: 'primary.main', fontWeight: 800 }}>{vm.potentialSavings.cpu > 0 ? `${vm.potentialSavings.cpu}${t('resources.rightsizing.vcpuUnit')}` : '—'}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </Box>
      )}
      <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap sx={{ px: '18px', py: '12px', borderTop: 1, borderColor: 'divider' }}>
        <Tooltip title={policyNote || t('resources.rightsizing.method')} arrow>
          <Typography tabIndex={0} variant="caption" color="text.secondary">{policyNote ? (locale === 'en' ? 'Allocated → advised · by the sizing policy' : '할당 → 권장　·　판단 정책 기준') : t('resources.overview.method')} ⓘ</Typography>
        </Tooltip>
        {moreHref && (
          <Typography component={Link} href={moreHref} variant="caption" sx={{ fontWeight: 700, color: 'primary.main', textDecoration: 'none' }}>
            {locale === 'en' ? 'Policy and all VMs ›' : '판단 정책 · 전체 보기 ›'}
          </Typography>
        )}
        {vms.length > 0 && (
          <Typography variant="caption" fontWeight={700} sx={{ ml: 'auto' }}>
            {t('resources.overview.sum', { ram: n(sumRam), cpu: sumCpu })}
          </Typography>
        )}
      </Stack>
    </SectionCard>
  )
}
