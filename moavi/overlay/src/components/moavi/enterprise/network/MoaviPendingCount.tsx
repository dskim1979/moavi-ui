'use client'

// MOAVI 변경 대기 수 — 정책이 없을 수도 있는 곳(현황 숫자 · 위쪽 적용 단추)에서 훅을 조건 없이 부르려고 감싼 것
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { ReactNode } from 'react'

import type { PolicyDiff } from '@/lib/microseg/pendingChanges'
import type { MicrosegPolicy } from '@/lib/microseg/types'
import { usePendingChanges } from '@/app/(dashboard)/automation/network/components/microseg/usePendingChanges'

export default function MoaviPendingCount({ connectionId, policy, children }: { connectionId: string; policy: MicrosegPolicy; children: (count: number | null, pending: boolean, diff: PolicyDiff | null) => ReactNode }) {
  const { count, pending, diff } = usePendingChanges(connectionId, policy)
  return <>{children(count, pending, diff)}</>
}
