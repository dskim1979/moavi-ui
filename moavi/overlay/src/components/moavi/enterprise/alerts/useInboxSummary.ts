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
  const moaviVmwAll = useMemo(() => vmwareAlertRows(moaviVmw.conns, true), [moaviVmw.conns])
  const moaviVmwRows = moaviVmwAll.filter(r => !r._moaviDeleted)
  const moaviVmwDeleted = moaviVmwAll.filter(r => r._moaviDeleted)
  const replicas = useReplicaAlertRows(ko, readExtras)
  const moaviNet = useNetAnomalyAlertRows(ko, readExtras)
  const replicaFeed = useSWR(readExtras ? '/api/v1/moavi/replicas' : null, null)
  const trafficFeed = useSWR(readExtras ? '/api/v1/moavi/net-anomaly' : null, null)
  const extraRows = readExtras ? [...moaviBmc.rows, ...moaviVmwRows, ...replicas, ...moaviNet.rows] : []
  const extraError = !!(moaviBmc.error || moaviVmw.error || moaviVmw.conns.some(c => c.error || c.ok === false) ||
    replicaFeed.error || trafficFeed.error)
  const extraLoading = !!(moaviBmc.isLoading || moaviVmw.loading || replicaFeed.isLoading || trafficFeed.isLoading)
  return {
    counts: inboxTotals(summary.data, extraRows), refreshSummary: summary.mutate,
    summaryError: !!(summary.error || summary.data?.error), summaryLoading: summary.isLoading,
    extraError, extraLoading, extraRows, moaviBmc, moaviVmw, moaviVmwAll, moaviVmwRows, moaviVmwDeleted, moaviNet,
  }
}
