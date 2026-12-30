'use client'

import { useState, type ReactNode } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { binaryUnit, byteRateUnit, osdLatency, trendStateOf } from '@/lib/ceph/overview'
import { compareHealthChecks, healthTarget, osdsCited } from '@/lib/ceph/cephHealthLinks'
import type { CockpitTabProps } from './CephCockpit'
import { ThresholdBar, healthDot, targetLabel, usePercent, TrendSlot } from './ui'
import { Detail, Head, Jump } from './GlanceParts'
import type { Metric } from './GlanceTrends'
import { useCephHistory } from './hooks/useCephHistory'

function Tile({
  title,
  icon,
  tone,
  value,
  caption,
  action
}: {
  title: string
  icon: string
  tone: string
  value: ReactNode
  caption: ReactNode
  action: () => void
}) {
  return (
    <button className='ca-tile' data-tone={tone} onClick={action}>
      <span className='ca-label'>
        <span className='ca-bubble'>
          <i className={icon} />
        </span>
        {title}
      </span>
      <strong>{value}</strong>
      <small>{caption}</small>
    </button>
  )
}

function pgFigures({ live, inventory }: CockpitTabProps) {
  const pg = live.live?.pg
  const inv = inventory.inventory?.pgs
  const states = pg?.byState ?? inv?.states.map(s => ({ state: s.state_name, count: s.count })) ?? []
  const total = pg?.total ?? inv?.total
  // This summary is the exact state in the inventory. Recovery uses the collector's broader clean definition.
  const clean = states.reduce((sum, p) => (p.state === 'active+clean' ? sum + p.count : sum), 0)
  return { states, total, clean }
}

