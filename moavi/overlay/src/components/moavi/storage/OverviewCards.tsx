import type { ReactNode } from 'react'

import { capacity, summarize, type StorageRow, type Summary } from '@/lib/moavi/storage/overview'
import { formatBytes as size } from '@/utils/format'
import { Card, Icon, Meter, percent, typeName, useText, width } from './common'

type Action = (row: StorageRow) => void
type Issue = {
  kind: 'missing' | 'offline' | 'usage' | 'pathLoss'
  critical: boolean
  row: StorageRow
  failed?: number
  usage?: Usage
}

type Usage = { rate: number; free: number; node?: string; others?: number }

type Lun = {
  name: string
  inUse: string
  failedPaths: number
  wwid: string
  nodes: Record<string, { active: number; failed: number }>
}

// A local storage exists once per node, so the average can hide a full node:
// judge it by its fullest node. A shared storage is one pool, use its own rate.
export function worstUsage(row: StorageRow): Usage | null {
  if (row.unlimited) return null
  const full = row.shared
    ? []
    : row.observations
        .filter(o => o.total > 0)
        .map(o => ({ node: o.node, rate: (o.used / o.total) * 100, free: Math.max(0, o.total - o.used) }))
        .sort((a, b) => b.rate - a.rate)
  if (full.length > 1) return { ...full[0], others: full.filter(o => o.rate >= 75).length - 1 }
  return row.rate == null ? null : { rate: row.rate, free: row.free }
}

export function issuesFor(rows: StorageRow[], connId: string, luns: Lun[]): Issue[] {
  const issues: Issue[] = []
  for (const row of rows) {
    if (row.enabled && ['offline', 'unavailable', 'inactive', 'disconnected'].includes(row.status))
      issues.push({ row, kind: 'offline', critical: true })
    const usage = worstUsage(row)
    if (usage && usage.rate >= 75) issues.push({ row, kind: 'usage', usage, critical: usage.rate >= 90 })
    if (row.inferred) issues.push({ row, kind: 'missing', critical: false })
    if (row.connId !== connId || row.type !== 'lvm') continue
    const failed = luns
      .filter(l =>
        row.backing?.wwid
          ? row.backing.wwid === l.wwid.toLowerCase()
          : row.overview?.vgname && l.inUse === 'LVM VG ' + row.overview.vgname
      )
      .reduce((n, l) => n + l.failedPaths, 0)
    if (failed) issues.push({ row, kind: 'pathLoss', failed, critical: false })
  }
  return issues.sort((a, b) => Number(b.critical) - Number(a.critical))
}

export function Tasks({ issues, detail, san }: { issues: Issue[]; detail: Action; san: () => void }) {
  const t = useText()
  return (
    <div className='st-tasks'>
      {!issues.length && <p>{t('noIssues')}</p>}
      {issues.map(({ kind, row: r, failed, usage, critical }) => {
        const node = usage?.node && usage.node + (usage.others > 0 ? ' +' + usage.others : '') + ' · '
        const [icon, info, action] = {
          offline: ['link-unlink', r.status, 'details'],
          missing: ['error-warning', t('matched', { n: r.observations.length }), 'why'],
          usage: ['hard-drive-2', (node || '') + t('remaining', { size: size(usage?.free ?? r.free) }), 'capacity'],
          pathLoss: ['git-merge', t('failed', { n: failed || 0 }), 'inspect']
        }[kind]
        return (
          <div className={'st-task ' + (critical ? 'red' : 'amber')} key={r.id + kind}>
            <span className='st-symbol'>
              <Icon name={icon} />
            </span>
            <strong>
              {t(kind)} {kind === 'usage' && percent(usage?.rate ?? r.rate)}
            </strong>
            <span>
              <b>{r.storage}</b> <small>{r.connName}</small>
            </span>
            <small>{info}</small>
            <button className='st-link' onClick={kind === 'pathLoss' ? san : () => detail(r)}>
              {t(action)}
              <Icon name='arrow-right-s' />
            </button>
          </div>
        )
      })}
    </div>
  )
}

