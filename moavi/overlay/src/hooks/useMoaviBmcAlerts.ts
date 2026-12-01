// MOAVI: 상단 알림(종)용 하드웨어(BMC) 감시 이상 항목 — GET /api/v1/moavi/hardware/alerts (provider 테넌트)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/hooks/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useSWRFetch } from './useSWRFetch'
import { useRefreshInterval } from './useRefreshInterval'

export function useMoaviBmcAlerts(enabled: boolean) {
  const refreshInterval = useRefreshInterval(60000)

  return useSWRFetch(enabled ? '/api/v1/moavi/hardware/alerts' : null, { refreshInterval })
}
