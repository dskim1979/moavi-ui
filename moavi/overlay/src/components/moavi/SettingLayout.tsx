'use client'

// MOAVI: 설정 화면 공통 배치 — 두 칸 묶음, 한 줄에 한 항목, 아래에 붙는 저장 막대, 탭
//  보안 정책 · LDAP · OIDC · 알림 · 모양 이 같이 씀. 긴 설명은 이름에 마우스를 올리면 나옴
//  탭 내용은 감추기만 하고 지우지 않음 → 탭을 옮겨도 입력하던 값이 남음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState, type ReactNode } from 'react'

import { useTranslations } from 'next-intl'
import { Box, IconButton, Select, Switch, Tab, Tabs, TextField, Tooltip, Typography } from '@mui/material'

const CONTROL_SX = { '&&': { m: 0 }, '& .MuiInputBase-input': { py: 1.25, px: 2 } } as const

/** 두 칸 (좁은 화면은 한 칸) — 양쪽 높이를 맞춤 */
export function SettingColumns({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, gap: 2.5 }}>
      {children}
    </Box>
  )
}

/** 한 칸에 묶음을 여러 개 쌓을 때 — 마지막 묶음이 남는 높이를 채움 */
export function SettingStack({ children }: { children: ReactNode }) {
  return <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, minWidth: 0, '& > :last-child': { flex: 1 } }}>{children}</Box>
}

export function SettingSection({ icon, title, desc, action, children }: {
  icon: string; title: ReactNode; desc?: ReactNode; action?: ReactNode; children: ReactNode
}) {
  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper', overflow: 'hidden', minWidth: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minHeight: 'var(--settings-title-height, 42px)', flexWrap: 'wrap', px: 3, py: 1, borderBottom: 1, borderColor: 'divider' }}>
        <i className={icon} style={{ fontSize: 18 }} />
        <Typography variant='subtitle2' component='h3' sx={{ color: 'text.primary', fontWeight: 600, fontSize: 'var(--settings-title-size, 0.875rem)' }}>{title}</Typography>
        <Typography variant='caption' color='text.secondary' component='div' sx={{ flex: 1, minWidth: desc ? 'min(100%,180px)' : 0 }}>{desc}</Typography>
        {action}
      </Box>
      <Box sx={{ py: 0.5 }}>{children}</Box>
    </Box>
  )
}

/** 설정 한 줄 — labelWidth 를 주면 이름 칸을 고정하고 나머지를 입력칸이 채움 */
export function SettingRow({ label, hint, help, labelWidth, top, children }: {
  label: ReactNode; hint?: ReactNode; help?: ReactNode; labelWidth?: number; top?: boolean; children: ReactNode
}) {
  const name = (
    <Typography variant='body2' component='span' color='text.primary' sx={help ? { cursor: 'help' } : undefined}>{label}</Typography>
  )
  return (
    <Box sx={{ display: 'flex', alignItems: top ? 'flex-start' : 'center', gap: 1.5, px: 3, minHeight: 'var(--settings-row-height, 42px)', ...(top && { py: 1 }) }}>
      <Box sx={{ flex: labelWidth ? `0 0 min(40%, ${labelWidth}px)` : 1, minWidth: 0, ...(top && { pt: 1 }) }}>
        {help ? <Tooltip title={help} placement='top-start' describeChild>{name}</Tooltip> : name}
        {hint && <Typography variant='caption' color='text.secondary' component='span' sx={{ ml: 2.5 }}>{hint}</Typography>}
      </Box>
      {children}
    </Box>
  )
}

const LABEL_WIDTH = 150

export function TextRow({ label, help, value, onChange, secret, multiline, mono, error, errorText, ...rest }: {
  label: string; help?: string; value: string; onChange: (v: string) => void
  secret?: boolean; multiline?: boolean; mono?: boolean; error?: boolean; errorText?: string
  placeholder?: string; disabled?: boolean; autoComplete?: string; onFocus?: () => void; onBlur?: () => void
}) {
  const t = useTranslations('settingsMail')
  const [shown, setShown] = useState(false)
  const toggle = t(shown ? 'hide' : 'show')
  return (
    <SettingRow label={label} help={help} labelWidth={LABEL_WIDTH} top={multiline || !!errorText}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <TextField
          {...rest}
          fullWidth size='small' value={value} onChange={e => onChange(e.target.value)} error={error}
          type={secret && !shown ? 'password' : 'text'}
          {...(multiline && { multiline: true, minRows: 2, maxRows: 8 })}
          slotProps={{
            htmlInput: { 'aria-label': label, 'aria-description': help },
            input: secret
              ? {
                  endAdornment: (
                    <IconButton size='small' aria-label={toggle} title={toggle} onClick={() => setShown(!shown)} edge='end'>
                      <i className={shown ? 'ri-eye-off-line' : 'ri-eye-line'} style={{ fontSize: 18 }} />
                    </IconButton>
                  ),
                }
              : undefined,
          }}
          sx={{
            ...CONTROL_SX,
            ...(multiline && { '& .MuiInputBase-root': { p: 0 } }),
            ...(mono && { '& .MuiInputBase-input': { py: 1.25, px: 2, fontFamily: 'monospace', fontSize: '0.8125rem' } }),
          }}
        />
        {errorText && <Typography variant='caption' color='error' component='div' sx={{ mt: 0.5 }}>{errorText}</Typography>}
      </Box>
    </SettingRow>
  )
}

