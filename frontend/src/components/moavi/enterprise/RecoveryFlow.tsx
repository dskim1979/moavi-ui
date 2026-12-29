'use client'

import { Box, Button, Chip, useTheme } from '@mui/material'
import { useTranslations } from 'next-intl'

import { ProductLogo } from '@/components/automation/site-recovery/RecoveryNavigation'
import { cardStyle } from './DashboardParts'
import { oldestSync, type DrCardActions, type DrCardEntry } from './MoaviDrCards'
import { srBytes } from './srDashboard'

export type DailyCount = number | null | undefined

export default function RecoveryFlow({ entry, status, kpis, count, actual, target, actions, onRunbook, paused }: {
  entry: DrCardEntry
  status: string
  kpis?: { protected_vms: number; replicated_bytes: number }
  count: DailyCount
  actual?: number | null
  target?: number | null
  actions: DrCardActions
  onRunbook?: () => void
  paused?: boolean
}) {
  const t = useTranslations('siteRecovery.workspace')
  const dark = useTheme().palette.mode === 'dark'
  const { group, model, source, failedOver, state } = entry
  const last = oldestSync(group)
  const seconds = actual === undefined && last ? (Date.now() - Date.parse(last)) / 1000 : actual
  const age = seconds != null && Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : null
  const duration = (n: number) => {
    if (n < 60) return t('seconds', { n })
    const h = Math.floor(n / 3600)
    const m = Math.floor(n / 60) % 60
    return [h && t('hours', { n: h }), m && t('minutes', { n: m })].filter(Boolean).join(' ')
  }
  const meets = age == null || !target ? null : age <= target
  const color = meets == null ? 'text.secondary' : meets ? dark ? '#52efb2' : '#06754f' : dark ? '#ff8999' : '#c32d43'
  const healthy = !paused && !failedOver && (state === 'ok' || state === 'sync')
  const moving = healthy && age != null && meets !== false
  const vmware = model[source].product?.includes('VMware')
  const orange = '#ff7900'
  const brand = vmware ? '#90ba18' : orange
  const site = (from: boolean) => {
    const endpoint = model[from ? source : source === 'a' ? 'b' : 'a']
    const glow = from ? brand : orange
    return <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '20px', minWidth: 0 }}>
      <Box sx={{ display: 'grid', placeItems: 'center', width: { xs: 58, lg: 86 }, aspectRatio: '1', flexShrink: 0,
        borderRadius: '27%', bgcolor: 'background.paper', border: '1px solid ' + glow + '99', position: 'relative',
        boxShadow: '0 0 34px ' + glow + '55, 0 4px 12px ' + glow + '38',
        '&:before': { content: '""', position: 'absolute', inset: -12, borderRadius: '50%', border: '1px solid ' + glow + '40' },
        '& img': { width: '65%', height: 'auto' } }}>
        <ProductLogo vmware={from && vmware} size={56} />
      </Box>
      <Box sx={{ fontSize: 13, color: 'text.secondary', fontWeight: 600 }}>
        {t(from ? 'from' : 'to')}
        <Box sx={{ color: 'text.primary', fontSize: 22, my: '3px', fontWeight: 750 }}>{endpoint.location || endpoint.name || t('unknown')}</Box>
        {endpoint.product}
      </Box>
    </Box>
  }
  const metrics = [
    ['ri-shield-check-line', '#357aff', t('protected'), kpis?.protected_vms != null ? t('vms', { n: kpis.protected_vms }) : t('noData')],
    ['ri-stack-line', '#0099ac', t('bytes'), kpis?.replicated_bytes != null ? srBytes(kpis.replicated_bytes) : t('noData')],
    ['ri-refresh-line', '#8261e7', t('syncs'), count === undefined ? t('loading') : count == null ? t('partial') : count ? t('times', { n: count }) : t('noData')]
  ]
  return <Box data-testid='recovery-flow' sx={cardStyle}>
    <Box sx={{ p: '18px 24px 26px', background: 'linear-gradient(100deg,' + brand + '22,transparent 44%,transparent 56%,' + orange + '22)' }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', fontSize: 18 }}>
        <i aria-hidden className='ri-shield-check-line' /><strong>{group.name}</strong>
        <Chip size='small' label={status} color={healthy ? 'success' : failedOver ? 'warning' : state === 'bad' ? 'error' : 'default'} />
        <Box sx={{ display: 'flex', gap: '10px', ml: 'auto', flexWrap: 'wrap' }}>
          {failedOver && actions.test.onClick && <Button variant='outlined' onClick={actions.test.onClick}>{t('testSwitch')}</Button>}
          {failedOver && actions.planned.onClick && actions.plannedTitle && <Button variant='outlined' onClick={actions.planned.onClick}>{actions.plannedTitle}</Button>}
          {!failedOver && !paused && actions.sync.onClick && <Button data-testid='flow-sync' variant='outlined' disabled={actions.sync.busy}
            startIcon={<i className='ri-refresh-line' />} onClick={actions.sync.onClick}>{t('sync')}</Button>}
          {onRunbook && <Button data-testid={'flow-runbook-' + group.id} variant='outlined' startIcon={<i className='ri-book-line' />} onClick={onRunbook}>{t('runbook')}</Button>}
        </Box>
      </Box>
      {actions.sync.note && <Box role='status' sx={{ color: actions.sync.note.ok ? 'success.main' : 'error.main' }}>{actions.sync.note.text}</Box>}
      <Box sx={{ display: 'grid', alignItems: 'center', gap: '24px', mt: '18px', gridTemplateColumns: { xs: '1fr', md: '1fr 1.2fr 1fr' } }}>
        {site(true)}
        <Box sx={{ textAlign: 'center', color: 'text.secondary' }}>
          {t('rpo')} <Box component='strong' data-testid='flow-rpo' sx={{ color, fontSize: { xs: 28, md: 36 }, ml: 1 }}>{age == null ? t('noData') : duration(age)}</Box>
          <Box aria-hidden data-moving={moving} sx={{ my: '12px', height: 3, position: 'relative', color: orange,
            background: moving ? 'linear-gradient(90deg,' + brand + ',' + orange + ')' : 'repeating-linear-gradient(90deg,currentColor 0 6px,transparent 6px 11px)',
            '&:after': { content: '""', position: 'absolute', right: -4, top: -5, border: '6px solid transparent', borderRight: 0, borderLeft: '10px solid currentColor' },
            '@keyframes srTransfer': { from: { left: 0 }, to: { left: '99%' } },
            '@media (prefers-reduced-motion: no-preference)': moving ? {
              '&:before': { content: '""', position: 'absolute', top: -3, width: 9, height: 9, bgcolor: orange, borderRadius: '50%',
                boxShadow: '0 0 0 4px #ff790030, 0 0 12px #ff7900', animation: 'srTransfer 3s linear infinite' }
            } : {} }} />
          {t('goal')} {target ? duration(target) : '—'} {model.method[0] && ' · ' + model.method[0].split(' · ')[0]}
        </Box>
        {site(false)}
      </Box>
    </Box>
    <Box sx={{ display: 'grid', gridTemplateColumns: { sm: 'repeat(3,minmax(0,1fr))' }, py: '14px', borderTop: '1px solid var(--dash-line)' }}>
      {metrics.map(([icon, tint, label, value], i) => <Box key={label} title={i === 2 ? t('countHint') : undefined}
        sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: '10px', color: 'text.secondary',
          borderLeft: i ? '1px solid var(--dash-line)' : 0 }}>
        <Box component='i' aria-hidden className={icon} sx={{ borderRadius: '50%', p: '6px', fontSize: 20, bgcolor: tint + '22', color: tint }} />
        {label}<Box component='strong' sx={{ fontSize: 19, color: 'text.primary' }}>{value}</Box>
      </Box>)}
    </Box>
  </Box>
}
