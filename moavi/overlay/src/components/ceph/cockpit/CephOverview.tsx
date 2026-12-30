'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Box } from '@mui/material'
import { useTranslations } from 'next-intl'
import { hostGroups } from '@/lib/ceph/hostMap'
import type { CockpitTab } from '@/lib/ceph/types'
import type { HealthTarget } from '@/lib/ceph/cephHealthLinks'
import type { CockpitTabProps } from './CephCockpit'
import HealthRail, { type RailFacts } from './HealthRail'
import OsdTab from './OsdTab'
import PoolsTab from './PoolsTab'
import ServicesTab from './ServicesTab'
import CrushTab from './CrushTab'
import LogsTab from './LogsTab'
import { Detail } from './GlanceParts'
import { Summary, Tasks } from './GlanceHealth'
import { HostPanel, PoolPanel, ApplicationPools } from './GlanceStorage'
import Trends, { type Metric } from './GlanceTrends'
import { useCephPoolStorages } from './hooks/useCephPoolStorages'

type Fold = Exclude<CockpitTab, 'overview' | 'perf'> | 'rbd' | 'cephfs'
const icons: Record<Fold, string> = {
  osd: 'ri-hard-drive-2-line',
  pools: 'ri-database-2-line',
  rbd: 'ri-layout-grid-line',
  cephfs: 'ri-folder-line',
  crush: 'ri-node-tree',
  services: 'ri-settings-3-line',
  logs: 'ri-file-list-3-line'
}

