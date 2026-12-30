'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Alert, Button, CircularProgress } from '@mui/material'
import EnterpriseGuard from '@/components/guards/EnterpriseGuard'
import { Features } from '@/contexts/LicenseContext'
import { useRBAC } from '@/contexts/RBACContext'
import { usePageTitle } from '@/contexts/PageTitleContext'
import {
  Action,
  Bars,
  Header,
  Panel,
  Pick,
  Popup,
  Review,
  Search,
  Summary,
  Tag,
  Tool,
  stamp,
  useCards
} from '@/components/moavi/security/Glance'
import AuditRecord from '@/components/moavi/security/AuditRecord'
import AuditActorCell from '@/components/security/AuditActorCell'

const areas = ['access', 'accountsArea', 'grants', 'policy']
const tones = ['blue', 'teal', 'amber', 'purple']
const checks = [
  { key: 'failedLogin', area: 0, actions: ['login_failed'] },
  { key: 'lockedLogin', area: 0, actions: ['login_locked'] },
  { key: 'failedFactor', area: 0, actions: ['2fa_login_failed'] },
  { key: 'invitation', area: 1, actions: ['user_invited'] },
  { key: 'revoked', area: 1, actions: ['session_revoked_single'] },
  { key: 'grantChanges', area: 2, actions: ['rbac_role_assigned', 'rbac_role_updated'] },
  { key: 'policyChanges', area: 3, actions: ['update'] }
]
const settings = [
  'password_min_length',
  'session_timeout_minutes',
  'login_max_failed_attempts',
  'login_lockout_duration_minutes',
  'require_2fa_for_super_admin',
  'audit_auto_cleanup',
  'audit_retention_days'
]
const pageSize = 6
type Entry = {
  id: string
  timestamp: string
  action: string
  resource_name?: string
  resource_id?: string
  user_email?: string
  ip_address?: string
  status: string
}
type Stream = { query: string; total: number; rows: Entry[] }
type Evidence = (typeof checks)[number] & { streams: Stream[]; count: number; latest?: string }
type Lock = { kind: string; label: string; lastFailedAt: string; lockedUntil: string; failedCount: number }
type Result<T> = { data?: T; error?: string }
type Period = { startDate: string; endDate: string }

async function read(url: string, signal: AbortSignal) {
  const res = await fetch(url, { signal, cache: 'no-store' })
  if (!res.ok) throw Error(res.status === 403 || res.status === 401 ? 'denied' : 'loadFailed')
  const body = await res.json()
  if (body?.data == null) throw Error('loadFailed')
  return body
}
async function stream(query: string, offset: number, signal: AbortSignal): Promise<Stream> {
  const response = await read('/api/v1/audit?' + query + '&limit=' + pageSize + '&offset=' + offset, signal)
  if (!Array.isArray(response.data) || !Number.isFinite(response.meta?.total)) throw Error('loadFailed')
  return { query, total: response.meta.total, rows: response.data }
}
function latest(streams: Stream[]) {
  return streams.flatMap(s => s.rows).sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
}
async function evidence(period: Period, signal: AbortSignal) {
  const results: Evidence[] = []
  for (const item of checks) {
    const streams = await Promise.all(
      item.actions.map(action => {
        const params = new URLSearchParams({ ...period, action, sort: 'timestamp', order: 'desc' })
        if (item.key === 'policyChanges') params.set('resourceType', 'security_policies')
        return stream(params.toString(), 0, signal)
      })
    )
    results.push({
      ...item,
      streams,
      count: streams.reduce((n, s) => n + s.total, 0),
      latest: latest(streams)[0]?.timestamp
    })
  }
  return results
}

