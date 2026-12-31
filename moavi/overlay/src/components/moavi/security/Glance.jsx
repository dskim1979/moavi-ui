'use client'

import { Fragment, useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Pagination } from '@mui/material'

import './glance.css'

export function stamp(value, locale, mode = 'full') {
  if (value == null || value === '' || isNaN(new Date(value).getTime())) return '—'
  const date = new Date(value)
  const day = { month: '2-digit', day: '2-digit' }
  const time = { hour: '2-digit', minute: '2-digit', ...(locale.startsWith('ko') ? { hourCycle: 'h23' } : {}) }
  const options = {
    day,
    time,
    short: { ...day, ...time },
    date: { year: 'numeric', ...day },
    full: { year: 'numeric', ...day, ...time, second: '2-digit' }
  }
  return new Intl.DateTimeFormat(locale, options[mode]).format(date)
}

export function useCards(ids, ready = true) {
  const [open, setOpen] = useState({})
  const [destination, setDestination] = useState(null)
  function go(id) {
    setOpen(prev => ({ ...prev, [id]: true }))
    setDestination(id)
  }
  useEffect(() => {
    if (!ready) return
    const follow = () => {
      const query = new URLSearchParams(window.location.search)
      const key = query.get('tab') || query.get('card') || window.location.hash.slice(1)
      const list = ids.split(',')
      const target = /^\d+$/.test(key) ? list[Number(key)] : key
      if (list.includes(target)) go(target)
    }
    follow()
    window.addEventListener('popstate', follow)
    window.addEventListener('hashchange', follow)
    return () => {
      window.removeEventListener('popstate', follow)
      window.removeEventListener('hashchange', follow)
    }
  }, [ids, ready])
  useEffect(() => {
    if (!destination) return
    const node = document.getElementById(destination)
    node?.scrollIntoView?.({ block: 'start' })
    node?.focus({ preventScroll: true })
    setDestination(null)
  }, [destination])
  return { go, fold: id => ({ id, open: !!open[id], toggle: () => setOpen(prev => ({ ...prev, [id]: !prev[id] })) }) }
}

export function Icon({ name }) {
  return <i aria-hidden className={'ri-' + name + (name === 'list-check-2' ? '' : '-line')} />
}
export function Action({ icon, label, onClick, primary = false, disabled = false, ...rest }) {
  return (
    <Button
      size='small'
      variant={primary ? 'contained' : 'outlined'}
      disabled={disabled}
      onClick={onClick}
      startIcon={<Icon name={icon} />}
      {...rest}
    >
      {label}
    </Button>
  )
}
export function Tool({ icon, label, onClick }) {
  return (
    <IconButton size='small' title={label} aria-label={label} onClick={onClick}>
      <Icon name={icon} />
    </IconButton>
  )
}
export function Header({ title, badge = null, updated, onRefresh, children }) {
  const g = useTranslations('securityGlance')
  const locale = useLocale()
  return (
    <header className='sg-head'>
      <h1>{title}</h1>
      {badge != null && <Tag>{badge}</Tag>}
      <div className='sg-tools'>
        {updated && (
          <small>
            <Icon name='time' /> {g('asOf', { time: stamp(updated, locale, 'time') })}
          </small>
        )}
        <Tool icon='refresh' label={g('refresh')} onClick={onRefresh} />
        {children}
      </div>
    </header>
  )
}

export function Tag({ tone = 'blue', children, ...props }) {
  return (
    <span className='sg-tag' style={{ color: 'var(--sg-' + tone + ')' }} {...props}>
      {children}
    </span>
  )
}
export function Person({ user, self, onClick = undefined }) {
  const g = useTranslations('securityGlance')
  const label = user.name || user.email
  return (
    <div className='sg-person'>
      <b aria-hidden>{Array.from(label || '?')[0]}</b>
      <div title={user.email}>
        {onClick ? (
          <button className='sg-link' onClick={onClick}>
            <strong>{label}</strong>
          </button>
        ) : (
          <strong>{label}</strong>
        )}{' '}
        {self && <Tag tone='grey'>{g('me')}</Tag>}
        {user.name && <small>{user.email}</small>}
      </div>
    </div>
  )
}

