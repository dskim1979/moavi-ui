'use client'

import { NetPanel, NetMetrics, NetSearch, NetSelect, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'

// Site Recovery 대시보드 탭
// MOAVI: 본문은 MOAVI 엔터프라이즈 디자인 (components/moavi/enterprise)
//  재해 복구 토폴로지 + 수치 띠(MoaviDrTopology) → 실패한 작업(오류가 있을 때만) → 보호 상태 · 복제 대역폭(서버 기록, 24시간·7일·30일) → 최근 활동(화면 언어)
//  원 제품의 KPI 카드 7개·원형 차트 3개·브라우저에 모은 대역폭·영어 활동 목록을 대신함. 로딩·빈 상태는 원래대로
//  작업이 없어 쌍이 없으면 예전 토폴로지
//  구성도의 작업을 누르면 작업 창: 지금 동기화 · 재개(멈춤) · 일시 중지 — 멈추거나 오류 난 작업을 여기서 바로 다시 돌림
//  맨 위는 보호 그룹 카드(MoaviDrCards — 요약 줄 · 작업마다 원본/DR 카드 · DR 세부 정보). 테스트 전환 · 계획 전환은 그 작업이 든 복구 계획 탭에서
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/automation/site-recovery/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState, type ReactNode } from 'react'
import useSWR, { mutate as mutateGlobal } from 'swr'
import { useLocale, useTranslations } from 'next-intl'