function Counts({ stats }: { stats: Summary }) {
  const t = useText()
  return (
    <>
      {t('counts', { s: stats.shared, l: stats.local })} · {t('hidden', { n: stats.paths })}
    </>
  )
}

function units(n: number) {
  const [amount, unit] = size(n).split(' ')
  return (
    <>
      {amount}
      <small>{unit}</small>
    </>
  )
}

export function SummaryBar({
  stats: s,
  issues,
  rules,
  warnings
}: {
  stats: Summary
  issues: Issue[]
  rules: () => void
  warnings: () => void
}) {
  const t = useText()
  const d = issues.filter(i => i.critical).length
  const cell = (key: string, icon: string, color: string, number: ReactNode, caption: ReactNode) => (
    <button
      className={'st-cell ' + color}
      title={t(key === 'warnings' ? 'viewAlerts' : 'rules')}
      onClick={key === 'warnings' ? warnings : rules}
    >
      <span className='st-label'>
        <span className='st-symbol'>
          <Icon name={icon} />
        </span>
        {t(key)}
      </span>
      <span className='st-number'>{number}</span>
      <small>{caption}</small>
    </button>
  )
  return (
    <section className='st-card st-summary'>
      {cell(
        'title',
        'database-2',
        'blue',
        <>
          {s.shared + s.local}
          <small>{t('items')}</small>
          <Icon name='information' />
        </>,
        <Counts stats={s} />
      )}
      {cell(
        'total',
        'hard-drive-2',
        'indigo',
        units(s.total),
        s.duplicates.size
          ? t('excludedLun', { n: s.duplicates.size })
          : s.unlimited
            ? t('excludedNfs', { n: s.unlimited })
            : t('subtotal')
      )}
      {cell('used', 'stack', 'teal', units(s.used), t('remaining', { size: size(Math.max(0, s.total - s.used)) }))}
      {cell('usage', 'pie-chart-2', 'blue', percent(s.rate), <Meter rate={s.rate} />)}
      <div className='st-cell violet'>
        <span className='st-label'>
          <span className='st-symbol'>
            <Icon name='calendar-2' />
          </span>
          {t('forecast')}
        </span>
        <span className='st-number'>—</span>
        <small>{t('noData')}</small>
      </div>
      {cell(
        'warnings',
        'alert',
        'amber',
        <>
          {issues.length}
          <small>{t('cases')}</small>
        </>,
        t('severity', { d, w: issues.length - d })
      )}
    </section>
  )
}

export function Chart({
  rows,
  stats,
  byType,
  filter
}: {
  rows: StorageRow[]
  stats: Summary
  byType?: boolean
  filter: (id: string) => void
}) {
  const t = useText()
  const counted = new Set(stats.counted)
  const groups = new Map<string, { id: string; name: string; used: number; total: number; unlimited: boolean }>()
  for (const row of rows) {
    const id = byType ? row.type : row.connId
    const name = byType ? typeName(row.type, t('directory')) : row.connName
    const g = groups.get(id) ?? { id, name, used: 0, total: 0, unlimited: false }
    if (counted.has(row)) {
      g.used += row.used
      g.total += row.total
    }
    if (row.unlimited) g.unlimited = true
    groups.set(id, g)
  }
  const bars = [...groups.values()].sort((a, b) => b.total - a.total)
  const max = bars[0]?.total || 1
  const scale = Math.min(5, Math.floor(Math.log2(max) / 10))
  const divisor = 1024 ** scale
  const unit = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'][scale]
  const raw = max / divisor / 4
  const step = 10 ** Math.floor(Math.log10(raw))
  const tick = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(n => n * step >= raw)! * step
  const color = byType ? 'st-types' : ''
  return (
    <Card
      icon={byType ? 'stack' : 'bar-chart-horizontal'}
      title={t(byType ? 'typeChart' : 'clusterChart')}
      action={
        <small className={'st-legend ' + color}>
          <i />
          {t('use')}
          <i />
          {t('free')}
        </small>
      }
    >
      <div className={'st-plot ' + color}>
        {bars.map(b => (
          <button
            key={b.id}
            className='st-bar'
            onClick={() => filter(b.id)}
            title={
              b.name +
              ' · ' +
              t('use') +
              ' ' +
              size(b.used) +
              ' / ' +
              (b.unlimited && !b.total ? t('unlimited') : size(b.total))
            }
          >
            <span>{b.name}</span>
            <span className='st-track'>
              <span style={{ width: width((25 * b.total) / divisor / tick) }}>
                <i style={{ width: width((100 * b.used) / b.total) }} />
              </span>
            </span>
            <b>{b.unlimited && !b.total ? t('unlimited') : Number((b.total / divisor).toFixed(2))}</b>
          </button>
        ))}
        <div className='st-axis'>
          {unit}
          <div>
            {[0, 1, 2, 3, 4].map(i => (
              <span key={i}>{Number((i * tick).toPrecision(4))}</span>
            ))}
          </div>
        </div>
      </div>
    </Card>
  )
}

