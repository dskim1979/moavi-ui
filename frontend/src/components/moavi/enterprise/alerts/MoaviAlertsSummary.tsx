'use client'

import { useState } from 'react'

import { firstTime, hourlyBuckets, KINDS, kindOf, pendingCounts, resourceCount, resourceLabel, type InboxAlert, type Kind } from './alertsModel'
import { icons, type AlertDisplay } from './useAlertDisplay'

export const SEV_COLOR = { critical: '#E24B4A', warning: '#EF9F27', info: '#378ADD' } as const
const levels = ['critical', 'warning', 'info'] as const

export default function MoaviAlertsSummary({ alerts, counts, display, kind, onKind, onOldest, unavailable, loading }: {
  alerts: InboxAlert[]
  counts?: ReturnType<typeof pendingCounts> & { total_active: number }
  display: AlertDisplay
  kind: Kind | null
  onKind: (kind: Kind) => void
  onOldest: (id: string) => void
  unavailable: boolean
  loading: boolean
}) {
  const { t, common, now, age, date, reason, number } = display
  const [trend, setTrend] = useState(false)
  const partial = !counts || counts.total_active > alerts.length
  const oldest = !partial && alerts.filter(a => Number.isFinite(firstTime(a))).sort((a, b) => firstTime(a) - firstTime(b))[0]
  const buckets = trend ? hourlyBuckets(alerts, now) : []
  const max = Math.max(1, ...buckets.map(b => b.count))
  const kinds = KINDS.filter(k => k !== 'other' || k === kind || alerts.some(a => kindOf(a) === k))
  const unknown = unavailable || loading
  const amount = (n: number) => unknown && !n ? '—' : number(n)
  return (
    <section className="ma-panel ma-summary">
      <div className="ma-head ma-now" data-testid="alerts-summary-title">
        <i className="ri-notification-3-line" /><b>{t('active')}</b>
        {counts && levels.map(key => (key !== 'info' || counts[key] > 0) &&
          <strong key={key} className={'ma-' + key}>{t(key)} {t('total', { n: amount(counts[key]) })}</strong>)}
        {!counts && <strong>—</strong>}
        {counts && partial && !loading && <small>{common('alertRange.limited', { n: alerts.length, total: counts.total_active })}</small>}
        {oldest && <button className="ma-old ma-btn" onClick={() => onOldest(oldest.id)}>
          <small>{t('oldest')}</small><span className="ma-cut">{resourceLabel(oldest)} · {reason(oldest)}</span>
          <b>{age(oldest.first_seen_at)}</b><i className="ri-arrow-right-s-line" />
        </button>}
        <small className="ma-end">{loading ? common('common.loading') : null}</small>
        <button className="ma-btn" aria-expanded={trend} onClick={() => setTrend(!trend)}>
          <i className="ri-bar-chart-2-line" />{t('trend')}
        </button>
      </div>
      {trend && <div className="ma-trend">
        <small>{t('trendHint')} · {date(now - 86400000)} — {date(now)}</small>
        <div>{buckets.map(b => {
          const label = date(b.start) + ' · ' + amount(b.count)
          return <span key={b.start} title={label} aria-label={label} tabIndex={0} className={'ma-' + b.worst}
            style={{ height: Math.max(3, b.count / max * 100) + '%' }}><b>{b.count || ''}</b></span>
        })}</div>
      </div>}
      <div className="ma-tiles" style={{ gridTemplateColumns: 'repeat(' + kinds.length + ', minmax(0,1fr))' }}>
        {kinds.map(k => {
          const rows = alerts.filter(a => kindOf(a) === k)
          const freq = pendingCounts(rows)
          const count = amount(resourceCount(rows))
          return <button key={k} data-kind={k} className="ma-btn ma-tile" aria-pressed={k === kind} onClick={() => onKind(k)}>
            <span className="ma-bubble"><i className={icons[k]} /></span>
            <b>{t(k)}</b><strong>{count}<small>{t(['node', 'vm'].includes(k) ? 'devices' : 'items', { n: '' })}</small></strong>
            <span className="ma-rail" aria-hidden="true">
              {levels.map(level => freq[level] > 0 && <span className={'ma-' + level} key={level} style={{ flex: freq[level] }} />)}
            </span>
            <span className="ma-keys">{levels.map(level => (level !== 'info' || freq[level] > 0) &&
              <span key={level} className={freq[level] ? 'ma-' + level : ''}>{t(level)} <b>{amount(freq[level])}</b></span>)}</span>
          </button>
        })}
      </div>
    </section>
  )
}
