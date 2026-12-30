import { useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'

import type { DiskLatencyIndex } from '@/hooks/useDiskLatency'
import { StorageBandwidthCell, StorageLatencyCell } from '@/components/inventory/DiskLatencyCell'
import StorageContentBrowser from '@/components/storage/StorageContentBrowser'
import { summarize, type StorageRow, type Summary } from '@/lib/moavi/storage/overview'
import { formatBytes as size } from '@/utils/format'
import { Card, Icon, Meter, percent, Popup, typeName, useText } from './common'
import type { issuesFor } from './OverviewCards'

type Context = {
  stats: Summary
  latency: DiskLatencyIndex
  issues: ReturnType<typeof issuesFor>
  detail: (row: StorageRow) => void
}

function Status({ row, context }: { row: StorageRow; context: Context }) {
  const t = useText()
  const issues = context.issues.filter(i => i.row === row)
  if (issues.length)
    return (
      <span className='st-badges'>
        {issues.map(i => (
          <span className={'st-chip ' + (i.critical ? 'red' : 'amber')} key={i.kind}>
            {t(i.kind === 'usage' ? (i.critical ? 'danger' : 'warning') : i.kind)}
          </span>
        ))}
      </span>
    )
  if (!row.enabled) return <small>{t('disabled')}</small>
  if (row.unlimited) return <small>{t('excluded')}</small>
  if (context.stats.duplicates.has(row.id) || [...context.stats.duplicates.values()].includes(row))
    return <span className='st-chip blue'>{t('duplicate')}</span>
  if (!['active', 'available', 'online'].includes(row.status)) return <small>{t('noData')}</small>
  return (
    <span className='st-ok'>
      <Icon name='checkbox-circle' />
      {t('normal')}
    </span>
  )
}

function Breakdown({ row: r, context, inDialog }: { row: StorageRow; context: Context; inDialog?: boolean }) {
  const t = useText()
  const labels = useTranslations()
  const { stats, latency } = context
  const entry = latency.storages.get(r.connId + ':' + r.storage)
  const owner = stats.duplicates.get(r.id)
  const path = r.backing
  return (
    <div className='st-breakdown'>
      <div className='st-line'>
        <strong>
          {t(r.shared ? 'shared' : 'local')} · {r.connName} {r.tenantName && ' · ' + r.tenantName}
        </strong>
        <Status row={r} context={context} />
        {inDialog ? (
          <b>
            {t('usage')} {percent(r.rate)}
          </b>
        ) : (
          <button className='st-link' onClick={() => context.detail(r)}>
            {t('openDetails')}
          </button>
        )}
      </div>
      <p>{t(r.inferred ? 'inferred' : r.unlimited ? 'nfsRule' : r.shared ? 'sharedRule' : 'localRule')}</p>
      {owner && <p>{t('owner', { name: owner.storage, cluster: owner.connName })}</p>}
      {path && (
        <p>
          {[
            t('path', { name: path.name }),
            path.portal,
            path.target,
            path.lun && 'LUN ' + path.lun,
            path.wwid && 'WWID ' + path.wwid
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      <div className='st-nodes'>
        {r.observations.map((o, i) => (
          <div key={o.node + i}>
            <div className='st-line'>
              <Icon name='server' />
              {o.node} <small>{o.vgname || typeName(r.type, t('directory'))}</small>
            </div>
            <b>
              {size(o.used)} / {r.unlimited ? t('unlimited') : size(o.total)}
            </b>
            {!r.unlimited && o.total > 0 && (
              <div className='st-usage'>
                <Meter rate={(100 * o.used) / o.total} />
                {percent((100 * o.used) / o.total)}
              </div>
            )}
            {o.status && !['available', 'active', 'online'].includes(o.status) && <small>{o.status}</small>}
          </div>
        ))}
      </div>
      <div className='st-line'>
        <small>
          {t('content')}　
          {r.content
            ?.map(c => (labels.has('storageContent.types.' + c) ? labels('storageContent.types.' + c) : c))
            .join(', ') || '—'}
        </small>
        <b>
          {t('included')}　{stats.counted.includes(r) ? size(r.total) : t('excluded')}
        </b>
      </div>
      {latency.available && (
        <div className='st-metrics'>
          {labels('storageOverview.latency')}
          <StorageLatencyCell
            entry={entry}
            tooltip={
              entry
                ? labels('storageOverview.latencyTooltip', {
                    vms: entry.vms,
                    minutes: latency.windowMinutes,
                    max: Math.round(entry.window_max_ms)
                  })
                : ''
            }
          />
          {(['read', 'write'] as const).map(direction => (
            <div key={direction} title={labels('storageOverview.' + direction + 'Tooltip')}>
              {labels('storageOverview.' + direction)}
              <StorageBandwidthCell
                entry={entry}
                direction={direction}
                tooltip={
                  entry ? labels('storageOverview.bandwidthTooltip', { vms: entry.vms, disks: entry.disks }) : ''
                }
              />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function Detail({
  row: r,
  context,
  close,
  refresh
}: {
  row: StorageRow
  context: Context
  close: () => void
  refresh: () => void
}) {
  const t = useText()
  const [node, setNode] = useState(r.node || r.allNodes[0])
  const [conn, setConn] = useState(r.connections?.[0]?.id || r.connId)
  const [files, setFiles] = useState(false)
  // Inventory IDs follow the original PVE classification even for an inferred shared row.
  const resource = [conn, r.storage, !r.originalShared && node].filter(Boolean).join(':')
  const fields = [
    ...['path', 'server', 'export', 'pool', 'monhost', 'fsName', 'datastore'].map(
      k => r[k] && t(k === 'path' ? 'diskPath' : k) + ' ' + r[k]
    ),
    r.overview?.vgname && 'VG ' + r.overview.vgname,
    r.overview?.base,
    r.overview?.portal,
    r.overview?.target
  ].filter(Boolean)
  return (
    <Popup
      title={files ? r.storage + ' · ' + t('content') : t('detail', { name: r.storage })}
      close={close}
      wide={files}
    >
      {!files && (
        <>
          <Breakdown row={r} context={context} inDialog />
          <div className='st-line'>
            {t('type')} · {t('status')}{' '}
            <b>
              {typeName(r.type, t('directory'))} · {t(r.enabled ? 'enabled' : 'disabled')}
            </b>
          </div>
          {!!fields.length && (
            <div className='st-line'>
              {t('info')}
              <b>{fields.join(' · ')}</b>
            </div>
          )}
          <div className='st-line'>
            {t('free')}
            <b>{r.unlimited ? t('unlimited') : !r.total ? '—' : size(r.free)}</b>
          </div>
        </>
      )}
      <div className='st-line'>
        {r.connections?.length > 1 ? (
          <select
            aria-label={t('connection')}
            value={conn}
            onChange={e => {
              setConn(e.target.value)
              setNode(r.allNodes[0])
            }}
          >
            {r.connections.map(c => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        ) : (
          <b>{r.connName}</b>
        )}
        {!!r.allNodes.length && (
          <label>
            {t('node')}　
            <select value={node} onChange={e => setNode(e.target.value)}>
              {r.allNodes.map(n => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {files && node && conn && (
        <div className='st-files'>
          <StorageContentBrowser
            key={conn + ':' + node}
            connId={conn}
            node={node}
            storage={r.storage}
            contentTypes={r.content || []}
            onDelete={refresh}
          />
        </div>
      )}
      <div className='st-line'>
        {conn && (
          <Link
            className='st-btn'
            href={'/infrastructure/inventory?selectType=storage&selectId=' + encodeURIComponent(resource)}
          >
            <Icon name='external-link' />
            {t('inventory')}
          </Link>
        )}
        <button className='st-btn primary' disabled={!node || !conn} onClick={() => setFiles(!files)}>
          <Icon name='folder-3' />
          {t(files ? 'details' : 'openContent')}
        </button>
      </div>
    </Popup>
  )
}

function Row({ row: r, context }: { row: StorageRow; context: Context }) {
  const t = useText()
  const [expanded, setExpanded] = useState(false)
  return (
    <>
      <div className='st-grid st-data' onClick={() => context.detail(r)}>
        <button
          className='st-name'
          aria-expanded={expanded}
          onClick={e => {
            e.stopPropagation()
            setExpanded(!expanded)
          }}
        >
          <Icon name={expanded ? 'arrow-down-s' : 'arrow-right-s'} />
          <span>
            <b>{r.storage}</b>
            <small>{r.backing ? t('path', { name: r.backing.name }) : t('nodes', { n: r.allNodes.length })}</small>
          </span>
        </button>
        <span>
          <span className={'st-chip ' + (r.type === 'lvm' ? 'violet' : r.shared ? 'blue' : 'slate')}>
            {typeName(r.type, t('directory'))}
          </span>
        </span>
        <span>
          <Status row={r} context={context} />
        </span>
        <div className='st-usage'>
          {r.rate == null ? (
            '—'
          ) : (
            <>
              <Meter rate={r.rate} />
              <b>{percent(r.rate)}</b>
            </>
          )}
        </div>
        <div className='st-cap'>
          {r.unlimited ? (
            t('unlimited')
          ) : r.total ? (
            <>
              <small>{size(r.used)}</small> / <b>{size(r.total)}</b>
            </>
          ) : (
            '0 B'
          )}
        </div>
        <button aria-label={t('detail', { name: r.storage })}>
          <Icon name='arrow-right-s' />
        </button>
      </div>
      {expanded && <Breakdown row={r} context={context} />}
    </>
  )
}

type SortKey = 'storage' | 'type' | 'rate' | 'total'
export function Clusters({ rows, context, auto }: { rows: StorageRow[]; context: Context; auto: boolean }) {
  const t = useText()
  const [sort, setSort] = useState<{ key: SortKey; order: number }>({ key: 'rate', order: -1 })
  const sortBy = (key: SortKey, label: string) => (
    <button
      onClick={() =>
        setSort({
          key,
          order: sort.key === key ? -sort.order : 1
        })
      }
    >
      {t(label)}
      <Icon name={sort.key === key ? (sort.order === 1 ? 'arrow-up' : 'arrow-down') : 'expand-up-down'} />
    </button>
  )
  const groups = new Map<string, StorageRow[]>()
  for (const r of rows) {
    if (!groups.has(r.connId)) groups.set(r.connId, [])
    groups.get(r.connId).push(r)
  }
  return [...groups.entries()].map(([id, group]) => {
    const ordered = group.sort((a, b) => {
      const x = a[sort.key],
        y = b[sort.key]
      if (x === y) return a.storage.localeCompare(b.storage)
      if (x == null || y == null) return x == null ? 1 : -1
      return sort.order * (typeof x === 'string' ? x.localeCompare(String(y)) : x - Number(y))
    })
    return (
      <Cluster
        key={id}
        rows={ordered}
        context={context}
        auto={auto}
        labels={
          <div className='st-grid st-labels'>
            {sortBy('storage', 'title')}
            {sortBy('type', 'type')}
            <span>{t('status')}</span>
            {sortBy('rate', 'usage')}
            {sortBy('total', 'usedTotal')}
          </div>
        }
      />
    )
  })
}

function Cluster({
  rows,
  context,
  auto,
  labels
}: {
  rows: StorageRow[]
  context: Context
  auto: boolean
  labels: React.ReactNode
}) {
  const t = useText()
  const [open, setOpen] = useState(true)
  const [toggle, setToggle] = useState(false)
  const show = toggle !== auto
  const s = summarize(rows)
  const local = rows.filter(r => !r.shared)
  const l = summarize(local)
  const warnings = context.issues.filter(i => local.includes(i.row)).length
  const render = (r: StorageRow) => <Row key={r.id} row={r} context={context} />
  return (
    <Card
      icon='server'
      title={
        <button aria-expanded={open} onClick={() => setOpen(!open)}>
          {rows[0].connName}
          <Icon name={open ? 'arrow-down-s' : 'arrow-right-s'} />
        </button>
      }
      extra={<small>{t('counts', { s: s.shared, l: s.local })}</small>}
      action={
        <small className='st-cluster-total'>
          {s.unlimited > 0 && t('excludedNfs', { n: s.unlimited }) + ' · '}
          {t('use')} {size(s.used)} / {size(s.total)}
        </small>
      }
    >
      {open && (
        <>
          {(s.shared > 0 || show) && labels}
          {rows.filter(r => r.shared).map(render)}
          {!!l.local && (
            <button className='st-local' aria-expanded={show} onClick={() => setToggle(!toggle)}>
              <Icon name={show ? 'arrow-down-s' : 'arrow-right-s'} />
              <Icon name='hard-drive-2' />
              <b>
                {t('local')} {l.local} {t('items')}
              </b>{' '}
              · {t('sum')} {size(l.total)}
              {!!warnings && (
                <span className='st-chip amber'>
                  {t('warnings')} {warnings}
                </span>
              )}
              <span className='st-end'>
                <small>
                  {t('use')} {size(l.used)}
                </small>
                {percent(l.rate)}
              </span>
            </button>
          )}
          {show && local.map(render)}
        </>
      )}
    </Card>
  )
}
