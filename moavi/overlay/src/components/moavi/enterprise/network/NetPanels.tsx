'use client'

import type { ReactNode } from 'react'
import { Box, ButtonBase, Dialog, DialogContent, DialogTitle, IconButton, Typography } from '@mui/material'
import { useLocale, useTranslations } from 'next-intl'

export const netBorder = '1px solid var(--mui-palette-divider)'
export const netRow = { display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center', minWidth: 0 }
export const netCard = {
  border: netBorder,
  borderRadius: 'var(--network-radius, 3px)',
  minWidth: 0,
  bgcolor: 'background.paper',
  overflowWrap: 'anywhere'
}
export const netHead = {
  ...netRow,
  minHeight: 'var(--network-heading, 42px)',
  px: 1.5,
  py: '4px',
  bgcolor: 'var(--network-head-bg, var(--mui-palette-action-hover))',
  borderBottom: netBorder,
  fontWeight: 700,
  fontSize: 13.5
}
export const netSplit = {
  display: 'grid',
  gap: 1.5,
  alignItems: 'start',
  gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: 'minmax(0, 1fr) minmax(300px, 30%)' },
  '& > *': { minWidth: 0 }
}
export const netDialog = {
  '& .MuiDialog-paper': { borderRadius: '3px' },
  '& .MuiDialogTitle-root': { ...netHead, fontSize: 16, mb: 1.5 },
  '& .MuiDialogActions-root': { ...netRow, borderTop: netBorder, p: 1.5 },
  '& .MuiDialogContent-root': { px: { xs: 1.5, sm: 2.5 } },
  '& .MuiAlert-root, & .MuiOutlinedInput-root, & .MuiButton-root': { borderRadius: '3px' }
}
export function useNetText() {
  const en = useLocale() !== 'ko'
  return (ko: string, english: string) => (en ? english : ko)
}

export function NetDialog({ title, open, close, children }: {
  title: string; open: boolean; close: () => void; children: ReactNode
}) {
  const nt = useTranslations('networkLayout')
  // 연결 전환 시 이전 연결의 입력 폼을 즉시 제거한다.
  if (!open) return null
  return (
    <Dialog open={open} onClose={close} maxWidth='sm' fullWidth scroll='body' aria-label={title} sx={netDialog}>
      <DialogTitle>
        {title}
        <IconButton size='small' aria-label={nt('close')} onClick={close} sx={{ ml: 'auto' }}><i className='ri-close-line' /></IconButton>
      </DialogTitle>
      <DialogContent>{children}</DialogContent>
    </Dialog>
  )
}

export function NetPanel({
  title,
  action,
  children,
  icon = 'list-check',
  sx
}: {
  title: ReactNode
  action?: ReactNode
  children: ReactNode
  icon?: string
  sx?: object
}) {
  return (
    <Box sx={{ ...netCard, overflow: 'hidden', ...sx }}>
      <Box sx={netHead}>
        <Box component='i' aria-hidden className={'ri-' + icon} sx={{ fontSize: 17, color: 'primary.main' }} />
        {title}
        {/* MOAVI: 남은 폭을 다 써서 오른쪽 정렬 — 내용 폭으로만 잡히면 검색칸·단추가 자리가 있어도 아래 줄로 내려감 */}
        {action && <Box sx={{ ...netRow, ml: 'auto', flex: '1 1 auto', justifyContent: 'flex-end' }}>{action}</Box>}
      </Box>
      <Box
        sx={{
          minWidth: 0,
          overflowX: 'auto',
          '& th': { bgcolor: 'action.hover', fontSize: 12, whiteSpace: 'nowrap' },
          '& td': { fontSize: 13 },
          '& td, & th': { px: 1.5, py: 1 }
        }}
      >
        {children}
      </Box>
    </Box>
  )
}

export type NetMetric = {
  label: string
  value: ReactNode
  hint?: ReactNode
  icon?: string
  color?: string
  total?: number
  active?: boolean
  onClick?: () => void
  testid?: string
}
export function NetMetrics({ items }: { items: NetMetric[] }) {
  return (
    <Box
      sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%, 148px),1fr))', gap: 1, mb: 1.5 }}
    >
      {items.map(
        ({ label, value, hint, icon = 'bar-chart-line', color = 'primary.main', total, active, onClick, testid }) => {
          const style = {
            ...netCard,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'stretch',
            textAlign: 'left',
            px: 1.5,
            py: 1.25,
            gap: 0.5,
            ...(active ? { borderColor: color, bgcolor: 'action.selected' } : {}),
            ...(onClick
              ? {
                  '&:hover': { bgcolor: 'action.hover' },
                  '&:focus-visible': { outline: '2px solid var(--mui-palette-primary-main)' }
                }
              : {})
          }
          const body = (
            <>
              <Box sx={{ ...netRow, fontSize: 12, fontWeight: 600, color: 'text.secondary' }}>
                <Box component='i' aria-hidden className={'ri-' + icon} sx={{ color, fontSize: 16 }} />
                {label}
              </Box>
              <Box
                sx={{
                  fontWeight: 750,
                  fontSize: 21,
                  lineHeight: 1.35,
                  fontVariantNumeric: 'tabular-nums',
                  color: 'text.primary'
                }}
              >
                {typeof value === 'number' ? value.toLocaleString() : value}
              </Box>
              {hint != null && (
                <Typography component='div' sx={{ fontSize: 12, color: 'text.secondary' }}>
                  {hint}
                </Typography>
              )}
              {typeof value === 'number' && total != null && total > 0 && (
                <Box aria-hidden sx={{ height: 4, mt: 'auto', bgcolor: 'action.selected' }}>
                  <Box sx={{ height: 1, width: Math.min(100, (value / total) * 100) + '%', bgcolor: color }} />
                </Box>
              )}
            </>
          )
          return onClick ? (
            <ButtonBase key={label} data-testid={testid} aria-pressed={active} onClick={onClick} sx={style}>
              {body}
            </ButtonBase>
          ) : (
            <Box key={label} data-testid={testid} sx={style}>
              {body}
            </Box>
          )
        }
      )}
    </Box>
  )
}

export function NetSearch({
  label,
  value,
  onChange
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <Box
      component='input'
      type='search'
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={e => onChange(e.target.value)}
      sx={{
        ...netCard,
        px: 1,
        height: 32,
        width: 'min(100%, 230px)',
        fontSize: 13,
        fontWeight: 400,
        color: 'text.primary'
      }}
    />
  )
}
export function NetSelect({
  label,
  value,
  options,
  onChange
}: {
  label: string
  value: string
  options: [string, string][]
  onChange: (value: string) => void
}) {
  return (
    <Box
      component='select'
      aria-label={label}
      value={value}
      onChange={e => onChange(e.target.value)}
      sx={{ ...netCard, px: 1, height: 32, maxWidth: '100%', fontSize: 13, fontWeight: 400, color: 'text.primary' }}
    >
      {options.map(([key, name]) => (
        <option key={key} value={key}>
          {name}
        </option>
      ))}
    </Box>
  )
}
