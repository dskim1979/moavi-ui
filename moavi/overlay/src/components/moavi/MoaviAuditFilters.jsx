'use client'

// MOAVI: 감사 로그 화면의 추가 검색 조건 (국가용 7.2.2)
//  기간(시작·끝), 사용자, IP, 작업, 대상 + 조건 결합 방식(모든 조건 AND / 하나라도 OR). 정렬은 표 머리글(서버 정렬)
//  상태는 부모(감사 로그 화면)가 들고, 서버에 보낼 값은 moaviAuditParams 로 붙임
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useLocale } from 'next-intl'
import { TextField, ToggleButton, ToggleButtonGroup, Tooltip } from '@mui/material'

export const MOAVI_AUDIT_EMPTY = { from: '', to: '', user: '', ip: '', action: '', resource: '', match: 'all' }

/** 검색 조건·정렬을 요청 주소에 붙임 */
export function moaviAuditParams(params, f, sortModel) {
  if (f?.from) params.set('startDate', new Date(f.from).toISOString())
  if (f?.to) params.set('endDate', new Date(f.to).toISOString())
  for (const [k, q] of [['user', 'user'], ['ip', 'ip'], ['action', 'actionText'], ['resource', 'resource']]) {
    if (f?.[k]?.trim()) params.set(q, f[k].trim())
  }
  if (f?.match === 'any') params.set('match', 'any')
  const s = sortModel?.[0]
  if (s?.field) {
    params.set('sort', s.field)
    params.set('order', s.sort === 'asc' ? 'asc' : 'desc')
  }
  return params
}

export default function MoaviAuditFilters({ value, onChange }) {
  const en = useLocale() === 'en'
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value })
  const L = (ko, e) => (en ? e : ko)
  const text = (k, label, width = 140) => (
    <TextField size='small' label={label} value={value[k]} onChange={set(k)} sx={{ width }} inputProps={{ maxLength: 200 }} />
  )
  return (
    <>
      <TextField size='small' type='datetime-local' label={L('시작', 'From')} value={value.from} onChange={set('from')}
        InputLabelProps={{ shrink: true }} sx={{ width: 200 }} />
      <TextField size='small' type='datetime-local' label={L('끝', 'To')} value={value.to} onChange={set('to')}
        InputLabelProps={{ shrink: true }} sx={{ width: 200 }} />
      {text('user', L('사용자', 'User'))}
      {text('ip', 'IP', 130)}
      {text('action', L('작업', 'Action'))}
      {text('resource', L('대상', 'Target'))}
      <Tooltip title={L('기간은 항상 적용, 나머지 조건을 어떻게 묶을지', 'The period always applies; how the other conditions combine')}>
        <ToggleButtonGroup size='small' exclusive value={value.match} onChange={(_, v) => v && onChange({ ...value, match: v })}>
          <ToggleButton value='all'>{L('모든 조건 (AND)', 'All (AND)')}</ToggleButton>
          <ToggleButton value='any'>{L('하나라도 (OR)', 'Any (OR)')}</ToggleButton>
        </ToggleButtonGroup>
      </Tooltip>
    </>
  )
}
