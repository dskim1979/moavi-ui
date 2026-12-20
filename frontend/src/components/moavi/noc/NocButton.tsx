'use client'

// MOAVI: 대시보드 위쪽 줄의 '관제 화면' 단추 — 관제 화면으로 가는 곳 (왼쪽 메뉴에는 없음)
//  서버 이름이 보이는 화면이라 관제 화면과 같은 조건(provider 테넌트, 인프라 범위 역할)에서만 보임
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/noc/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { Button } from '@mui/material'
import { useTranslations } from 'next-intl'
import Link from 'next/link'

import { useRBAC } from '@/contexts/RBACContext'
import { useTenant } from '@/contexts/TenantContext'
import { hasInfraScope } from '@/lib/rbac/scopeKinds'

export default function NocButton() {
  const t = useTranslations('navigation')
  const { currentTenant, loading } = useTenant()
  const { scopeTypes, isAdmin, loading: rbacLoading } = useRBAC()
  if (loading || rbacLoading || (currentTenant && currentTenant.id !== 'default') || !hasInfraScope(scopeTypes, isAdmin)) return null

  return (
    <Button component={Link} href='/infrastructure/noc' size='small' variant='contained' startIcon={<i className='ri-dashboard-3-line' />}
      sx={{ ml: 'auto', my: 0.25, flexShrink: 0, whiteSpace: 'nowrap' }}>
      {t('moaviNoc')}
    </Button>
  )
}
