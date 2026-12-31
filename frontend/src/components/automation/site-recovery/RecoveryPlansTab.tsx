'use client'

import { useRecoveryList } from './RecoveryList'
import { split } from './RecoveryLayout'
import { NetPanel, netRow, useNetText } from '@/components/moavi/enterprise/network/NetPanels'
import ExecutionTrace from './ExecutionTrace'
import { useConfirm } from '@/components/common/useConfirm' // MOAVI: 삭제 전 확인 (TTA-26-03298)
import { useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'

import {
  Alert, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent,
  DialogContentText, DialogTitle,
  Stack, Tooltip, Typography, alpha
} from '@mui/material'

import EmptyState from '@/components/EmptyState'
import { FlowLine, type LinkState } from '@/components/moavi/enterprise/MoaviDrTopology'
import { srAgo, srDuration } from '@/components/moavi/enterprise/srDashboard'

import ExecutionScreenshots from './ExecutionScreenshots'

import EngineGlyph from './EngineGlyph'
import { guestStateOf } from '@/lib/site-recovery/emergencyActions'

// Labels of the per-guest DR states shown in the plan drawer (ui#943).
const GUEST_STATE_LABELS: Record<string, string> = {
  failing_over: 'siteRecovery.status.failingOver',
  failed_over: 'siteRecovery.status.failedOver',
  failing_back: 'siteRecovery.status.failingBack',
}
import type { RecoveryPlan, RecoveryExecution, RecoveryPlanStatus, ReplicationJob, StorageEngine } from '@/lib/orchestrator/site-recovery.types'

// ── Helpers ────────────────────────────────────────────────────────────

function daysSince(dateStr: string | null): number | null {
  if (!dateStr) return null

  return Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000)
}

// MOAVI: 계획 상태 색 (카드 띠·토폴로지 연결선)
const PLAN_LINK: Record<RecoveryPlanStatus, LinkState> = {
  ready: 'ok', degraded: 'degraded', executing: 'syncing', failed: 'error', not_ready: 'paused',
  failed_over: 'paused', partially_failed_over: 'degraded', failing_back: 'syncing',
}
const TIER_TONE = { 1: '#E24B4A', 2: '#EF9F27', 3: '#888780' } as const

// MOAVI: 실행 기록의 유형·결과 (화면 언어)
const EXEC_TEXT = {
  ko: { test: '테스트 페일오버', failover: '페일오버', failback: '페일백', running: '진행 중', completed: '완료', failed: '실패', cancelled: '취소됨', scope: (n: number) => `VM ${n}만`, took: (d: string) => `${d} 걸림` },
  en: { test: 'Test failover', failover: 'Failover', failback: 'Failback', running: 'Running', completed: 'Completed', failed: 'Failed', cancelled: 'Cancelled', scope: (n: number) => `VM ${n} only`, took: (d: string) => `took ${d}` },
}
const EXEC_TONE: Record<string, string> = { completed: '#1D9E75', failed: '#E24B4A', running: '#1668E3', cancelled: '#888780' }

// ── Sub-components ─────────────────────────────────────────────────────

const PlanStatusBadge = ({ status, t }: { status: RecoveryPlanStatus; t: any }) => {
  const config: Record<RecoveryPlanStatus, { color: 'success' | 'warning' | 'info' | 'error' | 'default' }> = {
    ready: { color: 'success' },
    degraded: { color: 'warning' },
    executing: { color: 'info' },
    failed: { color: 'error' },
    not_ready: { color: 'default' },
    failed_over: { color: 'error' },
    partially_failed_over: { color: 'warning' },
    failing_back: { color: 'info' }
  }

  const c = config[status] || config.not_ready
  const label = status === 'failing_back' ? t('siteRecovery.plans.statusFailingBack') : t(`siteRecovery.planStatus.${status}`)

  return <Chip size='small' label={label} color={c.color} />
}

// planEngines lists the storage engines behind a plan, Ceph first, from the jobs
// its VMs reference; a plan whose jobs are unknown is shown as Ceph, the legacy default.
export function planEngines(plan: RecoveryPlan, jobs: ReplicationJob[] = []): StorageEngine[] {
  const byId = new Map(jobs.map(job => [job.id, job.storage_engine || 'rbd'] as const))
  const engines = new Set<StorageEngine>(plan.vms.map(vm => byId.get(vm.replication_job_id) || 'rbd'))
  return (['rbd', 'zfs'] as StorageEngine[]).filter(engine => engines.has(engine))
}

