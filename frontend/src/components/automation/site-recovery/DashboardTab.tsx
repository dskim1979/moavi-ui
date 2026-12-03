'use client'

// Site Recovery 대시보드 탭
// MOAVI: 본문은 MOAVI 엔터프라이즈 디자인 (components/moavi/enterprise)
//  재해 복구 토폴로지 + 수치 띠(MoaviDrTopology) → 실패한 작업(오류가 있을 때만) → 보호 상태 · 복제 대역폭(서버 기록, 24시간·7일·30일) → 최근 활동(화면 언어)
//  원 제품의 KPI 카드 7개·원형 차트 3개·브라우저에 모은 대역폭·영어 활동 목록을 대신함. 로딩·빈 상태는 원래대로
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/automation/site-recovery/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'

import { Box, Skeleton, Stack } from '@mui/material'

import EmptyState from '@/components/EmptyState'
import MoaviDrTopology from '@/components/moavi/enterprise/MoaviDrTopology'
import { MoaviSrActivity, MoaviSrBandwidth, MoaviSrFailedJobs, MoaviSrProtection } from '@/components/moavi/enterprise/MoaviSrPanels'

import type { ReplicationHealthStatus, ReplicationJob } from '@/lib/orchestrator/site-recovery.types'

interface DashboardTabProps {
  health: ReplicationHealthStatus | undefined
  loading: boolean
  jobs?: ReplicationJob[]
  connections?: { id: string; name: string }[]
  vmNamesByConn?: Record<string, Record<number, string>>
  onSyncJob?: (id: string) => void
}

export default function DashboardTab({ health, loading, jobs, connections, vmNamesByConn, onSyncJob }: DashboardTabProps) {
  const t = useTranslations()

  const kpis = useMemo(() => health?.kpis || {
    protected_vms: 0, unprotected_vms: 0, avg_rpo_seconds: 0,
    last_sync: '', replicated_bytes: 0, error_count: 0,
    total_jobs: 0, rpo_compliance: 0,
    concurrent_jobs: 0, max_concurrent_jobs: 0,
  }, [health])

  const jobSummary = useMemo(() => health?.job_summary || {
    synced: 0, syncing: 0, pending: 0, error: 0, paused: 0, no_match: 0, partial: 0
  }, [health])

  if (loading) {
    return (
      <Stack spacing={2.5}>
        <Skeleton variant='rounded' height={260} />
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)' } }}>
          <Skeleton variant='rounded' height={220} />
          <Skeleton variant='rounded' height={220} />
        </Box>
        <Skeleton variant='rounded' height={200} />
      </Stack>
    )
  }

  if (!health || health.sites.length === 0) {
    return (
      <EmptyState
        icon=''
        title={t('siteRecovery.dashboard.noSitesTitle')}
        description={t('siteRecovery.dashboard.noSitesDesc')}
        size='large'
      />
    )
  }

  return (
    <Stack spacing={2} sx={{ flex: 1 }}>
      <MoaviDrTopology sites={health.sites} connectivity={health.connectivity} latencyMs={health.latency_ms} jobs={jobs} connections={connections} kpis={kpis} />
      <MoaviSrFailedJobs jobs={jobs || []} vmNamesByConn={vmNamesByConn} onSyncJob={onSyncJob} />
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) minmax(0, 1.4fr)' } }}>
        <MoaviSrProtection kpis={kpis} summary={jobSummary} />
        <MoaviSrBandwidth jobs={jobs || []} connections={connections} />
      </Box>
      <MoaviSrActivity activity={health.recent_activity} />
    </Stack>
  )
}
