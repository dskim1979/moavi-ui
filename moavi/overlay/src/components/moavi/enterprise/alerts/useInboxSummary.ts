'use client'

import { useMemo } from 'react'
import { useLocale } from 'next-intl'
import useSWR from 'swr'

import { useAlertsSummary } from '@/hooks/useAlerts'
import { useMoaviBmcAlertRows } from '../../moaviBmcAlertRows'
import { useReplicaAlertRows } from '../../vmware/replicaAlerts'
import { useVmwareAll, vmwareAlertRows } from '../../vmware/vmwareModel'
import { useNetAnomalyAlertRows } from '../network/traffic/netAnomalyAlertRows'
import { pendingCounts, uniqueAlerts, type InboxAlert } from './alertsModel'

type Summary = ReturnType<typeof pendingCounts> & { total_active: number }

// 엔진의 전체 집계에 별도 수집하는 알림만 더한다. 목록의 페이지 크기는 합계에 영향을 주지 않는다.
export function inboxTotals(summary: Summary | undefined, extraRows: InboxAlert[]) {
  if (!summary || !Number.isFinite(summary.total_active)) return undefined
  const extra = pendingCounts(uniqueAlerts(extraRows))
  return {
    critical: summary.critical + extra.critical,
    warning: summary.warning + extra.warning,
    info: summary.info + extra.info,
    total_active: summary.total_active + extra.critical + extra.warning + extra.info,
  }
}

export function useInboxSummary(enabled: boolean, provider: boolean) {
  const ko = useLocale() === 'ko'
  const summary = useAlertsSummary(enabled)
  const readExtras = enabled && provider
  const moaviBmc = useMoaviBmcAlertRows(readExtras)
  const moaviVmw = useVmwareAll(readExtras)
  const moaviVmwAll = useMemo(() => vmwareAlertRows(moaviVmw.conns, true, ko), [moaviVmw.conns, ko])
  const moaviVmwRows = moaviVmwAll.filter(r => !r._moaviDeleted)
  const moaviVmwDeleted = moaviVmwAll.filter(r => r._moaviDeleted)
  const replicas = useReplicaAlertRows(ko, readExtras)
  const moaviNet = useNetAnomalyAlertRows(ko, readExtras)
  const replicaFeed = useSWR(readExtras ? '/api/v1/moavi/replicas' : null, null)
  const trafficFeed = useSWR(readExtras ? '/api/v1/moavi/net-anomaly' : null, null)
  const extraRows = readExtras ? [...moaviBmc.rows, ...moaviVmwRows, ...replicas, ...moaviNet.rows] : []
  const extraError = !!(moaviBmc.error || moaviVmw.error || moaviVmw.conns.some(c => c.error || c.ok === false) ||
    replicaFeed.error || trafficFeed.error)
  // 닿지 않는 다른 하이퍼바이저 연결만 원인이면 막연한 '일부 알림을 읽지 못함' 대신 그 연결 이름을 알려 준다
  const unreadConns = readExtras ? moaviVmw.conns.filter(c => c.error || c.ok === false).map(c => c.name) : []
  const extraOtherError = !!(moaviBmc.error || moaviVmw.error || replicaFeed.error || trafficFeed.error)
  const partialNote = !extraOtherError && unreadConns.length ? (ko
    ? `연결에 닿지 않아 그 연결의 알림은 빠져 있습니다: ${unreadConns.join(', ')}. 끊긴 연결은 '연결 끊김' 경보로 표시됩니다.`
    : `Could not reach ${unreadConns.join(', ')} — alerts from these connections are missing. Each appears as a connection-down alert.`) : ''
  const extraLoading = !!(moaviBmc.isLoading || moaviVmw.loading || replicaFeed.isLoading || trafficFeed.isLoading)
  return {
    counts: inboxTotals(summary.data, extraRows), refreshSummary: summary.mutate,
    summaryError: !!(summary.error || summary.data?.error), summaryLoading: summary.isLoading,
    extraError, extraLoading, extraRows, unreadConns, partialNote, moaviBmc, moaviVmw, moaviVmwAll, moaviVmwRows, moaviVmwDeleted, moaviNet,
  }
}
