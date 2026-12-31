'use client'

import { useCallback, useMemo, useState, useEffect } from 'react'

import { useLocale, useTranslations } from 'next-intl'

import {
  Alert,
  Box,
  Button,
  Chip,
  LinearProgress,
  Snackbar,
  Tooltip,
  Typography
} from '@mui/material'
import { Choice, Header, Highlights, Overview, Panel, Summary, clockOptions, reveal } from '@/components/moavi/operations/Overview'
import OperationsGrid from '@/components/moavi/operations/OperationsGrid'
import { jobTypeIcon, JOB_TYPE_LABEL_KEYS } from '@/lib/tasks/jobTypes'
import { parseUpid } from '@/lib/proxmox/upid'
import TaskDetailDialog from '@/components/TaskDetailDialog'

import { usePageTitle } from '@/contexts/PageTitleContext'
import EnterpriseGuard from '@/components/guards/EnterpriseGuard'
import { Features, useLicense } from '@/contexts/LicenseContext'
import { useJobs } from '@/hooks/useJobs'
import { CardsSkeleton } from '@/components/skeletons'

import { jobActionPermission, jobActions, runJobAction } from '@/lib/tasks/jobActions'
import { rollingUpdateDetail } from '@/lib/tasks/rollingUpdateDetail'
import JobDetailDialog from '@/components/tasks/JobDetailDialog'
import { useRouter } from 'next/navigation'
import { useProxCenterTasks } from '@/contexts/ProxCenterTasksContext'
import { migrationFromTaskCenterJob, openMigration } from '@/lib/migration/migrationJobOpen'
import { migrationJobDetail } from '@/lib/tasks/activeMigrations'
import StopTaskButton from '@/components/tasks/StopTaskButton'
import TaskLogButton from '@/components/tasks/TaskLogButton'
import FailureReasonText from '@/components/tasks/FailureReasonText'
import StopTaskConfirmDialog from '@/components/tasks/StopTaskConfirmDialog'
import { StatusChip, TypeChip } from '@/components/tasks/JobChips'
import { useStopTask } from '@/hooks/useStopTask'
import { useRBAC } from '@/contexts/RBACContext'

/* --------------------------------
   Helpers
-------------------------------- */

function useTimeAgo(t) {
  return (date) => {
    if (!date) return '—'
    const now = new Date()
    const past = new Date(date)
    const diff = Math.floor((now - past) / 1000)

    if (diff < 60) return t('time.secondsAgo')
    if (diff < 3600) return t('time.minutesAgo', { count: Math.floor(diff / 60) })
    if (diff < 86400) return t('time.hoursAgo', { count: Math.floor(diff / 3600) })
    return t('time.daysAgo', { count: Math.floor(diff / 86400) })
  }
}

const jobTypes = ['rolling_update', 'replication', 'drs', 'migration', 'replica', 'site_recovery', 'host_drain']
const typeTones = ['blue', 'purple', 'teal', 'indigo', 'amber', 'green', 'red']
const displayType = job => isReplicaRow(job) ? 'replica' : job.type
const awaitingApproval = job => job.type === 'rolling_update' && job.status === 'paused' && job.metadata?.pendingApproval

// MOAVI: Proxmox 로 복제 작업 — 이관과 나눠 보이고, 진행률이 아니라 보호 상태로 (첫 복제 중일 때만 진행률)
const isReplicaRow = row => row?.type === 'migration' && row?.metadata?.replica === true
const REPLICA_STATE = {
  ko: { replica_idle: '보호 중', replica_retry: '다시 시도 대기', replica_waiting: '첫 복제 대기', full_copy: '첫 복제 중', copying: '복제 중', failover: '장애 시 켜는 중' },
  en: { replica_idle: 'Protected', replica_retry: 'Waiting to retry', replica_waiting: 'Waiting for first copy', full_copy: 'First copy', copying: 'Syncing', failover: 'Failing over' },
}
function replicaStateKey(row) {
  const step = row?.metadata?.currentStep || ''
  if (step in REPLICA_STATE.ko && step !== 'copying') return step
  if (row?.metadata?.migrationStatus === 'full_copy' || step === 'full_copy') return 'full_copy'
  return 'copying'
}
const REPLICA_COLOR = { replica_idle: '#0F6E56', replica_retry: '#EF9F27', replica_waiting: '#888', full_copy: '#1668E3', copying: '#1668E3', failover: '#A32D2D' }
function ReplicaTypeChip({ ko }) {
  return <Chip size='small' label={ko ? 'Proxmox 복제' : 'Proxmox replica'} sx={{ height: 22, fontSize: 12, fontWeight: 600, bgcolor: '#E1F5EE', color: 'var(--mui-palette-success-main)' }} />
}
function ReplicaStateChip({ row, ko }) {
  const k = replicaStateKey(row)
  const c = REPLICA_COLOR[k]
  return <Chip size='small' label={REPLICA_STATE[ko ? 'ko' : 'en'][k]} sx={{ height: 22, fontSize: 12, fontWeight: 600, bgcolor: `${c}1F`, color: c }} />
}

