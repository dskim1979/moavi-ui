'use client'

import { Box, Button, Chip, Skeleton, Stack, Typography } from '@mui/material'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'

import type { GreenDisplay, GreenMetrics } from '../types'
import { EmptyState, SectionCard } from './cockpit/ui'

export function usePowerCost() {
  const locale = useLocale()
  const t = useTranslations()

  return (amount: number, currency: string) => {
    const won = currency === 'KRW' && locale === 'ko'
    const symbol = /^[A-Z]{3}$/.test(currency)
      ? new Intl.NumberFormat(locale, { style: 'currency', currency }).formatToParts(amount).find(part => part.type === 'currency')?.value
      : currency
    const unit = won ? t('resources.overview.won') : symbol ?? currency
    const value = amount.toLocaleString(locale, { maximumFractionDigits: 4 })
    return { value, unit, formatted: value + (won ? '' : ' ') + unit }
  }
}

function Metric({ icon, name, value, detail }: { icon: string; name: string; value: string; detail: string }) {
  return (
    <Stack gap="4px" sx={{ px: '18px', borderInlineStart: 1, borderColor: 'divider', '&:first-of-type': { border: 0 } }}>
      <Typography variant="caption" color="text.secondary" fontWeight={600}>
        <i className={icon} aria-hidden style={{ color: '#10b981', verticalAlign: 'middle', marginRight: 6 }} />{name}
      </Typography>
      <Typography fontWeight={750} fontSize={18}>{value}</Typography>
      <Typography variant="caption" color="text.secondary">{detail}</Typography>
    </Stack>
  )
}

export default function GreenMetricsCard({ green, greenConfigured = true, loading, display }: {
  green: GreenMetrics | null
  greenConfigured?: boolean
  loading?: boolean
  display?: GreenDisplay
}) {
  const t = useTranslations()
  const locale = useLocale()
  const router = useRouter()
  const cost = usePowerCost()
  const n = (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 5 })
  const money = (amount: number) => green ? cost(amount, green.cost.currency).formatted : ''

  return (
    <SectionCard id="cockpit-green" icon="ri-leaf-line" title={t('resources.overview.green')}
      subtitle={t('resources.overview.greenHint')} flush
      action={greenConfigured && green && display?.showScore !== false && (
        <>
          <Chip size="small" color="success" variant="outlined"
            label={`${t('resources.overview.score')} ${green.efficiency.score}${t('resources.overview.points')}`} />
          <Typography variant="caption" color="text.secondary">{t('resources.overview.improve')}</Typography>
        </>
      )}>
      {loading ? <Skeleton height={92} /> : !greenConfigured ? (
        <Stack direction="row" alignItems="center" gap="12px" flexWrap="wrap" sx={{ p: '16px' }}>
          <Typography variant="body2">{t('resources.overview.greenSetup')}</Typography>
          <Button variant="outlined" onClick={() => router.push('/settings?tab=green')}>{t('resources.overview.configure')}</Button>
        </Stack>
      ) : !green ? (
        <EmptyState icon="ri-leaf-line" text={t('resources.overview.empty')} />
      ) : (
        <Box sx={{ display: 'grid', py: '15px', rowGap: '16px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(205px, 100%), 1fr))' }}>
          <Metric icon="ri-flashlight-line" name={t('resources.overview.power')} value={n(green.power.current) + ' W'}
            detail={t('resources.overview.energy', { month: n(green.power.monthly), year: n(green.power.yearly) })} />
          {display?.showCo2 !== false && <Metric icon="ri-cloud-line" name={t('resources.co2Emissions')}
            value={n(green.co2.yearly) + ' kg/' + t('resources.year')}
            detail={t('resources.overview.emissions', { daily: n(green.co2.daily), factor: n(green.co2.factor) })} />}
          {display?.showEquivalences !== false && <Metric icon="ri-car-line" name={t('resources.overview.equivalents')}
            value={t('resources.overview.car', { km: n(green.co2.equivalentKmCar) })}
            detail={t('resources.overview.trees', { count: n(green.co2.equivalentTrees) })} />}
          {display?.showCost !== false && <Metric icon="ri-money-dollar-circle-line" name={t('resources.overview.annualCost')}
            value={money(green.cost.yearly)}
            detail={t('resources.overview.costDetail', { month: money(green.cost.monthly), price: money(green.cost.pricePerKwh) })} />}
          <Metric icon="ri-speed-up-line" name={t('resources.overview.efficiency')} value={'PUE ' + n(green.efficiency.pue)}
            detail={t('resources.overview.perKw', { count: n(green.efficiency.vmPerKw) })} />
        </Box>
      )}
    </SectionCard>
  )
}