import { Alert, Box, Button, Chip, Dialog, DialogContent, Pagination, Skeleton, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material'

import EngineGlyph from './EngineGlyph'
import AppDialogTitle from '@/components/ui/AppDialogTitle'
import { useToast } from '@/contexts/ToastContext'

import EmptyState from '@/components/EmptyState'
import MoaviDrTopology, { MoaviDrKpiStrip } from '@/components/moavi/enterprise/MoaviDrTopology'
import { srBytes, srDuration } from '@/components/moavi/enterprise/srDashboard'
import { ClusterDiagram, ClusterDetails, cardEntries, cardSummary, latestSync, ageText, type DrCardBw, type DrCardEntry, type DrCardSnap, type DrCardsView } from '@/components/moavi/enterprise/MoaviDrCards'
import type { DrMapModel } from '@/components/moavi/enterprise/MoaviDrMap'
import { pveMapModels, type PveStorageIn } from '@/lib/moavi/dr/map-model'
import { MoaviSrActivity, MoaviSrBandwidth, MoaviSrFailedJobs, MoaviSrProtection } from '@/components/moavi/enterprise/MoaviSrPanels'

import type { RecoveryPlan, ReplicationHealthStatus, ReplicationJob } from '@/lib/orchestrator/site-recovery.types'

interface DashboardTabProps {
  health: ReplicationHealthStatus | undefined
  loading: boolean
  jobs?: ReplicationJob[]
  connections?: { id: string; name: string }[]
  vmNamesByConn?: Record<string, Record<number, string>>
  onSyncJob?: (id: string) => void
  /** 복구 계획 (테스트 전환 · 계획 전환은 작업이 든 계획에서) — 페이지가 넘김 */
  plans?: RecoveryPlan[]
  /** 페이지 탭 바꾸기 (3 = 복구 계획) */
  onOpenTab?: (tab: number) => void
}

const PLANS_TAB = 3
const EMERGENCY_TAB = 4
const jsonFetch = (u: string) => fetch(u, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null)

/** 맨 위 보호 그룹 카드 — 고른 작업의 스냅샷 · 대역폭은 고를 때만 불러옴 */
function PveCards({ kpis, models, jobs, plans, ko, onOpenTab, onOpenJob, onSyncJob, details }: {
  kpis: ReplicationHealthStatus['kpis']
  models: DrMapModel[]; jobs: ReplicationJob[]; plans: RecoveryPlan[]; ko: boolean
  onOpenTab?: (tab: number) => void; onOpenJob: (id: string) => void; onSyncJob?: (id: string) => void; details: ReactNode
}) {
  const tr = useNetText()
  const [view, setView] = useState<DrCardsView>('list')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState({ key: 'state', desc: false })
  const [selected, setSelected] = useState<string | null>(null)
  const [panelTab, setPanelTab] = useState<'run' | 'detail'>('run')
  // 지금 동기화 — 결과를 카드 안에 바로 보여 줌 (성공해도 아무 표시가 없어 눌렸는지 모르던 것)
  const [syncing, setSyncing] = useState<string | null>(null)
  const [syncNote, setSyncNote] = useState<{ id: string; text: string; ok: boolean } | null>(null)
  const syncNow = async (id: string) => {
    setSyncing(id); setSyncNote(null)
    try {
      const res = await fetch(`/api/v1/orchestrator/replication/jobs/${encodeURIComponent(id)}/sync`, { method: 'POST' })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        setSyncNote({ id, ok: false, text: `${ko ? '요청 실패' : 'Request failed'} — ${String(j?.error || j?.message || res.statusText || res.status)}` })
      } else {
        setSyncNote({ id, ok: true, text: ko ? "요청했습니다 — 복제가 시작되면 상태가 '복사 중'으로 바뀝니다" : "Requested — the state turns to 'Copying' when it starts" })
        void mutateGlobal('/api/v1/orchestrator/replication/jobs')
      }
    } catch (err: any) {
      setSyncNote({ id, ok: false, text: `${ko ? '요청 실패' : 'Request failed'} — ${String(err?.message || err)}` })
    } finally { setSyncing(null) }
  }
  const entries = useMemo(() => cardEntries(models), [models])
  const summary = cardSummary(entries)
  const lookup = new Map(jobs.map(job => [job.id, job]))
  const latest = entries.find(entry => summary.last && latestSync(entry.group) === summary.last)
  const state = (entry: DrCardEntry) => entry.failedOver ? 'over' : entry.state
  const states = {
    ok: tr('정상', 'Synced'), sync: tr('복사 중', 'Copying'), idle: tr('멈춤', 'Idle'),
    warn: tr('늦음', 'Late'), bad: tr('오류', 'Error'), over: tr('장애 전환됨', 'Failed over')
  }
  const healthy = (entry: DrCardEntry) => !entry.failedOver && (entry.state === 'ok' || entry.state === 'sync')
  const matches = entries.filter(entry => {
    const job = lookup.get(entry.group.id)
    const searchable = [entry.group.name, job?.target_node, ...entry.group.vms.map(vm => vm.name), ...(job?.vm_ids ?? [])]
    return searchable.join(' ').toLowerCase().includes(query.trim().toLowerCase()) &&
      (!filter || (filter === 'need' ? !healthy(entry) : filter === 'healthy' ? healthy(entry) : state(entry) === filter))
  })
  const sortValue = (entry: DrCardEntry) => {
    const job = lookup.get(entry.group.id)
    switch (sort.key) {
      case 'name': return entry.group.name
      case 'vm': return entry.group.vms.length
      case 'node': return job?.target_node || ''
      case 'rpo': return job?.rpo_target ?? -1
      case 'last': return latestSync(entry.group) ?? ''
      default: return ['bad', 'warn', 'over', 'idle', 'sync', 'ok'].indexOf(state(entry))
    }
  }
  matches.sort((a,b) => String(sortValue(a)).localeCompare(String(sortValue(b)), ko ? 'ko' : 'en', { numeric: true }) * (sort.desc ? -1 : 1))
  const pages = Math.max(1, Math.ceil(matches.length / 7))
  const current = Math.min(page, pages)
  const shown = matches.slice((current - 1) * 7, current * 7)
  const active = shown.find(e => e.key === selected) ?? shown[0]
  const jobId = active?.group.id ?? null
  const selectFilter = (value: string) => { setPage(1); setFilter(value) }
  const recent = () => {
    if (!latest) return
    setQuery('')
    selectFilter('')
    setSort({ key: 'last', desc: true })
    setSelected(latest.key)
  }
  const { data: snapRows } = useSWR(jobId ? '/api/v1/orchestrator/replication/snapshots' : null, jsonFetch, { refreshInterval: 120_000 })
  const { data: bwRows } = useSWR(jobId ? `/api/v1/orchestrator/replication/jobs/${encodeURIComponent(jobId)}/throughput?window=24h` : null, jsonFetch, { refreshInterval: 60_000 })
  const snapshots: DrCardSnap[] | null = snapRows === undefined ? null : (Array.isArray(snapRows) ? snapRows : [])
    .filter((r: any) => !r.warning && r.job_id === jobId && r.side !== 'source' && r.created_iso)
    .sort((a: any, b: any) => (b.created_ts ?? 0) - (a.created_ts ?? 0))
    .map((r: any) => ({ at: r.created_iso, ok: true, text: `${ko ? '스냅샷 수신' : 'Snapshot received'} · ${r.cluster_name || r.cluster_id}${r.vmid ? ` · VM ${r.vmid}` : ''}` }))
  const bandwidth: DrCardBw[] | null = bwRows === undefined ? null : (Array.isArray(bwRows) ? bwRows : Array.isArray(bwRows?.data) ? bwRows.data : [])
    .filter((x: any) => x?.timestamp).map((x: any) => ({ at: x.timestamp, bps: Number(x.bytes_per_sec) || 0 }))

  const actions = (e: DrCardEntry) => {
    const job = jobs.find(j => j.id === e.group.id)
    const plan = plans.find(p => (p.vms || []).some((v: any) => v.replication_job_id === e.group.id))
    const viaPlan = (what: string) => plan && onOpenTab
      ? { onClick: () => onOpenTab(PLANS_TAB), desc: ko ? `복구 계획 '${plan.name}' 에서 ${what}` : `${what} in recovery plan '${plan.name}'` }
      : { desc: ko ? '이 작업이 든 복구 계획이 없습니다 (복구 계획 탭에서 만듦)' : 'No recovery plan holds this job (create one in Recovery plans)' }
    const sync = !job ? { desc: '—' }
      : job.status === 'paused' ? { onClick: () => onOpenJob(job.id), desc: ko ? '일시 중지됨 — 눌러서 재개' : 'Paused — open to resume' }
      : job.status === 'syncing' ? { desc: ko ? '지금 복제 중입니다' : 'Replicating now' }
      : { onClick: () => void syncNow(job.id), busy: syncing === job.id, desc: ko ? '지금 바로 바뀐 부분 보내기' : 'Send the changes right away',
          note: syncNote?.id === job.id ? syncNote : null }

    // 계획이 DR 로 전환된 뒤에는 원래 사이트로 되돌리기(페일백) — 복구 계획 탭의 페일백. 그동안 복제 · 테스트는 하지 않음
    //  계획 없이 VM 하나씩 전환한 작업(긴급 복구)은 긴급 복구 탭의 페일백
    const st = plan?.status
    const planOver = st === 'failed_over' || st === 'partially_failed_over' || st === 'failing_back'
    if (onOpenTab && (planOver || job?.status === 'failed_over')) {
      const where = plan && planOver ? (ko ? `복구 계획 '${plan.name}'` : `recovery plan '${plan.name}'`) : (ko ? '긴급 복구 탭' : 'the Emergency DR tab')
      const back = st === 'failing_back'
        ? { onClick: () => onOpenTab(PLANS_TAB), desc: ko ? `${where} 되돌리는 중 — 진행 보기` : `Failing back ${where} — view progress` }
        : { onClick: () => onOpenTab(plan && planOver ? PLANS_TAB : EMERGENCY_TAB), desc: ko ? `DR 에서 운영 중 — ${where}에서 원래 사이트로 되돌리기(페일백: DR 에서 바뀐 부분을 원래 사이트로 보낸 뒤 원래대로 복제)` : `Running at DR — fail back from ${where} (sends DR changes back, then replicates as before)` }

      return { test: { desc: ko ? 'DR 에서 운영 중에는 테스트하지 않습니다' : 'Not while running at DR' }, planned: back, plannedTitle: ko ? '되돌리기 (페일백)' : 'Fail back', sync: { desc: ko ? 'DR 에서 운영 중에는 이 방향으로 복제하지 않습니다' : 'No replication in this direction while at DR' } }
    }

    return { test: viaPlan(ko ? '테스트 전환' : 'test failover'), planned: viaPlan(ko ? '계획 전환' : 'planned failover'), sync }
  }

  const fields = [
    ['name', tr('보호 그룹','Protection group')], ['vm','VM'], ['state',tr('상태','Status')],
    ['node',tr('대상 노드','Target node')], ['rpo', tr('RPO 목표','Target RPO')], ['last',tr('최근 복제','Last sync')]
  ]
  const diagram = (entry: DrCardEntry) => <ClusterDiagram key={entry.key} entry={entry} ko={ko} selected={active === entry}
    onSelect={() => setSelected(entry.key)} onRunbook={() => onOpenJob(entry.group.id)} />
  return (
    <Box data-testid='drcards' sx={{ minWidth: 0, '& .MuiButton-root, & .MuiButtonBase-root': { borderRadius: '3px' } }}>
      <NetMetrics items={[
        { testid: 'drcards-sum-total', label: tr('전체 보호 그룹','Protection groups'), value: summary.total, icon: 'shield-line',
          active: !filter, onClick: () => { setQuery(''); selectFilter('') } },
        { testid: 'drcards-sum-ok', label: tr('정상 그룹','Healthy groups'), value: summary.ok, total: summary.total, icon: 'checkbox-circle-line',
          color: 'success.main', active: filter === 'healthy', onClick: () => selectFilter('healthy'), hint: tr('복사 중 포함','Includes copying') },
        { testid: 'drcards-sum-late', label: tr('확인 필요','Needs attention'), value: summary.late, total: summary.total,
          icon: 'alert-line', color: 'error.main', active: filter === 'need', onClick: () => selectFilter('need') },
        { testid: 'drcards-sum-last', label: tr('최근 복제','Last replication'), value: ageText(summary.last,ko) ?? '—',
          hint: latest?.group.name, icon: 'time-line', onClick: latest ? recent : undefined },
        { label: tr('보호 VM','Protected VMs'), value: kpis?.protected_vms ?? '—', icon: 'computer-line',
          hint: kpis && tr('미보호 ', 'Unprotected ') + kpis.unprotected_vms, total: kpis && kpis.protected_vms + kpis.unprotected_vms },
        { label: tr('24시간 복제량','Replicated in 24 h'), value: kpis?.replicated_bytes != null ? srBytes(kpis.replicated_bytes) : '—',
          hint: kpis && tr('동시 실행 ', 'Running ') + kpis.concurrent_jobs, icon: 'pulse-line' }
      ]} />
      <Box sx={{ ...netSplit, gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: 'minmax(0,1fr) minmax(384px,36%)' },
        '& [data-testid^="drcard-"], & [data-testid="drcards-panel"]': { borderRadius: '3px' },
        '& [data-testid="drcards-panel"]': {
          alignSelf: 'stretch', border: '1px solid var(--mui-palette-divider)',
          '& > div:first-child': { minHeight: 42, mx: -1.75, mt: -1.5, px: 1.75, bgcolor: 'action.hover', borderBottom: '1px solid var(--mui-palette-divider)' }
        } }}>
        <NetPanel title={tr('보호 그룹', 'Protection groups') + ' · ' + matches.length} icon='shield-line' action={<>
          <NetSearch label={tr('그룹, VM, 노드 검색','Group, VM or node')} value={query} onChange={v => { setQuery(v); setPage(1) }} />
          <NetSelect label={tr('작업 상태','Job status')} value={filter} onChange={selectFilter}
            options={[['',tr('상태 전체','All states')],['healthy',tr('정상 그룹','Healthy groups')],['need',tr('확인 필요','Needs attention')], ...Object.entries(states)]} />
          {(['cards','list'] as const).map(mode => <Button key={mode} size='small' data-testid={'drcards-view-' + mode} aria-pressed={view === mode}
            variant={view === mode ? 'contained' : 'outlined'} onClick={() => setView(mode)}>
            {mode === 'cards' ? tr('구성도','Diagram') : tr('목록','List')}
          </Button>)}
        </>}>
          {!shown.length ? <Typography role='status' sx={{ p: 3 }}>{tr('조건에 맞는 보호 그룹이 없습니다.', 'No matching protection groups.')}</Typography>
            : view === 'cards' ? <Stack spacing={1.5} sx={{p:1.5}}>{shown.map(diagram)}</Stack> :
            <Table size='small' aria-label={tr('보호 그룹','Protection groups')} sx={{
              '& .MuiTableCell-root': { px: { xs: 0.6, sm: 1.5 } },
              '& .MuiButton-root': { minWidth: 0 }, '& td:last-child': { whiteSpace: 'nowrap' }
            }}>
              <TableHead><TableRow>{fields.map(([key,label]) => <TableCell key={key} sortDirection={sort.key === key ? sort.desc ? 'desc' : 'asc' : false}>
                <Button size='small' color='inherit' sx={{ minWidth: 0, p: 0 }} onClick={() => { setSort({ key, desc: sort.key === key && !sort.desc }); setPage(1) }}>
                  {label} {sort.key === key && (sort.desc ? '↓' : '↑')}
                </Button>
              </TableCell>)}<TableCell>{tr('동작','Actions')}</TableCell></TableRow></TableHead>
              <TableBody>{shown.map(entry => {
                const job = lookup.get(entry.group.id)
                const when = latestSync(entry.group)
                return <TableRow key={entry.key} selected={entry === active} hover sx={{ cursor: 'pointer' }} data-testid={'drcards-row-' + entry.group.id} onClick={() => setSelected(entry.key)}>
                  <TableCell><Stack direction='row' alignItems='center' spacing={0.5}>
                    {job?.storage_engine && <EngineGlyph engine={job.storage_engine} size={15} />}
                    <Button size='small' sx={{ textTransform:'none', overflowWrap: 'anywhere' }} aria-pressed={entry === active} onClick={() => setSelected(entry.key)}>{entry.group.name}</Button>
                  </Stack></TableCell>
                  <TableCell>{entry.group.vms.length}</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap', color: healthy(entry) ? 'success.main' : entry.state === 'bad' ? 'error.main' : 'warning.main' }}>{states[state(entry)]}</TableCell>
                  <TableCell><Stack direction='row' alignItems='center' spacing={0.5}>
                    {job?.storage_engine && <EngineGlyph engine={job.storage_engine} size={15} />}
                    <span>{job?.target_node || '—'}</span>
                  </Stack></TableCell>
                  <TableCell sx={{ whiteSpace:'nowrap' }}>{job?.rpo_target ? srDuration(job.rpo_target,!ko) : '—'}</TableCell>
                  <TableCell sx={{ whiteSpace:'nowrap' }} title={when ?? undefined}>{ageText(when,ko) ?? '—'}</TableCell>
                  <TableCell><Button size='small' variant='outlined' onClick={() => onOpenJob(entry.group.id)}>{tr('런북','Runbook')}</Button></TableCell>
                </TableRow>
              })}</TableBody>
            </Table>}
          {pages > 1 && <Pagination count={pages} page={current} onChange={(_,p)=>setPage(p)} sx={{p:1}}/>}
        </NetPanel>
        {active && <Stack spacing={1.5} sx={{ minWidth:0 }}>
          {view === 'list' && <Box sx={{
            '& > div > div:last-child': { gridTemplateColumns: 'minmax(0,1fr) minmax(68px,0.7fr) minmax(0,1fr)', gap: 0.5, p: 1 },
            '& [data-testid^="drcard-src-"], & [data-testid^="drcard-dr-"]': { p: 0.75, boxShadow: 'none', '& > div:first-child': { flexDirection: 'column-reverse', alignItems:'stretch' } },
            '& [data-testid^="drcard-rpo-"]': { fontSize: 12, px: 0.5, textAlign: 'center' },
            overflowWrap: 'anywhere'
          }}>{diagram(active)}</Box>}
          <ClusterDetails entry={active} ko={ko} panelTab={panelTab} onPanelTab={setPanelTab} actions={actions}
            snapshots={snapshots} bandwidth={bandwidth} details={details} />
        </Stack>}
      </Box>
    </Box>
  )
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

