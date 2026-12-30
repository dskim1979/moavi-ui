import { useSWRFetch } from './useSWRFetch'
import { useRefreshInterval } from './useRefreshInterval'

// Statuses the orchestrator filters on itself. "all" and "silenced" (a label
// the proxy adds) need the unfiltered feed.
// 목록에만 쓰는 조회 크기. 확인 대기 전체는 useAlertsSummary로 읽는다.
const ALERT_LIST_LIMIT = 1000
const SERVER_FILTERED_STATUSES = new Set(['active', 'acknowledged', 'resolved'])

export function useOrchestratorAlerts(enabled: boolean, status?: string) {
  const refreshInterval = useRefreshInterval(30000)
  // Apply the status before the list limit (#1086).
  const statusParam = status && SERVER_FILTERED_STATUSES.has(status) ? `&status=${status}` : ''

  return useSWRFetch(
    enabled ? `/api/v1/orchestrator/alerts?limit=${ALERT_LIST_LIMIT}${statusParam}` : null,
    { refreshInterval }
  )
}

export function useAlertsSummary(enabled: boolean) {
  const refreshInterval = useRefreshInterval(30000)
  return useSWRFetch(
    enabled ? '/api/v1/orchestrator/alerts/summary' : null,
    { refreshInterval }
  )
}

export function useAlertRules(enabled: boolean) {
  const refreshInterval = useRefreshInterval(30000)
  return useSWRFetch(
    enabled ? '/api/v1/orchestrator/alerts/rules' : null,
    { refreshInterval }
  )
}

export function useAlertThresholds(enabled: boolean = true) {
  return useSWRFetch(
    enabled ? '/api/v1/settings/alerts/thresholds' : null
  )
}
