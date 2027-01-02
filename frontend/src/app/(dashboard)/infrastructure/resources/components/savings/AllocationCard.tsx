'use client'

import { Box, Skeleton, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import { useLocale, useTranslations } from 'next-intl'

import type { OverprovisioningData } from '../../types'
import type { Recoverable } from '../../algorithms/rightsizing'
import { COLORS } from '../../constants'
import { moaviText } from '@/lib/moavi/theme/readableColor'
import { PagedTable, SectionCard } from '../cockpit/ui'

// Allocation ratios past which a node is crowded (same scale as before the redesign).
const RAM_RATIO_WARN = 1.3
const CPU_RATIO_WARN = 4
// 노드 8줄 남짓 (머리줄 포함)
const NODE_LIST_MAX_H = 316

function ratioColor(ratio: number, warn: number): string | undefined {
  if (ratio > warn) return 'error.main'
  if (ratio > warn * 0.85) return 'warning.main'

  return undefined
}

function Split({ title, physical, ratio, usedPct, color, detail }: { detail: string; title: string; physical: string; ratio: string; usedPct: number; color: string }) {
  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" sx={{ mb: 0.5 }}>
        <Typography variant="body2"><Box component="b" sx={{ color: moaviText(color) }}>{title}</Box>{` · ${physical}`}</Typography>
        <Typography variant="body2" fontWeight={700}>{ratio}</Typography>
      </Stack>
      <Box sx={{ display: 'flex', height: 11, borderRadius: '6px', my: '6px', overflow: 'hidden' }}>
        <Box sx={{ width: `${usedPct}%`, background: `linear-gradient(90deg, ${color}aa, ${color})` }} />
        <Box sx={{ flex: 1, bgcolor: alpha(color, 0.2) }} />
      </Box>
      <Typography variant="caption" color="text.secondary">{detail}</Typography>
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

  // MOAVI: '유휴'는 남은 물리 자원으로 오해됨 → 할당했지만 쓰지 않는 양으로 풀어 씀 (보고서 범례와 같은 말)
  const detail = (metric: { used: number; allocated: number }, unit: string) => {
    const used = n(metric.used) + unit, idle = n(Math.max(0, metric.allocated - metric.used)) + unit
    return locale === 'en' ? `Used ${used} · allocated but idle ${idle}` : `사용 ${used}　·　할당했지만 놀고 있음 ${idle}`
  }

  return (
    <SectionCard id="cockpit-allocation" icon="ri-pie-chart-2-line" title={t('resources.overview.allocation')} fill>
      {loading ? <Skeleton variant="rectangular" height={260} /> : !data || !recoverable ? (
        <Typography variant="body2" color="text.secondary">{t('resources.overprovisioningDataNotAvailable')}</Typography>
      ) : (
        <Stack spacing="14px" sx={{ flex: 1, minHeight: 0 }}>
          <Split detail={detail(data.ram, ' GB')} title={t('resources.rightsizing.memory')} physical={t('resources.rightsizing.physicalGb', { gb: n(data.ram.physical) })} ratio={t('resources.rightsizing.ratio', { ratio: r(recoverable.ramRatio) })} usedPct={recoverable.ramUsedPct} color={COLORS.ram} />
          <Split detail={detail(data.cpu, locale === 'en' ? ' vCPU' : t('resources.rightsizing.vcpuUnit'))} title="CPU" physical={t('resources.rightsizing.physicalCores', { cores: n(data.cpu.physical) })} ratio={t('resources.rightsizing.ratio', { ratio: r(data.cpu.ratio) })} usedPct={recoverable.cpuUsedPct} color={COLORS.info} />
          {recoverable.ramGB > 0 && (
            <Box sx={{ px: 1.25, py: 1, borderRadius: 1, bgcolor: alpha(COLORS.ram, 0.08), border: 1, borderColor: alpha(COLORS.ram, 0.25) }}>
              <Typography variant="caption" component="div" sx={{ lineHeight: 1.6 }}>
                <i className="ri-lightbulb-line" aria-hidden style={{ marginRight: 4 }} />
                {t('resources.overview.after', { before: recoverable.ramRatio.toFixed(2), after: recoverable.ramRatioAfter.toFixed(2) })}
              </Typography>
            </Box>
          )}
          {nodes.length > 0 && (
            // MOAVI: 노드가 많으면 표 안에서만 스크롤 — 카드가 길어지면 옆 '줄일 수 있는 VM' 카드가 같이 늘어나 빈칸이 생김
            <Box sx={{ mx: '-16px', mb: '-16px', maxHeight: NODE_LIST_MAX_H, overflowY: 'auto' }}>
              <PagedTable items={nodes}>{rows => (
                <Table size="small" stickyHeader>
                  <TableHead>
                    <TableRow>
                      <TableCell>{t('resources.rightsizing.colNode')}</TableCell>
                      <TableCell align="right">{t('resources.rightsizing.colRamRatio')}</TableCell>
                      <TableCell align="right">{t('resources.rightsizing.colCpuRatio')}</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rows.map(node => (
                      <TableRow key={`${node.connectionId ?? ''}:${node.name}`}>
                        <TableCell>{node.name}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700, color: ratioColor(node.ramRatio, RAM_RATIO_WARN) }}>{r(node.ramRatio)}</TableCell>
                        <TableCell align="right" sx={{ color: ratioColor(node.cpuRatio, CPU_RATIO_WARN) }}>{r(node.cpuRatio, 1)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}</PagedTable>
            </Box>
          )}
        </Stack>
      )}
    </SectionCard>
  )
}
