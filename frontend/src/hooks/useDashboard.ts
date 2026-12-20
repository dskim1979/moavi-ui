import { useSWRFetch } from './useSWRFetch'
import { useRefreshInterval } from './useRefreshInterval'

// MOAVI: 직전 값을 바로 받고(fast=1), 뒤에서 새로 읽는 중이면 곧 다시 물음
export const DASHBOARD_URL = '/api/v1/dashboard?fast=1'
export const dashboardRefresh = (normalMs: number) => (d?: { refreshing?: boolean }) => (d?.refreshing ? 3000 : normalMs)

export function useDashboard() {
  const refreshInterval = useRefreshInterval(30000)
  return useSWRFetch(DASHBOARD_URL, { refreshInterval: dashboardRefresh(refreshInterval) })
}