// PlanEngineGlyphs draws the glyph(s) of the engines behind a plan, on each end of its route.
const PlanEngineGlyphs = ({ engines, size = 14 }: { engines: StorageEngine[]; size?: number }) => (
  <Box sx={{ display: 'inline-flex', gap: 0.5, flexShrink: 0 }}>
    {engines.map(engine => <EngineGlyph key={engine} engine={engine} size={size} />)}
  </Box>
)

const tierLabel = (tier: 1 | 2 | 3, t: any) => ({ 1: t('siteRecovery.plans.tierCritical'), 2: t('siteRecovery.plans.tierImportant'), 3: t('siteRecovery.plans.tierStandard') })[tier]

// MOAVI: 등급별 VM 수 (핵심·중요·표준)
const TierChips = ({ vms, t }: { vms: RecoveryPlan['vms']; t: any }) => (
  <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
    {([1, 2, 3] as const).map(tier => {
      const n = vms.filter(v => v.tier === tier).length
      if (!n) return null
      return (
        <Box key={tier} component='span' sx={{ fontSize: '0.7rem', fontWeight: 600, px: 0.9, py: 0.1, borderRadius: '3px', color: TIER_TONE[tier], bgcolor: alpha(TIER_TONE[tier], 0.12) }}>
          {tierLabel(tier, t)} {n}
        </Box>
      )
    })}
  </Box>
)

interface RecoveryPlansTabProps {
  training?: boolean
  plans: RecoveryPlan[]
  loading: boolean
  history: RecoveryExecution[]
  historyLoading: boolean
  selectedPlanId: string | null
  onSelectPlan: (id: string | null) => void
  onTestFailover: (id: string) => void
  onFailover: (id: string) => void
  onFailback: (id: string) => void
  onEditPlan: (id: string) => void
  onDeletePlan: (id: string) => void
  onCleanupTest: (id: string) => void
  onHistoryCleared?: () => void
  connections?: Array<{ id: string; name: string }>
  jobs?: ReplicationJob[]
}