export function Summary(props: CockpitTabProps & { onHealth: () => void; choose: (metric: Metric) => void }) {
  const { live, inventory, enterprise, conn, url, onHealth, onNavigate, choose, ratios } = props
  const t = useTranslations('cephCockpit')
  const format = useFormatter()
  const num = (n: number, digits = 0) => format.number(n, { maximumFractionDigits: digits })
  const pct = usePercent()
  const [dialog, setDialog] = useState<'capacity' | 'pg' | null>(null)
  const l = live.live,
    inv = inventory.inventory
  const h = l?.health ?? inv?.health
  const errors = h?.checks.filter(c => c.severity === 'HEALTH_ERR').length ?? 0
  const warnings = h?.checks.filter(c => c.severity === 'HEALTH_WARN').length ?? 0
  const state = healthDot(h?.status)
  const osds = l?.osd ?? inv?.osds
  const pg = pgFigures(props)
  const cap = inv?.capacity
  const raw =
    l && l.raw.total > 0 ? l.raw : cap && cap.rawTotalBytes > 0 ? { used: cap.rawUsedBytes, total: cap.rawTotalBytes } : null
  const unit = binaryUnit(raw?.total ?? 0)
  const size = (n: number) => num(n / unit.divisor, 1)
  const range = enterprise ? url.range : 'live'
  const { history, loading, error } = useCephHistory(conn, range, enterprise)
  const usage = history?.points.filter(p => p.raw_total_bytes > 0).map(p => p.raw_used_bytes / p.raw_total_bytes) ?? []
  const delta = usage.length > 1 ? (usage[usage.length - 1] - usage[0]) * 100 : null
  const io =
    l?.io ??
    (inv?.performance
      ? {
          readOps: inv.performance.readOpsSec,
          writeOps: inv.performance.writeOpsSec,
          readBytes: inv.performance.readBytesSec,
          writeBytes: inv.performance.writeBytesSec
        }
      : null)
  const bytes = io ? io.readBytes + io.writeBytes : 0
  const rateUnit = byteRateUnit(bytes)
  const rate = (v: number) => num(v / rateUnit.divisor, v / rateUnit.divisor < 10 ? 1 : 0)
  const rw = (a: string, b: string) =>
    t('overview.tiles.read', { value: a }) + ' · ' + t('overview.tiles.write', { value: b })
  const latency = inv ? osdLatency(inv.osds.list) : null
  const missing = t('overview.missing')
  const space = raw ? t('glance.free', { size: size(raw.total - raw.used) + ' ' + unit.unit }) : missing
  return (
    <>
      <section className='ca-card ca-summary' data-testid='ceph-summary'>
        <Tile
          title={t('rail.title')}
          icon='ri-heart-pulse-line'
          tone={state}
          action={onHealth}
          value={state === 'muted' ? t('health.unknown') : h?.status}
          caption={
            h ? (
              <>
                {t('glance.warnings', { count: warnings })} ·{' '}
                {errors ? t('glance.errors', { count: errors }) : t('glance.noErrors')}
              </>
            ) : (
              missing
            )
          }
        />
        <Tile
          title={t('glance.used') + (raw ? ' · ' + pct(raw.used / raw.total) : '')}
          icon='ri-database-2-line'
          tone='blue'
          action={() => setDialog('capacity')}
          value={
            raw ? (
              <>
                {size(raw.used)}{' '}
                <small>
                  / {size(raw.total)} {unit.unit}
                </small>
              </>
            ) : (
              missing
            )
          }
          caption={space}
        />
        <Tile
          title='OSD'
          icon='ri-hard-drive-2-line'
          tone='indigo'
          action={() => onNavigate({ tab: 'osd' })}
          value={
            osds ? (
              <>
                {osds.up}
                <small>up</small> <em>/</em> {osds.in}
                <small>in</small>
              </>
            ) : (
              missing
            )
          }
          caption={osds ? t('glance.osds', { total: osds.total, down: Math.max(0, osds.total - osds.up) }) : missing}
        />
        <Tile
          title={t('glance.pg')}
          icon='ri-grid-line'
          tone='teal'
          action={() => setDialog('pg')}
          value={
            pg.total && pg.states.length
              ? format.number(pg.clean / pg.total, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
              : missing
          }
          caption={pg.total != null && pg.states.length ? num(pg.clean) + ' / ' + num(pg.total) : missing}
        />
        <Tile
          title='IOPS'
          icon='ri-pulse-line'
          tone='blue'
          action={() => choose('iops')}
          value={io ? num(io.readOps + io.writeOps) : missing}
          caption={io ? rw(num(io.readOps), num(io.writeOps)) : missing}
        />
        <Tile
          title={t('glance.throughput')}
          icon='ri-swap-line'
          tone='violet'
          action={() => choose('throughput')}
          value={
            io ? (
              <>
                {rate(bytes)} <small>{rateUnit.unit}</small>
              </>
            ) : (
              missing
            )
          }
          caption={io ? rw(rate(io.readBytes), rate(io.writeBytes)) : missing}
        />
        <Tile
          title={t('glance.mean')}
          icon='ri-timer-line'
          tone='teal'
          action={() => choose('latency')}
          value={
            latency ? (
              <>
                {num(latency.avg, 2)} <small>ms</small>
              </>
            ) : (
              missing
            )
          }
          caption={
            latency ? (
              <span title={t('overview.tiles.latencyMax', { ms: num(latency.max, 2), osd: latency.maxOsd })}>
                {t('glance.max')} {num(latency.max, 2)} ms
              </span>
            ) : (
              missing
            )
          }
        />
      </section>
      {dialog === 'capacity' && (
        <Detail title={t('glance.capacity')} close={() => setDialog(null)}>
          {raw ? (
            <div className='ca-facts'>
              <b>
                {size(raw.used)} / {size(raw.total)} {unit.unit} · {pct(raw.used / raw.total, 1)}
              </b>
              <ThresholdBar value={raw.used} max={raw.total} {...ratios} />
              {space}
              <small>{t('glance.limits', { near: pct(ratios.nearfull), full: pct(ratios.full) })}</small>
              {range !== 'live' && (
                <TrendSlot
                  t={t}
                  state={trendStateOf(range, history, loading, error)}
                  enough={delta !== null}
                  period={t(`range.${range}`)}
                >
                  {delta !== null &&
                    t('overview.tiles.trend', {
                      period: t(`range.${range}`),
                      delta: format.number(delta, { signDisplay: 'exceptZero', maximumFractionDigits: 2 })
                    })}
                </TrendSlot>
              )}
            </div>
          ) : (
            t('glance.unknown')
          )}
        </Detail>
      )}
      {dialog === 'pg' && (
        <Detail title={t('glance.pgDetail')} close={() => setDialog(null)}>
          <div className='ca-facts'>
            {pg.states.length
              ? pg.states.map(s => (
                  <div key={s.state}>
                    <b>{s.state}</b> {num(s.count)} {pg.total ? ' · ' + pct(s.count / pg.total, 1) : ''}
                  </div>
                ))
              : t('glance.unknown')}
            {l && (
              <>
                {t('overview.recovery.degraded', { count: l.recovery.degraded })} ·{' '}
                {t('overview.recovery.misplaced', { count: l.recovery.misplaced })}
              </>
            )}
            <Jump
              onClick={() => {
                setDialog(null)
                choose('recovery')
              }}
            >
              {t('overview.recovery.showPerf')}
            </Jump>
          </div>
        </Detail>
      )}
    </>
  )
}

export function Tasks(props: CockpitTabProps & { onHealth: () => void; showChecks: boolean; toggle: () => void }) {
  const { live, inventory, onHealth, onNavigate, showChecks, toggle } = props
  const t = useTranslations('cephCockpit')
  const format = useFormatter()
  const l = live.live
  const health = l?.health ?? inventory.inventory?.health
  const checks = [...(health?.checks ?? [])].sort(compareHealthChecks)
  const r = l?.recovery
  const rate = byteRateUnit(r?.bytesPerSec ?? 0)
  return (
    <section className='ca-card ca-tasks'>
      <Head title={t('glance.tasks')} icon='ri-list-check-2' count={t('glance.count', { count: checks.length })}>
        {checks.length > 0 && (
          <button
            className='ca-toggle'
            aria-expanded={showChecks}
            aria-label={t(showChecks ? 'rail.hideChecks' : 'rail.showChecks')}
            onClick={toggle}
          >
            <i className={showChecks ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'} />
          </button>
        )}
        <Jump onClick={onHealth}>{t('glance.health')}</Jump>
      </Head>
      {showChecks && (
        <div className='ca-checks'>
          {checks.length === 0 && (
            <div className='ca-empty'>
              {health?.status === 'HEALTH_OK' ? t('glance.ok') : health?.status || t('health.unknown')}
            </div>
          )}
          {checks.slice(0, 3).map(check => {
            const dest = healthTarget(check)
            const cited = osdsCited(check)
            const disk = cited.length === 1 ? inventory.inventory?.osds.list.find(o => o.id === cited[0]) : null
            const err = check.severity === 'HEALTH_ERR'
            const down = check.name === 'OSD_DOWN'
            const full = ['OSD_NEARFULL', 'OSD_BACKFILLFULL', 'OSD_FULL'].includes(check.name)
            const degraded = check.name === 'PG_DEGRADED' && l && l.pg.total > l.pg.clean
            const title =
              down && disk
                ? t('glance.stopped', { name: disk.name })
                : full && disk?.up
                  ? t('glance.diskFill', { name: disk.name, pct: format.number(disk.usedPct, { maximumFractionDigits: 1 }) })
                  : degraded
                    ? t('glance.pgCount', { count: l.pg.total - l.pg.clean })
                    : check.name
            const summary =
              down && disk
                ? t('glance.stoppedHost', { host: disk.host })
                : full && disk?.up
                  ? t('glance.fillHost', { host: disk.host })
                  : degraded && l.recovery.degraded
                    ? t('overview.recovery.degraded', { count: l.recovery.degraded })
                    : check.summary
            return (
              <div className='ca-task' key={check.name}>
                <span className='ca-bubble' data-tone={err ? 'error' : 'warn'}>
                  <i className={err ? 'ri-close-circle-line' : 'ri-alert-line'} />
                </span>
                <div>
                  <b title={check.name}>{title}</b>
                  <small title={check.summary}>{summary}</small>
                </div>
                <Jump onClick={() => (dest ? onNavigate(dest) : onHealth)}>
                  {dest
                    ? down
                      ? t('glance.inspect')
                      : full
                        ? t('glance.capacityCheck')
                        : dest.tab === 'perf'
                          ? t('overview.recovery.showPerf')
                          : t('rail.open', { target: targetLabel(t, dest) })
                    : t('glance.detail')}
                </Jump>
              </div>
            )
          })}
          {checks.length > 3 && (
            <Jump onClick={onHealth}>
              {t('glance.health')} (+{checks.length - 3})
            </Jump>
          )}
        </div>
      )}
      <div className='ca-recover'>
        <div>
          <b>
            <i className='ri-loop-right-line' /> {t('glance.recover')}
          </b>
          <small>
            {r
              ? r.bytesPerSec > 0
                ? format.number(r.bytesPerSec / rate.divisor, { maximumFractionDigits: 1 }) +
                  ' ' +
                  rate.unit +
                  ' · ' +
                  t('overview.recovery.objectsRate', { count: format.number(r.objectsPerSec) })
                : r.degraded > 0
                  ? t('overview.recovery.waiting')
                  : t('glance.idle')
              : t('glance.unknown')}
          </small>
        </div>
        <div>
          <small>
            {l &&
              [
                t('glance.pgCount', { count: Math.max(0, l.pg.total - l.pg.clean) }),
                r?.degraded ? t('overview.recovery.degraded', { count: r.degraded }) : '',
                r?.misplaced ? t('overview.recovery.misplaced', { count: r.misplaced }) : ''
              ]
                .filter(Boolean)
                .join(' · ')}
          </small>
          <Jump onClick={() => onNavigate({ tab: 'perf' })}>{t('overview.recovery.showPerf')}</Jump>
        </div>
      </div>
    </section>
  )
}
