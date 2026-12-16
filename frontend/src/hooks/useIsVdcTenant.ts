'use client'

import { useTenant } from '@/contexts/TenantContext'

/** 고객 vDC 테넌트로 보고 있는지. 관리(provider)·MSP 테넌트이거나 아직 읽는 중이면 false */
export function useIsVdcTenant(): boolean {
  const { currentTenant, loading } = useTenant()
  if (loading || !currentTenant) return false

  return currentTenant.id !== 'default' && currentTenant.operatingModel !== 'msp'
}