/** 이름표 없는 작은 선택칸 — 이름은 줄의 왼쪽에 있고 화면 읽기 프로그램에는 aria-label 로 전달 */
export function SmallSelect({ label, value, onChange, disabled, width, children }: {
  label: string; value: any; onChange: (v: any) => void; disabled?: boolean; width?: number | string; children: ReactNode
}) {
  return (
    <Select
      size='small' value={value} onChange={e => onChange(e.target.value)} disabled={disabled}
      inputProps={{ 'aria-label': label }}
      sx={{ width: width ?? '100%', minWidth: 0, '& .MuiSelect-select': { py: 1.25, pl: 2 } }}
    >
      {children}
    </Select>
  )
}

export function SelectRow({ label, help, ...rest }: {
  label: string; help?: string; value: any; onChange: (v: any) => void; disabled?: boolean; children: ReactNode
}) {
  return (
    <SettingRow label={label} help={help} labelWidth={LABEL_WIDTH}>
      <Box sx={{ flex: 1, minWidth: 0 }}><SmallSelect label={label} {...rest} /></Box>
    </SettingRow>
  )
}

export function SwitchRow({ label, help, hint, checked, onChange, disabled }: {
  label: string; help?: string; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean
}) {
  return (
    <SettingRow label={label} help={help} hint={hint}>
      <Switch
        size='small' checked={checked} onChange={e => onChange(e.target.checked)} disabled={disabled}
        slotProps={{ input: { role: 'switch', 'aria-label': label, 'aria-description': help } }}
      />
    </SettingRow>
  )
}

/** 화면 맨 위 — 기능 전체를 켜고 끄는 스위치와 도움 단추 */
export function SettingToggleBar({ label, desc, help, checked, onChange, children }: {
  label: string; desc?: string; help?: string; checked: boolean; onChange: (v: boolean) => void; children?: ReactNode
}) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, px: 3, py: 1, border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper' }}>
      <Switch checked={checked} onChange={e => onChange(e.target.checked)} slotProps={{ input: { role: 'switch', 'aria-label': label, 'aria-description': desc } }} />
      <Box sx={{ flex: 1, minWidth: 240 }}>
        <Tooltip title={help ?? ''} placement='bottom-start' describeChild>
          <Typography variant='body2' component='span' color='text.primary' sx={{ fontWeight: 600, ...(help && { cursor: 'help' }) }}>{label}</Typography>
        </Tooltip>
        {desc && <Typography variant='caption' color='text.secondary' component='span' sx={{ ml: 2.5 }}>{desc}</Typography>}
      </Box>
      {children}
    </Box>
  )
}

export function SettingTabs({ value, onChange, tabs }: {
  value: number; onChange: (v: number) => void; tabs: { icon: string; label: string; hidden?: boolean }[]
}) {
  return (
    <Tabs
      value={value} onChange={(_, v) => onChange(v)} variant='scrollable' scrollButtons='auto'
      sx={{ minHeight: 42, borderBottom: 1, borderColor: 'divider', '& .MuiTab-root': { textTransform: 'none', minHeight: 42, py: 0 } }}
    >
      {tabs.map((x, i) => x.hidden ? null : (
        <Tab key={x.label} value={i} iconPosition='start' icon={<i className={x.icon} style={{ fontSize: 18 }} />} label={x.label} />
      ))}
    </Tabs>
  )
}

export function SettingTabPanel({ active, children }: { active: boolean; children: ReactNode }) {
  return <Box role='tabpanel' sx={{ display: active ? 'flex' : 'none', flexDirection: 'column', gap: 2.5 }}>{children}</Box>
}

/** 창이 낮아 스크롤이 생겨도 저장은 늘 보이게 (-12px: 설정 본문의 안쪽 여백만큼 내려 아래로 글자가 비치지 않게) */
export function SettingActionBar({ note, children }: { note?: ReactNode; children: ReactNode }) {
  return (
    <Box sx={{ position: 'sticky', bottom: '-12px', zIndex: 2, py: 1, display: 'flex', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 1.5, bgcolor: 'background.default' }}>
      <Typography variant='caption' color='text.secondary' component='div' sx={{ flex: 1, minWidth: 200 }}>{note}</Typography>
      {children}
    </Box>
  )
}
