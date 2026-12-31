'use client'

import { memo, useMemo, useState, type CSSProperties } from 'react'
import { Skeleton, Tooltip } from '@mui/material'
import { useTranslations } from 'next-intl'
import { fillTone, hostGroups, hostMapMode, hostSummary, osdCell, osdIssues, problemHosts } from '@/lib/ceph/hostMap'
import { flagsOnOsd, hostFlagsForNode } from '@/lib/ceph/osdFlagsView'
import { poolFillRatio } from '@/lib/ceph/overview'
import { serviceRows } from '@/lib/ceph/services'
import type { CockpitTabProps } from './CephCockpit'
import { CellSummary } from './HostMap'
import { Head, Jump } from './GlanceParts'
import { poolAvailReported, poolRuleName, RuleLink } from './PoolParts'
import PoolFormDialog from './PoolFormDialog'
import { useCephPoolStorages } from './hooks/useCephPoolStorages'
import { useHostMapView } from './hooks/useHostMapView'
import { usePercent, useStableByKey } from './ui'

const colors = { low: 'blue', mid: 'violet', nearfull: 'warn', full: 'error' }
const Disks = memo(function Disks({
  hosts,
  issues,
  ratios,
  hostFlags,
  osdFlags,
  onNavigate
}: {
  hosts: ReturnType<typeof hostGroups>
  issues: ReturnType<typeof osdIssues>
  ratios: CockpitTabProps['ratios']
  onNavigate: CockpitTabProps['onNavigate']
} & Pick<CockpitTabProps['osdFlags'], 'hostFlags' | 'osdFlags'>) {
  const t = useTranslations('cephCockpit')
  const pct = usePercent()
  return (
    <>
      {hosts.map(host => {
        const summary = hostSummary(host.osds, ratios)
        const flags = hostFlagsForNode(hostFlags, host.name).flags
        const roles = [
          host.mon ? (host.mon.inQuorum ? (host.mon.leader ? 'MON ★' : 'MON') : 'MON ⚠') : null,
          host.mgr ? 'MGR' : null,
          host.mds ? 'MDS' : null,
          ...flags
        ].filter(Boolean)
        const detail = [
          t('overview.hostMap.osdCount', { count: host.osds.length }),
          ...(summary.down === host.osds.length
            ? []
            : [
                t('overview.hostMap.avg', { pct: pct(summary.avg, 1) }),
                t('overview.hostMap.max', { pct: pct(summary.max, 1) })
              ]),
          t('overview.hostMap.downCount', { count: summary.down }),
          host.mon && !host.mon.inQuorum
            ? t('overview.hostMap.monOutOfQuorum')
            : host.mon?.leader
              ? t('overview.hostMap.monLeader')
              : null,
          host.mgr ? t(host.mgr === 'active' ? 'overview.hostMap.mgrActive' : 'overview.hostMap.mgrStandby') : null
        ]
          .filter(Boolean)
          .join(' · ')
        return (
          <div key={host.name} className='ca-host'>
            <Tooltip title={detail}>
              <div tabIndex={0} className='ca-hostname'>
                <div>
                  <i className='ri-server-line' />
                  <b title={host.name}>{host.name}</b>
                  {summary.down > 0 && (
                    <span className='ca-chip' data-tone='error'>
                      {summary.down} {t('glance.down')}
                    </span>
                  )}
                </div>
                <small>{roles.join(' · ') || t('overview.hostMap.osdCount', { count: host.osds.length })}</small>
              </div>
            </Tooltip>
            <div className='ca-disks'>
              {host.osds.map(o => {
                const names = flagsOnOsd(o.id, o.host, osdFlags, hostFlags).map(f => f.flag)
                const warnings = issues.get(o.id) ?? []
                const cell = osdCell(o, names)
                const tone = fillTone(cell.fillRatio, ratios)
                return (
                  <Tooltip key={o.id} disableInteractive title={<CellSummary osd={o} flags={names} issues={warnings} />}>
                    <button
                      className='ca-disk'
                      data-tone={cell.down ? 'error' : colors[tone]}
                      data-down={cell.down}
                      data-out={cell.out}
                      data-hot={tone === 'nearfull' || tone === 'full'}
                      style={{ '--fill': pctForCss(cell.down ? 1 : cell.fillRatio) } as CSSProperties}
                      aria-label={
                        t('overview.hostMap.open', { id: o.id }) +
                        ' · ' +
                        (cell.down ? 'down' : pct(cell.fillRatio)) +
                        (cell.out ? ' · out' : '')
                      }
                      onClick={() => onNavigate({ tab: 'osd', item: { kind: 'osd', id: o.id } })}
                    >
                      <span>osd.{o.id}</span>
                      {names.length > 0 && <i className='ri-flag-line' />}
                      {warnings.length > 0 && !cell.down && <i className='ri-alert-line' />}
                      <strong>
                        {cell.down ? (
                          <>
                            <i className='ri-close-circle-line' />
                            {t('glance.down')}
                          </>
                        ) : (
                          pct(cell.fillRatio)
                        )}
                      </strong>
                    </button>
                  </Tooltip>
                )
              })}
            </div>
          </div>
        )
      })}
    </>
  )
})
const pctForCss = (v: number) => v * 100 + '%'