export default function DashboardTab({ health, loading, jobs, connections, vmNamesByConn, onSyncJob, plans, onOpenTab }: DashboardTabProps) {
  const t = useTranslations()
  const ko = useLocale() !== 'en'
  const [openJobId, setOpenJobId] = useState<string | null>(null)
  const openJob = openJobId ? (jobs || []).find(j => j.id === openJobId) ?? null : null
  // 구성도의 지역 이름 · 주소 — 연결 설정(위치)에서. 페이지가 이미 같은 주소로 받아 둔 것을 SWR 이 함께 씀
  const { data: connData } = useSWR<{ data: Array<{ id: string; baseUrl?: string; locationLabel?: string | null }> }>('/api/v1/connections?type=pve', connFetcher)
  // 사이트 상자의 저장소 사용률 — 작업이 오가는 클러스터들의 저장소 (5분마다)
  const clusterIds = useMemo(() => [...new Set((jobs || []).flatMap(j => [j.source_cluster, j.target_cluster]).filter(Boolean))].sort(), [jobs])
  const { data: storage } = useSWR(clusterIds.length ? ['moavi-sr-storage', clusterIds.join(',')] : null, async () => {
    const out: Record<string, PveStorageIn[]> = {}
    await Promise.all(clusterIds.map(async id => {
      const j = await jsonFetch(`/api/v1/connections/${encodeURIComponent(id)}/storage`)
      out[id] = Array.isArray(j?.data) ? j.data : []
    }))
    return out
  }, { refreshInterval: 300_000, keepPreviousData: true })
  const mapModels = useMemo(() => {
    if (!health) return []
    const locations: Record<string, string | null> = {}
    const hosts: Record<string, string> = {}
    for (const c of connData?.data ?? []) {
      locations[c.id] = c.locationLabel ?? null
      try { if (c.baseUrl) hosts[c.id] = new URL(c.baseUrl).hostname } catch { /* 주소가 이상하면 비움 */ }
    }
    const sites = health.sites.map(s => ({ ...s, name: s.name || connections?.find(c => c.id === s.cluster_id)?.name || s.cluster_id }))
    return pveMapModels({ sites, jobs: (jobs || []) as any, locations, hosts, vmNamesByConn, latencyMs: health.latency_ms, ko, onOpenJob: setOpenJobId, storage })
  }, [health, jobs, connData, connections, vmNamesByConn, ko, storage])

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
      {mapModels.length ? (
        <PveCards kpis={health.kpis} models={mapModels} jobs={jobs || []} plans={plans || []} ko={ko} onOpenTab={onOpenTab} onOpenJob={setOpenJobId} onSyncJob={onSyncJob}
          details={<MoaviDrKpiStrip kpis={kpis} jobs={jobs} />} />
      ) : (
        <MoaviDrTopology sites={health.sites} connectivity={health.connectivity} latencyMs={health.latency_ms} jobs={jobs} connections={connections} kpis={kpis} />
      )}
      <MoaviSrFailedJobs jobs={jobs || []} vmNamesByConn={vmNamesByConn} onSyncJob={onSyncJob} />
      {openJob && <JobActionsDialog job={openJob} ko={ko} onClose={() => setOpenJobId(null)} />}
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: 'minmax(0,1fr) minmax(0,1.3fr) minmax(0,1fr)' },
        '& > div': { borderRadius:'3px', p: 1.5 },
        '& > div > div:first-child': { minHeight:42, mx:-1.5, mt:-1.5, px:1.5, bgcolor:'action.hover', borderBottom:'1px solid var(--mui-palette-divider)' }
      }}>
        <MoaviSrProtection kpis={kpis} summary={jobSummary} />
        <MoaviSrBandwidth jobs={jobs || []} connections={connections} />
        <MoaviSrActivity activity={health.recent_activity} />
      </Box>
    </Stack>
  )
}
