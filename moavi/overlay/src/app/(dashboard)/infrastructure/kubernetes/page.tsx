'use client'

// MOAVI 쿠버네티스 — 자원 관리 > 쿠버네티스
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/(dashboard)/infrastructure/kubernetes/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect } from 'react'

import FeatureGuard from '@/components/guards/FeatureGuard'
import MoaviKube from '@/components/moavi/kube/MoaviKube'
import { useT } from '@/components/moavi/kube/shared'
import { usePageTitle } from '@/contexts/PageTitleContext'
import { MOAVI_KUBERNETES_FEATURE } from '@/lib/moavi/edition'

export default function KubernetesPage() {
  const t = useT()
  const { setPageInfo } = usePageTitle()
  const [title, sub] = [t('쿠버네티스', 'Kubernetes'), t('서버와 VM 위의 쿠버네티스를 한 줄로 이어 보기', 'Kubernetes on your servers and VMs, in one line')]

  useEffect(() => {
    setPageInfo(title, sub, 'ri-ship-2-line')

    return () => setPageInfo('', '', '')
  }, [setPageInfo, title, sub])

  return <FeatureGuard feature={MOAVI_KUBERNETES_FEATURE} featureName={title}><MoaviKube /></FeatureGuard>
}
