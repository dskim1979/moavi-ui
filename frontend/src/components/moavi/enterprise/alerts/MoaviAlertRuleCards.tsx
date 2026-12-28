'use client'

import { useLocale } from 'next-intl'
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

const TEXT = {
  ko: {
    when: '이럴 때', then: '이렇게', sev: { critical: '긴급', warning: '주의', info: '정보' }, mail: '메일', noMail: '화면에만',
    hits: (n: number) => (n ? `지금 알림 ${n}건` : '지금 떠 있는 알림 없음'), off: '꺼 둠',
    edit: '고치기', del: '삭제', add: '새 규칙', toggle: (n: string) => `${n} 켜기/끄기`,
  },
  en: {
    when: 'When', then: 'Then', sev: { critical: 'Critical', warning: 'Warning', info: 'Info' }, mail: 'email', noMail: 'screen only',
    hits: (n: number) => (n ? `${n} open alert${n === 1 ? '' : 's'}` : 'No open alerts'), off: 'Off',
    edit: 'Edit', del: 'Delete', add: 'New rule', toggle: (n: string) => `Turn ${n} on/off`,
  },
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
  const ko = useLocale() !== 'en'
  const L = TEXT[ko ? 'ko' : 'en']
  return (
    <Box data-testid='alert-rule-cards' sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 1.5 }}>
      {rules.map(r => {
        const c = SEV_COLOR[r.severity] ?? SEV_COLOR.info
        const n = hits.get(r.id) ?? 0
        return (
          <Box key={r.id} data-testid='alert-rule-card' sx={{ border: 1, borderColor: 'divider', borderRadius: 3, p: 1.75, bgcolor: 'background.paper', opacity: r.enabled ? 1 : 0.6, display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography sx={{ fontWeight: 700, fontSize: '0.86rem', flex: 1, minWidth: 0 }} noWrap title={r.name}>{r.name}</Typography>
              <Switch size='small' checked={r.enabled} disabled={!canManage} onChange={() => onToggle(r.id)} slotProps={{ input: { role: 'switch', 'aria-label': L.toggle(r.name) } }} />
            </Box>
            <Box sx={{ fontSize: '0.78rem', lineHeight: 1.75 }}>
              <Box><Box component='span' sx={{ color: 'text.secondary', mr: 0.75 }}>{L.when}</Box>{ruleWhen(r, ko)}</Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                <Box component='span' sx={{ color: 'text.secondary' }}>{L.then}</Box>
                <Box component='span' sx={{ px: 1, borderRadius: 5, fontSize: '0.72rem', fontWeight: 700, bgcolor: alpha(c, 0.14), color: c }}>{L.sev[r.severity] ?? r.severity}</Box>
                <Box component='span' sx={{ color: 'text.secondary', display: 'inline-flex', alignItems: 'center', gap: 0.4 }}>
                  <i className={r.notify_email ? 'ri-mail-line' : 'ri-computer-line'} aria-hidden='true' />{r.notify_email ? L.mail : L.noMail}
                </Box>
              </Box>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', mt: 'auto' }}>
              <Typography sx={{ fontSize: '0.72rem', color: n ? 'text.primary' : 'text.secondary', flex: 1 }}>{r.enabled ? L.hits(n) : L.off}</Typography>
              {canManage && (
                <>
                  <Tooltip title={L.edit}><IconButton size='small' aria-label={`${L.edit}: ${r.name}`} onClick={() => onEdit(r)}><i className='ri-edit-line' style={{ fontSize: 16 }} /></IconButton></Tooltip>
                  <Tooltip title={L.del}><IconButton size='small' aria-label={`${L.del}: ${r.name}`} onClick={() => onDelete(r.id)} sx={{ '&:hover': { color: 'error.main' } }}><i className='ri-delete-bin-line' style={{ fontSize: 16 }} /></IconButton></Tooltip>
                </>
              )}
            </Box>
          </Box>
        )
      })}
      {canManage && (
        <Box component='button' type='button' onClick={onAdd} sx={{ font: 'inherit', cursor: 'pointer', border: '1.5px dashed', borderColor: 'divider', borderRadius: 3, minHeight: 120, bgcolor: 'transparent', color: 'text.secondary', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.75, fontSize: '0.84rem', '&:hover': { borderColor: '#1668E3', color: 'var(--mui-palette-primary-main)' } }}>
          <i className='ri-add-line' aria-hidden='true' />{L.add}
        </Box>
      )}
    </Box>
  )
}