export function Accounting({
  rows,
  stats: s,
  detail,
  rules,
  lvmOnly,
  filter
}: {
  rows: StorageRow[]
  stats: Summary
  detail: Action
  rules: () => void
  lvmOnly: boolean
  filter: () => void
}) {
  const t = useText()
  const lvm = rows.filter(r => r.type === 'lvm' && r.shared)
  const summary = summarize(lvm)
  const shared = capacity(s.counted.filter(r => r.shared))
  return (
    <>
      <Card
        icon='scales-3'
        title={t('accounting')}
        action={
          <button className='st-link' onClick={rules}>
            {t('calculate')}
          </button>
        }
      >
        <div className='st-pad'>
          <div className='st-line'>
            {t('shared')}
            <b>{size(shared.total)}</b>
          </div>
          <div className='st-line'>
            {t('local')}
            <b>{size(s.total - shared.total)}</b>
          </div>
          <div className='st-line'>
            {t('excludedLun', { n: s.duplicates.size })}
            <b>{size(capacity(rows.filter(r => s.duplicates.has(r.id))).total)}</b>
          </div>
          <small>{t('exclude', { p: s.paths, n: s.unlimited })}</small>
        </div>
      </Card>
      {!!lvm.length && (
        <Card
          icon='database-2'
          title={t('lvm')}
          action={
            <button className='st-link' onClick={filter}>
              {t(lvmOnly ? 'clearType' : 'lvmOnly')}
            </button>
          }
        >
          <div className='st-pad'>
            <div className='st-highlight'>
              <b>{Number((summary.total / 2 ** 30).toFixed(2)).toLocaleString()} GiB</b>
              <small>{t('counted', { n: lvm.length, c: summary.counted.length })}</small>
            </div>
            {lvm.map(r => (
              <div key={r.id} className='st-line'>
                <button className='st-link' title={r.connName} onClick={() => detail(r)}>
                  {r.storage}
                </button>
                {summary.duplicates.has(r.id) ? t('excluded') : size(r.total)}
              </div>
            ))}
          </div>
        </Card>
      )}
    </>
  )
}

