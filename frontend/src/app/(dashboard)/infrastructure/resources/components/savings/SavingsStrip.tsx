'use client'

import { Box, ButtonBase, Card, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import { useLocale, useTranslations } from 'next-intl'

import type { HealthScoreHistoryEntry, KpiData, OverprovisioningData, StoppedAllocation } from '../../types'
import type { Recoverable } from '../../algorithms/rightsizing'
import { COLORS } from '../../constants'
import { formatBytes } from '../../helpers'

const GiB = 1024 ** 3

function Cell({ icon, color, label, value, unit, note, highlight = false }: {
  icon: string
  color: string
  label: string
  value: string
  unit: string
  note: React.ReactNode
  highlight?: boolean
}) {
  return (
    <Box sx={{ p: 2, minWidth: 0, ...(highlight && { background: `linear-gradient(90deg, ${alpha(color, 0.1)}, transparent)` }) }}>
      <Typography variant="body2" color="text.secondary" fontWeight={600} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }} noWrap>
        <i className={icon} aria-hidden style={{ color, fontSize: 16 }} />{label}
      </Typography>
      <Typography sx={{ mt: 0.5, fontWeight: 800, lineHeight: 1.15, fontSize: highlight ? 36 : 30, color: highlight ? color : 'text.primary', fontVariantNumeric: 'tabular-nums' }}>
        {value}
        <Typography component="span" sx={{ fontSize: 14, fontWeight: 700, color: 'text.secondary', ml: 0.5 }}>{unit}</Typography>
      </Typography>
      <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.25 }}>{note}</Typography>
    </Box>
  )
}

function Spark({ history }: { history: HealthScoreHistoryEntry[] }) {
  const points = history.slice(-30).map(h => h.score)
  if (points.length < 2) return null
  const min = Math.min(...points, 80)
  const max = 100
  const line = points.map((v, i) => `${(i / (points.length - 1)) * 200},${26 - ((v - min) / Math.max(1, max - min)) * 24}`).join(' ')

  return (
    <svg width="100%" height="24" viewBox="0 0 200 26" preserveAspectRatio="none" aria-hidden style={{ display: 'block', marginTop: 4 }}>
      <polyline fill="none" stroke={COLORS.success} strokeWidth="2" vectorEffect="non-scaling-stroke" points={line} />
    </svg>
  )
}

/**
 * MOAVI: the first band of the resources page. What the guests could give back
 * comes first (memory leads: it is what costs most today), then what stopped guests
 * hold, then the health score, which opens its breakdown.
 */
export default function SavingsStrip({ data, recoverable, stopped, kpis, healthScore, history, toHandle, onOpenScore }: {
  data: OverprovisioningData | null
  recoverable: Recoverable | null
  stopped: StoppedAllocation | null
  kpis: KpiData | null
  healthScore: number
  history: HealthScoreHistoryEntry[]
  toHandle: number
  onOpenScore: () => void
}) {
  const t = useTranslations()
  const locale = useLocale()
  const n = (value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value)
  const scoreColor = healthScore >= 80 ? COLORS.success : healthScore >= 60 ? COLORS.warning : COLORS.error

  return (
    <Card id="cockpit-savings" variant="outlined" sx={{
      borderRadius: 1.5, scrollMarginTop: 88, display: 'grid',
      gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: '1.35fr 1fr 1fr 1fr' },
      '& > *:not(:first-of-type)': { borderLeft: { lg: '1px solid var(--mui-palette-divider)' }, borderTop: { xs: '1px solid var(--mui-palette-divider)', lg: 0 }, borderColor: { xs: 'divider', lg: 'divider' } },
    }}>
      <Cell
        highlight
        icon="ri-ram-2-line"
        color={COLORS.ram}
        label={t('resources.rightsizing.ramTitle')}
        value={recoverable ? n(recoverable.ramGB) : '-'}
        unit="GB"
        note={data ? t('resources.rightsizing.ramNote', { vms: data.recoverable?.vms ?? data.topOverprovisioned.length, allocated: n(data.ram.allocated), used: n(data.ram.used) }) : t('resources.overprovisioningDataNotAvailable')}
      />
      <Cell
        icon="ri-cpu-line"
        color={COLORS.cpu}
        label={t('resources.rightsizing.cpuTitle')}
        value={recoverable ? n(recoverable.vcpu) : '-'}
        unit={t('resources.rightsizing.vcpuUnit')}
        note={data ? t('resources.rightsizing.cpuNote', { allocated: n(data.cpu.allocated), used: n(data.cpu.used) }) : ''}
      />
      <Cell
        icon="ri-shut-down-line"
        color="#64748b"
        label={t('resources.rightsizing.stoppedTitle')}
        value={stopped ? n(stopped.ramBytes / GiB) : '-'}
        unit="GB"
        note={stopped ? t('resources.rightsizing.stoppedNote', { count: stopped.count, vcpu: stopped.vcpu, disk: formatBytes(stopped.diskBytes) }) : ''}
      />
      <ButtonBase onClick={onOpenScore} aria-label={t('resources.rightsizing.scoreOpen')} sx={{ display: 'block', textAlign: 'left', '&:hover': { bgcolor: 'action.hover' } }}>
        <Cell
          icon="ri-heart-pulse-line"
          color={scoreColor}
          label={t('resources.infrastructureHealth')}
          value={String(healthScore)}
          unit="/ 100"
          note={(
            <>
              <Spark history={history} />
              {t('resources.rightsizing.scoreNote', { running: kpis?.vms.running ?? 0, total: kpis?.vms.total ?? 0, count: toHandle })}
            </>
          )}
        />
      </ButtonBase>
    </Card>
  )
}
