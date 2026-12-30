'use client'

// MOAVI 규칙 관찰 요약 읽기 — 엔진이 모르면 rules 가 null(규칙 관찰 화면·선택지를 숨김), 읽기 실패는 error 로 따로(0으로 세지 않음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/observe/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo } from 'react'

import useSWR from 'swr'

import { microsegApi, microsegBaseUrl, type MicrosegApiError } from '@/lib/microseg/api'

export function useRuleObservations(connectionId: string, version: number) {
  const api = useMemo(() => microsegApi(connectionId), [connectionId])
  const { data, error, isLoading, mutate } = useSWR(
    connectionId ? [`${microsegBaseUrl(connectionId)}/policy?rule_observations=1`, version] : null,
    () => api.getRuleObservations(),
    { revalidateOnFocus: false },
  )
  return { rules: data, error: error as MicrosegApiError | undefined, loading: isLoading, reload: mutate }
}