export function HostPanel({ inventory, live, osdFlags, url, ratios, onNavigate }: CockpitTabProps) {
  const t = useTranslations('cephCockpit')
  const pct = usePercent()
  const inv = inventory.inventory
  const groups = useMemo(() => (inv ? hostGroups(inv) : []), [inv])
  const { view, choose } = useHostMapView(url)
  const dense = view ? view === 'dense' : hostMapMode(groups) === 'dense'
  const checks = live.live?.health.checks ?? inv?.health.checks ?? []
  const raw = osdIssues(checks)
  const issues = useStableByKey(raw, JSON.stringify([...raw]))
  const limits = useStableByKey(ratios, ratios.nearfull + '/' + ratios.full)
  const problem = url.hosts === 'problem'
  const hosts = useMemo(
    () => (problem ? problemHosts(groups, { ratios: limits, issues }) : groups),
    [groups, limits, issues, problem]
  )
  const hidden = groups.length - hosts.length
  return (
    <section id='ceph-hosts' className='ca-card ca-map' data-testid='host-map' data-mode={dense ? 'dense' : 'compact'}>
      <Head icon='ri-server-line' title={t('glance.hosts')} count={inv?.osds.total}>
        <label>
          <input
            type='checkbox'
            checked={problem}
            onChange={e => url.set({ hosts: e.target.checked ? 'problem' : 'all' })}
          />
          {t('glance.problem')}
        </label>
        <div className='ca-switch' role='group' aria-label={t('overview.hostMap.view.label')}>
          {(['compact', 'dense'] as const).map(v => (
            <button key={v} aria-pressed={dense === (v === 'dense')} onClick={() => choose(v)}>
              {t(`overview.hostMap.view.${v}`)}
            </button>
          ))}
        </div>
        <Jump onClick={() => onNavigate({ tab: 'osd' })}>{t('glance.all')}</Jump>
      </Head>
      {hidden > 0 && <small className='ca-note'>{t('overview.hostMap.hiddenHealthy', { count: hidden })}</small>}
      {!inv ? (
        <Skeleton height={180} />
      ) : !hosts.length ? (
        <div className='ca-empty'>{t(groups.length ? 'overview.hostMap.noProblemHost' : 'overview.hostMap.empty')}</div>
      ) : (
        <div className='ca-hosts'>
          <Disks
            hosts={hosts}
            issues={issues}
            ratios={limits}
            hostFlags={osdFlags.hostFlags}
            osdFlags={osdFlags.osdFlags}
            onNavigate={onNavigate}
          />
        </div>
      )}
      <div className='ca-legend'>
        <span data-tone='blue'>{t('glance.below', { pct: pct(0.7) })}</span>
        <span data-tone='violet'>
          {pct(0.7)}~{pct(ratios.nearfull)}
        </span>
        <span data-tone='warn'>{t('glance.above', { pct: pct(ratios.nearfull) })}</span>
        <span data-tone='error'>
          {t('glance.above', { pct: pct(ratios.full) })} · {t('glance.down')}
        </span>
        <Jump onClick={() => onNavigate({ tab: 'crush' })}>CRUSH</Jump>
      </div>
    </section>
  )
}