export function Panel({
  id = undefined,
  icon,
  title,
  count = null,
  tools = null,
  open = true,
  toggle = undefined,
  children
}) {
  const label = (
    <>
      <Icon name={icon} />
      {title}
      {count != null && <Tag>{count}</Tag>}
    </>
  )
  return (
    <section className='sg-panel' id={id} tabIndex={-1}>
      <div className='sg-bar'>
        <h2>
          {toggle ? (
            <button aria-expanded={open} onClick={toggle}>
              {label}
              <Icon name={open ? 'arrow-up-s' : 'arrow-down-s'} />
            </button>
          ) : (
            label
          )}
        </h2>
        {open && tools && <div className='sg-tools'>{tools}</div>}
      </div>
      {open && children}
    </section>
  )
}

export function Summary({ items, segments = [] }) {
  const locale = useLocale()
  const g = useTranslations('securityGlance')
  let end = 0
  const sum = segments.reduce((n, [v]) => n + v, 0)
  const parts = (sum ? segments : []).map(([v, tone]) => {
    const start = end
    end += (100 * v) / sum
    return 'var(--sg-' + tone + ') ' + start + '% ' + end + '%'
  })
  return (
    <div className='sg-summary'>
      {items.map(({ icon, title, value, unit = 'items', hint, tone = 'blue', onClick }, i) => {
        const Elem = onClick ? 'button' : 'div'
        return (
          <Elem key={title} onClick={onClick} style={{ '--accent': 'var(--sg-' + tone + ')' }}>
            <strong>
              <span className='sg-symbol'>
                <Icon name={icon} />
              </span>
              {title}
            </strong>
            <div>
              {value == null ? (
                <small>{g('missing')}</small>
              ) : (
                <>
                  <b>{value.toLocaleString(locale)}</b> {g(unit)}
                </>
              )}
            </div>
            <small>{hint}</small>
            {!i && sum > 0 && value < 100000 && (
              <span className='sg-ring' aria-hidden style={{ background: 'conic-gradient(' + parts.join(',') + ')' }} />
            )}
          </Elem>
        )
      })}
    </div>
  )
}

export function Review({ tasks, children }) {
  const g = useTranslations('securityGlance')
  const visible = tasks.filter(task => task && task.value > 0)
  const unknown = tasks.some(v => v && v.value == null)
  return (
    <div className='sg-review'>
      <Panel icon='list-check-2' title={g('tasks')} count={unknown && !visible.length ? null : visible.length}>
        <div className='sg-tasks'>
          {visible.map(({ icon, tone, title, hint, action, onClick }) => (
            <div key={title} style={{ '--accent': 'var(--sg-' + tone + ')' }}>
              <span className='sg-symbol'>
                <Icon name={icon} />
              </span>
              <div>
                <strong>{title}</strong> <small>{hint}</small>
              </div>
              <Button size='small' variant='outlined' onClick={onClick}>
                {action}
              </Button>
            </div>
          ))}
          {!visible.length && <small className='sg-empty'>{unknown ? g('missing') : g('clear')}</small>}
        </div>
      </Panel>
      {children}
    </div>
  )
}

export function Bars({ rows, unit = 'items' }) {
  const g = useTranslations('securityGlance')
  if (rows.some(([, n]) => n == null)) return <div className='sg-empty'>{g('missing')}</div>
  const sum = rows.reduce((n, [, v]) => n + v, 0)
  return (
    <div className='sg-bars'>
      {rows.map(([title, value, tone]) => {
        const percent = sum ? (value * 100) / sum : 0
        return (
          <div key={title}>
            <span>{title}</span>
            <div>
              <div style={{ width: percent + '%', '--accent': 'var(--sg-' + tone + ')' }} />
            </div>
            <b>
              {value}
              {g(unit)}
            </b>
            <small>{Math.round(percent)}%</small>
          </div>
        )
      })}
    </div>
  )
}

