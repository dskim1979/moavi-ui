'use client'

import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Button, IconButton, Tooltip, useTheme } from '@mui/material'

import { OverviewStyle } from './OverviewStyle'

export const clockOptions = (locale: string): Intl.DateTimeFormatOptions =>
  locale.startsWith('ko') ? { hourCycle: 'h23' } : {}

export function reveal(id: string) {
  requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView?.({ block: 'start' }))
}

export function Overview({ children }: { children: ReactNode }) {
  const theme = useTheme()
  return <OverviewStyle data-mode={theme.palette.mode}>{children}</OverviewStyle>
}

type HeaderProps = {
  title: string
  badge?: ReactNode
  danger?: boolean
  children?: ReactNode
  interval?: number
  busy?: boolean
  refresh: () => void
}

export function Header({ title, badge, danger, children, interval, busy, refresh }: HeaderProps) {
  const t = useTranslations()
  return (
    <div className='ops-header'>
      <h1>{title}</h1>
      {badge && (
        <span className='ops-badge' data-tone={danger ? 'red' : 'blue'}>
          {badge}
        </span>
      )}
      <div className='ops-actions'>
        {!!interval && (
          <small>
            <i className='ri-time-line' />
            {t('opsOverview.poll', { seconds: interval / 1000 })}
          </small>
        )}
        <Tooltip title={t('common.refresh')}>
          <span>
            <IconButton size='small' aria-label={t('common.refresh')} disabled={busy} onClick={refresh}>
              <i className='ri-refresh-line' />
            </IconButton>
          </span>
        </Tooltip>
        {children}
      </div>
    </div>
  )
}

type Stat = {
  label: string
  value?: number | null
  icon: string
  tone: string
  hint: string
  onClick: () => void
  active?: boolean
  unit?: string
}

export function Summary({ items, segments }: { items: Stat[]; segments: Stat[] }) {
  const t = useTranslations('opsOverview')
  const locale = useLocale()
  const total = items[0].value
  let cursor = 0
  const slices =
    total && segments.every(item => item.value != null)
      ? segments.map(({ tone, value }) => {
          const start = cursor
          cursor += ((value ?? 0) * 100) / total
          return 'var(--' + tone + ') ' + start + '% ' + cursor + '%'
        })
      : []
  return (
    <div className='ops-summary'>
      {items.map(({ label, value, icon, tone, hint, onClick, active, unit }, index) => (
        <button key={label} type='button' onClick={onClick} data-tone={tone} aria-pressed={active}>
          <strong>
            <span className='ops-icon'>
              <i className={icon} />
            </span>
            {label}
          </strong>
          <b>
            {value == null ? (
              <small>{t('missing')}</small>
            ) : (
              <>
                {value.toLocaleString(locale)}
                <small>{unit ?? t('unit')}</small>
              </>
            )}
          </b>
          <small title={hint}>
            {hint} <i className='ri-arrow-right-s-line' />
          </small>
          {!index && !!slices.length && (
            <span
              aria-hidden
              className='ops-ring'
              style={{
                background: 'conic-gradient(' + [...slices, 'var(--line) ' + cursor + '% 100%'].join(',') + ')'
              }}
            />
          )}
        </button>
      ))}
    </div>
  )
}

type CardProps = {
  title: string
  icon: string
  count?: number
  danger?: boolean
  children?: ReactNode
  id?: string
  extra?: ReactNode
}

export function CardHeading({ title, icon, count, danger, extra }: CardProps) {
  const t = useTranslations('opsOverview')
  return (
    <div className='ops-heading'>
      <i className={icon} />
      <h2>{title}</h2>
      {count != null && (
        <span className='ops-badge' data-tone={danger ? 'red' : 'blue'}>
          {t('count', { count })}
        </span>
      )}
      {extra}
    </div>
  )
}

export function Panel({ children, id, ...heading }: CardProps) {
  return (
    <section id={id} className='ops-card'>
      <CardHeading {...heading} />
      {children}
    </section>
  )
}

type Action = { title: string; detail: string; icon: string; tone: string; label: string; onClick: () => void }

export function Highlights({
  actions,
  children,
  unavailable = false
}: {
  actions: Action[]
  children: ReactNode
  unavailable?: boolean
}) {
  const t = useTranslations('opsOverview')
  return (
    <div className='ops-highlights'>
      <Panel
        title={t('review')}
        icon='ri-list-check-2'
        count={unavailable ? undefined : actions.length}
        danger
        extra={<small>{t('recentOnly')}</small>}
      >
        <div className='ops-review'>
          {actions.map(({ title, detail, icon, tone, label, onClick }, i) => (
            <button type='button' key={i} onClick={onClick} data-tone={tone}>
              <span className='ops-icon'>
                <i className={icon} />
              </span>
              <span>
                <strong title={title}>{title}</strong>
                <small title={detail}>{detail}</small>
              </span>
              <span>
                {label} <i className='ri-arrow-right-s-line' />
              </span>
            </button>
          ))}
          {!actions.length && <small>{t(unavailable ? 'missing' : 'clear')}</small>}
        </div>
      </Panel>
      {children}
    </div>
  )
}

export function Filters({
  children,
  reset,
  columns
}: {
  children: ReactNode
  reset: () => void
  columns?: () => void
}) {
  const t = useTranslations()
  return (
    <div className='ops-filters'>
      {children}
      <Button size='small' variant='outlined' startIcon={<i className='ri-filter-off-line' />} onClick={reset}>
        {t('common.reset')}
      </Button>
      {columns && (
        <IconButton
          size='small'
          aria-label={t('opsOverview.columns')}
          title={t('opsOverview.columns')}
          onClick={columns}
        >
          <i className='ri-layout-column-line' />
        </IconButton>
      )}
    </div>
  )
}

export function Search({ value, set, label }: { value: string; set: (v: string) => void; label: string }) {
  return (
    <label className='ops-search'>
      <i className='ri-search-line' />
      <input type='search' aria-label={label} placeholder={label} value={value} onChange={e => set(e.target.value)} />
    </label>
  )
}

export function Choice({
  value,
  set,
  options,
  label
}: {
  value: string
  set: (v: string) => void
  options: Record<string, string>
  label: string
}) {
  return (
    <select value={value} aria-label={label} title={options[value]} onChange={e => set(e.target.value)}>
      {Object.entries(options).map(([key, text]) => (
        <option key={key} value={key}>
          {text}
        </option>
      ))}
    </select>
  )
}
