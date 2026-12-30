import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Dialog, DialogTitle, IconButton, Pagination } from '@mui/material'
import type { Level } from './health'

export const useLabels = () => useTranslations('hardwareHealth')
export function Icon({ name }: { name: string }) {
  return <i className={'ri-' + name + '-line'} aria-hidden />
}

export function Badge({ level, children }: { level: Level; children?: ReactNode }) {
  const t = useLabels()
  return <span className={'chip ' + level}>{children ?? t(level)}</span>
}

export function Head({ icon, title, hint, children }: { icon: string; title: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className='head'>
      <Icon name={icon} />
      <h2>{title}</h2>
      {hint && <small>{hint}</small>}
      <div className='end'>{children}</div>
    </div>
  )
}

export function Popup({ title, close, children, wide }: { title: ReactNode; close: () => void; children: ReactNode; wide?: boolean }) {
  const t = useLabels()
  return (
    <Dialog
      open
      onClose={close}
      fullWidth
      maxWidth={wide ? 'md' : 'sm'}
      scroll='body'
      slotProps={{ paper: { className: 'hardware-popup' } }}
    >
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, overflowWrap: 'anywhere' }}>
        {title}
        <IconButton aria-label={t('close')} onClick={close} sx={{ ml: 'auto' }}>
          <Icon name='close' />
        </IconButton>
      </DialogTitle>
      {children}
    </Dialog>
  )
}

export function NodeLink({ node, connId, full }: { node: string | null; connId: string | null; full?: boolean }) {
  const t = useLabels()
  if (!node || !connId) return <span>{node || t('notLinked')}</span>
  return (
    <Link
      title={t('inventory')}
      onClick={(e) => e.stopPropagation()}
      href={`/infrastructure/inventory?selectType=node&selectId=${connId}:${node}`}
    >
      {full ? t('inventory') + ' · ' : ''}
      {node}
    </Link>
  )
}

export function Filter({
  value,
  change,
  total,
  count,
}: {
  value: boolean
  change: (v: boolean) => void
  total: number
  count: number
}) {
  const t = useLabels()
  return (
    <div className='segment'>
      <button aria-pressed={!value} onClick={() => change(false)}>
        {t('all')} {total}
      </button>
      <button aria-pressed={value} onClick={() => change(true)}>
        {t('problems')} {count}
      </button>
    </div>
  )
}

export function Paged<T>({ rows, size, children }: { rows: T[]; size: number; children: (page: T[]) => ReactNode }) {
  const [page, setPage] = useState(1)
  const t = useLabels()
  const n = rows.length
  const pages = Math.ceil(n / size)
  const current = Math.min(page, pages || 1)
  const start = (current - 1) * size
  return (
    <>
      {children(rows.slice(start, start + size))}
      {pages > 1 && (
        <div className='foot'>
          <small>{t('range', { n, from: start + 1, to: Math.min(n, start + size) })}</small>
          <Pagination
            count={pages}
            page={current}
            color='primary'
            size='small'
            shape='rounded'
            siblingCount={0}
            onChange={(_, p) => setPage(p)}
            getItemAriaLabel={(type, p) => (type === 'previous' ? t('prev') : type === 'next' ? t('next') : String(p))}
          />
        </div>
      )}
    </>
  )
}

export function Empty({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <div className='empty'>
      <b>{title}</b>
      {hint && <small>{hint}</small>}
      {children}
    </div>
  )
}

export function Fields({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl>
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value || (value === 0 ? 0 : '—')}</dd>
        </div>
      ))}
    </dl>
  )
}
