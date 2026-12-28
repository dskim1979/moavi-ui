'use client'

import type { ReactNode } from 'react'

import { useTranslations } from 'next-intl'
import { Box, FormControlLabel, MenuItem, Switch, Typography } from '@mui/material'

import { SmallSelect } from '@/components/moavi/SettingLayout'
import NotificationCategoryHelp from '@/components/settings/NotificationCategoryHelp'
import NumericTextField from '@/components/ui/NumericTextField'

/** The periods a policy budget is measured over, as the orchestrator names them. */
export const SLA_PERIODS = ['month', 'rolling30'] as const
export type SlaPeriod = (typeof SLA_PERIODS)[number]

/** The SLA fields of the notification settings. */
export interface SlaNotificationSettings {
  enable_sla?: boolean
  sla_budget_warn_percent?: number
  sla_period?: SlaPeriod
}

export const DEFAULT_SLA_WARN_PERCENT = 80

interface Props {
  settings: SlaNotificationSettings
  onChange: (patch: SlaNotificationSettings) => void
  /** The severity picker of the `sla` category, as every category has one. */
  severity: ReactNode
}

/**
 * The SLA category of the notification settings: the policies that spend
 * their downtime budget, past which share of it, over which period.
 */
export default function NotificationSlaRow({ settings, onChange, severity }: Readonly<Props>) {
  const t = useTranslations('notifications.sla')
  const enabled = settings.enable_sla ?? true

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', columnGap: 2.5, flexWrap: 'wrap', px: 3, minHeight: 46 }}>
      <FormControlLabel
        sx={{ mr: 'auto' }}
        control={<Switch size='small' checked={enabled} onChange={e => onChange({ enable_sla: e.target.checked })} />}
        label={
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <i className='ri-heart-pulse-line' style={{ color: 'color-mix(in srgb, #ec4899 75%, var(--mui-palette-text-primary))' }} aria-hidden='true' />
            {t('title')}
            <NotificationCategoryHelp text={`${t('description')} ${t('alertsNote')}`} />
          </Box>
        }
      />
      {enabled && (
        <>
          <Typography variant='caption' color='text.secondary'>{t('warnPercent')}</Typography>
          <NumericTextField
            size='small'
            type='number'
            value={settings.sla_budget_warn_percent ?? DEFAULT_SLA_WARN_PERCENT}
            onChange={v => onChange({ sla_budget_warn_percent: v })}
            fallback={DEFAULT_SLA_WARN_PERCENT}
            min={1}
            max={99}
            inputProps={{ min: 1, max: 99, 'aria-label': t('warnPercent') }}
            sx={{ '&&': { m: 0 }, width: 72, '& input': { py: 0.5, px: 1, textAlign: 'right' } }}
          />
          <Typography variant='caption' color='text.secondary'>%</Typography>
          <Typography variant='caption' color='text.secondary'>{t('period')}</Typography>
          <SmallSelect label={t('period')} width={170} value={settings.sla_period ?? 'month'} onChange={v => onChange({ sla_period: v as SlaPeriod })}>
            {SLA_PERIODS.map(p => <MenuItem key={p} value={p}>{t(`periods.${p}`)}</MenuItem>)}
          </SmallSelect>
          {severity}
        </>
      )}
    </Box>
  )
}