function Records({ item, close }: { item: Evidence; close: () => void }) {
  const g = useTranslations('securityGlance')
  const locale = useLocale()
  const [page, setPage] = useState(0)
  const [sources, setSources] = useState(item.streams)
  const [detail, select] = useState<Entry | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const limit = (page + 1) * pageSize
  // For the two role actions, merge in timestamp order only after each
  // source contains enough rows to cover the requested page.
  const incomplete = sources.some(s => s.rows.length < Math.min(s.total, limit))
  useEffect(() => {
    if (!incomplete) return
    const controller = new AbortController()
    Promise.all(
      sources.map(async s => {
        if (s.rows.length >= Math.min(s.total, limit)) return s
        const next = await stream(s.query, s.rows.length, controller.signal)
        if (!next.rows.length) throw Error('loadFailed')
        return { ...s, rows: s.rows.concat(next.rows) }
      })
    )
      .then(result => {
        if (!controller.signal.aborted) setSources(result)
      })
      .catch(e => {
        if (!controller.signal.aborted) setError(e.message === 'denied' ? 'denied' : 'loadFailed')
      })
    return () => controller.abort()
  }, [sources, limit, incomplete, retry])
  return (
    <Popup
      title={g(item.key) + ' · ' + item.count}
      onClose={close}
      size='md'
      actions={
        detail ? (
          <Button onClick={() => select(null)}>{g('backList')}</Button>
        ) : (
          <>
            <Button
              disabled={!page}
              onClick={() => {
                setError('')
                setPage(page - 1)
              }}
            >
              {g('previous')}
            </Button>
            {page + 1} / {Math.max(1, Math.ceil(item.count / pageSize))}
            <Button disabled={incomplete || limit >= item.count} onClick={() => setPage(page + 1)}>
              {g('next')}
            </Button>
          </>
        )
      }
    >
      {detail ? (
        <AuditRecord row={detail} />
      ) : error ? (
        <Alert
          severity='error'
          action={
            <Button
              onClick={() => {
                setError('')
                setRetry(n => n + 1)
              }}
            >
              {g('refresh')}
            </Button>
          }
        >
          {g(error)}
        </Alert>
      ) : incomplete ? (
        <CircularProgress />
      ) : (
        <table className='sg-table'>
          <thead>
            <tr>
              {['time', 'user', 'target', 'result', 'details'].map(k => (
                <th key={k}>{g(k)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {latest(sources)
              .slice(page * pageSize, limit)
              .map(r => (
                <tr key={r.id}>
                  <td>{stamp(r.timestamp, locale, 'short')}</td>
                  <td>
                    <AuditActorCell row={r} />
                  </td>
                  <td>{r.resource_name || r.resource_id || r.ip_address || '—'}</td>
                  <td>{g.has(r.status) ? g(r.status) : r.status}</td>
                  <td>
                    <button className='sg-link' onClick={() => select(r)}>
                      {g('details')} ›
                    </button>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      )}
    </Popup>
  )
}

function Compliance({ audit }: { audit: boolean }) {
  const t = useTranslations(),
    g = useTranslations('securityGlance'),
    locale = useLocale()
  const { setPageInfo } = usePageTitle()
  const [revision, refresh] = useState(0)
  const [period, setPeriod] = useState<Period | null>(null)
  const [locks, setLocks] = useState<Result<Lock[]>>({})
  const [policy, setPolicy] = useState<Result<Record<string, number | boolean>>>({})
  const [events, setEvents] = useState<Result<Evidence[]>>({})
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('')
  const [area, setArea] = useState('')
  const [has, setHas] = useState('')
  const [modal, show] = useState('')
  const [item, setItem] = useState<Evidence | null>(null)
  const cards = useCards('evidence,locks,policies,scope')
  useEffect(() => {
    setPageInfo(g('compliance'), t('navigation.securityAccess'), 'ri-shield-check-line')
    return () => setPageInfo('', '', '')
  }, [setPageInfo, g, t])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const end = new Date(),
      start = new Date(end)
    start.setHours(0, 0, 0, 0)
    start.setDate(start.getDate() - 6)
    const range = { startDate: start.toISOString(), endDate: end.toISOString() }
    setPeriod(range)
    setLocks({})
    setPolicy({})
    setEvents(audit ? {} : { error: 'denied' })
    function resolve<T>(task: Promise<T>, save: (v: Result<T>) => void) {
      task
        .then(data => {
          if (!signal.aborted) save({ data })
        })
        .catch(e => {
          if (!signal.aborted) save({ error: e.message === 'denied' ? 'denied' : 'loadFailed' })
        })
    }
    resolve(
      read('/api/v1/compliance/login-lockouts', signal).then(r => r.data),
      setLocks
    )
    resolve(
      read('/api/v1/compliance/policies', signal).then(r => r.data),
      setPolicy
    )
    if (audit) resolve(evidence(range, signal), setEvents)
    return () => controller.abort()
  }, [revision, audit])
  const waiting = (result: Result<unknown>) =>
    result.error ? <Alert severity='warning'>{g(result.error)}</Alert> : <CircularProgress size={20} sx={{ m: 3 }} />
  const count = locks.data?.length
  const rows = events.data
  const sums = areas.map((_, i) => rows?.filter(r => r.area === i).reduce((n, r) => n + r.count, 0))
  const total = rows?.reduce((n, r) => n + r.count, 0)
  const visible =
    rows?.filter(
      r =>
        (!area || area === areas[r.area]) &&
        (!has || (has === 'yes') === r.count > 0) &&
        [g(r.key), g(r.key + 'Hint'), ...r.actions].join(' ').toLowerCase().includes(query.trim().toLowerCase())
    ) || []
  const reset = () => {
    setQuery('')
    setArea('')
    setHas('')
    setGroup('')
  }
  const content = {
    locks: locks.data ? (
      locks.data.length ? (
        <table className='sg-table'>
          <thead>
            <tr>
              {['category', 'target', 'attempts', 'lastFail', 'until'].map(k => (
                <th key={k}>{g(k)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {locks.data.map((l, i) => (
              <tr key={i}>
                <td>{g(l.kind)}</td>
                <td>{l.label}</td>
                <td>{l.failedCount}</td>
                <td>{stamp(l.lastFailedAt, locale)}</td>
                <td>{stamp(l.lockedUntil, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className='sg-empty'>{g('noLocks')}</p>
      )
    ) : (
      waiting(locks)
    ),
    policies: policy.data ? (
      <table className='sg-table sg-compact'>
        <tbody>
          {settings.map(key => {
            const value = policy.data?.[key]
            return (
              <tr key={key}>
                <th>{g(key)}</th>
                <td>{value == null ? g('missing') : typeof value === 'boolean' ? g(value ? 'on' : 'off') : value}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    ) : (
      waiting(policy)
    ),
    scope: (
      <div style={{ padding: 18 }}>
        <p>{g('scopeNote')}</p>
        <br />
        <p>{g('limits')}</p>
      </div>
    )
  }
  const titles = { locks: g('lockList'), policies: g('policyValues'), scope: g('reviewScope') }
  const periodHint = period
    ? stamp(period.startDate, locale, 'day') + ' – ' + stamp(period.endDate, locale, 'day') + ' · ' + g('lastWeek')
    : ''
  return (
    <div className='sg'>
      <Header title={g('compliance')} updated={period?.endDate} onRefresh={() => refresh(n => n + 1)}>
        <Action icon='information' label={g('criteria')} onClick={() => show('scope')} />
        <Action icon='settings-3' label={g('viewPolicy')} onClick={() => show('policies')} />
        <Action icon='lock' label={g('locked')} primary onClick={() => show('locks')} />
      </Header>
      <Summary
        items={[
          {
            title: g('records'),
            icon: 'file-shield',
            value: total,
            unit: 'events',
            hint: g('checkKinds', { n: checks.length }),
            onClick: () => {
              reset()
              cards.go('evidence')
            }
          },
          {
            title: g('locked'),
            icon: 'lock',
            tone: 'red',
            value: count,
            unit: 'events',
            hint: g('lockKinds'),
            onClick: () => show('locks')
          },
          {
            title: g('grantChanges'),
            icon: 'user-settings',
            tone: 'amber',
            value: sums[2],
            unit: 'events',
            hint: g('grantCodes'),
            onClick: () => {
              reset()
              setArea('grants')
              cards.go('evidence')
            }
          },
          {
            title: g('policyChanges'),
            icon: 'settings-3',
            tone: 'purple',
            value: sums[3],
            unit: 'events',
            hint: g('policyCodes'),
            onClick: () => {
              reset()
              setArea('policy')
              cards.go('evidence')
            }
          }
        ]}
      />
      {locks.error && (
        <Alert severity='warning'>
          {g('locked')} · {g(locks.error)}
        </Alert>
      )}
      {policy.error && (
        <Alert severity='warning'>
          {g('viewPolicy')} · {g(policy.error)}
        </Alert>
      )}
      <Review
        tasks={[
          {
            value: count,
            title: g('locksCount', { n: count ?? 0 }),
            tone: 'red',
            icon: 'lock',
            hint: g('lockHint'),
            action: g('checkLocks'),
            onClick: () => show('locks')
          },
          ...[2, 3].map(i => ({
            value: sums[i],
            title: g(i === 2 ? 'grantCount' : 'policyCount', { n: sums[i] ?? 0 }),
            tone: tones[i],
            icon: i === 2 ? 'user-settings' : 'settings-3',
            hint: g(i === 2 ? 'grantsHint' : 'policyHint'),
            action: g(i === 2 ? 'reviewEvents' : 'viewChanges'),
            onClick: () => setItem(rows?.find(r => r.area === i) ?? null)
          }))
        ]}
      >
        <Panel title={g('areaStats')} icon='bar-chart-horizontal' tools={<small>{periodHint}</small>}>
          <Bars unit='events' rows={areas.map((key, i) => [g(key), sums[i], tones[i]])} />
        </Panel>
      </Review>
      <Panel
        id='evidence'
        title={g('evidence')}
        icon='file-search'
        count={rows ? visible.length : null}
        tools={
          <>
            <Search value={query} set={setQuery} label={g('findCheck')} />
            <Pick value={group} set={setGroup} label={g('group')} options={{ '': g('none'), area: g('byArea') }} />
            <Pick
              value={area}
              set={setArea}
              label={g('area')}
              options={{ '': g('allAreas'), ...Object.fromEntries(areas.map(k => [k, g(k)])) }}
            />
            <Pick
              value={has}
              set={setHas}
              label={g('has')}
              options={{ '': g('has'), yes: g('present'), no: g('absent') }}
            />
            <Tool label={g('reset')} icon='arrow-go-back' onClick={reset} />
          </>
        }
      >
        {!rows ? (
          waiting(events)
        ) : !visible.length ? (
          <p className='sg-empty'>{g('empty')}</p>
        ) : (
          <table className='sg-table'>
            <thead>
              <tr>
                {['check', 'area', 'reviewText', 'recordsCount', 'latest', 'details'].map((k, i) => (
                  <th key={k} style={{ width: ['17%', '12%', '34%', '9%', '15%', '13%'][i] }}>
                    {g(k)}
                  </th>
                ))}
              </tr>
            </thead>
            {(group ? areas : ['']).map(key => {
              const list = visible.filter(r => !key || areas[r.area] === key)
              return (
                !!list.length && (
                  <tbody key={key}>
                    {key && (
                      <tr>
                        <th colSpan={6}>
                          {g(key)} · {list.length}
                        </th>
                      </tr>
                    )}
                    {list.map(r => (
                      <tr key={r.key}>
                        <td>
                          <strong>{g(r.key)}</strong>
                        </td>
                        <td>
                          <Tag tone={tones[r.area]}>{g(areas[r.area])}</Tag>
                        </td>
                        <td>{g(r.key + 'Hint')}</td>
                        <td data-label={g('recordsCount')}>
                          {r.count}
                          {g('events')}
                        </td>
                        <td data-label={g('latest')} title={stamp(r.latest, locale)}>
                          {stamp(r.latest, locale, 'short')}
                        </td>
                        <td>
                          {r.count > 0 ? (
                            <button className='sg-link' onClick={() => setItem(r)}>
                              {g('viewRecords')} ›
                            </button>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                )
              )
            })}
          </table>
        )}
      </Panel>
      {Object.keys(titles).map((key, i) => (
        <Panel
          key={key}
          {...cards.fold(key)}
          icon={['lock', 'settings-3', 'information'][i]}
          title={titles[key]}
          count={key === 'locks' ? count : null}
        >
          {content[key]}
        </Panel>
      ))}
      {modal && (
        <Popup title={titles[modal]} onClose={() => show('')} size='md'>
          {content[modal]}
        </Popup>
      )}
      {item && <Records item={item} close={() => setItem(null)} />}
    </div>
  )
}
export default function CompliancePage() {
  const g = useTranslations('securityGlance')
  const { loading, hasPermission } = useRBAC()
  return (
    <EnterpriseGuard requiredFeature={Features.COMPLIANCE} featureName={g('compliance')}>
      {loading ? (
        <CircularProgress />
      ) : hasPermission('admin.compliance') ? (
        <Compliance audit={hasPermission('admin.audit')} />
      ) : (
        <Alert severity='warning'>{g('denied')}</Alert>
      )}
    </EnterpriseGuard>
  )
}