export function Rules({ rows, stats: s, detail }: { rows: StorageRow[]; stats: Summary; detail: Action }) {
  const t = useText()
  const inferred = rows.filter(r => r.inferred)
  const line = (label: string, method: string, group: StorageRow[]) => {
    const { used, total } = capacity(group)
    return (
      <tr>
        <td>{label}</td>
        <td>{method}</td>
        <td>{size(used)}</td>
        <td>{size(total)}</td>
      </tr>
    )
  }
  return (
    <>
      <div className='st-highlight'>
        <b>
          {rows.length} {t('items')}
        </b>
        <Counts stats={s} />
      </div>
      <table>
        <thead>
          <tr>
            <th>{t('type')}</th>
            <th>{t('method')}</th>
            <th>{t('use')}</th>
            <th>{t('total')}</th>
          </tr>
        </thead>
        <tbody>
          {line(
            t('shared'),
            t('sharedRule'),
            s.counted.filter(r => r.shared)
          )}
          {line(
            t('local'),
            t('localRule'),
            s.counted.filter(r => !r.shared)
          )}
          {line(t('sum'), t('subtotal'), s.counted)}
        </tbody>
      </table>
      <div className='st-highlight'>
        <strong>
          {t('usage')} {percent(s.rate)}
        </strong>
        {s.total > 0 && size(s.used) + ' ÷ ' + size(s.total) + ' × 100'}
      </div>
      <h3>{t('differences')}</h3>
      <p>
        {t('original', { s: s.shared - inferred.length + s.paths, l: s.local + inferred.length, n: inferred.length })}
      </p>
      <p>{t('exclude', { p: s.paths, n: s.unlimited })}</p>
      {inferred.map(r => (
        <div key={r.id}>
          <button className='st-link' onClick={() => detail(r)}>
            {r.storage}
          </button>
          {' · ' + t('matched', { n: r.observations.length }) + ' → ' + size(r.total)}
        </div>
      ))}
      {rows.map(r => {
        const owner = s.duplicates.get(r.id)
        return (
          owner && (
            <p key={r.id}>
              <b>{r.storage}</b> {t('owner', { name: owner.storage, cluster: owner.connName })}
            </p>
          )
        )
      })}
      <small>{t('identity')}</small>
    </>
  )
}

export function SanCards({
  san,
  name,
  message,
  open
}: {
  san: any
  name?: string
  message: string
  open: (panel: 'san' | 'multipath') => void
}) {
  const t = useText()
  const nodes: any[] = san?.nodes || []
  const reachable = nodes.filter(n => n.ssh && !n.error)
  const hbas = reachable.flatMap(n => n.fc)
  const luns: Lun[] = san?.luns || []
  const lun = luns.find(l => l.failedPaths) || luns[0]
  const missing = nodes.length - reachable.length
  return (
    <>
      <Card
        icon='pulse'
        title={t('san')}
        extra={<small>{name}</small>}
        action={
          <button className='st-link' onClick={() => open('san')}>
            {t('details')}
          </button>
        }
      >
        <div className='st-pad'>
          {!!missing && <small>{t('unread', { n: missing })}</small>}
          {!reachable.length ? (
            message || t('noData')
          ) : (
            <>
              <div className='st-line'>
                FC HBA{' '}
                <b>
                  {hbas.filter(h => /^online$/i.test(h.state)).length} / {hbas.length} {t('normal')}
                </b>
              </div>
              <div className='st-line'>
                {t('sessions')} <b>{reachable.flatMap(n => n.iscsi).length}</b>
              </div>
              <div className='st-line'>
                {t('devices')} <b>LUN {luns.length}</b>
              </div>
              <div className='st-line'>
                {t('unregistered')}{' '}
                <button className='st-link' onClick={() => open('san')}>
                  {san.candidates?.filter(c => !c.registered).length ?? 0}
                </button>
              </div>
            </>
          )}
        </div>
      </Card>
      <Card
        icon='git-merge'
        title={t('mp')}
        extra={<small>{name}</small>}
        action={
          <button className='st-link' onClick={() => open('multipath')}>
            {t('setup')}
          </button>
        }
      >
        <div className='st-pad'>
          {!lun ? (
            message || t('noData')
          ) : (
            <>
              <div className='st-line'>
                <b>{lun.inUse || lun.name}</b>
                {lun.failedPaths > 0 && <span className='st-chip amber'>{t('failed', { n: lun.failedPaths })}</span>}
              </div>
              {reachable.map(n => {
                const p = lun.nodes[n.node]
                return (
                  <div className='st-line' key={n.node}>
                    {n.node}
                    {!p ? (
                      '—'
                    ) : (
                      <span className='st-dots'>
                        {Array.from({ length: Math.min(8, p.active + p.failed) }, (_, i) => (
                          <i key={i} className={i >= p.active ? 'bad' : ''} />
                        ))}
                        {p.active} / {p.active + p.failed}
                      </span>
                    )}
                  </div>
                )
              })}
            </>
          )}
        </div>
      </Card>
    </>
  )
}
