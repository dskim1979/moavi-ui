'use client'

// MOAVI 백업 콘솔 — 백업 화면(/operations/backups)의 틀: 왼쪽 탐색 + 상단 동작 + 작업 영역 + 아래 실행 상세
//  상용 백업 제품에서 익숙한 작업 흐름을 따르되 화면 모양은 MOAVI 테마. 실제 동작하는 API 만 연결
//  기존 화면 조각(KPI·추세·적용 범위·복구 지점 목록)은 page.jsx 에서 <MoaviBackupSection view=…> 로 감싸 해당 보기에서만 보임
//  MOAVI_BACKUP_CONSOLE 가 꺼져 있으면(정식 빌드) 기존 화면과 똑같이 그림
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/backup/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useTranslations } from 'next-intl'
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Divider, FormControl, IconButton, InputLabel, ListItemButton, ListSubheader,
  Menu, MenuItem, Select, Tooltip, Typography, useMediaQuery, useTheme,
} from '@mui/material'

import { CoverageSettingsDialog } from '@/app/(dashboard)/operations/backups/BackupCoverageCard'
import BackupJobRunsDrawer from '@/app/(dashboard)/operations/backups/BackupJobRunsDrawer'
import { PbsJobsTab } from '@/app/(dashboard)/operations/backups/BackupJobsTabs'
import RestoreDrillsTab from '@/components/backup/restoreDrills/RestoreDrillsTab'
import { useRBAC } from '@/contexts/RBACContext'
import { useToast } from '@/contexts/ToastContext'
import { last24hCounts, MOAVI_BACKUP_CONSOLE, totalPoints as sumPoints } from '@/lib/moavi/backupConsole'

import BackupDashboard from './BackupDashboard'
import BackupDatastoreDialog from './BackupDatastoreDialog'
import BackupJobWizard from './BackupJobWizard'
import { DatastoresTable, JobsTable, ProtectedTable, RunDetailPanel, SessionsTable } from './BackupConsoleViews'
import { BackupPoliciesView, BackupServersView } from './BackupInfrastructure'
import BackupRestoreWizard from './BackupRestoreWizard'
import BackupServerAdmin from './BackupServerAdmin'
import { scheduleText, useBackupText } from './text'
import { PBS_TASK_LIMIT, useBackupConsoleData, useBackupOverview, useLatestBackups, useProtectedGuests } from './useBackupConsoleData'

const ViewContext = createContext(null)

/** 기존 화면 조각: 콘솔이 켜져 있으면 해당 보기에서만 보임, 꺼져 있으면 언제나 */
export function MoaviBackupSection({ view, children }) {
  const current = useContext(ViewContext)

  if (!MOAVI_BACKUP_CONSOLE) return children
  if (current !== view) return null

  return children
}

const PBS_CREATE_TYPES = ['sync', 'verify', 'prune', 'tape']
const PBS_DELETABLE = new Set(PBS_CREATE_TYPES)
const TYPE_ICON = { backup: 'ri-save-3-line', sync: 'ri-file-copy-2-line', verify: 'ri-shield-check-line', prune: 'ri-scissors-cut-line', tape: 'ri-hard-drive-3-line' }
const MENU_HEAD_SX = { lineHeight: '32px', fontSize: 12, fontWeight: 700, bgcolor: 'transparent' }
const pbsRunEndpoint = type => (PBS_CREATE_TYPES.includes(type) ? type : 'gc')
const pbsJobEndpoint = type => (type === 'prune' ? 'prune' : type)