export default function RecoveryPlansTab({
  training = false, plans, loading, history, historyLoading,
  selectedPlanId, onSelectPlan,
  onTestFailover, onFailover, onFailback, onEditPlan, onDeletePlan, onCleanupTest, onHistoryCleared,
  connections, jobs = []
}: RecoveryPlansTabProps) {
  const t = useTranslations()
  const { confirm, confirmDialog } = useConfirm()
  // 복구 계획 삭제는 이름을 보여 주고 한 번 더 묻기 (예전에는 누르면 바로 지워짐)
  const deletePlanAsked = async (plan: RecoveryPlan) => {
    if (!(await confirm({ title: t('siteRecovery.plans.deletePlan'), message: t('siteRecovery.plans.deletePlanNamed', { name: plan.name }) }))) return
    onDeletePlan(plan.id)
    onSelectPlan(null)
  }
  const en = useLocale() === 'en'
  const X = EXEC_TEXT[en ? 'en' : 'ko']
  const tr = useNetText()
  const [expanded, expand] = useState<string>()
  const [clearTarget, setClearTarget] = useState<string | null>(null)

  const selected = useMemo(() => (plans || []).find(p => p.id === selectedPlanId), [plans, selectedPlanId])
  const selectedOrphan = !!selected?.missing_connections?.length

  // The other plans listing a guest of the selected one, each with the shared
  // vmids. A guest is the same guest when it sits on the same source cluster:
  // a vmid alone is only unique per cluster. Legitimate (a broad plan plus a
  // narrow rehearsal one), so it is shown, not forbidden.
  const sharedWith = useMemo(() => {
    if (!selected) return []

    const ids = new Set((selected.vms || []).map(v => v.vm_id))

    return (plans || [])
      .filter(p => p.id !== selected.id && p.source_cluster === selected.source_cluster)
      .map(p => ({ name: p.name, vmIds: (p.vms || []).filter(v => ids.has(v.vm_id)).map(v => v.vm_id) }))
      .filter(p => p.vmIds.length > 0)
  }, [plans, selected])

  const otherPlansByGuest = useMemo(() => {
    const m = new Map<number, string[]>()

    for (const p of sharedWith) for (const id of p.vmIds) m.set(id, [...(m.get(id) || []), p.name])

    return m
  }, [sharedWith])

  const connName = useMemo(() => {
    const map = new Map((connections || []).map(c => [c.id, c.name]))
    // An id a plan names but the fleet no longer has reads "Deleted
    // connection" rather than a raw id nobody can place (ui#1394).
    const deleted = new Set<string>()
    for (const p of plans || []) {
      if (p.missing_connections?.includes('source')) deleted.add(p.source_cluster)
      if (p.missing_connections?.includes('target')) deleted.add(p.target_cluster)
    }
    return (id: string) => map.get(id) || (deleted.has(id) ? t('siteRecovery.orphan.connectionName') : t('siteRecovery.workspace.unknown'))
  }, [connections, plans, t])


  const state = (p: RecoveryPlan) => p.active_test_execution_id
    ? p.status === 'executing' ? 'testing' : 'cleanup' : p.status
  const groups = [
    ['ready',tr('준비됨','Ready plans'),'check-line','success.main'],
    ['testing',tr('테스트 중','Testing'),'flask-line','primary.main'],
    ['cleanup',tr('정리 대기','Awaiting cleanup'),'time-line','warning.main'],
    ['failed_over',tr('장애 전환됨','Failed over plans'),'route-line','warning.main'],
    ['failing_back',tr('복귀 중','Returning'),'refresh-line','info.main'],
    ...(['failed','degraded','executing','not_ready','partially_failed_over'] as const).map(k => [k,t(`siteRecovery.planStatus.${k}`)])
  ]
  const list = useRecoveryList(plans || [], {
    title: training ? t('siteRecovery.workspace.test') : tr('계획 목록','Recovery plans'), icon: 'shield-line', id: p => p.id,
    selected: selectedPlanId, onClose: () => onSelectPlan(null), onSelect: p => onSelectPlan(p.id),
    search: p => [p.name,p.description,connName(p.source_cluster),connName(p.target_cluster),...p.vms.flatMap(v => [v.vm_id,v.vm_name])].join(' '),
    filters: groups.map(([k,label]) => [k,label,p => state(p) === k]),
    metrics: [
      { label: tr('복구 계획','Plans'), value: plans?.length || 0, filter: '', icon: 'shield-line',
        hint: 'VM ' + (plans || []).reduce((n,p) => n+p.vms.length,0) },
      ...groups.slice(0,5).map(([key,label,icon,color]) => ({
        label,icon,color,value: (plans || []).filter(p => state(p) === key).length,total: plans?.length,filter: key
      }))
    ],
    columns: [
      { label: tr('계획 이름','Name'), value: p => p.name, view: p => <><b>{p.name}</b><div>{p.description}</div></> },
      { label: tr('원본 → 대상','Source → target'), value: p => connName(p.source_cluster), view: p => {
        const engines = planEngines(p,jobs)
        return <Box sx={netRow}><PlanEngineGlyphs engines={engines}/>{connName(p.source_cluster)}
          <Box data-testid={p.id === selectedPlanId ? 'sr-plan-flow' : undefined} data-state={PLAN_LINK[p.status]} sx={{ width: 56 }}>
            <FlowLine state={PLAN_LINK[p.status] || 'paused'} height={20} compact />
          </Box>
          <PlanEngineGlyphs engines={engines}/>{connName(p.target_cluster)}</Box>
      }},
      { label: tr('보호 VM','Protected VMs'), value: p => p.vms.length, view: p => <Box sx={netRow}><b>{p.vms.length}</b><TierChips vms={p.vms} t={t}/></Box> },
      { label: tr('최근 테스트','Last test'), value: p => p.last_test || '', view: p =>
        <Box title={p.last_test ? new Date(p.last_test).toLocaleString() : undefined} sx={{ color: (daysSince(p.last_test) ?? 31) > 30 ? 'warning.main' : 'text.primary' }}>
          {p.last_test ? srAgo(p.last_test,en) : t('siteRecovery.plans.neverTested')}
        </Box> },
      { label: tr('상태','Status'), value: state, view: p => <Box sx={netRow}>
        <PlanStatusBadge status={p.status} t={t} />
        {p.active_test_execution_id && <Chip size='small' color={p.status === 'executing' ? 'info' : 'warning'}
          label={p.status === 'executing' ? t('siteRecovery.plans.testRunning') : t('siteRecovery.plans.cleanupPending')} />}
      </Box> },
      { label: tr('동작','Actions'), view: p =>
        <Button size='small' onClick={() => list.toggle(p)}>{t(p.id === selectedPlanId ? 'siteRecovery.workspace.close' : 'siteRecovery.workspace.details')}</Button>
      }
    ]
  })
  const activeId = list.active?.id ?? null
  useEffect(() => {
    if (!loading && selectedPlanId !== activeId) {
      setClearTarget(null)
      onSelectPlan(activeId)
    }
  }, [loading, selectedPlanId, activeId, onSelectPlan])

  const handleClearHistory = async () => {
    setClearTarget(null)

    if (!selected || clearTarget !== selected.id) return

    await fetch(`/api/v1/orchestrator/replication/plans/${selected.id}/history`, { method: 'DELETE' })
    onHistoryCleared?.()
  }

  if (loading) {
    return (
      <Stack spacing={2}>
        {[1, 2].map(i => (
          <Card key={i} variant='outlined' sx={{ borderRadius: '3px', height: 120 }}>
            <CardContent><Typography color='text.secondary'>{t('common.loading')}</Typography></CardContent>
          </Card>
        ))}
      </Stack>
    )
  }

  return (
    <Box>
      {confirmDialog}
      {list.summary}
      {(plans || []).length === 0 ? (
        <EmptyState
          icon=''
          title={t('siteRecovery.plans.noPlans')}
          description={t('siteRecovery.plans.noPlansDesc')}
          size='large'
        />
      ) : (
        list.withDetail(selected && activeId === selected.id && (
        <Box sx={{ ...split, mt: 1.5 }}>
          <NetPanel title={selected.name + ' · ' + t('siteRecovery.dashboard.protectedVms')} icon='shield-line'>
            <Box sx={{ display: 'grid', gap: 1, p: 1 }}>
              {selectedOrphan && (
                <Alert severity='error' sx={{ mb: 2 }} icon={<i className='ri-link-unlink' />}>{t('siteRecovery.orphan.planHint')}</Alert>
              )}

              {/* Guests this plan shares with other plans, as "name (vmid, vmid)". */}
              {sharedWith.length > 0 && (
                <Typography variant='caption' color='text.secondary' sx={{ display: 'block', px: 0.5, mb: 2 }}>
                  {t('siteRecovery.plans.sharesGuestsWith', { plans: sharedWith.map(p => `${p.name} (${p.vmIds.join(', ')})`).join(', ') })}
                </Typography>
              )}

                    {(([1, 2, 3] as const).filter(tier => selected.vms.some(v => v.tier === tier))).map((tier, i) => {
                      const tierVms = selected.vms.filter(v => v.tier === tier).sort((a, b) => a.boot_order - b.boot_order)
                      return (
                        <Box key={tier} sx={{ display: 'contents' }}>
                          <Box sx={{ flex: 1, minWidth: 0, border: 1, borderColor: alpha(TIER_TONE[tier], 0.45), borderRadius: '3px', p: 1.25 }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.75 }}>
                              <Box sx={{ width: 22, height: 22, borderRadius: '50%', bgcolor: TIER_TONE[tier], color: '#fff', fontSize: '0.75rem', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{i + 1}</Box>
                              <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: TIER_TONE[tier] }}>{tierLabel(tier, t)}</Typography>
                              <Typography variant='caption' sx={{ color: 'text.secondary' }}>({tierVms.length})</Typography>
                            </Box>
                            <Stack spacing={0.5}>
                              {tierVms.map(vm => (
                                <Box key={vm.vm_id} sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', px: 1, py: 0.5, border: 1, borderColor: 'divider', borderRadius: '3px', minWidth: 0 }}>
                                  <Typography variant='caption' sx={{ color: 'text.secondary', width: 22, textAlign: 'center', flexShrink: 0 }}>#{vm.boot_order}</Typography>
                                  <Typography variant='body2' sx={{ fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{vm.vm_name}</Typography>
                                  {otherPlansByGuest.has(vm.vm_id) && (
                                    <Chip size='small' variant='outlined'
                                      label={t('siteRecovery.plans.alsoInPlan', { plan: (otherPlansByGuest.get(vm.vm_id) || []).join(', ') })}
                                      sx={{ height: 20, fontSize: '0.65rem', flexShrink: 0 }} />
                                  )}
                                  {/* The guest's own DR state (ui#943): failed over on its own,
                                      or on its way in or out, while the plan reads partial. */}
                                  {guestStateOf(selected, vm.vm_id) && (
                                    <Chip size='small'
                                      color={guestStateOf(selected, vm.vm_id)?.state === 'failed_over' ? 'error' : 'warning'}
                                      label={t(GUEST_STATE_LABELS[guestStateOf(selected, vm.vm_id)!.state])}
                                      sx={{ height: 20, fontSize: '0.65rem', flexShrink: 0 }} />
                                  )}
                                  <Typography variant='caption' sx={{ color: 'text.secondary', flexShrink: 0, ml: 'auto' }}>VM {vm.vm_id}</Typography>
                                </Box>
                              ))}
                            </Stack>
                          </Box>
                        </Box>
                      )
                    })}
                  </Box>
            <Box sx={{ ...netRow, p: 1.5 }}>
              {training && (selectedOrphan || selected.status === 'failing_back') ? null : selectedOrphan ? (
                <Button
                  variant='outlined' size='small' color='error'
                  startIcon={<i className='ri-delete-bin-line' />}
                  onClick={() => void deletePlanAsked(selected)}
                >
                  {t('common.delete')}
                </Button>
              ) : selected.status === 'failing_back' ? (
                <>
                  <Tooltip title={t('siteRecovery.plans.failingBackTooltip')} arrow>
                    <span>
                      <Button variant='outlined' size='small' color='error' startIcon={<i className='ri-delete-bin-line' />} disabled>
                        {t('common.delete')}
                      </Button>
                    </span>
                  </Tooltip>
                  <Button
                    variant='contained' size='small' color='info'
                    startIcon={<i className='ri-arrow-go-back-line' />}
                    onClick={() => { onFailback(selected.id) }}
                  >
                    {t('siteRecovery.plans.openFailback')}
                  </Button>
                </>
              ) : (
                <>
                  {!training && <><Button
                    variant='outlined' size='small' color='error'
                    startIcon={<i className='ri-delete-bin-line' />}
                    onClick={() => void deletePlanAsked(selected)}
                  >
                    {t('common.delete')}
                  </Button>
                  <Tooltip
                    title={t('siteRecovery.plans.editPlanBusyTooltip')}
                    disableHoverListener={selected.status !== 'executing'}
                    arrow
                  >
                    <span>
                      <Button
                        variant='outlined' size='small'
                        startIcon={<i className='ri-pencil-line' />}
                        onClick={() => { onEditPlan(selected.id) }}
                        disabled={selected.status === 'executing'}
                      >
                        {t('siteRecovery.plans.editPlan')}
                      </Button>
                    </span>
                  </Tooltip>
                  <Box sx={{ flex: 1 }} />
                  <Button
                    variant='outlined' size='small'
                    startIcon={<i className='ri-arrow-go-back-line' />}
                    onClick={() => { onFailback(selected.id) }}
                  >
                    {t('siteRecovery.plans.failback')}
                  </Button>
                  </>}
                  {training && <><Tooltip
                    title={selected.status === 'failed_over' || selected.status === 'partially_failed_over' ? t('siteRecovery.plans.failedOverTooltip') : t('siteRecovery.plans.testActiveTooltip')}
                    disableHoverListener={!(selected.active_test_execution_id || selected.status === 'executing' || selected.status === 'failed_over' || selected.status === 'partially_failed_over')}
                    arrow
                  >
                    <span>
                      <Button
                        variant='outlined' size='small' color='primary'
                        startIcon={<i className='ri-test-tube-line' />}
                        onClick={() => { onTestFailover(selected.id) }}
                        disabled={!!selected.active_test_execution_id || selected.status === 'executing' || selected.status === 'failed_over' || selected.status === 'partially_failed_over'}
                      >
                        {t('siteRecovery.plans.testFailover')}
                      </Button>
                    </span>
                  </Tooltip>
                  {/* Cleanup only once the test finished — the orchestrator
                      refuses it while the plan is still executing */}
                  {selected.active_test_execution_id && selected.status !== 'executing' && (
                    <Button
                      variant='contained' size='small' color='warning'
                      startIcon={<i className='ri-eraser-line' />}
                      onClick={() => { onCleanupTest(selected.id) }}
                    >
                      {t('siteRecovery.failover.cleanup')}
                    </Button>
                  )}
                  </>}
                  {!training && <>
                  {/* While a failover runs (the plan is 'executing' from its first
                      guest on) a second one is refused by the engine: say so here */}
                  <Tooltip
                    title={selected.status === 'executing' ? t('siteRecovery.failover.inProgress') : t('siteRecovery.plans.failedOverTooltip')}
                    disableHoverListener={selected.status !== 'failed_over' && selected.status !== 'executing'}
                    arrow
                  >
                    <span>
                      <Button
                        variant='contained' size='small' color='error'
                        startIcon={<i className='ri-shield-star-line' />}
                        onClick={() => { onFailover(selected.id) }}
                        disabled={selected.status === 'failed_over' || selected.status === 'executing'}
                      >
                        {t('siteRecovery.plans.failover')}
                      </Button>
                    </span>
                  </Tooltip></>}
                </>
              )}
            </Box>
          </NetPanel>
          <NetPanel title={t('siteRecovery.plans.executionHistory')} icon='file-list-line' action={!!history?.length &&
                      <Button
                        size='small'
                        color='error'
                        aria-label={t('siteRecovery.plans.clearHistory')}
                        onClick={() => setClearTarget(selected.id)}
                        sx={{ color: 'text.secondary', '&:hover': { color: 'error.main' } }}
                      >
                        {t('siteRecovery.plans.clearHistory')}
                      </Button>
          }>
            {historyLoading || !history?.length ? <Box sx={{ p: 2, fontSize: 13 }}>
              {historyLoading ? t('common.loading') : tr('실행 기록이 없습니다.','No executions.')}
            </Box> : <Box sx={{ overflowWrap: 'anywhere' }}>
                      {history.map((exec, i) => {
                        const tone = EXEC_TONE[exec.status] || '#888780'
                        const took = exec.completed_at ? (Date.parse(exec.completed_at) - Date.parse(exec.started_at)) / 1000 : null
                        return (
                          <Box key={exec.id} sx={{ px: 1.5, py: 1, borderTop: i ? 1 : 0, borderColor: 'divider' }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                              <Box component='span' sx={{ fontSize: '0.7rem', fontWeight: 700, color: tone, bgcolor: alpha(tone, 0.12), px: 0.9, py: 0.15, borderRadius: '3px' }}>
                                {X[exec.status] || exec.status}
                              </Box>
                              <Typography variant='body2' sx={{ fontWeight: 600 }}>
                                {X[exec.type] || exec.type}{exec.scope_vmid ? ` · ${X.scope(exec.scope_vmid)}` : ''}
                              </Typography>
                              <Typography variant='caption' sx={{ color: 'text.secondary' }} title={new Date(exec.started_at).toLocaleString()}>
                                {new Date(exec.started_at).toLocaleString(en ? 'en-US' : 'ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                {took != null && took > 0 ? ` · ${X.took(srDuration(took, en))}` : ''}
                              </Typography>
                            </Box>
                            <Button size='small' aria-expanded={expanded === exec.id} onClick={() => expand(expanded === exec.id ? undefined : exec.id)}>
                              {tr('실행 상세','Execution details')}
                            </Button>
                            {expanded === exec.id && <ExecutionTrace executionId={exec.id} status={exec.status} steps={[]} />}
                            {exec.type === 'test' && (i < 10 || expanded === exec.id) && (
                              <ExecutionScreenshots
                                executionId={exec.id}
                                vmNameMap={Object.fromEntries((selected.vms || []).map(v => [v.vm_id, v.vm_name]))}
                              />
                            )}
                          </Box>
                        )
                      })}
            </Box>}
          </NetPanel>
        </Box>
      )))}
      {/* Clear history confirmation */}
      <Dialog open={!!clearTarget && clearTarget === selected?.id} onClose={() => setClearTarget(null)} maxWidth='sm' fullWidth>
        <DialogTitle>{t('siteRecovery.plans.clearHistory')}</DialogTitle>
        <DialogContent>
          <DialogContentText component='div'><b>{selected?.name}</b></DialogContentText>
          <DialogContentText>{t('siteRecovery.plans.clearHistoryConfirm')}</DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setClearTarget(null)}>{t('common.cancel')}</Button>
          <Button variant='contained' color='error' onClick={handleClearHistory}>
            {t('common.confirm')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
