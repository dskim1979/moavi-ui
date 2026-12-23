'use client'

// Site Recovery 대시보드 탭
// MOAVI: 본문은 MOAVI 엔터프라이즈 디자인 (components/moavi/enterprise)
//  재해 복구 토폴로지 + 수치 띠(MoaviDrTopology) → 실패한 작업(오류가 있을 때만) → 보호 상태 · 복제 대역폭(서버 기록, 24시간·7일·30일) → 최근 활동(화면 언어)
//  원 제품의 KPI 카드 7개·원형 차트 3개·브라우저에 모은 대역폭·영어 활동 목록을 대신함. 로딩·빈 상태는 원래대로
//  맨 위 그림은 사이트 복구 구성도(MoaviDrMap — 구성도 · 랙 보기). 작업이 없어 쌍이 없으면 예전 토폴로지
//  구성도의 작업을 누르면 작업 창: 지금 동기화 · 재개(멈춤) · 일시 중지 — 멈추거나 오류 난 작업을 여기서 바로 다시 돌림
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/automation/site-recovery/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState } from 'react'
import useSWR, { mutate as mutateGlobal } from 'swr'
import { useLocale, useTranslations } from 'next-intl'

import { Alert, Box, Button, Chip, Dialog, DialogContent, Skeleton, Stack, Typography } from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'
import { useToast } from '@/contexts/ToastContext'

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

type JobAction = 'sync' | 'resume' | 'pause'

/** 구성도에서 고른 작업 하나 — 상태 · 마지막 복제 · 오류와 다시 돌리는 단추 */
function JobActionsDialog({ job, ko, onClose }: { job: ReplicationJob; ko: boolean; onClose: () => void }) {
  const toast = useToast()
  const [busy, setBusy] = useState<JobAction | null>(null)
  const L = ko
    ? { sync: '지금 동기화', resume: '재개', pause: '일시 중지', last: '마지막 복제', never: '아직 없음', done: '요청했습니다',
        st: { synced: '동기화됨', syncing: '복제 중', pending: '대기', error: '오류', paused: '일시 중지됨', partial: '일부만', no_match: 'VM 없음' } as Record<string, string>,
        hint: '일시 중지된 작업은 재개하면 다음 예약부터, 지금 동기화를 누르면 바로 바뀐 부분을 보냅니다.' }
    : { sync: 'Sync now', resume: 'Resume', pause: 'Pause', last: 'Last sync', never: 'never', done: 'Requested',
        st: { synced: 'Synced', syncing: 'Syncing', pending: 'Pending', error: 'Error', paused: 'Paused', partial: 'Partial', no_match: 'No VM' } as Record<string, string>,
        hint: 'Resume restarts the schedule; Sync now sends the changes right away.' }
  const paused = job.status === 'paused'
  const run = async (action: JobAction) => {
    setBusy(action)
    try {
      const res = await fetch(`/api/v1/orchestrator/replication/jobs/${encodeURIComponent(job.id)}/${action}`, { method: 'POST' })
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(String(j?.error || j?.message || res.statusText)) }
      toast.success(L.done)
      void mutateGlobal('/api/v1/orchestrator/replication/jobs')
      onClose()
    } catch (e: any) { toast.error(String(e?.message || e)) } finally { setBusy(null) }
  }
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth='xs' data-testid='sr-map-job-dialog'>
      <AppDialogTitle icon={<i className='ri-loop-right-line' />} onClose={onClose}>{job.name || job.vm_names?.join(', ') || job.id}</AppDialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
          <Chip size='small' label={L.st[job.status] ?? job.status} color={job.status === 'error' ? 'error' : paused ? 'default' : job.status === 'synced' ? 'success' : 'primary'} variant={paused ? 'outlined' : 'filled'} />
          <Typography variant='body2' color='text.secondary'>{L.last} {job.last_sync ? new Date(job.last_sync).toLocaleString(ko ? 'ko-KR' : 'en-US') : L.never}</Typography>
        </Box>
        {job.error_message && <Alert severity='error' sx={{ mb: 1.5 }}>{job.error_message}</Alert>}
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Button variant='contained' size='small' startIcon={<i className='ri-refresh-line' />} disabled={!!busy || job.status === 'syncing'} onClick={() => void run('sync')} data-testid='sr-map-job-sync'>{L.sync}</Button>
          {paused
            ? <Button variant='outlined' size='small' startIcon={<i className='ri-play-circle-line' />} disabled={!!busy} onClick={() => void run('resume')} data-testid='sr-map-job-resume'>{L.resume}</Button>
            : <Button variant='outlined' size='small' startIcon={<i className='ri-pause-line' />} disabled={!!busy} onClick={() => void run('pause')} data-testid='sr-map-job-pause'>{L.pause}</Button>}
        </Box>
        <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mt: 1.5 }}>{L.hint}</Typography>
      </DialogContent>
    </Dialog>
  )
}

const connFetcher = (u: string) => fetch(u).then(r => (r.ok ? r.json() : { data: [] }))

export default function DashboardTab({ health, loading, jobs, connections, vmNamesByConn, onSyncJob }: DashboardTabProps) {
  const t = useTranslations()
  const ko = useLocale() !== 'en'
  const [openJobId, setOpenJobId] = useState<string | null>(null)
  const openJob = openJobId ? (jobs || []).find(j => j.id === openJobId) ?? null : null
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
    return pveMapModels({ sites, jobs: (jobs || []) as any, locations, hosts, vmNamesByConn, latencyMs: health.latency_ms, ko, onOpenJob: setOpenJobId })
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
      {openJob && <JobActionsDialog job={openJob} ko={ko} onClose={() => setOpenJobId(null)} />}
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) minmax(0, 1.4fr)' } }}>
        <MoaviSrProtection kpis={kpis} summary={jobSummary} />
        <MoaviSrBandwidth jobs={jobs || []} connections={connections} />
      </Box>
      <MoaviSrActivity activity={health.recent_activity} />
    </Stack>
  )
}