function ProgressCell({ value, status }) {
  if (status === 'queued' || status === 'pending') {
    return <Typography variant='body2' sx={{ color: 'text.secondary' }}>—</Typography>
  }

  if (status === 'success' || status === 'completed') {
    return <Typography variant='body2' sx={{ color: 'text.secondary' }}>100%</Typography>
  }

  // A failed or cancelled job stopped part-way: 100% would read as done.
  if (status === 'failed' || status === 'cancelled' || !Number.isFinite(value)) {
    return <Typography variant='body2' sx={{ color: 'text.secondary' }}>—</Typography>
  }

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%' }}>
      <LinearProgress
        variant='determinate'
        value={value}
        sx={{ flex: 1, height: 6, borderRadius: 3 }}
      />
      <Typography variant='caption' sx={{ minWidth: 35 }}>{value}%</Typography>
    </Box>
  )
}


/* --------------------------------
   Page
-------------------------------- */

export default function JobsPage() {
  const t = useTranslations()
  const tr = useTranslations('opsOverview')
  const locale = useLocale()
  const moaviKo = locale === 'ko' // MOAVI: 복제 표시 문구
  const { isEnterprise: licensedEnterprise, hasFeature } = useLicense()
  const isEnterprise = licensedEnterprise === true || hasFeature?.('task_center') === true // MOAVI: Enterprise 판이 아니어도 라이선스가 그 기능을 주면 (스탠다드 판)
  const [q, setQ] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [taskLog, setTaskLog] = useState(null)

  // Dialog state
  const [selectedJob, setSelectedJob] = useState(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  // A rejected action (403 without vm.migrate, 400 on an already-finished job)
  // must say so instead of looking like the click did nothing.
  const [actionError, setActionError] = useState(null)

  const { setPageInfo } = usePageTitle()

  useEffect(() => {
    setPageInfo(t('jobs.title'), t('jobs.title'), 'ri-play-list-2-line')
    return () => setPageInfo('', '', '')
  }, [setPageInfo, t])

  // SWR data fetching with conditional refresh interval
  // Use faster polling (5s) when there are running jobs, otherwise no auto-refresh
  const { data: jobsResponse, error, isLoading, isValidating, mutate } = useJobs(isEnterprise)

  const jobs = jobsResponse?.data || []
  const stats = jobsResponse?.stats || {}
  const ready = Array.isArray(jobsResponse?.data) && !error

  // Conditional auto-refresh: 5s when running jobs exist
  useEffect(() => {
    if (stats.running > 0 && isEnterprise) {
      const interval = setInterval(() => mutate(), 5000)
      return () => clearInterval(interval)
    }
  }, [stats.running, isEnterprise, mutate])

  // Handle job action (pause/resume/cancel). The endpoint depends on the job
  // type: a migration is cancelled through /api/v1/migrations, only a rolling
  // update goes to the orchestrator route.
  const handleJobAction = async (job, action) => {
    if (!isEnterprise) return

    setActionError(null)
    const { ok, error: actionFailure } = await runJobAction(job, action)
    if (!ok) {
      setActionError(actionFailure)

      return
    }

    // Refresh the list, then re-point the open dialog at the refreshed row so
    // a cancelled migration stops advertising itself as running.
    const refreshed = await mutate()
    const fresh = refreshed?.data?.find(j => j.id === job.id)
    if (fresh) setSelectedJob(fresh)
  }

  // Stop from the row itself (#974), instead of opening the dialog to reach
  // the same action. Shares its confirmation and its wording with the taskbar.
  const rbac = useRBAC()
  const stop = useStopTask(async () => { await mutate() })
  const { ask: askStop, isStopping } = stop

  const hasPermission = rbac?.hasPermission

  // useCallback: the columns memo below depends on it, and a new function on
  // every render would rebuild every column on every poll.
  const stopTargetForJob = useCallback(job => {
    if (!isEnterprise) return null
    if (!jobActions(job).includes('cancel')) return null

    const permission = jobActionPermission(job)
    if (permission && !(hasPermission?.(permission) ?? false)) return null

    return {
      id: job.id,
      run: opts => runJobAction(job, 'cancel', opts),
      // Name what is about to stop (TTA: a confirmation names its target).
      title: t('tasks.stop.confirmTitleNamed', { name: job.target ? `${job.name} · ${job.target}` : (job.name || job.id) }),
      body: job.type === 'migration' ? t('tasks.shared.cancelConfirmStop') : t('tasks.stop.confirmBodyJob'),
      warning: job.type === 'migration' ? t('tasks.shared.cancelConfirmLeftovers') : undefined,
      // The confirmation of the migrate dialog: a warm run offers to remove its copy.
      ...(job.type === 'migration'
        ? { migration: { migrationType: job.metadata?.migrationType ?? null, targetVmid: job.metadata?.targetVmid ?? null } }
        : {}),
    }
  }, [isEnterprise, hasPermission, t])

  // Handle a row click (the manual: one click opens the details). A migration opens the dialog it was started
  // from, like the task bar and the running-tasks menu: its migrate dialog,
  // or the follow-up of its batch (lib/migration/migrationJobOpen).
  const router = useRouter()
  const { restoreTask } = useProxCenterTasks()
  const handleRowClick = (params) => {
    const migration = migrationFromTaskCenterJob(params.row)
    if (migration) {
      openMigration(migration, { restore: restoreTask, navigate: url => router.push(url) })

      return
    }

    setActionError(null)
    setSelectedJob(params.row)
    setDialogOpen(true)
  }

  // Filtrage
  const filtered = useMemo(() => {
    const qq = q.trim().toLowerCase()

    return jobs.filter(job => {
      const matchQ =
        !qq ||
        job.name?.toLowerCase().includes(qq) ||
        job.detail?.toLowerCase().includes(qq) ||
        job.target?.toLowerCase().includes(qq)

      // MOAVI: '복제' 걸러 보기 — 이관(migration)에서 복제는 빼고 따로
      const matchType = typeFilter === 'all'
        || (typeFilter === 'replica' ? isReplicaRow(job) : typeFilter === 'migration' ? job.type === 'migration' && !isReplicaRow(job) : job.type === typeFilter)

      // Handle status filter with aliases
      let matchStatus = statusFilter === 'all'
      if (!matchStatus) {
        if (statusFilter === 'success') {
          matchStatus = job.status === 'success' || job.status === 'completed'
        } else if (statusFilter === 'failed') {
          matchStatus = job.status === 'failed' || job.status === 'cancelled'
        } else if (statusFilter === 'queued') {
          matchStatus = job.status === 'queued' || job.status === 'pending'
        } else {
          matchStatus = job.status === statusFilter
        }
      }

      return matchQ && matchType && matchStatus
    })
  }, [jobs, q, typeFilter, statusFilter])

  const typeNames = Object.fromEntries(jobTypes.map(key => [key, key === 'replica' ? tr('replica') : t(JOB_TYPE_LABEL_KEYS[key])]))
  const statusNames = {
    running: t('jobsPage.statusRunning'), queued: t('jobsPage.statusQueued'), paused: t('jobsPage.statusPaused'),
    failed: tr('failed'), success: t('jobsPage.statusSuccess')
  }
  const counts = jobTypes.map(key => jobs.filter(job => displayType(job) === key).length)
  const max = Math.max(1, ...counts)
  const chooseStatus = status => {
    setStatusFilter(status)
    reveal('job-list')
  }
  const complete = stats.total === jobs.length
  const failed = jobs.filter(job => job.status === 'failed')
  const approvals = jobs.filter(awaitingApproval)
  // MOAVI: 목록이 최근 일부뿐이라 나눌 수 없을 때 '데이터 없음'이 아니라 그 이유를
  const partial = what => locale === 'ko' ? `최근 ${jobs.length}건만 읽어 ${what[0]}` : `Only the latest ${jobs.length} read: ${what[1]}`
  const hints = [
    tr('protection'), tr('waiting'),
    complete ? tr('approval', { count: approvals.length }) : partial(['승인 대기 수 모름', 'approvals unknown']),
    complete ? tr('split', { failed: failed.length, cancelled: jobs.filter(job => job.status === 'cancelled').length }) : partial(['실패·취소 구분 못 함', 'failed and cancelled not split']),
    tr('done')
  ]
  const distribution = Object.keys(statusNames).map((key, i) => ({
    label: statusNames[key], value: stats[key === 'queued' ? 'pending' : key],
    icon: ['ri-loader-4-line', 'ri-hourglass-line', 'ri-pause-circle-line', 'ri-close-circle-line', 'ri-checkbox-circle-line'][i],
    tone: ['blue', 'amber', 'purple', 'red', 'green'][i], hint: hints[i],
    onClick: () => chooseStatus(key), active: statusFilter === key
  }))
  const items = [{
    label: tr('allJobs'), value: stats.total, tone: 'blue', icon: 'ri-stack-line',
    hint: complete ? tr('typeCount', { count: counts.filter(Boolean).length }) : tr('jobHint'),
    onClick: () => { setQ(''); setTypeFilter('all'); chooseStatus('all') }
  }, ...distribution]

  // Include both actionable approvals and failures, even in a long sequence of retries.
  const review = [...new Set([failed[0], approvals[0], failed.find(job => job.type === 'site_recovery'), ...failed, ...approvals])]
    .filter(Boolean).slice(0, 3).map(job => {
      const approval = awaitingApproval(job)
      const { taskId, connectionId } = job.metadata || {}
      const task = !approval && connectionId && parseUpid(taskId)
      return {
        title: [job.name, approval || job.target].filter(Boolean).join(' · '),
        detail: [typeNames[displayType(job)], job.metadata?.error || job.detail].filter(Boolean).join(' · '),
        icon: approval ? 'ri-pause-circle-line' : 'ri-error-warning-line', tone: approval ? 'amber' : 'red',
        label: approval ? tr('approve') : task ? t('tasks.viewLog') : tr('result'),
        onClick: () => task ? setTaskLog({ id: taskId, node: task.node, connectionId, type: taskId.split(':')[5] || '', status: 'stopped' }) : handleRowClick({ row: job })
      }
    })

  // Time ago helper
  const timeAgo = useTimeAgo(t)

  // Colonnes
  const columns = useMemo(
    () => [
      {
        field: 'name',
        headerName: t('jobsPage.columnJob'),
        flex: 1.57, minWidth: 126,
        renderCell: params => (
          <Tooltip title={params.row.id?.slice(0, 8)}>
            <Typography variant='body2' sx={{ fontWeight: 600 }}>{params.row.name}</Typography>
          </Tooltip>
        )
      },
      {
        field: 'type',
        headerName: t('common.type'),
        flex: 1.66, minWidth: 133,
        renderCell: params => (isReplicaRow(params.row) ? <ReplicaTypeChip ko={moaviKo} /> : <TypeChip type={params.row.type} t={t} />)
      },
      {
        field: 'status',
        headerName: t('jobsPage.columnStatus'),
        flex: 1.15, minWidth: 92,
        renderCell: params => (isReplicaRow(params.row) && params.row.status === 'running' ? <ReplicaStateChip row={params.row} ko={moaviKo} /> : <StatusChip status={params.row.status} t={t} />)
      },
      {
        field: 'progress',
        headerName: t('jobsPage.columnProgress'),
        flex: 1.49, minWidth: 119,
        renderCell: params => (isReplicaRow(params.row) && params.row.status === 'running' && replicaStateKey(params.row) !== 'full_copy'
          ? <Typography variant='body2' sx={{ color: 'text.secondary' }}>—</Typography>
          : <ProgressCell value={params.row.progress} status={params.row.status} />)
      },
      {
        field: 'startedAt',
        headerName: t('jobsPage.columnStarted'),
        flex: 1.03, minWidth: 82,
        renderCell: params => (
          <Typography variant='body2' sx={{ color: 'text.secondary' }}>
            <span title={params.row.startedAt ? new Date(params.row.startedAt).toLocaleString(locale, clockOptions(locale)) : ''}>
              {params.row.startedAt ? timeAgo(params.row.startedAt) : '—'}
            </span>
          </Typography>
        )
      },
      {
        field: 'target',
        headerName: t('jobsPage.columnTarget'),
        flex: 1.36, minWidth: 109,
        renderCell: params => (
          <Typography variant='body2' sx={{ color: 'text.secondary' }}>
            {params.row.target || '—'}
          </Typography>
        )
      },
      {
        field: 'detail',
        headerName: t('jobsPage.columnDetail'),
        flex: 2.38, minWidth: 190,
        renderCell: params => (
          <Box sx={{ minWidth: 0, width: '100%' }}>
            <Typography
              variant='body2'
              sx={{ color: 'var(--mui-palette-text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            >
              {params.row.type === 'rolling_update' ? rollingUpdateDetail(params.row, t) : migrationJobDetail(k => t(k), params.row)}
            </Typography>
            {/* #926: why it failed, on the row itself */}
            {params.row.status === 'failed' && <FailureReasonText reason={params.row.metadata?.error} />}
          </Box>
        )
      },
      {
        field: 'stop',
        headerName: '',
        width: 56,
        sortable: false,
        filterable: false,
        disableColumnMenu: true,
        align: 'center',
        headerAlign: 'center',
        renderCell: params => {
          const target = stopTargetForJob(params.row)
          if (target) return <StopTaskButton stopping={isStopping(target.id)} onClick={() => askStop(target)} />

          // A failed job that ran a Proxmox task offers that task's log (#926).
          const { taskId, connectionId } = params.row.metadata || {}
          if (params.row.status !== 'failed' || !taskId?.startsWith?.('UPID:') || !connectionId) return null

          return <TaskLogButton connectionId={connectionId} upid={taskId} />
        }
      }
    ],
    [timeAgo, t, askStop, isStopping, stopTargetForJob, moaviKo, locale]
  )

  return (
    <EnterpriseGuard requiredFeature={Features.TASK_CENTER} featureName={t('navigation.jobs')}>
      <Overview>
        <Header title={t('jobs.title')} danger badge={ready && stats.failed > 0 && tr('failures', { count: stats.failed })}
          interval={stats.running > 0 && isEnterprise ? 5000 : 0} busy={isValidating} refresh={() => mutate()}>
          <Button variant='contained' startIcon={<i className='ri-play-circle-line' />} onClick={() => chooseStatus('running')}>
            {tr('running')}
          </Button>
        </Header>
        {isLoading && !jobsResponse ? <CardsSkeleton count={3} /> : !ready ?
          <Alert severity='error' action={<Button onClick={() => mutate()}>{t('common.retry')}</Button>}>{error?.message || tr('missing')}</Alert> :
          <>
            <Summary items={items} segments={distribution} />
            <Highlights actions={review}>
              <Panel title={tr('types')} icon='ri-bar-chart-horizontal-line' extra={<small>{tr('typesHint', { count: jobs.length })}</small>}>
                <div className='ops-bars'>
                  {jobTypes.map((key, i) => (
                    <button key={key} type='button' aria-label={typeNames[key] + ' ' + tr('count', { count: counts[i] })} data-tone={typeTones[i]} aria-pressed={typeFilter === key}
                      onClick={() => setTypeFilter(typeFilter === key ? 'all' : key)}>
                      <i className={key === 'replica' ? 'ri-shield-check-line' : jobTypeIcon(key)} />
                      {typeNames[key]}
                      <span><em style={{ width: (counts[i] * 100 / max) + '%' }} /></span>
                      <b>{counts[i]}</b>
                    </button>
                  ))}
                </div>
              </Panel>
            </Highlights>
            <Panel title={tr('jobs')} id='job-list' count={filtered.length} icon='ri-play-list-2-line' extra={<small>{tr('jobHint')}</small>}>
              <OperationsGrid rows={filtered} columns={columns} openRow={handleRowClick} sizes={[20, 50, 100]}
                filtersKey={JSON.stringify([q, typeFilter, statusFilter])}
                search={{ value: q, set: setQ, label: tr('jobSearch') }}
                groupOptions={{ type: tr('type'), status: tr('status'), target: tr('target') }}
                groupLabel={(row, key) => key === 'type' ? typeNames[displayType(row)] : key === 'status'
                  ? (row.status === 'cancelled' ? t('jobsPage.statusCancelled') : row.status === 'failed' ? t('jobsPage.statusFailed')
                    : statusNames[{ completed: 'success', pending: 'queued' }[row.status] || row.status] || row.status)
                  : row.target}
                reset={() => { setQ(''); setTypeFilter('all'); setStatusFilter('all') }}>
                <Choice label={t('common.type')} value={typeFilter} set={setTypeFilter} options={{ all: t('jobsPage.allTypes'), ...typeNames }} />
                <Choice label={t('jobsPage.columnStatus')} value={statusFilter} set={setStatusFilter} options={{ all: t('jobsPage.allStatuses'), ...statusNames }} />
              </OperationsGrid>
            </Panel>
          </>
        }
        {taskLog && <TaskDetailDialog open task={taskLog} onClose={() => setTaskLog(null)} />}
      <StopTaskConfirmDialog
        open={!!stop.target}
        busy={stop.busy}
        title={stop.target?.title}
        body={stop.target?.body}
        warning={stop.target?.warning}
        migration={stop.target?.migration}
        onKeep={stop.dismiss}
        onConfirm={stop.confirm}
      />
      <Snackbar
        open={!!stop.error}
        autoHideDuration={6000}
        onClose={stop.clearError}
        message={stop.error}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      />

      {/* Job Detail Dialog */}
      <JobDetailDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        job={selectedJob}
        onAction={handleJobAction}
        actionError={actionError}
        isEnterprise={isEnterprise}
        t={t}
      />
      </Overview>
    </EnterpriseGuard>
  )
}