async function send(url, method, body) {
  const res = await fetch(url, {
    method,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
  const json = await res.json().catch(() => ({}))

  if (!res.ok || json?.error) {
    const err = new Error(json?.error || `HTTP ${res.status}`)

    // 알려진 경우는 화면 문구로 (code·대상 목록을 함께 넘김)
    err.code = json?.code
    err.body = json
    throw err
  }

  return json
}

function ConfirmDialog({ open, title, text, confirmLabel, busy, onClose, onConfirm }) {
  const tx = useBackupText()

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth='xs' fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent><Typography variant='body2'>{text}</Typography></DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{tx('cancel')}</Button>
        <Button variant='contained' color='error' onClick={onConfirm} disabled={busy}>{confirmLabel}</Button>
      </DialogActions>
    </Dialog>
  )
}

function ActionButton({ icon, label, onClick, disabled, color }) {
  return (
    <Button size='small' color={color || 'inherit'} startIcon={<i className={icon} />} onClick={onClick} disabled={disabled} sx={{ whiteSpace: 'nowrap', minWidth: 0 }}>
      {label}
    </Button>
  )
}

function ConsoleFrame({
  children, pveConnections, pbsConnections, isVdcTenant, canRestore, canRunDrill, totalPoints, datastores, selectedPbs, onSelectPbs,
  jobCreateRequest, drillRequest, refreshKey, onJobsChanged, onBrowsePoint, onDrillPoint, onBulkRestore, canEditCoverage, onDatastoresChanged,
}) {
  const theme = useTheme()
  const tx = useBackupText()
  const toast = useToast()
  const rbac = useRBAC()
  const range = useTranslations('jobRange')
  const narrow = useMediaQuery(theme.breakpoints.down('md'))
  const withJobs = !isVdcTenant
  const [view, setView] = useState(isVdcTenant ? 'points' : 'dashboard')
  const can = perm => !rbac.loading && rbac.hasPermission(perm)

  const { data, isLoading, jobsReady, coverageReady, reload } = useBackupConsoleData({
    pveConnections, pbsConnections, withJobs, enabled: pveConnections.length + pbsConnections.length > 0, refreshKey, manualName: tx('manualBackup'),
  })
  // 복구 지점·데이터스토어 개수는 모든 백업 서버 합계 (대시보드와 같은 값)
  const { overview, isLoading: overviewLoading, reload: reloadOverview } = useBackupOverview({ enabled: pbsConnections.length > 0, pbsConnections })
  const allPoints = sumPoints(overview) ?? totalPoints
  const allStores = overview.length ? overview.reduce((n, e) => n + e.datastoreRows.length, 0) : datastores?.length
  const jobs = useMemo(() => data?.jobs ?? [], [data])
  const sessions = useMemo(() => data?.sessions ?? [], [data])
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))

  useEffect(() => setNow(Math.floor(Date.now() / 1000)), [data])
  const counts = useMemo(() => last24hCounts(sessions, now), [sessions, now])

  /* ---- 선택 ---- */
  const [selectedJobKey, setSelectedJobKey] = useState(null)
  const [selectedRunKey, setSelectedRunKey] = useState(null)
  const selectedJob = jobs.find(j => j.key === selectedJobKey) || null
  const selectedRun = sessions.find(s => s.key === selectedRunKey) || null
  const jobRuns = useMemo(() => (selectedJob ? sessions.filter(s => s.jobKey === selectedJob.key) : []), [sessions, selectedJob])
  const jobRun = jobRuns.find(s => s.key === selectedRunKey) || jobRuns[0] || null

  const go = next => {
    setView(next)
    setSelectedRunKey(null)
  }

  /* ---- 코스 전환: 적용 범위 '작업 만들기', 복구 테스트 시작 ---- */
  const [wizard, setWizard] = useState(null) // { mode: 'create'|'edit'|'clone', connId?, job?, prefill? }
  const [seenCreate, setSeenCreate] = useState(null)

  if (jobCreateRequest && jobCreateRequest !== seenCreate) {
    setSeenCreate(jobCreateRequest)
    setWizard({ mode: 'create', connId: jobCreateRequest.connId, prefill: { selectionMode: 'include', vmids: [String(jobCreateRequest.vmid)] } })
  }
  const [seenDrill, setSeenDrill] = useState(null)

  if (drillRequest && drillRequest !== seenDrill) {
    setSeenDrill(drillRequest)
    setView('drills')
  }

  /* ---- PBS 작업 편집: 기존 대화상자를 그대로 씀 (보이지 않게 올려 두고 대화상자만 열림) ---- */
  const [pbsRequest, setPbsRequest] = useState(null)
  const pbsTarget = pbsRequest ? pbsConnections.filter(c => c.id === pbsRequest.pbsId) : []
  const openPbs = req => setPbsRequest({ ...req, typeLabel: tx(`type_${req.type}`), missingText: tx('jobMissing'), nonce: Date.now() })

  /* ---- 동작 ---- */
  const [addAnchor, setAddAnchor] = useState(null)
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [confirm, setConfirm] = useState(null) // 'delete' | 'stop'
  const [busy, setBusy] = useState(false)
  const [statsFor, setStatsFor] = useState(null)
  const [rulesOpen, setRulesOpen] = useState(false)
  const [storeDialog, setStoreDialog] = useState(null) // { store?, comment? }

  const fail = e => toast.error(`${tx('errorPrefix')}: ${e?.message || e}`)
  const changed = () => { void reload(); onJobsChanged?.() }
  const report = (json, message) => { if (!json?.demo) toast.success(message) }

  const pvePath = job => `/api/v1/connections/${encodeURIComponent(job.connId)}/backup-jobs/${encodeURIComponent(job.id)}`
  const pbsPath = job => `/api/v1/pbs/${encodeURIComponent(job.connId)}/jobs`

  const handleStart = async () => {
    const job = selectedJob

    if (!job) return
    setBusy(true)
    try {
      const json = job.source === 'pve'
        ? await send(`${pvePath(job)}?action=run`, 'POST')
        : await send(`${pbsPath(job)}/${pbsRunEndpoint(job.type)}/${encodeURIComponent(job.id)}/run`, 'POST')

      // 일부 노드만 시작했거나 찾지 못한 VM 이 있으면 성공 대신 경고로 알림
      const errors = json?.data?.errors || []
      const unresolved = json?.data?.unresolved || []

      if (!json?.demo && (errors.length > 0 || unresolved.length > 0)) {
        const parts = []

        if (errors.length > 0) parts.push(tx('runPartial', { nodes: errors.map(x => x.node).join(', ') }))
        if (unresolved.length > 0) parts.push(tx('runUnresolved', { vmids: unresolved.join(', ') }))
        toast.warning(parts.join(' '))
      } else {
        report(json, tx('started'))
      }

      void reload()
    } catch (e) {
      if (e?.code === 'guests_not_on_online_node') toast.error(tx('runNoGuestOnline', { vmids: (e.body?.unresolved || []).join(', ') }))
      else if (e?.code === 'no_online_node') toast.error(tx('runNoNode'))
      else if (e?.code === 'run_failed') toast.error(tx('runFailedNodes', { nodes: (e.body?.errors || []).map(x => x.node).join(', ') }))
      else fail(e)
    } finally { setBusy(false) }
  }

  const handleStop = async () => {
    const job = selectedJob
    const tasks = (jobRuns.find(s => s.status === 'running')?.run?.tasks || []).filter(t => !t.end)

    setBusy(true)
    try {
      const results = await Promise.all(tasks.map(t => send(`/api/v1/tasks/${encodeURIComponent(job.connId)}/${encodeURIComponent(t.node)}/${encodeURIComponent(t.upid)}`, 'DELETE')))

      report(results[0], tx('stopped'))
      void reload()
    } catch (e) { fail(e) } finally { setBusy(false); setConfirm(null) }
  }

  const handleToggle = async () => {
    const job = selectedJob

    setBusy(true)
    try {
      const json = await send(pvePath(job), 'PUT', { enabled: !job.enabled })

      report(json, tx('toggled'))
      changed()
    } catch (e) { fail(e) } finally { setBusy(false) }
  }

  const handleDelete = async () => {
    const job = selectedJob

    setBusy(true)
    try {
      let json

      if (job.source === 'pve') {
        json = await send(pvePath(job), 'DELETE')
      } else {
        const store = job.type === 'prune' ? `?store=${encodeURIComponent(job.target)}` : ''

        json = await send(`${pbsPath(job)}/${pbsJobEndpoint(job.type)}/${encodeURIComponent(job.id)}${store}`, 'DELETE')
      }
      report(json, tx('removed'))
      if (!json?.demo) setSelectedJobKey(null)
      changed()
    } catch (e) { fail(e) } finally { setBusy(false); setConfirm(null) }
  }

  const handleEdit = (job = selectedJob) => {
    if (job.source === 'pve') setWizard({ mode: 'edit', connId: job.connId, job: job.raw })
    else openPbs({ action: 'edit', pbsId: job.connId, type: job.type, jobId: job.id })
  }

  const handleClone = () => {
    const job = selectedJob

    if (job.source === 'pve') setWizard({ mode: 'clone', connId: job.connId, job: job.raw })
    else openPbs({ action: 'clone', pbsId: job.connId, type: job.type, jobId: job.id })
  }

  const handleRunGc = async store => {
    setBusy(true)
    try {
      const json = await send(`/api/v1/pbs/${encodeURIComponent(selectedPbs)}/jobs/gc/${encodeURIComponent(`gc-${store}`)}/run`, 'POST')

      report(json, tx('dsGcStarted'))
      void reload()
    } catch (e) { fail(e) } finally { setBusy(false) }
  }

  const isPve = selectedJob?.source === 'pve'
  const isPbs = selectedJob?.source === 'pbs'
  const isRunning = !!selectedJob?.running
  const canCreate = can('backup.job.create')
  const canEdit = can('backup.job.edit')
  const canDelete = can('backup.job.delete')
  const canRun = can('backup.job.run')
  const canManageInfra = withJobs && can('connection.manage')
  const showDelete = selectedJob ? (isPve || PBS_DELETABLE.has(selectedJob.type)) : true

  // 선택한 서버가 삭제되면 남은 첫 서버로
  useEffect(() => {
    if (pbsConnections.length > 0 && selectedPbs && !pbsConnections.some(c => c.id === selectedPbs)) onSelectPbs(pbsConnections[0].id)
  }, [pbsConnections, selectedPbs, onSelectPbs])

  /* ---- 왼쪽 탐색 ---- */
  const nav = useMemo(() => {
    const groups = []

    if (withJobs) {
      groups.push({ title: tx('navJobsGroup'), items: [
        { id: 'dashboard', label: tx('navDashboard'), icon: 'ri-dashboard-3-line' },
        { id: 'jobs', label: tx('navJobs'), icon: 'ri-calendar-schedule-line', count: jobs.length },
        { id: 'policies', label: tx('navPolicies'), icon: 'ri-file-shield-2-line' },
        { id: 'running', label: tx('navRunning'), icon: 'ri-loader-4-line', count: counts.running, color: counts.running ? 'info' : undefined },
      ] })
      groups.push({ title: tx('nav24Group'), items: [
        { id: 'ok', label: tx('navOk'), icon: 'ri-checkbox-circle-line', count: counts.ok, color: counts.ok ? 'success' : undefined },
        { id: 'warning', label: tx('navWarning'), icon: 'ri-alert-line', count: counts.warning, color: counts.warning ? 'warning' : undefined },
        { id: 'failed', label: tx('navFailed'), icon: 'ri-close-circle-line', count: counts.failed, color: counts.failed ? 'error' : undefined },
      ] })
    }
    groups.push({ title: tx('navRecoveryGroup'), items: [
      { id: 'points', label: tx('navPoints'), icon: 'ri-history-line', count: allPoints ?? null },
      ...(canRunDrill ? [{ id: 'drills', label: tx('navDrills'), icon: 'ri-lifebuoy-line' }] : []),
    ] })
    groups.push({ title: tx('navProtectionGroup'), items: [
      ...(withJobs ? [{ id: 'protected', label: tx('navProtected'), icon: 'ri-shield-check-line', count: data?.coverage?.covered ?? null }] : []),
      { id: 'uncovered', label: tx('navUncovered'), icon: 'ri-shield-line', count: data?.coverage?.uncovered ?? null, color: data?.coverage?.uncovered ? 'warning' : undefined },
    ] })
    groups.push({ title: tx('navStorageGroup'), items: [
      ...(withJobs ? [{ id: 'servers', label: tx('navServers'), icon: 'ri-server-line', count: pbsConnections.length }] : []),
      { id: 'storage', label: tx('navDatastores'), icon: 'ri-database-2-line', count: allStores ?? null },
      ...(withJobs && pbsConnections.length > 0 ? [{ id: 'pbsAdmin', label: tx('navPbsAdmin'), icon: 'ri-tools-line' }] : []),
    ] })
    if (withJobs) groups.push({ title: tx('navHistoryGroup'), items: [{ id: 'history', label: tx('navHistory'), icon: 'ri-file-list-3-line' }] })

    return groups
  }, [withJobs, tx, jobs.length, counts, allPoints, canRunDrill, data, allStores, pbsConnections.length])

  const SESSION_VIEWS = {
    running: () => sessions.filter(s => s.status === 'running'),
    ok: () => sessions.filter(s => s.status === 'ok' && s.start >= now - 86400),
    warning: () => sessions.filter(s => s.status === 'warning' && s.start >= now - 86400),
    failed: () => sessions.filter(s => s.status === 'failed' && s.start >= now - 86400),
    history: () => sessions,
  }
  const sessionRows = SESSION_VIEWS[view]?.() ?? null
  const { rows: protectedRows, isLoading: protectedLoading } = useProtectedGuests({ enabled: view === 'protected', rawJobsByConn: data?.pve })
  const latestBackups = useLatestBackups({ enabled: view === 'protected', pbsConnections })

  const runsDrawerData = statsFor ? data?.pve?.[statsFor.connId] : null

  const navList = (
    <Box component='nav' aria-label={tx('viewPick')} sx={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {nav.map(group => (
        <Box key={group.title} role='group' aria-label={group.title} sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
          <Typography component='div' sx={{ px: 3, pb: 1, fontSize: 13, fontWeight: 700, color: 'text.primary' }}>{group.title}</Typography>
          {group.items.map(item => {
            const showBadge = item.color && item.count
            const showCount = !showBadge && item.count !== null && item.count !== undefined

            return (
              <ListItemButton
                key={item.id}
                selected={view === item.id}
                onClick={() => go(item.id)}
                aria-current={view === item.id ? 'page' : undefined}
                sx={{
                  flexGrow: 0,
                  minHeight: 36,
                  borderRadius: 1,
                  px: 3,
                  py: 1.5,
                  gap: 2.5,
                  color: 'text.secondary',
                  '&.Mui-selected': { color: 'primary.main', fontWeight: 700 },
                }}
              >
                <i className={item.icon} style={{ fontSize: 18, width: 18, flexShrink: 0 }} />
                <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: view === item.id ? 700 : 500, color: view === item.id ? 'primary.main' : 'text.primary' }}>{item.label}</Typography>
                {showBadge ? <Chip size='small' label={item.count} color={item.color} sx={{ height: 20, minWidth: 24, fontWeight: 700, '& .MuiChip-label': { px: 1.5 } }} /> : null}
                {showCount ? <Typography sx={{ fontSize: 13, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{item.count}</Typography> : null}
              </ListItemButton>
            )
          })}
        </Box>
      ))}
    </Box>
  )

  const navSelect = (
    <FormControl size='small' fullWidth sx={{ mb: 1.5 }}>
      <InputLabel>{tx('viewPick')}</InputLabel>
      <Select label={tx('viewPick')} value={view} onChange={e => go(e.target.value)}>
        {nav.flatMap(group => group.items.map(item => (
          <MenuItem key={item.id} value={item.id}>{group.title} · {item.label}{item.count !== null && item.count !== undefined ? ` (${item.count})` : ''}</MenuItem>
        )))}
      </Select>
    </FormControl>
  )

  return (
    <ViewContext.Provider value={view}>
      <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.paper' }}>
        {/* 상단 동작 모음 */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap', px: 1.5, py: 1, borderBottom: 1, borderColor: 'divider' }}>
          {withJobs && canCreate && (
            <>
              <Button size='small' variant='contained' startIcon={<i className='ri-add-line' />} endIcon={<i className='ri-arrow-down-s-line' />} onClick={e => setAddAnchor(e.currentTarget)} sx={{ whiteSpace: 'nowrap' }}>
                {tx('addJob')}
              </Button>
              <Menu anchorEl={addAnchor} open={!!addAnchor} onClose={() => setAddAnchor(null)}>
                <ListSubheader sx={MENU_HEAD_SX}>{tx('addMenuPve')}</ListSubheader>
                <MenuItem disabled={pveConnections.length === 0} onClick={() => { setAddAnchor(null); setWizard({ mode: 'create' }) }} sx={{ gap: 2 }}>
                  <i className={TYPE_ICON.backup} />{tx('addBackupJob')}
                </MenuItem>
                {pbsConnections.flatMap(conn => [
                  <Divider key={`${conn.id}:divider`} />,
                  <ListSubheader key={`${conn.id}:head`} sx={MENU_HEAD_SX}>{tx('addMenuPbs', { name: conn.name || conn.id })}</ListSubheader>,
                  ...PBS_CREATE_TYPES.map(type => (
                    <MenuItem key={`${conn.id}:${type}`} onClick={() => { setAddAnchor(null); openPbs({ action: 'create', pbsId: conn.id, type }) }} sx={{ gap: 2 }}>
                      <i className={TYPE_ICON[type]} />{tx(`type_${type}`)}
                    </MenuItem>
                  )),
                ])}
              </Menu>
            </>
          )}
          {canRestore && !isVdcTenant && (
            <Button size='small' variant='outlined' startIcon={<i className='ri-history-line' />} onClick={() => setRestoreOpen(true)} disabled={pbsConnections.length === 0} sx={{ whiteSpace: 'nowrap' }}>
              {tx('restore')}
            </Button>
          )}
          {view === 'jobs' && withJobs && (
            <>
              <Divider orientation='vertical' flexItem sx={{ mx: 0.75 }} />
              {canRun && <ActionButton icon='ri-play-line' label={tx('start')} disabled={!selectedJob || isRunning || busy} onClick={() => void handleStart()} />}
              {canRun && !isPbs && <ActionButton icon='ri-stop-line' label={tx('stop')} disabled={!selectedJob || !isRunning || busy} onClick={() => setConfirm('stop')} />}
              {canEdit && <ActionButton icon='ri-edit-line' label={tx('edit')} disabled={!selectedJob || busy} onClick={() => handleEdit()} />}
              {canCreate && selectedJob?.type !== 'gc' && <ActionButton icon='ri-file-copy-line' label={tx('clone')} disabled={!selectedJob || busy} onClick={handleClone} />}
              {canEdit && !isPbs && (
                <ActionButton
                  icon={selectedJob?.enabled === false ? 'ri-toggle-line' : 'ri-toggle-fill'}
                  label={selectedJob?.enabled === false ? tx('enable') : tx('disable')}
                  disabled={!isPve || busy}
                  onClick={() => void handleToggle()}
                />
              )}
              {canDelete && showDelete && <ActionButton icon='ri-delete-bin-line' label={tx('remove')} disabled={!selectedJob || busy} onClick={() => setConfirm('delete')} />}
              {!isPbs && <Divider orientation='vertical' flexItem sx={{ mx: 0.75 }} />}
              {!isPbs && <ActionButton icon='ri-bar-chart-line' label={tx('stats')} disabled={!selectedJob} onClick={() => setStatsFor(selectedJob)} />}
            </>
          )}
          <Box sx={{ flex: 1 }} />
          <Tooltip title={tx('refresh')}>
            <IconButton size='small' aria-label={tx('refresh')} onClick={() => { void reload(); onJobsChanged?.() }}>
              <i className={`ri-refresh-line ${isLoading ? 'ri-spin' : ''}`} />
            </IconButton>
          </Tooltip>
        </Box>

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '248px minmax(0, 1fr)' } }}>
          {!narrow && (
            <Box sx={{ borderRight: 1, borderColor: 'divider', px: 2, py: 4 }}>{navList}</Box>
          )}
          <Box sx={{ p: 1.5, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {narrow && navSelect}

            {data?.errors?.length > 0 && <Alert severity='warning'>{tx('loadPartial', { names: data.errors.join(', ') })}</Alert>}
            {(view === 'jobs' || sessionRows) && data?.unreachable?.length > 0 && <Alert severity='warning'>{tx('unreachable', { nodes: data.unreachable.join(', ') })}</Alert>}
            {(view === 'dashboard' || view === 'jobs' || sessionRows) && data?.limitedPbs?.length > 0 && (
              <Alert severity='info'>{range('pbs', { names: data.limitedPbs.join(', '), n: PBS_TASK_LIMIT })}</Alert>
            )}
            {sessionRows && data?.truncated?.length > 0 && <Alert severity='info'>{tx('truncated', { nodes: data.truncated.join(', ') })}</Alert>}

            {view === 'dashboard' && withJobs && (
              <BackupDashboard
                jobs={jobs}
                sessions={sessions}
                counts={counts}
                coverage={data?.coverage}
                pve={data?.pve}
                overview={overview}
                isLoading={overviewLoading}
                jobsReady={jobsReady}
                coverageReady={coverageReady}
                onGo={go}
                onOpenRun={key => { setView('history'); setSelectedRunKey(key) }}
                onOpenJob={key => { setView('jobs'); setSelectedJobKey(key); setSelectedRunKey(null) }}
                onOpenStore={store => { onSelectPbs(store.connId); go('storage') }}
              />
            )}

            {view === 'jobs' && withJobs && (
              <>
                <JobsTable jobs={jobs} loading={isLoading} selectedKey={selectedJobKey} onSelect={key => { setSelectedJobKey(key); setSelectedRunKey(null) }} />
                <RunDetailPanel
                  session={jobRun}
                  runs={jobRuns}
                  onPickRun={setSelectedRunKey}
                  days={data?.days}
                  emptyText={selectedJob ? tx('noRunYet') : tx('detailHint')}
                />
              </>
            )}

            {sessionRows && withJobs && (
              <>
                <SessionsTable
                  sessions={sessionRows}
                  loading={isLoading}
                  selectedKey={selectedRunKey}
                  onSelect={setSelectedRunKey}
                  showStatusFilter={view === 'history'}
                  header={view === 'history' ? <Typography variant='caption' sx={{ display: 'block', color: 'text.secondary', mb: 1 }}>{tx('historyWindow', { days: data?.days ?? 30 })}</Typography> : null}
                />
                <RunDetailPanel session={selectedRun} days={data?.days} />
              </>
            )}

            {view === 'protected' && withJobs && <ProtectedTable rows={protectedRows} loading={protectedLoading || isLoading} jobs={jobs} overview={overview} pve={data?.pve} latest={latestBackups} />}

            {view === 'drills' && canRunDrill && (
              <RestoreDrillsTab pveConnections={pveConnections} pbsConnections={pbsConnections} refreshKey={drillRequest?.nonce ?? 0} />
            )}

            {view === 'storage' && pbsConnections.length > 1 && (
              <FormControl size='small' sx={{ width: 280, order: -1, mt: 1 }}>
                <InputLabel>{tx('pbsServer')}</InputLabel>
                <Select label={tx('pbsServer')} value={selectedPbs || ''} onChange={e => onSelectPbs(e.target.value)}>
                  {pbsConnections.map(c => <MenuItem key={c.id} value={c.id}>{c.name || c.id}</MenuItem>)}
                </Select>
              </FormControl>
            )}
            {view === 'storage' && <Box sx={{ order: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
              {canManageInfra && selectedPbs && (
                <Box><Button size='small' variant='outlined' startIcon={<i className='ri-add-line' />} onClick={() => setStoreDialog({})}>{tx('dsAdd')}</Button></Box>
              )}
              <DatastoresTable
              datastores={datastores}
              busy={busy}
              onEdit={canManageInfra ? ds => setStoreDialog({ store: ds.name, comment: ds.comment || '' }) : undefined}
              onRunGc={withJobs && canRun ? store => void handleRunGc(store) : undefined}
              onEditGc={withJobs && canEdit ? store => openPbs({ action: 'edit', pbsId: selectedPbs, type: 'gc', jobId: `gc-${store}` }) : undefined}
              />
            </Box>}
            {view === 'policies' && withJobs && (
              <BackupPoliciesView jobs={jobs} canEdit={canEdit} canEditRules={canEditCoverage} onEdit={job => handleEdit(job)} onEditRules={() => setRulesOpen(true)} />
            )}
            {view === 'servers' && withJobs && (
              <BackupServersView
                pbsConnections={pbsConnections}
                overview={overview}
                canManage={can('connection.manage')}
                onOpenStores={id => { onSelectPbs(id); go('storage') }}
                onOpenDetail={id => { onSelectPbs(id); go('pbsAdmin') }}
              />
            )}
            {view === 'pbsAdmin' && withJobs && <BackupServerAdmin pbsConnections={pbsConnections} selectedPbs={selectedPbs} onSelectPbs={onSelectPbs} />}

            {/* 기존 화면 조각과 대화상자 (대화상자는 어느 보기에서나 열림) */}
            {children}
          </Box>
        </Box>
      </Box>

      {wizard && (
        <BackupJobWizard
          open
          mode={wizard.mode}
          connections={pveConnections}
          connId={wizard.connId}
          job={wizard.job}
          prefill={wizard.prefill}
          canRun={canRun}
          onClose={() => setWizard(null)}
          onSaved={changed}
        />
      )}

      {restoreOpen && (
        <BackupRestoreWizard
          open
          pbsConnections={pbsConnections}
          initialPbsId={selectedPbs}
          canRunDrill={canRunDrill}
          showFiles={!isVdcTenant}
          onClose={() => setRestoreOpen(false)}
          onBrowse={(pbsId, point) => { setRestoreOpen(false); onBrowsePoint(pbsId, point) }}
          onDrill={(pbsId, point) => { setRestoreOpen(false); onDrillPoint(pbsId, point) }}
          onBulk={pbsId => { setRestoreOpen(false); onBulkRestore(pbsId) }}
        />
      )}

      {pbsRequest && pbsTarget.length > 0 && (
        <Box sx={{ height: 0, overflow: 'hidden', visibility: 'hidden' }} aria-hidden='true'>
          <PbsJobsTab
            key={pbsRequest.pbsId}
            pbsConnections={pbsTarget}
            moaviRequest={pbsRequest}
            moaviAllPbs={pbsConnections}
            moaviCanLink={can('connection.manage')}
            onMoaviChanged={changed}
            onMoaviError={fail}
          />
        </Box>
      )}

      {storeDialog && selectedPbs && (
        <BackupDatastoreDialog
          pbsId={selectedPbs}
          pbsName={pbsConnections.find(c => c.id === selectedPbs)?.name || selectedPbs}
          store={storeDialog.store}
          initialComment={storeDialog.comment}
          onClose={() => setStoreDialog(null)}
          onSaved={message => {
            toast.success(message)
            setStoreDialog(null)
            onDatastoresChanged?.()
            void reloadOverview()
          }}
        />
      )}

      {rulesOpen && <CoverageSettingsDialog onClose={() => setRulesOpen(false)} onSaved={() => { void reload(); onJobsChanged?.() }} />}

      {statsFor && (
        <BackupJobRunsDrawer
          open
          onClose={() => setStatsFor(null)}
          connectionId={statsFor.connId}
          title={statsFor.name}
          subtitle={[scheduleText(statsFor.schedule, tx), statsFor.target].filter(Boolean).join(' · ')}
          runs={runsDrawerData?.runsByJob?.get(statsFor.id)?.runs ?? []}
          days={runsDrawerData?.days ?? 30}
          unreachableNodes={runsDrawerData?.unreachable ?? []}
          truncatedNodes={runsDrawerData?.truncated ?? []}
        />
      )}

      <ConfirmDialog
        open={confirm === 'delete' && !!selectedJob}
        title={tx('confirmDeleteTitle')}
        text={tx('confirmDelete', { name: selectedJob?.name ?? '' })}
        confirmLabel={tx('remove')}
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={() => void handleDelete()}
      />
      <ConfirmDialog
        open={confirm === 'stop' && !!selectedJob}
        title={tx('confirmStopTitle')}
        text={tx('confirmStop', { name: selectedJob?.name ?? '' })}
        confirmLabel={tx('stop')}
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={() => void handleStop()}
      />
    </ViewContext.Provider>
  )
}

/** page.jsx 의 바깥 틀. 꺼져 있으면 원래와 같은 세로 나열 */
export default function MoaviBackupConsole({ children, ...props }) {
  if (!MOAVI_BACKUP_CONSOLE) return <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>{children}</Box>

  return <ConsoleFrame {...props}>{children}</ConsoleFrame>
}
