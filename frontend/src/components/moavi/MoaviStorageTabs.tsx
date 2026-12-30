'use client'

// Legacy ?tab= addresses now open management dialogs above the same overview.
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Alert, LinearProgress } from '@mui/material'

import { usePageTitle } from '@/contexts/PageTitleContext'
import { usePVEConnections } from '@/hooks/useConnections'
import { useDiskLatency } from '@/hooks/useDiskLatency'
import { overviewRows, summarize, visibleRows, type StorageRow } from '@/lib/moavi/storage/overview'
import type { StorageFilterCriteria } from '@/lib/storage/filterStorages'
import type { TenantFacet } from '@/lib/storage/tenantFacets'
import MoaviSharedStorage, { useSanStatus, type AdminPanel } from './MoaviSharedStorage'
import { Card, Icon, Popup, typeName, useText } from './storage/common'
import { Accounting, Chart, issuesFor, Rules, SanCards, SummaryBar, Tasks } from './storage/OverviewCards'
import { Clusters, Detail } from './storage/StorageRows'
import './storage/overview.css'

type Connection = { id: string; name: string; tenantId?: string }
type Snapshot = {
  rows: StorageRow[]
  connections: Connection[]
  tenants: TenantFacet[]
  unavailable: { connId: string; connName: string; tenantId: string }[]
  time: Date
}

const initial: StorageFilterCriteria = { query: '', type: 'all', scope: 'all', connId: '*', tenantIds: null }

