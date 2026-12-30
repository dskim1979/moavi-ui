'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { useLocale } from 'next-intl'
import { Alert, LinearProgress } from '@mui/material'

import { usePageTitle } from '@/contexts/PageTitleContext'
import { useRBAC } from '@/contexts/RBACContext'
import { useLicense } from '@/contexts/LicenseContext'
import { isSettingsTabVisible } from '@/lib/settings/tabGating'
import PermissionGuard from '@/components/guards/PermissionGuard'
import HardwareTab from '@/components/moavi/HardwareTab'
import BmcMonitorCard from '@/components/moavi/BmcMonitorCard'
import MoaviUpsCard from '@/components/moavi/MoaviUpsCard'
import MoaviDiskCard from '@/components/moavi/MoaviDiskCard'
import MoaviUpsPanel, { UpsDetail } from '@/components/moavi/MoaviUpsPanel'
import MoaviDiskPanel, { DiskDetail } from '@/components/moavi/MoaviDiskPanel'
import {
  health,
  overview,
  type DiskData,
  type Hardware,
  type Manage,
  type Selection,
  type UpsData,
} from '@/components/moavi/hardware/health'
import { Chart, Summary, Tasks } from '@/components/moavi/hardware/Overview'
import { Events, ServerDetail, Servers } from '@/components/moavi/hardware/Servers'
import { Badge, Icon, NodeLink, Popup, useLabels } from '@/components/moavi/hardware/parts'
import './hardware.css'

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  const j = await res.json().catch(() => null)
  if (!res.ok || !j || j.error) throw new Error(j?.error || `HTTP ${res.status}`)
  return j
}

// 펼친 상세 표는 종전 패널의 재조회 주기를 유지한다. 실패하면 마지막 성공 값을 유지한다.
function usePanel<T>(open: boolean, url: string, interval: number, update: (data: T) => void) {
  useEffect(() => {
    if (!open) return
    let active = true
    const read = () =>
      getJson<T>(url)
        .then((value) => {
          if (active) update(value)
        })
        .catch(() => {})
    read()
    const id = setInterval(read, interval)
    return () => {
      active = false
      clearInterval(id)
    }
  }, [open, url, interval, update])
}

function focusCard(id: string, inPlace = false) {
  const target = document.getElementById(id)
  target?.focus({ preventScroll: true })
  // MOAVI: 펼침·접기는 그 자리에서 — 펼친 칸의 머리가 화면 아래로 벗어났을 때만 스크롤
  if (inPlace && target && target.getBoundingClientRect().top < window.innerHeight - 80) return
  target?.scrollIntoView({ block: 'start' })
}