export function PoolPanel({ conn, inventory, onNavigate }: CockpitTabProps) {
  const t = useTranslations('cephCockpit')
  const pct = usePercent()
  const inv = inventory.inventory
  const [create, setCreate] = useState(false)
  const { reload } = useCephPoolStorages(create ? conn : null)
  const pools = useMemo(
    () =>
      (inv?.pools.list ?? [])
        .map(pool => ({ pool, fill: poolFillRatio(pool.percentUsed) }))
        .sort((a, b) => b.fill - a.fill || a.pool.name.localeCompare(b.pool.name)),
    [inv]
  )
  return (
    <section className='ca-card ca-pools'>
      <Head icon='ri-database-2-line' title={t('glance.poolUsage')} count={inv?.pools.total}>
        <button className='ca-btn' disabled={!inv} onClick={() => setCreate(true)}>
          <i className='ri-add-line' />
          {t('provision.pool.create')}
        </button>
      </Head>
      {!inv ? (
        <Skeleton height={180} />
      ) : !pools.length ? (
        <div className='ca-empty'>{t('pools.empty')}</div>
      ) : (
        <div className='ca-bars'>
          {pools.slice(0, 5).map(({ pool, fill }, index) => (
            <button
              key={pool.name}
              className='ca-pool'
              data-tone={['blue', 'violet', 'teal', 'indigo', 'ok'][index]}
              onClick={() => onNavigate({ tab: 'pools', item: { kind: 'pool', name: pool.name } })}
            >
              <b title={pool.name}>{pool.name}</b>
              <span className='ca-track'>
                <i style={{ width: pctForCss(fill) }} />
              </span>
              <span>{pct(fill, fill > 0 && fill < 0.01 ? 1 : 0)}</span>
              <span>{pool.bytesUsedFormatted}</span>
              <i className='ri-arrow-right-s-line' />
            </button>
          ))}
        </div>
      )}
      <div className='ca-foot'>
        {t('glance.net')}
        <Jump onClick={() => onNavigate({ tab: 'pools' })}>{t('glance.all')}</Jump>
      </div>
      {create && inv && (
        <PoolFormDialog
          open
          mode='create'
          connId={conn}
          crushRules={inv.crushRules}
          onClose={() => setCreate(false)}
          onDone={() => {
            inventory.reload()
            reload()
          }}
        />
      )}
    </section>
  )
}

export function ApplicationPools({
  app,
  storage,
  inventory,
  onNavigate
}: CockpitTabProps & { app: 'rbd' | 'cephfs'; storage: ReturnType<typeof useCephPoolStorages> }) {
  const t = useTranslations('cephCockpit')
  const inv = inventory.inventory
  if (!inv) return <Skeleton height={100} />
  const pools = inv.pools.list.filter(p => p.application === app)
  return (
    <>
      {pools.length ? (
        <table className='ca-app'>
          <thead>
            <tr>
              {(['pool', 'usage', 'pg', 'used', 'avail', 'rule'] as const).map(key => (
                <th key={key}>{key === 'usage' ? t('pools.drawer.storages') : t(`pools.columns.${key}`)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pools.map(p => (
              <tr key={p.name}>
                <td>
                  <Jump onClick={() => onNavigate({ tab: 'pools', item: { kind: 'pool', name: p.name } })}>{p.name}</Jump>
                </td>
                <td>
                  {storage.loading ? (
                    <Skeleton width={60} />
                  ) : storage.error ? (
                    t('pools.storageUnavailable')
                  ) : (
                    storage.storages?.[p.name]?.join(', ') || t('pools.drawer.storagesNone')
                  )}
                </td>
                <td>{p.pgNum}</td>
                <td>{p.bytesUsedFormatted}</td>
                <td>{poolAvailReported(p, poolFillRatio(p.percentUsed)) ? p.maxAvailFormatted : '–'}</td>
                <td>
                  <RuleLink name={poolRuleName(p, inv.crushRules)} onOpen={() => onNavigate({ tab: 'crush' })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        t('pools.empty')
      )}
      {app === 'cephfs' && (
        <div className='ca-foot'>
          <Jump onClick={() => onNavigate({ tab: 'services' })}>
            {t('glance.mds')} ({inv.mds.total})
          </Jump>
          {serviceRows(inv)
            .filter(r => r.kind === 'mds')
            .map(r => (
              <Jump
                key={r.service}
                onClick={() => onNavigate({ tab: 'services', item: { kind: 'service', name: r.service } })}
              >
                {r.service} · {r.rawState || r.state}
              </Jump>
            ))}
        </div>
      )}
    </>
  )
}
