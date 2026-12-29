'use client'

import React, { createContext, useContext, useEffect, useState } from 'react'

import { Box, Card, CircularProgress, IconButton, Stack, TablePagination, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import { useTranslations } from 'next-intl'

import { PAGE_SIZES, STICKY_PAGER_SX } from '@/components/ui/PagedRows'
import { pageOf } from '@/lib/paging'

import { COLORS } from '../../constants'

export function usageColor(pct: number, warning: number, critical: number): string {
  if (pct >= critical) return COLORS.error
  if (pct >= warning) return COLORS.warning
  return COLORS.success
}

function GaugeTrack({ pct, height, color }: { pct: number; height: number; color: string }) {
  const fill = Math.min(100, Math.max(0, pct))

  return (
    <Box sx={{
      position: 'relative', height, overflow: 'hidden', borderRadius: 0.5,
      bgcolor: theme => (theme.palette.mode === 'light' ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.12)'),
    }}>
      <Box aria-hidden sx={{
        position: 'absolute', top: 0, bottom: 0, left: 0, width: `${fill}%`, background: `linear-gradient(90deg, ${color}b3, ${color})`,
        transition: 'width 300ms ease',
      }} />
    </Box>
  )
}

/**
 * Usage percentage with its gauge. The figure
 * turns orange or red once it passes the configured warning or critical threshold.
 */
export function UsageBar({ pct, warning, critical, width }: { pct: number; warning: number; critical: number; width?: number }) {
  return (
    <Stack direction="row" alignItems="center" spacing={1} sx={{ width: '100%', minWidth: 0, maxWidth: width ?? '100%' }}>
      <Box sx={{ flex: 1 }}><GaugeTrack pct={pct} height={7} color={pct >= warning ? usageColor(pct, warning, critical) : COLORS.info} /></Box>
      <Typography variant="body2" sx={{ minWidth: 44, textAlign: 'right', fontWeight: 600, color: pct >= warning ? usageColor(pct, warning, critical) : 'text.primary' }}>
        {Math.round(pct)}%
      </Typography>
    </Stack>
  )
}

/** Inside a detail card that draws its own header, a section shows only its body. */
const BareSectionContext = createContext(false)

export function BareSections({ children }: { children: React.ReactNode }) {
  return <BareSectionContext.Provider value>{children}</BareSectionContext.Provider>
}

/** MOAVI: one header height for every card of the page, with or without controls. */
export const SECTION_HEADER_HEIGHT = 50

export const sectionHeaderSx = {
  minHeight: SECTION_HEADER_HEIGHT,
  px: '18px',
  py: '6px',
  flexWrap: 'wrap',
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  borderBottom: 1,
  borderColor: 'divider',
  flexShrink: 0,
} as const

/**
 * MOAVI card: a common header strip (icon, title, a short note, controls on the
 * right) over the body. With `onToggle`, the header folds the body away: `open` says
 * whether it shows.
 */
export function SectionCard({ id, icon, title, subtitle, action, children, footer, flush = false, fill = false, open = true, onToggle }: {
  /** Anchor the "To handle" list scrolls to. */
  id?: string
  /** The body takes the card's whole height (a card beside a taller one). */
  fill?: boolean
  icon: string
  title: string
  subtitle?: React.ReactNode
  footer?: React.ReactNode
  action?: React.ReactNode
  children: React.ReactNode
  /** Body edge to edge (a table). */
  flush?: boolean
  open?: boolean
  onToggle?: () => void
}) {
  const t = useTranslations()
  const bare = useContext(BareSectionContext)
  const foldable = Boolean(onToggle)

  if (bare) return <>{children}</>

  return (
    <Card id={id} variant="outlined" sx={{ minWidth: 0, scrollMarginTop: 88, display: 'flex', flexDirection: 'column', borderRadius: 1.5 }}>
      <Box onClick={onToggle} sx={{ ...sectionHeaderSx, ...(!open && { borderBottom: 0 }), ...(foldable && { cursor: 'pointer', userSelect: 'none' }) }}>
        <i className={icon} aria-hidden style={{ fontSize: 17, color: icon === 'ri-leaf-line' ? '#10b981' : 'var(--mui-palette-primary-main)' }} />
        <Typography component="h3" sx={{ fontSize: 16, fontWeight: 700 }}>{title}</Typography>
        {subtitle && <Typography variant="caption" component="div" color="text.secondary" sx={{ minWidth: 0, fontSize: 12 }}>{subtitle}</Typography>}
        <Box sx={{ flex: 1 }} />
        {action && <Box onClick={e => e.stopPropagation()} sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', minWidth: 0 }}>{action}</Box>}
        {foldable && (
          <IconButton
            size="small"
            aria-expanded={open}
            aria-description={title}
            aria-label={open ? t('resources.cockpit.collapse') : t('resources.cockpit.expand')}
            onClick={e => { e.stopPropagation(); onToggle?.() }}
          >
            <i className={open ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'} style={{ fontSize: 20 }} />
          </IconButton>
        )}
      </Box>
      {open && (
        <Box sx={{ p: flush ? 0 : '16px', ...(fill && { flex: 1, display: 'flex', flexDirection: 'column' }) }}>
          {children}
        </Box>
      )}
      {footer}
    </Card>
  )
}

/** A row the "To handle" list points at; `nonce` tells two clicks on the same row apart. */
export type RowFocus = { key: string; nonce: number }

/** Highlight of the row a "To handle" item points at: a short pulse, then it fades. */
export function focusRowSx(active: boolean) {
  return active
    ? {
        '@keyframes cockpitFocus': {
          '0%, 60%': { backgroundColor: alpha(COLORS.primary, 0.18) },
          '100%': { backgroundColor: 'transparent' },
        },
        animation: 'cockpitFocus 2.4s ease-out',
        '@media (prefers-reduced-motion: reduce)': { animationTimingFunction: 'steps(1, end)' },
      }
    : {}
}

/**
 * Paging for a table: hands one page of rows to `children`, pager under the table
 * past 20 rows. `focusIndex` turns to the page holding that row.
 */
export function PagedTable<T>({ items, children, focusIndex, focusNonce }: {
  items: T[]
  children: (rows: T[]) => React.ReactNode
  focusIndex?: number
  focusNonce?: number
}) {
  const t = useTranslations()
  const [page, setPage] = useState(() => Math.floor(Math.max(0, focusIndex ?? 0) / PAGE_SIZES[0]))
  const [perPage, setPerPage] = useState(PAGE_SIZES[0])
  const { rows, page: current } = pageOf(items, page, perPage)

  // A new focus turns the page during render (no effect, no extra commit).
  const [seenNonce, setSeenNonce] = useState(focusNonce)
  if (focusNonce !== seenNonce) {
    setSeenNonce(focusNonce)
    if (focusIndex !== undefined && focusIndex >= 0) setPage(Math.floor(focusIndex / perPage))
  }

  return (
    <>
      {children(rows)}
      {items.length > PAGE_SIZES[0] && (
        <TablePagination
          component="div"
          count={items.length}
          page={current}
          onPageChange={(_e, p) => setPage(p)}
          rowsPerPage={perPage}
          onRowsPerPageChange={e => { setPerPage(Number(e.target.value)); setPage(0) }}
          rowsPerPageOptions={PAGE_SIZES}
          labelRowsPerPage={t('common.rowsPerPage')}
          sx={STICKY_PAGER_SX}
        />
      )}
    </>
  )
}

export function EmptyState({ icon, text }: { icon: string; text: string }) {
  return (
    <Stack alignItems="center" spacing={1} sx={{ py: 4, color: 'text.secondary' }}>
      <i className={icon} style={{ fontSize: 28, opacity: 0.5 }} />
      <Typography variant="body2" color="text.secondary">{text}</Typography>
    </Stack>
  )
}

export function formatDays(t: ReturnType<typeof useTranslations>, days: number | null | undefined): string {
  if (days === null || days === undefined) return t('resources.cockpit.beyondHorizon')
  if (days <= 0) return t('resources.cockpit.crossed')

  return t('resources.cockpit.daysShort', { days })
}

/**
 * Wait for a model answer, which takes from seconds to a minute. A spinner with a
 * plain sentence and the time already spent, so a slow answer does not read as a
 * hung page; no fake progress steps, the model gives none.
 */
export function AiPending({ title, hint, testId }: { title: string; hint: string; testId?: string }) {
  const t = useTranslations()
  const [seconds, setSeconds] = useState(0)

  useEffect(() => {
    const started = Date.now()
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000)

    return () => clearInterval(timer)
  }, [])

  return (
    <Stack data-testid={testId} aria-busy="true" role="status" alignItems="center" spacing={1.25} sx={{ py: 5, textAlign: 'center' }}>
      <Box sx={{ position: 'relative', display: 'inline-flex', mb: 0.5 }}>
        <CircularProgress variant="determinate" value={100} size={48} thickness={3} sx={{ color: alpha(COLORS.primary, 0.15) }} />
        <CircularProgress size={48} thickness={3} sx={{ color: COLORS.primary, position: 'absolute', left: 0 }} />
        <Box sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: COLORS.primary }}>
          <i className="ri-sparkling-line" style={{ fontSize: 20 }} />
        </Box>
      </Box>
      <Typography variant="subtitle1" fontWeight={700}>{title}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 460 }}>{hint}</Typography>
      {seconds >= 3 && (
        <Typography variant="caption" color="text.secondary">{t('resources.cockpit.aiElapsed', { seconds })}</Typography>
      )}
    </Stack>
  )
}

/** Why, then what to do, on one line (it wraps when long): the reading of one risk or lever. */
export function Conclusion({ explanation, action }: { explanation: string; action: string }) {
  if (!explanation && !action) return null

  return (
    <Typography variant="body2" component="div" color="text.secondary" sx={{ lineHeight: 1.7 }}>{/* MOAVI: 설명·조치 두 줄 */}
      {explanation}
      {action && (
        <Box sx={{ mt: 0.75, px: 1.25, py: 0.75, borderRadius: 1, bgcolor: 'action.hover', color: 'text.primary', fontWeight: 600, whiteSpace: 'normal', lineHeight: 1.7 }}>
          <i className="ri-arrow-right-line" aria-hidden style={{ fontSize: 15, color: COLORS.primary, verticalAlign: '-2px', marginRight: 4 }} />
          {action}
        </Box>
      )}
    </Typography>
  )
}
