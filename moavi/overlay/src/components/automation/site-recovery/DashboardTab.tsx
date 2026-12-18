'use client'

// Site Recovery 대시보드 탭
// MOAVI: 본문은 MOAVI 엔터프라이즈 디자인 (components/moavi/enterprise)
//  재해 복구 토폴로지 + 수치 띠(MoaviDrTopology) → 실패한 작업(오류가 있을 때만) → 보호 상태 · 복제 대역폭(서버 기록, 24시간·7일·30일) → 최근 활동(화면 언어)
//  원 제품의 KPI 카드 7개·원형 차트 3개·브라우저에 모은 대역폭·영어 활동 목록을 대신함. 로딩·빈 상태는 원래대로
//  맨 위 그림은 사이트 복구 구성도(MoaviDrMap — 구성도 · 랙 보기). 작업이 없어 쌍이 없으면 예전 토폴로지
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/automation/site-recovery/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo } from 'react'
import useSWR from 'swr'
import { useLocale, useTranslations } from 'next-intl'

import { Box, Skeleton, Stack } from '@mui/material'

import EmptyState from '@/components/EmptyState'
import MoaviDrTopology, { MoaviDrKpiStrip } from '@/components/moavi/enterprise/MoaviDrTopology'
import MoaviDrMap from '@/components/moavi/enterprise/MoaviDrMap'
import { pveMapModels } from '@/lib/moavi/dr/map-model'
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

const connFetcher = (u: string) => fetch(u).then(r => (r.ok ? r.json() : { data: [] }))

export default function DashboardTab({ health, loading, jobs, connections, vmNamesByConn, onSyncJob }: DashboardTabProps) {
  const t = useTranslations()
  const ko = useLocale() !== 'en'
  // 구성도의 지역 이름 · 주소 — 연결 설정(위치)에서. 페이지가 이미 같은 주소로 받아 둔 것을 SWR 이 함께 씀
  const { data: connData } = useSWR<{ data: Array<{ id: string; baseUrl?: string; locationLabel?: string | null }> }>('/api/v1/connections?type=pve', connFetcher)
  const mapModels = useMemo(() => {
    if (!health) return []
    const locations: Record<string, string | null> = {}
    const hosts: Record<string, string> = {}
    for (const c of connData?.data ?? []) {
      locations[c.id] = c.locationLabel ?? null
      try { if (c.baseUrl) hosts[c.id] = new URL(c.baseUrl).hostname } catch { /* 주소가 이상하면 비움 */ }
    }
    const sites = health.sites.map(s => ({ ...s, name: s.name || connections?.find(c => c.id === s.cluster_id)?.name || s.cluster_id }))
    return pveMapModels({ sites, jobs: (jobs || []) as any, locations, hosts, vmNamesByConn, latencyMs: health.latency_ms, ko })
  }, [health, jobs, connData, connections, vmNamesByConn, ko])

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
      {mapModels.length ? mapModels.map((m, i) => (
        <MoaviDrMap key={`${m.a.name}-${m.b.name}-${i}`} model={m} footer={i === mapModels.length - 1 ? <MoaviDrKpiStrip kpis={kpis} jobs={jobs} /> : undefined} />
      )) : (
        <MoaviDrTopology sites={health.sites} connectivity={health.connectivity} latencyMs={health.latency_ms} jobs={jobs} connections={connections} kpis={kpis} />
      )}
      <MoaviSrFailedJobs jobs={jobs || []} vmNamesByConn={vmNamesByConn} onSyncJob={onSyncJob} />
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) minmax(0, 1.4fr)' } }}>
        <MoaviSrProtection kpis={kpis} summary={jobSummary} />
        <MoaviSrBandwidth jobs={jobs || []} connections={connections} />
      </Box>
      <MoaviSrActivity activity={health.recent_activity} />
    </Stack>
  )
}
