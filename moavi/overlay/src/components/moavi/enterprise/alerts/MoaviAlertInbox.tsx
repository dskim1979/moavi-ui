'use client'

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Menu, MenuItem } from '@mui/material'
import { useLocale } from 'next-intl'

import { byCause, gaugeOf, kindOf, repeats, resourceLabel, sourceOf, type InboxAlert } from './alertsModel'
import { icons, type AlertDisplay } from './useAlertDisplay'

type Props = {
  alerts: InboxAlert[]
  loading: boolean
  unavailable: boolean
  display: AlertDisplay
  timeAgo: (s: string) => string
  connName: (id: string) => string | undefined
  href: (a: InboxAlert) => string | undefined
  canManage: boolean
  onAck: (id: string) => void
  onResolve: (id: string) => void
  onMute: (event: MouseEvent<HTMLElement>, fingerprint: string, id: string) => void
  onUnmute: (fingerprint: string) => void
  onDelete: (id: string) => void
  extra?: (a: InboxAlert) => ReactNode
  restore?: ReactNode
  filters: ReactNode
  table?: ReactNode
  viewButton: ReactNode
  pending: boolean
  selected?: string
  select: (id: string) => void
}

function Severity({ alert, display }: { alert: InboxAlert; display: AlertDisplay }) {
  const level = alert.severity
  return <span className={'ma-chip ma-' + level}>
    <i className={level === 'critical' ? 'ri-error-warning-line' : level === 'warning' ? 'ri-alert-line' : 'ri-information-line'} />
    {display.t(level)}
  </span>
}

const hints = { node: 'hintNode', vm: 'hintVM', network: 'hintNetwork', storage: 'hintStorage', gpu: 'hintGPU', other: 'hintOther' }

function Detail({ alert: a, group, props }: { alert: InboxAlert; group: InboxAlert[]; props: Props }) {
  const { display, timeAgo, canManage, onAck, onResolve, onMute, onUnmute, onDelete } = props
  const { t, common, number, date, age, reason } = display
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [guide, setGuide] = useState(false)
  const kind = kindOf(a)
  const source = sourceOf(a)
  const name = resourceLabel(a)
  const link = props.href(a)
  const gauge = gaugeOf(a)
  const fp = a._fingerprint
  const active = a.status === 'active'
  const manageable = canManage && source !== 'replica'
  const raw = a.resource_name && a.resource_name !== a.resource ? (name === a.resource ? a.resource_name : a.resource) : ''
  const ack = [a.acknowledged_by, a.acknowledged_at && date(a.acknowledged_at)].filter(Boolean).join(' · ')
  return <section className="ma-panel ma-detail" data-testid="alert-detail">
    <div className="ma-head">
      <i className="ri-file-list-3-line" /><h2>{t('detail')}</h2>
      <span className="ma-chip">{t(a.status)}</span>
      <div className="ma-end ma-flex">{props.extra?.(a)}</div>
      {canManage && (manageable || props.restore) && <>
        <button className="ma-btn" aria-label={t('more')} aria-haspopup="menu" aria-expanded={!!anchor} onClick={e => setAnchor(e.currentTarget)}>
          <i className="ri-more-line" />
        </button>
        <Menu open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)} onClick={() => setAnchor(null)}>
          {manageable && <MenuItem onClick={() => onDelete(a.id)}>{common('common.delete')}</MenuItem>}
          {props.restore}
        </Menu>
      </>}
    </div>
    <div className="ma-body">
      <div className="ma-flex"><Severity alert={a} display={display} /><h3>{reason(a)}</h3></div>
      {a.message !== reason(a) && <p>{a.message}</p>}
      {group.length > 1 && <select aria-label={common('alerts.resource')} value={a.id} onChange={e => { setGuide(false); props.select(e.target.value) }}>
        {group.map((row, i) => <option key={row.id} value={row.id}>{i + 1}. {resourceLabel(row)} · {t('times', { n: number(repeats(row)) })}</option>)}
      </select>}
      <div className="ma-flex ma-resource" data-kind={kind}>
        <span className="ma-bubble"><i className={icons[kind]} /></span>
        <div><b>{name}</b><small>{[props.connName(a.connection_id), t(kind), raw].filter(Boolean).join(' · ')}</small></div>
        {link && <a href={link} className="ma-btn ma-end">{t('go')} <i className="ri-external-link-line" /></a>}
      </div>
      <dl>
        <dt><i className="ri-time-line" />{t('start')}</dt><dd>{date(a.first_seen_at)} <small>{age(a.first_seen_at)}</small></dd>
        <dt><i className="ri-history-line" />{common('alerts.lastSeen')}</dt><dd>{date(a.last_seen_at)} <small>{timeAgo(a.last_seen_at)}</small></dd>
        <dt><i className="ri-repeat-line" />{t('sum')}</dt><dd>{t('times', { n: number(repeats(a)) })}</dd>
        {(a.unit || gauge || a.current_value > 0) && <>
          <dt><i className="ri-pulse-line" />{common('alerts.detail.currentValue')}</dt>
          <dd>{display.value(a.current_value, a.unit)} {gauge && <small>{common('alerts.detail.threshold')} {display.value(a.threshold, a.unit)}</small>}</dd>
          {gauge && <dd className="ma-gauge" data-testid="alert-gauge"><span style={{ width: gauge.valuePct + '%' }} /><i style={{ left: gauge.thresholdPct + '%' }} /></dd>}
        </>}
        {ack && <><dt>{t('acknowledged')}</dt><dd>{ack}</dd></>}
        {a.status === 'silenced' && <><dt>{t('silenced')}</dt><dd>{a.silenced_until ? common('alerts.silencedUntil', { date: date(a.silenced_until) }) : common('alerts.silencedIndefinite')}</dd></>}
      </dl>
      <div className="ma-hint">
        <b><i className="ri-search-eye-line" /> {t('check')}</b>
        {t(a.type === 'ha_recovery_failed' ? 'hintHA' : hints[kind])}
        {source !== 'orchestrator' && <p>{t(source)}</p>}
      </div>
    </div>
    {manageable && a.status !== 'resolved' && <div className="ma-actions">
      <small role="status">{guide ? t('ackFirst') : t('one', { name })}</small>
      <div className="ma-flex">
        {active && <button className="ma-btn ma-primary" onClick={() => onAck(a.id)}><i className="ri-check-line" />{t('ack')}</button>}
        {(active || a.status === 'acknowledged') && <>
          {source !== 'bmc' && <button className="ma-btn" onClick={() => active ? setGuide(true) : onResolve(a.id)}>
            <i className="ri-checkbox-circle-line" />{common('alerts.resolve')}
          </button>}
          {fp && <button className="ma-btn" onClick={e => onMute(e, fp, a.id)}><i className="ri-pause-circle-line" />{t('mute')}</button>}
        </>}
        {a.status === 'silenced' && fp && <button className="ma-btn" onClick={() => onUnmute(fp)}>{t('unmute')}</button>}
      </div>
    </div>}
  </section>
}