function Overview() {
  const t = useText()
  const { setPageInfo } = usePageTitle()
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const tab = params.get('tab')
  const panel = tab === 'san' || tab === 'add' || tab === 'multipath' ? tab : null
  const [popup, setPopup] = useState<'filters' | 'tenants' | 'rules' | 'warnings' | null>(null)
  const [selected, setSelected] = useState('')
  const [filter, setFilter] = useState(initial)
  const [data, setData] = useState<Snapshot>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  const latency = useDiskLatency()
  const { data: pve, error: connectionError } = usePVEConnections()
  const [adminId, setAdminId] = useState('')
  const update = (values: Partial<StorageFilterCriteria>) => setFilter(prev => ({ ...prev, ...values }))

  const load = useCallback(async () => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setError('')
    try {
      const response = await fetch('/api/v1/storage', { signal: controller.signal })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const json = await response.json()
      if (controller.signal.aborted) return
      const rows = overviewRows(json.data ?? [])
      const tenants: TenantFacet[] = (json.tenants ?? []).map((tenant: TenantFacet) => ({
        ...tenant,
        storageCount: rows.filter(r => r.tenantId === tenant.id).length
      }))
      setData({
        rows,
        connections: json.connections ?? [],
        tenants,
        unavailable: json.unavailable ?? [],
        time: new Date()
      })
      setFilter(prev => ({
        ...prev,
        tenantIds:
          tenants.length < 2
            ? null
            : tenants.map(x => x.id).filter(id => !prev.tenantIds || prev.tenantIds.includes(id))
      }))
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(String(e))
        setData(undefined)
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    setPageInfo(t('title'), '', 'ri-database-2-fill')
    return () => setPageInfo('', '', '')
  }, [setPageInfo, t])
  useEffect(() => {
    void load()
    return () => request.current?.abort()
  }, [load])

  const rows = useMemo(() => visibleRows(data?.rows ?? [], filter), [data, filter])
  const stats = useMemo(() => summarize(rows), [rows])
  const types = [...new Set(data?.rows.map(r => r.type))].sort()
  const tenants = data?.tenants ?? []
  const { tenantIds, connId, type, scope, query } = filter
  const tenantMatches = (c: { tenantId?: string }) => !tenantIds || tenantIds.includes(c.tenantId)
  const connections = data?.connections.filter(tenantMatches) ?? []
  const unavailable = data?.unavailable.filter(c => tenantMatches(c) && (connId === '*' || c.connId === connId)) ?? []
  const all = !tenantIds || tenantIds.length === tenants.length
  const selectedRow = rows.find(r => r.id === selected)
  const detail = (r: StorageRow) => {
    setPopup(null)
    setSelected(r.id)
  }
  const close = () => {
    setPopup(null)
    setSelected('')
  }

  // The management selector retains its own PVE scope. Never send a fleet-only
  // connection to the SAN endpoints or silently switch a selected cluster.
  const admins: Connection[] | undefined = pve?.data
  const scopedAdmins = data && tenantIds && !all ? admins?.filter(a => connections.some(c => c.id === a.id)) : admins
  const inView = (c: Connection) =>
    (!!error || connections.some(x => x.id === c.id)) && (connId === '*' || c.id === connId)
  const options = admins?.filter(inView)
  const focus =
    options?.find(c => c.id === adminId) ??
    options?.find(c => rows.some(r => r.connId === c.id && r.shared && r.type === 'lvm')) ??
    options?.find(c => rows.some(r => r.connId === c.id)) ??
    options?.[0]
  const managed = panel
    ? (scopedAdmins?.find(c => c.id === adminId) ?? focus ?? (connId === '*' ? scopedAdmins?.[0] : undefined))
    : focus
  const sanId = managed?.id || ''
  const status = useSanStatus(sanId)
  const issues = useMemo(() => issuesFor(rows, sanId, status.san?.luns ?? []), [rows, sanId, status.san])
  const context = { stats, latency, issues, detail }
  const open = (key: AdminPanel | null) => {
    close()
    setAdminId(sanId)
    const q = new URLSearchParams(params.toString())
    if (key) q.set('tab', key)
    else q.delete('tab')
    router.replace(q.size ? pathname + '?' + q.toString() : pathname, { scroll: false })
  }
  const tasks = <Tasks issues={issues} detail={detail} san={() => open('san')} />
  const controls = (
    <div className='st-controls'>
      <label className='st-search'>
        <Icon name='search' />
        <input
          type='search'
          value={query}
          aria-label={t('search')}
          placeholder={t('search')}
          onChange={e => update({ query: e.target.value })}
        />
      </label>
      <select aria-label={t('clusters')} value={connId} onChange={e => update({ connId: e.target.value })}>
        <option value='*'>{t('clusters')}</option>
        {connections.map(c => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <select aria-label={t('types')} value={type} onChange={e => update({ type: e.target.value })}>
        <option value='all'>{t('types')}</option>
        {types.map(k => (
          <option key={k} value={k}>
            {typeName(k, t('directory'))}
          </option>
        ))}
      </select>
      <select
        aria-label={t('scopes')}
        value={scope}
        onChange={e => update({ scope: e.target.value as StorageFilterCriteria['scope'] })}
      >
        <option value='all'>{t('scopes')}</option>
        <option value='shared'>{t('shared')}</option>
        <option value='local'>{t('local')}</option>
      </select>
      {tenants.length > 1 && (
        <button className='st-btn' onClick={() => setPopup('tenants')}>
          <Icon name='building-2' />
          {all ? t('tenants') : t('tenantCount', { n: tenantIds.length })}
        </button>
      )}
    </div>
  )
  const reset = () => setFilter({ ...initial, tenantIds: tenants.length > 1 ? tenants.map(x => x.id) : null })

  return (
    <div className='st-view st-page'>
      <div className='st-toolbar'>
        <h1>{t('title')}</h1>
        {controls}
        <button className='st-btn st-compact' onClick={() => setPopup('filters')} aria-label={t('filters')}>
          <Icon name='filter-3' />
          <span>{t('filters')}</span>
        </button>
        <div className='st-end'>
          {data && (
            <small className='st-time'>
              <Icon name='time' />
              {data.time.toLocaleTimeString([], { hour12: false })}
            </small>
          )}
          <button
            className='st-btn st-refresh'
            aria-label={t('refresh')}
            title={t('refresh')}
            disabled={loading}
            onClick={() => {
              void load()
              status.reload()
            }}
          >
            <Icon name='refresh' />
          </button>
          <button className='st-btn primary' aria-label={t('add')} onClick={() => open('add')}>
            <Icon name='add' />
            <span>{t('add')}</span>
          </button>
        </div>
      </div>
      {loading && <LinearProgress aria-label={t('loading')} />}
      {error && (
        <Alert severity='error'>
          {t('error')} {error}
        </Alert>
      )}
      {!!unavailable.length && (
        <Alert severity='warning'>{t('partial', { names: unavailable.map(c => c.connName).join(', ') })}</Alert>
      )}
      {data &&
        (!rows.length ? (
          <div className='st-card st-empty'>
            {tenantIds?.length === 0 ? t('noTenant') : t('empty')}
            <button className='st-btn' onClick={reset}>
              {t('reset')}
            </button>
          </div>
        ) : (
          <SummaryBar
            stats={stats}
            issues={issues}
            rules={() => setPopup('rules')}
            warnings={() => setPopup('warnings')}
          />
        ))}
      {(data || error) && (
        <div className='st-layout'>
          <div className='st-column'>
            {!!rows.length && (
              <>
                <Card
                  title={t('todo')}
                  icon='list-check-3'
                  extra={<span className='st-chip amber'>{issues.length}</span>}
                  action={
                    <button className='st-link' onClick={() => setPopup('warnings')}>
                      {t('viewAlerts')}
                    </button>
                  }
                >
                  {tasks}
                </Card>
                <Clusters context={context} rows={rows} auto={!!query.trim() || scope === 'local' || type !== 'all'} />
              </>
            )}
          </div>
          <div className='st-column'>
            {!!rows.length && (
              <>
                <Chart rows={rows} stats={stats} filter={id => update({ connId: id === connId ? '*' : id })} />
                <Chart rows={rows} stats={stats} byType filter={id => update({ type: id === type ? 'all' : id })} />
              </>
            )}
            <SanCards
              san={status.san}
              name={managed?.name}
              open={open}
              message={status.loading ? t('loading') : status.error || connectionError?.message}
            />
            {!!rows.length && (
              <Accounting
                rows={rows}
                stats={stats}
                detail={detail}
                rules={() => setPopup('rules')}
                lvmOnly={type === 'lvm'}
                filter={() => update({ type: type === 'lvm' ? 'all' : 'lvm' })}
              />
            )}
          </div>
        </div>
      )}
      {panel && (
        <Popup title={t(panel)} close={() => open(null)} wide>
          {connectionError && <Alert severity='error'>{connectionError.message}</Alert>}
          <MoaviSharedStorage
            panel={panel}
            connId={sanId}
            connections={scopedAdmins}
            select={setAdminId}
            open={open}
            refresh={load}
            status={status}
          />
        </Popup>
      )}
      {popup && (
        <Popup title={t(popup)} close={close}>
          {popup === 'filters' && (
            <>
              {controls}
              <button className='st-link' onClick={reset}>
                {t('reset')}
              </button>
            </>
          )}
          {popup === 'tenants' && (
            <>
              <button
                className='st-link'
                onClick={() => update({ tenantIds: all ? [] : tenants.map(x => x.id), connId: '*' })}
              >
                {t(all ? 'none' : 'all')}
              </button>
              {tenants.map(x => (
                <label key={x.id} className='st-tenant'>
                  <input
                    type='checkbox'
                    checked={tenantIds?.includes(x.id) ?? true}
                    onChange={e =>
                      update({
                        connId: '*',
                        tenantIds: e.target.checked ? [...tenantIds, x.id] : tenantIds.filter(id => id !== x.id)
                      })
                    }
                  />
                  {x.name} ({x.storageCount}) {!x.connectionCount && <small>{t('noConnection')}</small>}
                </label>
              ))}
            </>
          )}
          {popup === 'rules' && <Rules rows={rows} stats={stats} detail={detail} />}
          {popup === 'warnings' && tasks}
        </Popup>
      )}
      {selectedRow && <Detail key={selectedRow.id} row={selectedRow} context={context} refresh={load} close={close} />}
    </div>
  )
}

export default function StorageOverview() {
  return (
    <Suspense fallback={<LinearProgress />}>
      <Overview />
    </Suspense>
  )
}