export function Search({ label, value, set }) {
  return (
    <label className='sg-search'>
      <Icon name='search' />
      <input type='search' value={value} aria-label={label} placeholder={label} onChange={e => set(e.target.value)} />
    </label>
  )
}
export function Pick({ label, value, set, options }) {
  return (
    <select value={value} aria-label={label} title={label} onChange={e => set(e.target.value)}>
      {Object.entries(options).map(([id, name]) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  )
}
export function Popup({ title, onClose, children, actions = null, size = 'sm' }) {
  const g = useTranslations('securityGlance')
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth={size} scroll='body'>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent dividers className='sg'>
        {children}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{g('close')}</Button>
        {actions}
      </DialogActions>
    </Dialog>
  )
}

export function Columns({ columns, hidden, set }) {
  const [open, show] = useState(false)
  const g = useTranslations('securityGlance')
  return (
    <>
      <Tool icon='table' label={g('columns')} onClick={() => show(true)} />
      {open && (
        <Popup title={g('columns')} onClose={() => show(false)} size='xs'>
          {columns.map(({ field, headerName }) => (
            <label key={field}>
              <input
                type='checkbox'
                checked={!hidden.includes(field)}
                disabled={!hidden.includes(field) && columns.filter(c => !hidden.includes(c.field)).length === 1}
                onChange={e => set(e.target.checked ? hidden.filter(v => v !== field) : [...hidden, field])}
              />{' '}
              {headerName}
            </label>
          ))}
        </Popup>
      )}
    </>
  )
}

export function Grid({
  columns,
  rows,
  hidden = [],
  group = undefined,
  server = undefined,
  sizes = [10, 25, 50],
  compact = false
}) {
  const g = useTranslations('securityGlance')
  const locale = useLocale()
  const [sort, setSort] = useState({})
  const [paging, setPaging] = useState({ page: 0, pageSize: sizes[0] })
  const { field, sort: direction } = server?.sort || sort
  const { page, pageSize } = server?.paging || paging
  const total = server?.total ?? rows.length
  const current = Math.max(0, Math.min(page, Math.ceil(total / pageSize) - 1))
  const col = columns.find(c => c.field === field)
  const value = r => (col?.value ? col.value(r) : r[field])
  const ordered =
    server || !col
      ? rows
      : [...rows].sort(
          (a, b) =>
            String(value(a) ?? '').localeCompare(String(value(b) ?? ''), locale, { numeric: true }) *
            (direction === 'asc' ? 1 : -1)
        )
  const shown = server ? rows : ordered.slice(current * pageSize, (current + 1) * pageSize)
  const buckets = new Map()
  for (const row of shown) {
    const k = group ? group(row) || '—' : ''
    if (!buckets.has(k)) buckets.set(k, [])
    buckets.get(k).push(row)
  }
  const visible = columns.filter(c => !hidden.includes(c.field))
  const changePage = server?.setPaging || setPaging
  return (
    <>
      <table className={'sg-table' + (compact ? ' sg-compact' : '')}>
        <thead>
          <tr>
            {visible.map(c => {
              const active = c.field === field
              return (
                <th
                  key={c.field}
                  style={{ width: c.width }}
                  aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : undefined}
                >
                  {c.sortable === false ? (
                    c.headerName
                  ) : (
                    <button
                      onClick={() =>
                        (server?.setSort || setSort)({
                          field: c.field,
                          sort: active && direction === 'asc' ? 'desc' : 'asc'
                        })
                      }
                    >
                      {c.headerName}
                      <Icon name={active ? 'arrow-' + (direction === 'asc' ? 'up' : 'down') : 'expand-up-down'} />
                    </button>
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {Array.from(buckets, ([k, list]) => (
            <Fragment key={k}>
              {k && (
                <tr>
                  <th colSpan={visible.length}>
                    {k} · {list.length}
                  </th>
                </tr>
              )}
              {list.map(r => (
                <tr key={r.id}>
                  {visible.map(c => (
                    <td key={c.field} data-label={c.headerName}>
                      {c.renderCell ? c.renderCell({ row: r, value: r[c.field] }) : (r[c.field] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
      {!shown.length && <div className='sg-empty'>{g('empty')}</div>}
      {total > 0 && (
        <div className='sg-pager'>
          <small>{g('perPage')}</small>
          <Pick
            label={g('perPage')}
            options={Object.fromEntries(sizes.map(v => [v, v]))}
            value={pageSize}
            set={n => changePage({ page: 0, pageSize: Number(n) })}
          />
          <Pagination
            size='small'
            page={current + 1}
            count={Math.ceil(total / pageSize)}
            onChange={(_, n) => changePage({ page: n - 1, pageSize })}
          />
        </div>
      )}
    </>
  )
}
