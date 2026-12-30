import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { Features, useLicense } from '@/contexts/LicenseContext'
import { useRBAC } from '@/contexts/RBACContext'
import { isSettingsTabVisible } from '@/lib/settings/tabGating'

// 설정 페이지와 같은 탭 이름, 테넌트, 역할 및 기능 판정을 사용한다.
export function useCollectionSettings() {
  const router = useRouter()
  const { data, status } = useSession()
  const { isAdmin, hasPermission, loading } = useRBAC()
  const { hasFeature, loading: licenseLoading } = useLicense()
  if (!data?.user || status === 'loading' || loading || licenseLoading) return undefined
  const allowed = isSettingsTabVisible(
    { providerOnly: true, requiredFeature: Features.SFLOW_MONITORING },
    {
      isSuperAdmin: isAdmin,
      isProviderTenant: (data.user.tenantId || 'default') === 'default',
      hasPermission,
      hasFeature,
      licenseLoading,
    },
  )
  return allowed ? () => router.push('/settings?tab=sflow') : undefined
}
