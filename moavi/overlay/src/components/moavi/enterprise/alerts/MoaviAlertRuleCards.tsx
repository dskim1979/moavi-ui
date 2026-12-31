'use client'

import { useLocale, useTranslations } from 'next-intl'
import { Box, IconButton, Switch, Tooltip, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'

import { ruleWhen, type RuleLike } from './alertsModel'
import { SEV_COLOR } from './MoaviAlertsSummary'

export interface RuleCard extends RuleLike {
  name: string
  description?: string
  enabled: boolean
  severity: 'info' | 'warning' | 'critical'
  notify_email: boolean
}

/** 규칙 — "이럴 때 → 이렇게" 문장으로 읽히는 카드 */
export default function MoaviAlertRuleCards({ rules, hits, canManage, onToggle, onEdit, onDelete, onAdd }: {
  rules: RuleCard[]
  hits: Map<string, number>
  canManage: boolean
  onToggle: (id: string) => void
  onEdit: (r: RuleCard) => void
  onDelete: (id: string) => void
  onAdd: () => void
}) {
  const locale = useLocale()
  const t = useTranslations()
  const tx = useTranslations('alerts.inboxA')
  return (
    <Box data-testid='alert-rule-cards' sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 1.5 }}>
      {rules.map(r => {
        const c = SEV_COLOR[r.severity] ?? SEV_COLOR.info
        const n = hits.get(r.id) ?? 0
        return (
          <Box key={r.id} data-testid='alert-rule-card' sx={{ border: 1, borderColor: 'divider', borderRadius: 3, p: 1.75, bgcolor: 'background.paper', opacity: r.enabled ? 1 : 0.6, display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography sx={{ fontWeight: 700, fontSize: '0.86rem', flex: 1, minWidth: 0 }} noWrap title={r.name}>{r.name}</Typography>
              <Switch size='small' checked={r.enabled} disabled={!canManage} onChange={() => onToggle(r.id)} slotProps={{ input: { role: 'switch', 'aria-label': tx('toggle', { name: r.name }) } }} />
            </Box>
            <Box sx={{ fontSize: '0.78rem', lineHeight: 1.75 }}>
              <Box><Box component='span' sx={{ color: 'text.secondary', mr: 0.75 }}>{t('alerts.category')}</Box>{locale === 'ko' || locale === 'en' ? ruleWhen(r, locale === 'ko') :
                [r.task_types || t('alerts.' + ({ all: 'allCategory', log: 'logsOnly', task: 'tasksOnly' }[r.category])),
                  t('alerts.' + (r.level === 'all' ? 'allLevels' : r.level + 'Level')), r.pattern, r.node_pattern].filter(Boolean).join(' · ')}</Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                <Box component='span' sx={{ color: 'text.secondary' }}>{t('alerts.severity')}</Box>
                <Box component='span' sx={{ px: 1, borderRadius: 5, fontSize: '0.72rem', fontWeight: 700, bgcolor: alpha(c, 0.14), color: c }}>{tx(r.severity)}</Box>
                <Box component='span' sx={{ color: 'text.secondary', display: 'inline-flex', alignItems: 'center', gap: 0.4 }}>
                  <i className={r.notify_email ? 'ri-mail-line' : 'ri-computer-line'} aria-hidden='true' />{r.notify_email ? tx('mail') : tx('screen')}
                </Box>
              </Box>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', mt: 'auto' }}>
              <Typography sx={{ fontSize: '0.72rem', color: n ? 'text.primary' : 'text.secondary', flex: 1 }}>{r.enabled ? tx('hits', { n }) : tx('off')}</Typography>
              {canManage && (
                <>
                  <Tooltip title={t('common.edit')}><IconButton size='small' aria-label={`${t('common.edit')}: ${r.name}`} onClick={() => onEdit(r)}><i className='ri-edit-line' style={{ fontSize: 16 }} /></IconButton></Tooltip>
                  <Tooltip title={t('common.delete')}><IconButton size='small' aria-label={`${t('common.delete')}: ${r.name}`} onClick={() => onDelete(r.id)} sx={{ '&:hover': { color: 'error.main' } }}><i className='ri-delete-bin-line' style={{ fontSize: 16 }} /></IconButton></Tooltip>
                </>
              )}
            </Box>
          </Box>
        )
      })}
      {canManage && (
        <Box component='button' type='button' onClick={onAdd} sx={{ font: 'inherit', cursor: 'pointer', border: '1.5px dashed', borderColor: 'divider', borderRadius: 3, minHeight: 120, bgcolor: 'transparent', color: 'text.secondary', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.75, fontSize: '0.84rem', '&:hover': { borderColor: '#1668E3', color: 'var(--mui-palette-primary-main)' } }}>
          <i className='ri-add-line' aria-hidden='true' />{t('alerts.newRule')}
        </Box>
      )}
    </Box>
  )
}