function HardwareOverview() {
  const t = useLabels()
  const locale = useLocale() === 'ko' ? 'ko-KR' : 'en-US'
  const { setPageInfo } = usePageTitle()
  const { isAdmin, hasPermission } = useRBAC()
  const { hasFeature, loading: licenseLoading } = useLicense()
  const { data: session } = useSession()
  const admin = isSettingsTabVisible(
    { providerOnly: true },
    {
      isSuperAdmin: isAdmin,
      isProviderTenant: ((session?.user as { tenantId?: string })?.tenantId || 'default') === 'default',
      licenseLoading,
      hasFeature,
      hasPermission,
    },
  )
  const [bmc, setBmc] = useState<Hardware | null>(null)
  const [ups, setUps] = useState<UpsData | null>(null)
  const [disks, setDisks] = useState<DiskData | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const fetching = useRef(false)
  const [ready, setReady] = useState(false)
  const [selection, select] = useState<Selection | null>(null)
  const [monitorOpen, setMonitorOpen] = useState(false)
  const [settings, setSettings] = useState<{ page: Manage; editId?: string } | null>(null)
  const [smart, setSmart] = useState(false)
  const [compare, setCompare] = useState(false)
  const tab = useSearchParams()?.get('tab')
  const data = useMemo(() => overview(bmc, ups, disks), [bmc, ups, disks])
  const title = t('title')
  const subtitle = t('subtitle')
  useEffect(() => {
    setPageInfo(title, subtitle, 'ri-heart-pulse-line')
    return () => setPageInfo('', '', '')
  }, [title, subtitle, setPageInfo])

  const load = useCallback(async () => {
    if (fetching.current) return
    fetching.current = true
    setLoading(true)
    const [b, u, d] = await Promise.allSettled([
      getJson<Hardware>('/api/v1/moavi/hardware'),
      getJson<UpsData>('/api/v1/moavi/ups'),
      getJson<DiskData>('/api/v1/moavi/disks'),
    ])
    if (b.status === 'fulfilled') {
      setBmc(b.value)
      setError('')
    } else setError(String(b.reason?.message || b.reason))
    if (u.status === 'fulfilled') setUps(u.value)
    if (d.status === 'fulfilled') setDisks(d.value)
    fetching.current = false
    setLoading(false)
    setReady(true)
  }, [])
  useEffect(() => {
    load()
    const id = setInterval(load, 60_000)
    return () => clearInterval(id)
  }, [load])
  usePanel<DiskData>(smart && !!data.disks.length, '/api/v1/moavi/disks', 300_000, setDisks)
  usePanel<UpsData>(compare && !!data.devices.length, '/api/v1/moavi/ups', 60_000, setUps)

  // 기존 링크와 같은 경로의 검색어 변경을 모두 처리하되 주기적 갱신 때는 스크롤하지 않는다.
  useEffect(() => {
    if (!ready || !tab || !['bmc', 'disks', 'ups', 'events'].includes(tab)) return
    if (tab === 'disks') setSmart(true)
    focusCard(tab)
  }, [tab, ready])
  const go = (id: 'bmc' | 'ups' | 'disks' | 'events' | 'powerChart') => {
    if (id === 'disks') setSmart(true)
    if (id !== 'powerChart' && id !== tab) {
      const url = new URL(window.location.href)
      url.searchParams.set('tab', id)
      window.history.replaceState(null, '', url)
    }
    focusCard(id)
  }
  const toggle = (panel: 'smart' | 'comparison') => {
    const expand = panel === 'smart' ? !smart : !compare
    if (panel === 'smart') setSmart(expand)
    else setCompare(expand)
    requestAnimationFrame(() => focusCard(expand ? panel : panel === 'smart' ? 'disks' : 'ups', true))
  }

  const fmt = (iso?: string | number | null) =>
    iso
      ? new Date(iso).toLocaleString(locale, {
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        })
      : '—'
  const time = bmc?.monitor?.lastRunAt
  const checked = time ? new Date(time).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false }) : '—'
  const manage = admin && !!bmc?.canManage
  const canUps = admin && !!ups?.canManage
  const canDisk = admin && !!disks?.canManage
  const manageUps = canUps ? () => setSettings({ page: 'manageUps' }) : undefined
  const rules = canDisk ? () => setSettings({ page: 'rules' }) : undefined
  const server = selection?.kind === 'server' && data.servers.find((r) => r.id === selection.id)
  const disk = selection?.kind === 'disk' && data.disks.find((d) => d.id === selection.id)
  const device = selection?.kind === 'ups' && data.devices.find((u) => u.id === selection.id)
  const close = () => select(null)
  const failed = !bmc || !ups || !disks
  const page = settings?.page
  const allowed = page === 'rules' ? canDisk : page === 'manageUps' ? canUps : manage
  return (
    <>
      <div className='hw dashboard'>
        <div className='toolbar'>
          <h1>{title}</h1>
          {ready && (
            <Badge level={data.problems ? data.worst : failed || !data.total ? 'Unknown' : 'OK'}>
              <span className='badge-label'>
                {data.problems ? t('issues', { n: data.problems }) : failed ? t('failed') : data.total ? t('healthy') : t('empty')}
              </span>
              <span className='badge-short' aria-hidden>
                {data.problems || (failed || !data.total ? '—' : <Icon name='check' />)}
              </span>
            </Badge>
          )}
          <div className='end'>
            {bmc?.monitor && (
              <small title={t('last', { time: fmt(time) })}>
                <Icon name='time' />
                {bmc.monitor.enabled ? t('on', { time: checked }) : t('off')}
              </small>
            )}
            <button className='btn refresh' title={t('refresh')} aria-label={t('refresh')} disabled={loading} onClick={load}>
              <Icon name='refresh' />
            </button>
            <button className='btn' aria-label={t('events')} title={t('events')} onClick={() => go('events')}>
              <Icon name='history' />
              <span>{t('events')}</span>
            </button>
            {manage && (
              <>
                <button className='btn' aria-label={t('monitor')} title={t('monitor')} onClick={() => setMonitorOpen(true)}>
                  <Icon name='settings-3' />
                  <span>{t('monitor')}</span>
                </button>
                <button className='btn primary' aria-label={t('bmc')} title={t('bmc')} onClick={() => setSettings({ page: 'bmc' })}>
                  <Icon name='links' />
                  <span>{t('bmc')}</span>
                </button>
              </>
            )}
          </div>
        </div>
        {loading && <LinearProgress sx={{ position: 'absolute', top: 43, width: '100%', height: 2 }} />}
        {error && <Alert severity='error'>{error}</Alert>}
        {ready && (
          <>
            <Summary data={data} bmc={bmc} diskOn={disks?.enabled} upsReady={!!ups} go={go} select={select} />
            <div className='pair overview'>
              <Servers
                data={data}
                fmt={fmt}
                select={select}
                configured={bmc?.configured}
                failed={!bmc}
                manage={manage ? () => setSettings({ page: 'bmc' }) : undefined}
              />
              <Tasks data={data} select={select} failed={failed} />
            </div>
            <div className='pair'>
              <Chart servers={data.servers} select={select} />
              <Chart servers={data.servers} select={select} power />
            </div>
            <div className='pair devices'>
              <MoaviDiskPanel
                data={data}
                response={disks}
                select={select}
                manage={rules}
                expanded={smart}
                toggle={() => toggle('smart')}
              />
              <MoaviUpsPanel
                devices={data.devices}
                select={select}
                manage={manageUps}
                failed={!ups}
                expanded={compare}
                toggle={() => toggle('comparison')}
              />
            </div>
            <Events data={data} fmt={fmt} select={select} />
          </>
        )}
      </div>

      {monitorOpen && manage && (
        <Popup
          wide
          title={t('monitor')}
          close={() => {
            setMonitorOpen(false)
            load()
          }}
        >
          <div className='hw actions'>
            {manageUps && (
              <button className='btn' onClick={manageUps}>
                {t('manageUps')}
              </button>
            )}
            {rules && (
              <button className='btn' onClick={rules}>
                {t('rules')}
              </button>
            )}
          </div>
          <BmcMonitorCard
            serverLink={(id, name) =>
              data.servers.some((r) => r.id === id) ? (
                <button className='hw-server-link' onClick={() => select({ kind: 'server', id })}>
                  {name}
                </button>
              ) : (
                name
              )
            }
          />
        </Popup>
      )}
      {page && allowed && (
        <Popup
          wide
          title={t(page)}
          close={() => {
            setSettings(null)
            load()
          }}
        >
          {page === 'bmc' && <HardwareTab bmcOnly editId={settings?.editId} />}
          {page === 'manageUps' && <MoaviUpsCard />}
          {page === 'rules' && <MoaviDiskCard />}
        </Popup>
      )}
      {server && (
        <Popup wide title={server.name} close={close}>
          <div className='hw detail'>
            <div className='actions'>
              <Badge level={health(server)} />
              <NodeLink {...server} full />
              {manage && (
                <button
                  className='link'
                  onClick={() => {
                    close()
                    setSettings({ page: 'bmc', editId: server.id })
                  }}
                >
                  {t('edit')}
                </button>
              )}
            </div>
            <ServerDetail r={server} disks={data.disks} select={select} fmt={fmt} />
          </div>
        </Popup>
      )}
      {disk && (
        <Popup title={disk.node + ' · ' + disk.devpath} close={close}>
          <DiskDetail
            disk={disk}
            limits={disks?.thresholds}
            manage={
              rules &&
              (() => {
                close()
                rules()
              })
            }
          />
        </Popup>
      )}
      {device && (
        <Popup title={device.name} close={close}>
          <UpsDetail
            device={device}
            manage={
              manageUps &&
              (() => {
                close()
                manageUps()
              })
            }
          />
        </Popup>
      )}
    </>
  )
}

export default function MoaviHardwarePage() {
  return (
    <PermissionGuard permission='node.view'>
      <Suspense fallback={<LinearProgress />}>
        <HardwareOverview />
      </Suspense>
    </PermissionGuard>
  )
}
