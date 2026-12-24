'use client'

// MOAVI '데이터센터 지도' 위젯 — 토폴로지 지도와 같은 MOAVI 지도를 대시보드에. 센터를 누르면 인벤토리의 그 연결로
//  자료: /api/v1/inventory (토폴로지와 같은 자료, 서버가 나눠 씀). 바퀴는 대시보드를 내리는 데 쓰므로 확대는 단추·두 번 누르기
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/dashboard/widgets/ 로 복사합니다. 수정은 moavi/overlay 에서.

import React, { useMemo } from 'react'

import { useLocale } from 'next-intl'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Box, IconButton, Skeleton, Tooltip, Typography } from '@mui/material'

import TopologyMoaviMap from '@/app/(dashboard)/infrastructure/topology/components/TopologyMoaviMap'
import { useRBAC } from '@/contexts/RBACContext'
import { useTenant } from '@/contexts/TenantContext'
import { useRefreshInterval } from '@/hooks/useRefreshInterval'
import { useSWRFetch } from '@/hooks/useSWRFetch'
import { hasInfraScope } from '@/lib/rbac/scopeKinds'

function MoaviMapWidget() {
  const ko = useLocale() !== 'en'
  const router = useRouter()
  const { currentTenant } = useTenant()
  const { scopeTypes, isAdmin } = useRBAC()
  const canNoc = (!currentTenant || currentTenant.id === 'default') && hasInfraScope(scopeTypes, isAdmin)
  const refreshInterval = useRefreshInterval(30000)
  const { data, error } = useSWRFetch('/api/v1/inventory', { refreshInterval })
  const sites = useMemo(() => (data?.data?.clusters ?? []).filter(c => c.latitude != null && c.longitude != null), [data])

  if (!data && !error) return <Skeleton variant='rounded' width='100%' height='100%' />
  if (sites.length === 0) {
    return (
      <Box sx={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', p: 3 }}>
        <Typography variant='body2' color='text.secondary'>
          {error && !data
            ? (ko ? '데이터센터 정보를 불러오지 못했습니다.' : 'The data centers could not be loaded.')
            : (ko ? '위치가 등록된 연결이 없습니다. 설정 > 연결에서 위치를 넣으면 지도에 나옵니다.' : 'No connection has a location yet. Set one in Settings > Connections to see it here.')}
        </Typography>
      </Box>
    )
  }

  return (
    <Box sx={{ height: '100%', borderRadius: 1, overflow: 'hidden', position: 'relative' }}>
      {canNoc && (
        <Tooltip title={ko ? '관제 화면 열기' : 'Open the control room'}>
          <IconButton component={Link} href='/infrastructure/noc' size='small' aria-label={ko ? '관제 화면 열기' : 'Open the control room'}
            sx={{ position: 'absolute', top: 8, right: 8, zIndex: 4, bgcolor: 'background.paper', '&:hover': { bgcolor: 'background.paper' } }}>
            <i className='ri-fullscreen-line' style={{ fontSize: 18 }} />
          </IconButton>
        </Tooltip>
      )}
      <TopologyMoaviMap connections={sites} wheelZoom={false} minHeight={0}
        onSelectCluster={c => { if (c) router.push(`/infrastructure/inventory?selectType=cluster&selectId=${encodeURIComponent(c.id)}`) }} />
    </Box>
  )
}

export default React.memo(MoaviMapWidget)
