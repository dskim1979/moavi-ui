'use client'

import { useState, type ReactNode } from 'react'

import { Box, ButtonBase, Card, Dialog, DialogContent, DialogTitle, IconButton, Stack, Tooltip, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import { useLocale, useTranslations } from 'next-intl'

import { moaviText } from '@/lib/moavi/theme/readableColor'
import type { GreenDisplay, GreenMetrics, HealthScoreHistoryEntry, KpiData, OverprovisioningData, StoppedAllocation, VmIdentity } from '../../types'
import type { Recoverable } from '../../algorithms/rightsizing'
import type { StoppedVm } from '../../hooks/useResourceData'
import { formatBytes, parseResourceVmId } from '../../helpers'
import { EmptyState } from '../cockpit/ui'
import { usePowerCost } from '../GreenMetricsCard'

function Cell({ icon, color, label, value, unit, note, hint, onClick, spark }: {
  icon: string
  color: string
  label: string
  value?: string
  unit: string
  note: string
  hint?: string
  onClick?: () => void
  spark?: ReactNode
}) {
  const t = useTranslations()
  return (
    <Tooltip describeChild title={hint ?? ''} arrow>
      <ButtonBase onClick={onClick} disabled={!onClick} sx={{
        display: 'flex', flexDirection: 'column', alignItems: 'start', textAlign: 'left', p: '16px 18px', minWidth: 0,
        '&:hover, &:focus-visible': { bgcolor: 'action.hover' },
        '&:not(:first-of-type)::before': { content: '""', position: 'absolute', left: 0, top: '16%', height: '68%', borderLeft: 1, borderColor: 'divider' },
      }}>
        <Stack component="span" direction="row" alignItems="center" gap="8px" fontSize={13} fontWeight={700}>
          <Box component="span" sx={{ width: 32, height: 32, display: 'grid', placeItems: 'center', bgcolor: alpha(color, 0.1), color: moaviText(color), borderRadius: '50%' }}>
            <i className={icon} aria-hidden style={{ fontSize: 17 }} />
          </Box>
          {label}
        </Stack>
        <Stack component="span" direction="row" alignItems="baseline" flexWrap="wrap" gap="4px" sx={{ my: '6px', lineHeight: 1.2, color: icon === 'ri-shut-down-line' || icon === 'ri-flashlight-line' ? 'text.primary' : moaviText(color),
          fontWeight: 800, fontSize: (value?.length ?? 0) > 6 ? 25 : 31 }}>
          {value ?? '—'}
          {value !== undefined && <Box component="span" color="text.secondary" fontWeight={600} fontSize={14}>{unit}</Box>}
          {spark}
        </Stack>
        <Typography component="span" variant="caption" color="text.secondary" sx={{ mt: 'auto' }}>
          {value === undefined ? t('resources.overview.empty') : note}
          {onClick && <i className="ri-arrow-right-s-line" aria-hidden style={{ fontSize: 14, verticalAlign: 'middle' }} />}
        </Typography>
      </ButtonBase>
    </Tooltip>
  )
}

function Spark({ history }: { history: HealthScoreHistoryEntry[] }) {
  const points = history.slice(-30).map(h => h.score)
  if (points.length < 2) return null
  const min = Math.min(...points)
  const span = Math.max(1, Math.max(...points) - min)
  const line = points.map((v, i) => `${(i / (points.length - 1)) * 50},${18 - ((v - min) / span) * 16}`).join(' ')

  return (
    <svg width="44" height="19" viewBox="-1 0 52 20" aria-hidden>
      <polyline fill="none" stroke="currentColor" strokeWidth="1.5" points={line} />
    </svg>
  )
}

export default function SavingsStrip({ data, recoverable, stopped, largestStopped = [], kpis, healthScore, history,
  toHandle, onOpenScore, green, greenConfigured = true, display, onJump, onOpenVm }: {
  data: OverprovisioningData | null
  recoverable: Recoverable | null
  stopped: StoppedAllocation | null
  largestStopped?: StoppedVm[]
  kpis: KpiData | null
  healthScore: number
  history: HealthScoreHistoryEntry[]
  toHandle: number
  onOpenScore: () => void
  green: GreenMetrics | null
  greenConfigured?: boolean
  display?: GreenDisplay
  onJump: (section: 'rightsizing' | 'allocation' | 'green') => void
  onOpenVm: (vm: VmIdentity) => void
}) {
  const t = useTranslations()
  const locale = useLocale()
  const cost = usePowerCost()
  const [showStopped, setShowStopped] = useState(false)
  const n = (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 0 })
  const showCost = greenConfigured && display?.showCost !== false
  const showScore = greenConfigured && display?.showScore !== false
  const monthly = green && showCost ? cost(green.cost.monthly, green.cost.currency) : null
  const stoppedNote = stopped ? t('resources.rightsizing.stoppedNote', { count: stopped.count, vcpu: stopped.vcpu, disk: formatBytes(stopped.diskBytes) }) : ''
  const count = 4 + Number(showScore) + Number(showCost)

  if (!kpis && !data && !green && !stopped?.count) {
    return (
      <Card id="cockpit-savings" variant="outlined">
        <EmptyState icon="ri-pie-chart-line" text={t('resources.overview.empty')} />
      </Card>
    )
  }

  return (
    <Card id="cockpit-savings" variant="outlined" sx={{
      display: 'grid', backgroundImage: 'linear-gradient(105deg, rgba(139,92,246,.07), transparent 34%, transparent 68%, rgba(16,185,129,.06))',
      gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))`,
      '@container (max-width: 1050px)': { gridTemplateColumns: `repeat(${count === 4 ? 2 : 3}, minmax(0, 1fr))` },
      '@container (max-width: 600px)': { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
      '@container (max-width: 320px)': { gridTemplateColumns: '1fr' },
    }}>
      <Cell icon="ri-ram-2-line" color="#7542eb" label={t('resources.overview.memory')}
        value={recoverable ? n(recoverable.ramGB) : undefined} unit="GB"
        note={data ? t('resources.overview.candidates', { count: data.recoverable?.vms ?? data.topOverprovisioned.length }) : ''}
        hint={data ? t('resources.rightsizing.ramNote', { vms: data.recoverable?.vms ?? data.topOverprovisioned.length, allocated: n(data.ram.allocated), used: n(data.ram.used) }) : ''}
        onClick={() => onJump('rightsizing')} />
      <Cell icon="ri-cpu-line" color="#1769ed" label={t('resources.overview.cpu')}
        value={recoverable ? n(recoverable.vcpu) : undefined} unit={t('resources.rightsizing.vcpuUnit')}
        note={data ? t('resources.overview.allocated', { count: n(data.cpu.allocated) }) : ''}
        hint={data ? t('resources.rightsizing.cpuNote', { allocated: n(data.cpu.allocated), used: n(data.cpu.used) }) : ''}
        onClick={() => onJump('allocation')} />
      <Cell icon="ri-shut-down-line" color="#b45b00" label={t('resources.overview.stopped')}
        value={stopped ? n(stopped.ramBytes / 1024 ** 3) : undefined} unit="GB"
        note={stopped ? t('resources.overview.stoppedCount', { count: stopped.count }) : ''}
        hint={stoppedNote} onClick={stopped ? () => setShowStopped(true) : undefined} />
      <Cell icon="ri-heart-pulse-line" color={healthScore >= 80 ? '#00877d' : healthScore >= 60 ? '#b45b00' : '#db2644'}
        label={t('resources.infrastructureHealth')} value={kpis ? String(healthScore) : undefined} unit="/ 100"
        spark={kpis && <Spark history={history} />} onClick={kpis ? onOpenScore : undefined}
        note={kpis ? t('resources.overview.active', kpis.vms) : ''}
        hint={kpis ? t('resources.rightsizing.scoreNote', { ...kpis.vms, count: toHandle }) : ''} />
      {showScore && <Cell icon="ri-leaf-line" color="#008858" label={t('resources.overview.score')}
        value={green ? n(green.efficiency.score) : undefined} unit={t('resources.overview.points')}
        note={green ? `PUE ${green.efficiency.pue} · ${t('resources.overview.perKw', { count: green.efficiency.vmPerKw })}` : ''}
        onClick={() => onJump('green')} />}
      {showCost && <Cell icon="ri-flashlight-line" color="#4959cd" label={t('resources.overview.monthlyCost')}
        value={monthly?.value} unit={monthly?.unit ?? ''} note={t('resources.overview.estimate')} onClick={() => onJump('green')} />}

      <Dialog open={showStopped} onClose={() => setShowStopped(false)} fullWidth maxWidth="sm" aria-labelledby="stopped-title">
        <DialogTitle id="stopped-title" sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          {t('resources.overview.stopped')}
          <IconButton aria-label={t('common.close')} onClick={() => setShowStopped(false)}><i className="ri-close-line" /></IconButton>
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2 }}>{stopped && formatBytes(stopped.ramBytes)} · {stoppedNote}</Typography>
          {largestStopped.length === 0 ? t('resources.overview.empty') : largestStopped.map(vm => (
            <ButtonBase key={vm.id} sx={{ width: '100%', justifyContent: 'space-between', gap: 2, py: '10px', textAlign: 'left',
              borderTop: 1, borderColor: 'divider', overflowWrap: 'anywhere', '&:hover': { bgcolor: 'action.hover' } }}
              onClick={() => {
                setShowStopped(false)
                onOpenVm({ id: vm.id, name: vm.name, ...parseResourceVmId(vm.id) })
              }}>
              <span>{vm.name} · {vm.connName} / {vm.node}</span>
              <span>{formatBytes(vm.ramBytes)} · {vm.vcpu} vCPU</span>
            </ButtonBase>
          ))}
        </DialogContent>
      </Dialog>
    </Card>
  )
}