export default function CephOverview(props: CockpitTabProps & { onFlags: () => void; facts: RailFacts | null }) {
  const t = useTranslations('cephCockpit')
  const { url, inventory, live, conn, onNavigate, osdFlags, onFlags, facts, focus } = props
  const inv = inventory.inventory
  const health = live.live?.health ?? inv?.health ?? null
  const osds = live.live?.osd ?? inv?.osds
  const columns = {
    osd: ['osd', 'state', 'class', 'fill', 'latency', 'iops', 'throughput', 'pgs'].map(k => t(`osd.columns.${k}`)),
    pools: ['pool', 'usage', 'protection', 'rule', 'pg', 'fill', 'used', 'avail', 'objects'].map(k =>
      t(`pools.columns.${k}`)
    ),
    services: ['daemon', 'host', 'state', 'role', 'address', 'version', 'actions'].map(k => t(`services.col.${k}`))
  }
  const [metric, setMetric] = useState<Metric>('iops')
  const [showHealth, setShowHealth] = useState(false)
  const target =
    url.item?.kind === 'service'
      ? 'services'
      : url.item?.kind === 'pool'
        ? 'pools'
        : url.item?.kind === 'osd'
          ? 'osd'
          : url.tab === 'overview' && url.filter !== 'all'
            ? 'osd'
            : url.tab
  const [initialMap] = useState(target === 'overview' && (url.map !== null || url.hosts === 'problem'))
  const [open, setOpen] = useState<Partial<Record<Fold, boolean>>>(() => ({ [target]: true }))
  const [showChecks, setShowChecks] = useState(true)
  // Keep more than one card open. Mount the polling panels only while expanded.
  const reveal = useCallback((tab: CockpitTab) => {
    document.getElementById('ceph-' + tab)?.scrollIntoView?.({ block: 'start' })
  }, [])
  const [previous, setPrevious] = useState(target)
  if (previous !== target) {
    setPrevious(target)
    if (target !== 'overview' && target !== 'perf') setOpen(old => ({ ...old, [target]: true }))
  }
  useEffect(() => {
    if (initialMap) document.getElementById('ceph-hosts')?.scrollIntoView?.({ block: 'start' })
  }, [initialMap])
  // MOAVI: 카드 머리를 눌러 펼친 것은 그 자리에서 펼침 — 카드를 맨 위로 끌어올리지 않음 (다른 곳에서 온 이동만 스크롤)
  const inPlace = useRef(false)
  useEffect(() => {
    if (inPlace.current) {
      inPlace.current = false
      return
    }
    if (target !== 'overview') reveal(target)
  }, [target, reveal])
  const navigate = useCallback(
    (dest: HealthTarget) => {
      setShowHealth(!!dest.focus)
      if (dest.tab === 'perf') setMetric('recovery')
      if (dest.tab === target && !dest.focus) reveal(dest.tab)
      onNavigate(dest)
    },
    [target, onNavigate, reveal]
  )
  const panel = { ...props, onNavigate: navigate }
  const storages = useCephPoolStorages(open.rbd || open.cephfs ? conn : null)
  const counts = (id: Fold): ReactNode => {
    if (id === 'logs') return t('glance.latest')
    if (id === 'osd') return !osds ? null : t('glance.osds', { total: osds.total, down: Math.max(0, osds.total - osds.up) })
    if (!inv) return null
    const { managers, monitors, mds } = inv
    if (id === 'services') {
      const total =
        monitors.total + Number(!!managers.active) + managers.standbys.length + (managers.stopped?.length ?? 0) + mds.total
      return (
        <>
          {t('glance.daemons', { count: total })} · MON {monitors.inQuorum}/{monitors.total} · MGR{' '}
          {t('rail.facts.managersValue', { active: Number(!!managers.active), standbys: managers.standbys.length })} · MDS{' '}
          {mds.total}
        </>
      )
    }
    if (id === 'crush')
      return !inv.crushRules ? null : t('glance.rules', { hosts: hostGroups(inv).length, rules: inv.crushRules.length })
    if (id === 'pools')
      return (
        <>
          {t('glance.poolCount', { count: inv.pools.total })} · {t('glance.protection')}
        </>
      )
    const pools = inv.pools.list?.filter(p => p.application === id) ?? []
    const mapped = storages.storages
    return (
      <>
        {t('glance.poolCount', { count: pools.length })}
        {id === 'cephfs'
          ? ' · MDS ' + mds.total
          : mapped
            ? ' · ' + t('glance.storages', { count: new Set(pools.flatMap(p => mapped[p.name] ?? [])).size })
            : null}
      </>
    )
  }
  function content(id: Fold) {
    switch (id) {
      case 'osd':
        return <OsdTab {...panel} />
      case 'pools':
        return <PoolsTab {...panel} />
      case 'services':
        return (
          <>
            {!osdFlags.forbidden && (
              <button className='ca-btn' onClick={onFlags}>
                <i className='ri-flag-line' />
                {t('rail.flags')} {osdFlags.flags.join(', ')}
              </button>
            )}
            <ServicesTab {...panel} />
          </>
        )
      case 'crush':
        return <CrushTab {...panel} url={{ ...url, tab: 'crush' }} />
      case 'logs':
        return <LogsTab conn={conn} />
      default:
        return <ApplicationPools {...panel} app={id} storage={storages} />
    }
  }
  function toggle(id: Fold) {
    const opening = !open[id]
    setOpen(old => ({ ...old, [id]: opening }))
    if (id === 'rbd' || id === 'cephfs') return
    if (opening && target !== id) inPlace.current = true
    if (opening) url.set({ tab: id, item: null, filter: undefined })
    else if (target === id) url.set({ tab: 'overview', item: null, filter: undefined })
  }
  return (
    <div id='ceph-overview' className='ca-page'>
      <Summary
        {...panel}
        onHealth={() => setShowHealth(true)}
        choose={next => {
          setMetric(next)
          reveal('perf')
        }}
      />
      <div className='ca-pair ca-first'>
        <Tasks
          {...panel}
          onHealth={() => setShowHealth(true)}
          showChecks={showChecks}
          toggle={() => setShowChecks(v => !v)}
        />
        <Trends {...panel} metric={metric} select={setMetric} />
      </div>
      <div className='ca-pair ca-second'>
        <HostPanel {...panel} />
        <PoolPanel {...panel} />
      </div>
      <div className='ca-folds'>
        {(Object.keys(icons) as Fold[]).map(id => (
          <section className='ca-card' id={'ceph-' + id} key={id}>
            <button className='ca-head ca-fold' aria-expanded={!!open[id]} onClick={() => toggle(id)}>
              <i className={icons[id]} />
              <b>{t(`glance.${id}`)}</b>
              <small data-testid={'count-' + id}>{counts(id)}</small>
              <i className={open[id] ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'} />
            </button>
            {open[id] && (
              <Box
                className='ca-panel'
                sx={{
                  '@container ceph (max-width: 1000px)': Object.fromEntries(
                    (columns[id as keyof typeof columns] ?? []).map((label, index): [string, Record<string, string | number>] => [
                      `& td:not([colspan]):nth-child(${index + 1})::before`,
                      {
                        content: JSON.stringify(label),
                        display: 'block',
                        fontSize: 12,
                        color: 'text.secondary',
                        fontWeight: 600
                      }
                    ])
                  )
                }}
              >
                {content(id)}
              </Box>
            )}
          </section>
        ))}
      </div>
      {showHealth && (
        <Detail title={t('glance.health')} close={() => setShowHealth(false)}>
          <HealthRail
            health={health}
            facts={facts}
            flags={osdFlags}
            onNavigate={navigate}
            flagsPulse={focus?.nonce}
            onEditFlags={() => {
              setShowHealth(false)
              onFlags()
            }}
          />
        </Detail>
      )}
    </div>
  )
}
