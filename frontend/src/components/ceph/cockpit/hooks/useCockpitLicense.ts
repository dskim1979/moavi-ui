'use client'

import { useLicense } from '@/contexts/LicenseContext'

/**
 * Fail-closed : `enterprise` reste faux tant que la licence n'est pas arrivee.
 * `resolved` dit si la reponse est arrivee (pour ne pas ramener une URL Enterprise a `live` pendant le chargement).
 */
export function useCockpitLicense(): { enterprise: boolean; resolved: boolean } {
  const { isEnterprise, loading, status } = useLicense()
  // MOAVI: MOAVI 엔진이 Ceph 이력을 기록하면 기간 그래프도 (무료 — 라이선스 상태의 moavi_engine)
  const localHistory = status?.moavi_engine === true

  return { enterprise: !loading && (isEnterprise === true || localHistory), resolved: !loading }
}
