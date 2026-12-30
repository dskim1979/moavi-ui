'use client'

// MOAVI: 감사 로그 화면의 추가 검색 조건 (국가용 7.2.2)
//  기간(시작·끝), 사용자, IP, 작업, 대상 + 조건 결합 방식(모든 조건 AND / 하나라도 OR). 정렬은 표 머리글(서버 정렬)
//  상태는 부모(감사 로그 화면)가 들고, 서버에 보낼 값은 moaviAuditParams 로 붙임
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { IconButton, InputAdornment, TextField, ToggleButton, ToggleButtonGroup, Tooltip } from '@mui/material'

export const MOAVI_AUDIT_EMPTY = { from: '', to: '', user: '', ip: '', action: '', resource: '', match: 'all' }

const validDate = d => !Number.isNaN(d.getTime())

/**
 * 끝 시각 — 화면은 분까지(초 없음)라 그 분 전체를 넣음 (14:30 이면 14:30:59.999 까지)
 *  초까지 적었으면 그 초 전체. 읽히지 않는 값이면 null
 */
export function moaviAuditEnd(to) {
  const d = new Date(to)
  if (!validDate(d)) return null
  const withSeconds = /T\d{2}:\d{2}:\d{2}/.test(String(to))
  return new Date(d.getTime() + (withSeconds ? 999 : 59_999))
}

/**
 * 화면에 보이는 작업 이름(한국어 등)이 term 을 포함하는 작업 코드 — 서버는 코드(login 등)로 저장하므로 함께 보냄
 *  actionKeys: { 작업 코드: 번역 키 } (감사 로그 화면의 ACTION_KEYS), t: 번역 함수
 */
export function moaviActionCodes(term, t, actionKeys) {
  const q = String(term || '')
    .trim()
    .toLowerCase()
  if (!q) return []
  return Object.entries(actionKeys || {})
    .filter(([, key]) => String(t(key)).toLowerCase().includes(q))
    .map(([code]) => code)
}

/**
 * 검색 조건·정렬을 요청 주소에 붙임
 *  actionCodesOf(글자) → 화면에 보이는 작업 이름(한국어 등)이 그 글자를 포함하는 작업 코드 목록 (서버는 코드로 저장)
 */
export function moaviAuditParams(params, f, sortModel, actionCodesOf) {
  const from = f?.from ? new Date(f.from) : null
  if (from && validDate(from)) params.set('startDate', from.toISOString())
  const end = f?.to ? moaviAuditEnd(f.to) : null
  if (end) params.set('endDate', end.toISOString())
  for (const [k, q] of [
    ['user', 'user'],
    ['ip', 'ip'],
    ['action', 'actionText'],
    ['resource', 'resource']
  ]) {
    if (f?.[k]?.trim()) params.set(q, f[k].trim())
  }
  if (f?.action?.trim() && actionCodesOf) {
    const codes = actionCodesOf(f.action.trim())
    if (codes.length) params.set('actionCodes', codes.join(','))
  }
  if (f?.match === 'any') params.set('match', 'any')
  const s = sortModel?.[0]
  if (s?.field) {
    params.set('sort', s.field)
    params.set('order', s.sort === 'asc' ? 'asc' : 'desc')
  }
  return params
}

// datetime-local uses the browser's regional settings even when MOAVI is
// in Korean. Format the value here and keep the native picker available.
export function validAuditTime(value) {
  if (!value) return true
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return false
  const d = new Date(value)
  return validDate(d) && d.getDate() === Number(value.slice(8, 10)) && d.getHours() === Number(value.slice(11, 13))
}

function AuditTime({ label, value, setValue }) {
  const locale = useLocale()
  const t = useTranslations()
  const [editing, setEditing] = useState(false)
  const picker = useRef(null)
  const valid = validAuditTime(value)
  const display =
    value && valid
      ? new Intl.DateTimeFormat(locale, {
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          ...(value.length === 19 ? { second: '2-digit' } : {}),
          ...(locale === 'ko' ? { hourCycle: 'h23' } : {})
        }).format(new Date(value))
      : ''
  const choose = () => {
    const input = picker.current
    if (input.showPicker) input.showPicker()
    else input.click()
  }
  return (
    <div style={{ position: 'relative', flex: '1 1 230px' }}>
      <input
        type='datetime-local'
        aria-label={label}
        tabIndex={-1}
        aria-hidden='true'
        ref={picker}
        value={valid ? value : ''}
        onChange={e => setValue(e.target.value)}
        style={{ position: 'absolute', opacity: 0, pointerEvents: 'none', width: 1, bottom: 0, right: 0 }}
      />
      <TextField
        fullWidth
        size='small'
        label={label}
        error={!valid && !editing}
        helperText={!valid && !editing ? t('audit.invalidDate') : undefined}
        value={editing || !valid ? value.replace('T', ' ') : display}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        onChange={e => setValue(e.target.value.replace(' ', 'T'))}
        placeholder='YYYY-MM-DD HH:mm'
        InputLabelProps={{ shrink: true }}
        InputProps={{
          endAdornment: (
            <InputAdornment position='end'>
              <IconButton size='small' aria-label={label + ' · ' + t('common.date')} onClick={choose}>
                <i className='ri-calendar-line' />
              </IconButton>
            </InputAdornment>
          )
        }}
      />
    </div>
  )
}

export default function MoaviAuditFilters({ value, onChange }) {
  const en = useLocale() !== 'ko'
  const set = k => e => onChange({ ...value, [k]: e.target.value })
  const L = (ko, e) => (en ? e : ko)
  const text = (k, label, width = 140) => (
    <TextField
      size='small'
      label={label}
      value={value[k]}
      onChange={set(k)}
      sx={{ flex: '1 1 40%', minWidth: width }}
      inputProps={{ maxLength: k === 'ip' ? 64 : 200 }}
    />
  )
  return (
    <>
      <AuditTime label={L('시작', 'From')} value={value.from} setValue={from => onChange({ ...value, from })} />
      <AuditTime label={L('끝', 'To')} value={value.to} setValue={to => onChange({ ...value, to })} />
      {text('user', L('사용자', 'User'))}
      {text('ip', 'IP', 130)}
      {text('action', L('작업', 'Action'))}
      {text('resource', L('대상', 'Target'))}
      <Tooltip
        title={L(
          '기간은 항상 적용, 나머지 조건을 어떻게 묶을지',
          'The period always applies; how the other conditions combine'
        )}
      >
        <ToggleButtonGroup
          size='small'
          exclusive
          value={value.match}
          onChange={(_, v) => v && onChange({ ...value, match: v })}
        >
          <ToggleButton value='all'>{L('모든 조건 (AND)', 'All (AND)')}</ToggleButton>
          <ToggleButton value='any'>{L('하나라도 (OR)', 'Any (OR)')}</ToggleButton>
        </ToggleButtonGroup>
      </Tooltip>
    </>
  )
}
