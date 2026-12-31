import { useLocale, useNow, useTimeZone, useTranslations } from 'next-intl'
import { useMemo } from 'react'

import { formatAlertValue } from '@/lib/alerts/formatAlertValue'
import type { InboxAlert } from './alertsModel'

const reasons: Record<string, string> = {
  cpu: 'cpu', memory: 'memory', ha_recovery_failed: 'ha', san_path_down: 'san',
  iscsi_failure: 'iscsi', sflow_missing: 'sflow', gpu_temperature: 'heat', gpu_temp: 'heat',
}

export function useAlertDisplay() {
  const locale = useLocale()
  const zone = useTimeZone() || 'Asia/Seoul'
  const now = useNow({ updateInterval: 30000 }).getTime()
  const t = useTranslations('alerts.inboxA')
  const common = useTranslations()
  const fmt = useMemo(() => new Intl.DateTimeFormat(locale, {
    timeZone: zone, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }), [locale, zone])
  const date = (s: string | number) => {
    const value = new Date(s)
    if (!Number.isFinite(value.getTime())) return '—'
    if (locale !== 'ko') return fmt.format(value)
    const parts = Object.fromEntries(fmt.formatToParts(value).map(p => [p.type, p.value]))
    return parts.month + '.' + parts.day + ' ' + parts.hour + ':' + parts.minute
  }
  const serverDate = new Intl.DateTimeFormat(locale, {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(now)
  const value = (n: number, unit: string) => {
    if (locale === 'ko' || locale === 'en') return formatAlertValue(n, unit)
    if (!Number.isFinite(n)) return '—'
    const units: Record<string, string> = { s: 'second', min: 'minute', h: 'hour', ms: 'millisecond', d: 'day', days: 'day', day: 'day' }
    const options = Object.hasOwn(units, unit) ? { style: 'unit' as const, unit: units[unit] } : {}
    const text = n.toLocaleString(locale, { maximumFractionDigits: 1, ...options })
    return !unit || Object.hasOwn(units, unit) ? text : text + (unit === '%' ? '' : ' ') + unit
  }
  const age = (s: string) => {
    const m = Math.floor((now - Date.parse(s)) / 60000)
    if (!Number.isFinite(m)) return '—'
    if (m < 1) return common('time.justNow')
    const d = Math.floor(m / 1440), h = Math.floor(m / 60) % 24
    const span = [d && t('days', { n: d }), h && t('hours', { n: h }), !d && m % 60 && t('minutes', { n: m % 60 })].filter(Boolean)
    return t('age', { span: span.join(' ') })
  }
  const number = (n: number) => n.toLocaleString(locale)
  const reason = (a: InboxAlert) => {
    const key = Object.hasOwn(reasons, a.type ?? '') ? reasons[a.type!] : undefined
    return key ? t(key) : a.message || a.event_code || a.type || '—'
  }
  return { t, common, age, date, now, number, zone, reason, serverDate, value }
}

export type AlertDisplay = ReturnType<typeof useAlertDisplay>
export const icons = { node: 'ri-server-line', vm: 'ri-computer-line', storage: 'ri-database-2-line', network: 'ri-node-tree', gpu: 'ri-cpu-line', other: 'ri-stack-line' }
