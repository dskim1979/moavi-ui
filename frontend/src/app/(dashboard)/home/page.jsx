'use client'

import { useEffect, useState } from 'react'

import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { Alert, Box, Button, CircularProgress } from '@mui/material'

import WidgetGrid from '@/components/dashboard/WidgetGrid'
import { usePageTitle } from '@/contexts/PageTitleContext'
import { useDashboard } from '@/hooks/useDashboard'
import { fetcher } from '@/hooks/useSWRFetch'
import { useDashboardAlerts } from '@/components/moavi/noc/useDashboardAlerts' // MOAVI: 관제 화면과 같은 경보 수
import { useMyVdcs } from '@/hooks/useMyVdcs'

function useTimeAgo() {
  const t = useTranslations('time')

  return (date) => {
    const now = new Date()
    const past = new Date(date)
    const diff = Math.floor((now - past) / 1000)

    if (diff < 60) return t('secondsAgo')
    if (diff < 3600) return t('minutesAgo', { count: Math.floor(diff / 60) })
    if (diff < 86400) return t('hoursAgo', { count: Math.floor(diff / 3600) })

return t('daysAgo', { count: Math.floor(diff / 86400) })
  }
}

export default function HomePage() {
  const t = useTranslations()
  const timeAgo = useTimeAgo()
  const { setPageInfo } = usePageTitle()

  const router = useRouter()
  const { hasVdc, loading: vdcLoading } = useMyVdcs()

  useEffect(() => {
    if (!vdcLoading && hasVdc) {
      router.replace('/my-vdc')
    }
  }, [vdcLoading, hasVdc, router])

  const { data: dashboardResponse, error, isLoading, isValidating, mutate } = useDashboard()
  const data = useDashboardAlerts(dashboardResponse?.data ?? null)
  const loading = isLoading
  // MOAVI: 직전 값이면 그 값을 읽은 때
  const lastRefresh = dashboardResponse ? new Date(dashboardResponse.data?.lastUpdated ?? Date.now()) : null

  // MOAVI: 새로 고침 단추는 직전 값이 아니라 지금 값을 읽음
  const [reloading, setReloading] = useState(false)

  const reload = async () => {
    setReloading(true)

    try {
      await mutate(fetcher('/api/v1/dashboard'), { revalidate: false })
    } catch {
      // 오류는 다음 자동 새로 고침이 보여 줌
    } finally {
      setReloading(false)
    }
  }

  // Mettre à jour le titre dans le header
  useEffect(() => {
    setPageInfo(t('dashboard.title'), lastRefresh ? t('time.synced', { time: timeAgo(lastRefresh) }) : t('common.loading'), 'ri-dashboard-line')
  }, [lastRefresh, setPageInfo, t, timeAgo])

  // Nettoyer le titre quand on quitte la page
  useEffect(() => {
    return () => setPageInfo('', '', '')
  }, [setPageInfo])

  if (vdcLoading || hasVdc) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '60vh' }}>
        <CircularProgress />
      </Box>
    )
  }

  if (error && !data) {
    return (
      <Box sx={{ p: 3 }}>
        <Alert severity='error'>{t('dashboard.loadingError')}: {error.message}</Alert>
        <Button variant='outlined' onClick={() => mutate()} sx={{ mt: 2 }}>{t('common.retry')}</Button>
      </Box>
    )
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, mt: -1.5 }}>
      {/* Widget Grid - avec boutons refresh et personnaliser */}
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <WidgetGrid data={data} loading={loading && !data} onRefresh={reload} refreshLoading={isValidating || reloading} />
      </Box>
    </Box>
  )
}
