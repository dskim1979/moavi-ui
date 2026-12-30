'use client'

// MOAVI 적용 창 맨 위 — 이번 적용에 들어 있는 규칙 관찰 변경을 한 줄씩 보여 주고,
//  실제로 통신을 막게 되는 변경(막기 관찰의 적용 전환, 임시 허용의 관찰 끝내기)이 있으면 읽고 확인해야 적용 단추가 켜진다.
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/observe/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { Alert, Box, Checkbox, FormControlLabel, Typography } from '@mui/material'
import { useTranslations } from 'next-intl'

import type { MicrosegRun } from '@/lib/microseg/types'

import { closesTraffic, ruleChangesOf, rulePath } from './ruleObserve'

export { needsRuleAck } from './ruleObserve'

type Props = {
  runs: readonly (MicrosegRun | null | undefined)[]
  acknowledged: boolean
  onAcknowledge: (v: boolean) => void
  /** 영역 이름 — 모르면 ID 그대로 */
  zoneName?: (id: string) => string | undefined
}

export default function RulePlanChanges({ runs, acknowledged, onAcknowledge, zoneName = () => undefined }: Props) {
  const t = useTranslations('networkObserve')
  const changes = ruleChangesOf(runs)
  if (!changes.length) return null
  const closing = changes.filter(closesTraffic)
  return (
    <Alert severity={closing.length ? 'warning' : 'info'} icon={<i className='ri-eye-line' />} data-testid='moavi-rule-plan-changes' sx={{ '& .MuiAlert-message': { width: '100%' } }}>
      <Typography variant='body2' sx={{ fontWeight: 700, mb: 0.5 }}>{t('plan.title', { n: changes.length })}</Typography>
      <Box component='ul' sx={{ m: 0, pl: 2.5, display: 'grid', gap: 0.25 }}>
        {changes.map(c => {
          const f = c.after ?? c.before
          const p = f ? rulePath(f, zoneName, t('any')) : null
          return (
            <Typography component='li' variant='body2' key={c.rule_id + c.action} sx={{ color: closesTraffic(c) ? 'warning.dark' : undefined }}>
              <b>{t(`op.${c.action}` as 'op.start')}</b>{p ? ` · ${p.from} → ${p.to} ${p.service}` : ''}
              {closesTraffic(c) && ` — ${t('plan.closes')}`}
            </Typography>
          )
        })}
      </Box>
      {closing.length > 0 && (
        <FormControlLabel
          sx={{ mt: 0.5 }}
          control={<Checkbox size='small' checked={acknowledged} onChange={e => onAcknowledge(e.target.checked)} inputProps={{ 'aria-label': t('plan.ack') }} />}
          label={<Typography variant='body2'>{t('plan.ack')}</Typography>}
        />
      )}
    </Alert>
  )
}
