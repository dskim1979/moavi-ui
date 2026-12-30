'use client'

import { useEffect, type ReactNode } from 'react'

import { Box, ButtonBase, IconButton, Paper, Tooltip, Typography, alpha } from '@mui/material'
import { useLocale, useTranslations } from 'next-intl'

import { getDateLocale } from '@/lib/i18n/date'

export function jumpTo(id: string) {
  requestAnimationFrame(() => {
    const target = document.getElementById(id)
    target?.focus({ preventScroll: true })
    target?.scrollIntoView?.({ block: 'start' })
  })
}

export function useCardLink(id?: string | null, ready = true) {
  useEffect(() => {
    if (id && ready) jumpTo(id)
  }, [id, ready])
}

export const stack = { display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }
const row = { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', minWidth: 0 }
const paper = {
  borderRadius: '14px',
  border: 1,
  borderColor: 'divider',
  minWidth: 0,
  fontFamily: (theme: import('@mui/material').Theme) => theme.typography.fontFamily,
  overflowWrap: 'anywhere',
  scrollMarginTop: '88px'
}
const tools = {
  ...row,
  ml: 'auto',
  '& .MuiButton-root': { whiteSpace: 'nowrap', fontSize: 13, fontWeight: 600, textTransform: 'none' },
  '& .MuiOutlinedInput-root': { fontSize: 13, maxWidth: '100%' },
  '& .MuiOutlinedInput-input': { py: '6px' }
}

export function PageBar({
  title,
  at,
  children,
  refresh,
  busy
}: {
  title: string
  at?: Date | null
  children?: ReactNode
  refresh: () => void
  busy?: boolean
}) {
  const locale = useLocale()
  const t = useTranslations('moaviGlance')
  return (
    <Box sx={{ ...row, minHeight: 40 }}>
      <Typography component='h1' sx={{ fontSize: 24, fontWeight: 800, letterSpacing: '-.04em', mr: 2 }}>
        {title}
      </Typography>
      {at && Number.isFinite(at.getTime()) && (
        <Typography variant='caption' sx={{ ...row, color: 'text.secondary' }}>
          <i className='ri-time-line' style={{ fontSize: 15 }} />
          {t('checked', {
            time: at.toLocaleTimeString(getDateLocale(locale), {
              hour: '2-digit',
              minute: '2-digit',
              ...(locale === 'ko' && { hourCycle: 'h23' })
            })
          })}
        </Typography>
      )}
      <Box sx={{ ...tools, '& .MuiButton-root, & .MuiOutlinedInput-root': { minHeight: 37 } }}>
        {children}
        <Tooltip title={t('refresh')}>
          <span>
            <IconButton
              aria-label={t('refresh')}
              disabled={busy}
              onClick={refresh}
              color='primary'
              sx={{
                border: 1,
                borderColor: 'divider',
                borderRadius: '8px',
                width: 37,
                height: 37,
                bgcolor: 'background.paper'
              }}
            >
              <i className='ri-refresh-line' style={{ fontSize: 18 }} />
            </IconButton>
          </span>
        </Tooltip>
      </Box>
    </Box>
  )
}

type PanelProps = {
  id?: string
  title: string
  icon: string
  count?: number
  hint?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  open?: boolean
  toggle?: () => void
  keepMounted?: boolean
}
export function Panel({
  id,
  title,
  icon,
  count,
  hint,
  actions,
  children,
  open = true,
  toggle,
  keepMounted
}: PanelProps) {
  const heading = (
    <>
      <Box component='i' className={icon} sx={{ color: 'primary.main', fontSize: 18 }} />
      <Typography component='h2' sx={{ fontSize: 16, fontWeight: 750 }}>
        {title}
      </Typography>
      {toggle && <i className={open ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'} style={{ fontSize: 17 }} />}
      {count != null && (
        <Box
          component='span'
          sx={{
            fontSize: 12,
            fontWeight: 700,
            px: '7px',
            lineHeight: '22px',
            borderRadius: '12px',
            color: 'primary.main',
            bgcolor: 'action.hover'
          }}
        >
          {count}
        </Box>
      )}
    </>
  )
  return (
    <Paper
      variant='outlined'
      component='section'
      id={id}
      tabIndex={-1}
      sx={{
        ...paper,
        '& .MuiTableCell-root': { fontSize: 13, px: '12px', py: '9px', whiteSpace: 'normal', overflowWrap: 'anywhere' },
        '& .MuiTableCell-head': { fontSize: 12, fontWeight: 650, bgcolor: 'action.hover', textTransform: 'none' },
        '& .MuiTableContainer-root': { maxHeight: 'none' },
        '@media (max-width: 760px)': {
          '& .MuiTable-root, & tbody': { display: 'block', width: '100%', minWidth: 0 },
          '& .MuiTableRow-root': { display: 'flex', flexWrap: 'wrap', borderBottom: 1, borderColor: 'divider' },
          '& .MuiTableCell-root': { flex: '1 1 110px', border: 0 },
          '& .MuiTablePagination-toolbar': { flexWrap: 'wrap', px: 1 }
        }
      }}
    >
      <Box sx={{ ...row, minHeight: 50, p: '7px 18px', borderBottom: open ? 1 : 0, borderColor: 'divider' }}>
        {toggle ? (
          <ButtonBase
            sx={{
              ...row,
              justifyContent: 'start',
              minHeight: 34,
              flex: 1,
              borderRadius: 1,
              '&:focus-visible': { outline: '2px solid currentColor' }
            }}
            aria-expanded={open}
            onClick={toggle}
          >
            {heading}
          </ButtonBase>
        ) : (
          <Box sx={row}>{heading}</Box>
        )}
        {hint && <Box sx={{ ...row, fontSize: 12, color: 'text.secondary' }}>{hint}</Box>}
        {actions && <Box sx={tools}>{actions}</Box>}
      </Box>
      {(keepMounted || open) && <Box hidden={!open}>{children}</Box>}
    </Paper>
  )
}

type Tone = 'blue' | 'purple' | 'red' | 'green' | 'amber'
const tones = {
  blue: ['#1465de', '#7eb4ff'],
  purple: ['#7042d8', '#b6a2ff'],
  red: ['#cf2849', '#ff8596'],
  green: ['#007970', '#64d7c7'],
  amber: ['#a65000', '#ffb767']
}
type Item = { icon: string; label: string; tone: Tone; note?: ReactNode; onClick?: () => void }
type Metric = Item & { value: ReactNode; unit?: string; extra?: ReactNode; testId?: string }
export type Action = Item & { action: string; onClick: () => void }

function Badge({ icon, tone, size = 32 }: { icon: string; tone: Tone; size?: number }) {
  return (
    <Box
      component='span'
      aria-hidden
      sx={theme => {
        const color = tones[tone][theme.palette.mode === 'dark' ? 1 : 0]
        return {
          fontSize: 18,
          color,
          bgcolor: alpha(color, 0.1),
          width: size,
          height: size,
          flexShrink: 0,
          borderRadius: size === 32 ? '50%' : '10px',
          display: 'grid',
          placeItems: 'center'
        }
      }}
    >
      <i className={icon} style={{fontSize:18}} />
    </Box>
  )
}

const cell = {
  fontFamily: 'inherit',
  display: 'flex',
  minWidth: 0,
  textAlign: 'left',
  p: '0 18px',
  borderLeft: 1,
  borderColor: 'divider',
  '&:first-of-type': { border: 0 },
  '&:is(button):hover': { bgcolor: 'action.hover' },
  '&:focus-visible': { outline: '2px solid currentColor', outlineOffset: -2 }
}
export function Summary({ items }: { items: Metric[] }) {
  const t = useTranslations('moaviGlance')
  return (
    <Paper
      variant='outlined'
      sx={{
        ...paper,
        display: 'grid',
        gridTemplateColumns: { xs: 'repeat(2,1fr)', md: 'repeat(5,1fr)' },
        rowGap: 3,
        py: '13px',
        backgroundImage:
          'linear-gradient(115deg,rgba(42,122,250,.07),transparent 40%,transparent 70%,rgba(124,75,244,.06))'
      }}
    >
      {items.map(item => (
        <Box
          key={item.label}
          component={item.onClick ? ButtonBase : 'div'}
          onClick={item.onClick}
          data-testid={item.testId}
          sx={{ ...cell, flexDirection: 'column', alignItems: 'stretch', gap: '4px' }}
        >
          <Box sx={{ ...row, fontSize: 13, fontWeight: 700 }}>
            <Badge {...item} />
            {item.label}
          </Box>
          <Box sx={{ ...row, gap: '4px', fontSize: 15, fontWeight: 600, color: 'text.secondary' }}>
            <Box
              component='strong'
              sx={theme => ({
                fontSize: item.value == null ? 16 : 30,
                lineHeight: '38px',
                color: tones[item.tone][theme.palette.mode === 'dark' ? 1 : 0],
                fontWeight: 800
              })}
            >
              {item.value ?? t('noData')}
            </Box>{' '}
            {item.value != null && item.unit}
            {item.extra}
          </Box>
          <Box sx={{ fontSize: 12, color: 'text.secondary', minHeight: 18 }}>{item.note}</Box>
        </Box>
      ))}
    </Paper>
  )
}

export function Tasks({ items }: { items: Action[] }) {
  const t = useTranslations('moaviGlance')
  if (!items.length) return null
  return (
    <Panel icon='ri-list-check-3' title={t('tasks')} count={items.length}>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', md: 'repeat(' + Math.min(3,items.length) + ',minmax(0,1fr))' },
          py: '11px',
          rowGap: 3
        }}
      >
        {items.map(({ label, icon, tone, note, action, onClick }, index) => (
          <ButtonBase key={index} onClick={onClick} sx={{ ...cell, alignItems: 'center', gap: '12px', minHeight: 48 }}>
            <Badge icon={icon} tone={tone} size={38} />
            <Box sx={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700 }}>
              {label}
              <Box title={typeof note==='string'?note:undefined} sx={{ fontSize: 12, fontWeight: 450, color: 'text.secondary',
                overflow:'hidden',display:'-webkit-box',WebkitBoxOrient:'vertical', WebkitLineClamp:2 }}>{note}</Box>
            </Box>
            <Box sx={{ ...row, gap: 0, fontSize: 12, fontWeight: 600, color: 'primary.main' }}>
              {action}
              <i className='ri-arrow-right-s-line' />
            </Box>
          </ButtonBase>
        ))}
      </Box>
    </Panel>
  )
}