export default function MoaviAlertInbox(props: Props) {
  const { alerts, display, timeAgo, select, selected, table, pending } = props
  const { t, common, number, age, reason } = display
  const locale = useLocale()
  const groups = table ? [] : byCause(alerts)
  const id = selected ?? groups[0]?.first.id
  const group = groups.find(g => g.alerts.some(a => a.id === id))
  const current = group?.alerts.find(a => a.id === id)
  const list = useRef<HTMLDivElement>(null)
  // 최초 선택도 ID로 고정한다. 갱신으로 사라진 행 대신 다른 행을 자동 선택하지 않는다.
  useEffect(() => {
    if (!table && selected === undefined && id) select(id)
    const row = list.current?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (row && list.current) {
      const box = list.current.getBoundingClientRect()
      const rect = row.getBoundingClientRect()
      if (rect.top < box.top || rect.bottom > box.bottom) list.current.scrollTop += rect.top - box.top
    }
  }, [selected, id, select, table])
  return <div className={table ? 'ma-table' : 'ma-split'} data-testid="alert-inbox">
    <section className="ma-panel">
      <div className="ma-head">
        <i className="ri-list-check-2" /><h2>{t(pending && !table ? 'first' : 'list')}</h2>
        <span className="ma-chip">{table ? t('total', { n: number(alerts.length) }) : t('groups', { n: number(groups.length) })}</span>
        <small className="ma-end ma-order">{!table && (locale === 'en' ? 'Severity, then newest first' : '심각도순 · 같은 등급은 최근 순')}</small>{props.viewButton}
      </div>
      {props.filters}
      {table || <div className="ma-rows" ref={list}>
        {!groups.length && <div className="ma-empty" role="status">{props.loading ? common('common.loading') : t(props.unavailable ? 'partial' : 'none')}</div>}
        {groups.map(g => {
          const a = g.first
          const names = [...new Set(g.alerts.map(resourceLabel))]
          const kind = kindOf(a)
          return <button className="ma-btn ma-row" key={g.key} data-testid="alert-group" aria-pressed={group === g}
            onClick={() => select(group === g && current ? current.id : a.id)}>
            <Severity alert={a} display={display} />
            <span className="ma-main">
              <span className="ma-flex"><b className="ma-cut" title={reason(a)}>{reason(a)}</b>
                <span className="ma-chip"><i className="ri-repeat-line" />{t('times', { n: number(g.count) })}</span>
              </span>
              <small className="ma-cut"><i className={icons[kind]} /> {t(kind)} · {names.slice(0, 2).join(', ')}{names.length > 2 && ' +' + (names.length - 2)}{!pending && ' · ' + t(a.status)}</small>
            </span>
            <span className="ma-age">{age(a.first_seen_at)}<small>{t('recent', { ago: timeAgo(g.latest.last_seen_at) })}</small></span>
            <i className="ri-arrow-right-s-line" />
          </button>
        })}
      </div>}
    </section>
    {!table && (current && group ? <Detail key={group.key} props={props} group={group.alerts} alert={current} />
      : <section className="ma-panel ma-empty">{selected ? t('pick') : t('detail')}</section>)}
  </div>
}
