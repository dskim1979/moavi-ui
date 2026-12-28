'use client'

// MOAVI: 복구 계획 탭 — MOAVI 엔터프라이즈 디자인 (로직·동작 규칙은 원래대로)
//  목록: 계획 카드 격자 — 상태 색 띠 · 이름 · 양 끝 엔진이 붙은 원본 → 대상 · 등급별 VM 수 · 마지막 테스트 · 테스트 진행/정리 대기 · 상태
//  계획 창: 원본 → 대상 미니 토폴로지 · 부팅 순서 단계(1 핵심 → 2 중요 → 3 표준) · 실행 기록 타임라인(화면 언어, 부팅 스크린샷)
//          동작 버튼은 위험도별 색 — 페일오버 빨강, 테스트 페일오버 파랑, 정리 주황

import { useConfirm } from '@/components/common/useConfirm' // MOAVI: 삭제 전 확인 (TTA-26-03298)
import { useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'

import {
  Alert, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent,
  DialogContentText, DialogTitle,
  IconButton, Stack, Tooltip, Typography, alpha
} from '@mui/material'

import EmptyState from '@/components/EmptyState'
import AppDialogTitle from '@/components/ui/AppDialogTitle'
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
const PLAN_TONE: Record<RecoveryPlanStatus, string> = {
  ready: '#1D9E75', degraded: '#EF9F27', executing: '#1668E3', failed: '#E24B4A', not_ready: '#888780',
  failed_over: '#E24B4A', partially_failed_over: '#EF9F27', failing_back: '#1668E3',
}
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

// PlanIcon opens the dialog title with the same pictogram as the Recovery Plans tab.
const PlanIcon = () => <i className='ri-file-shield-2-line' style={{ fontSize: 18, opacity: 0.8, flexShrink: 0 }} />

const tierLabel = (tier: 1 | 2 | 3, t: any) => ({ 1: t('siteRecovery.plans.tierCritical'), 2: t('siteRecovery.plans.tierImportant'), 3: t('siteRecovery.plans.tierStandard') })[tier]

// MOAVI: 등급별 VM 수 (핵심·중요·표준)
const TierChips = ({ vms, t }: { vms: RecoveryPlan['vms']; t: any }) => (
  <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
    {([1, 2, 3] as const).map(tier => {
      const n = vms.filter(v => v.tier === tier).length
      if (!n) return null
      return (
        <Box key={tier} component='span' sx={{ fontSize: '0.7rem', fontWeight: 600, px: 0.9, py: 0.1, borderRadius: 5, color: TIER_TONE[tier], bgcolor: alpha(TIER_TONE[tier], 0.12) }}>
          {tierLabel(tier, t)} {n}
        </Box>
      )
    })}
  </Box>
)

// MOAVI: 계획 카드
const PlanCard = ({ plan, engines, onClick, t, connName }: { plan: RecoveryPlan; engines: StorageEngine[]; onClick: () => void; t: any; connName: (id: string) => string }) => {
  const en = useLocale() === 'en'
  const daysSinceTest = daysSince(plan.last_test)
  const testWarning = daysSinceTest === null || daysSinceTest > 30
  const tone = PLAN_TONE[plan.status] || '#888780'

  return (
    <Box
      onClick={onClick}
      sx={{
        cursor: 'pointer', minWidth: 0, bgcolor: 'background.paper', px: 1.75, py: 1.4,
        border: 1, borderColor: 'divider', borderLeft: `3px solid ${tone}`, borderRadius: '0 10px 10px 0',
        transition: 'border-color .15s, background-color .15s',
        '&:hover': { borderColor: alpha(tone, 0.6), borderLeftColor: tone, bgcolor: 'action.hover' },
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant='body2' sx={{ fontWeight: 700, lineHeight: 1.3 }} noWrap>{plan.name}</Typography>
          {plan.description && <Typography variant='caption' sx={{ color: 'text.secondary', display: 'block', lineHeight: 1.3 }} noWrap>{plan.description}</Typography>}
        </Box>
        <PlanStatusBadge status={plan.status} t={t} />
      </Box>

      {/* Source → Destination, each end carrying the engine glyph(s) */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mt: 0.75, minWidth: 0, whiteSpace: 'nowrap' }}>
        <PlanEngineGlyphs engines={engines} />
        <Typography variant='caption' sx={{ color: 'text.secondary', minWidth: 0 }} noWrap>{connName(plan.source_cluster)}</Typography>
        <Typography variant='caption' sx={{ color: 'text.disabled' }}>→</Typography>
        <PlanEngineGlyphs engines={engines} />
        <Typography variant='caption' sx={{ color: 'text.secondary', minWidth: 0 }} noWrap>{connName(plan.target_cluster)}</Typography>
      </Box>

      <Box sx={{ mt: 0.9 }}>
        <TierChips vms={plan.vms} t={t} />
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.9, flexWrap: 'wrap' }}>
        <Typography variant='caption' sx={{ color: testWarning ? 'warning.main' : 'var(--mui-palette-success-main)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 0.4 }}>
          <i className={testWarning ? 'ri-alert-line' : 'ri-checkbox-circle-line'} style={{ fontSize: 13 }} />
          {plan.last_test ? `${t('siteRecovery.plans.lastTest')} ${srAgo(plan.last_test, en)}` : t('siteRecovery.plans.neverTested')}
        </Typography>
        {/* Active test: while the plan is executing the test is still running;
            once it finishes, active_test_execution_id alone means cleanup is due. */}
        {plan.active_test_execution_id && (
          plan.status === 'executing' ? (
            <Chip size='small' color='info' variant='outlined' icon={<i className='ri-test-tube-line' />}
              label={t('siteRecovery.plans.testRunning')} sx={{ height: 22, fontSize: '0.65rem', ml: 'auto' }} />
          ) : (
            <Chip size='small' color='warning' variant='outlined' icon={<i className='ri-eraser-line' />}
              label={t('siteRecovery.plans.cleanupPending')} sx={{ height: 22, fontSize: '0.65rem', ml: 'auto' }} />
          )
        )}
      </Box>
    </Box>
  )
}

// ── Main Component ─────────────────────────────────────────────────────

interface RecoveryPlansTabProps {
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
  plans, loading, history,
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
    closeDrawer()
  }
  const en = useLocale() === 'en'
  const X = EXEC_TEXT[en ? 'en' : 'ko']
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [confirmClearHistory, setConfirmClearHistory] = useState(false)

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
    return (id: string) => map.get(id) || (deleted.has(id) ? t('siteRecovery.orphan.connectionName') : id)
  }, [connections, plans, t])

  const openPlan = (id: string) => {
    onSelectPlan(id)
    setDrawerOpen(true)
  }

  const closeDrawer = () => {
    setDrawerOpen(false)
    onSelectPlan(null)
  }

  const handleClearHistory = async () => {
    setConfirmClearHistory(false)

    if (!selected) return

    await fetch(`/api/v1/orchestrator/replication/plans/${selected.id}/history`, { method: 'DELETE' })
    onHistoryCleared?.()
  }

  if (loading) {
    return (
      <Stack spacing={2}>
        {[1, 2].map(i => (
          <Card key={i} variant='outlined' sx={{ borderRadius: 3, height: 120 }}>
            <CardContent><Typography color='text.secondary'>{t('common.loading')}</Typography></CardContent>
          </Card>
        ))}
      </Stack>
    )
  }

  const sectionTitle = (text: string) => (
    <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: 'text.secondary' }}>{text}</Typography>
  )

  return (
    <Box>
      {confirmDialog}
      {/* MOAVI: 계획 카드 격자 */}
      {(plans || []).length === 0 ? (
        <EmptyState
          icon=''
          title={t('siteRecovery.plans.noPlans')}
          description={t('siteRecovery.plans.noPlansDesc')}
          size='large'
        />
      ) : (
        <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: '1fr', sm: 'repeat(auto-fill, minmax(320px, 1fr))' } }}>
          {(plans || []).map(p => (
            <PlanCard key={p.id} plan={p} engines={planEngines(p, jobs)} onClick={() => openPlan(p.id)} t={t} connName={connName} />
          ))}
        </Box>
      )}

      {/* Plan details: a centred dialog (the guest list, the execution history and
          its boot screenshots each want width). Below sm the Paper takes the whole screen. */}
      <Dialog
        open={drawerOpen}
        onClose={closeDrawer}
        fullWidth
        maxWidth='lg'
        PaperProps={{
          sx: {
            m: { xs: 0, sm: 4 },
            width: { xs: '100%', sm: 'calc(100% - 64px)' },
            maxWidth: { xs: '100%', sm: 1180 },
            height: { xs: '100%', sm: 'auto' },
            maxHeight: { sm: '90vh' },
            borderRadius: { xs: 0, sm: 1 }
          }
        }}
      >
        {!selected ? (
          <Box sx={{ p: 2.5 }}>
            <Alert severity='info'>{t('siteRecovery.plans.selectPlan')}</Alert>
          </Box>
        ) : (
          <>
            {/* The shared dialog header, as everywhere else in the app. */}
            <AppDialogTitle icon={<PlanIcon />} onClose={closeDrawer}>
              <Box component='span' sx={{ display: 'inline-flex', alignItems: 'baseline', gap: 0.75, minWidth: 0, maxWidth: '100%' }}>
                <Box component='span' sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {selected.name}
                </Box>
                {selected.description && (
                  <Box component='span' sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'text.secondary', fontWeight: 400 }}>
                    - {selected.description}
                  </Box>
                )}
              </Box>
            </AppDialogTitle>

            <Box sx={{ px: 2.5, pb: 1, pt: 0.5, display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
              {/* MOAVI: 원본 → 대상 미니 토폴로지 + 상태 */}
              {(() => {
                const engines = planEngines(selected, jobs)
                const end = (label: string, name: string, accent: string) => (
                  <Box sx={{ border: 1, borderColor: 'divider', borderTop: `3px solid ${accent}`, borderRadius: '0 0 8px 8px', px: 1.25, py: 0.9, minWidth: 0, bgcolor: 'background.paper' }}>
                    <Typography variant='caption' sx={{ color: accent, fontWeight: 600, display: 'block' }}>{label}</Typography>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                      <PlanEngineGlyphs engines={engines} size={16} />
                      <Typography variant='body2' sx={{ fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</Typography>
                    </Box>
                  </Box>
                )
                return (
                  <Box sx={{ display: 'grid', alignItems: 'center', gap: { xs: 1, sm: 2 }, p: 1.5, borderRadius: 2, border: 1, borderColor: 'divider', bgcolor: alpha('#1668E3', 0.03),
                    mb: sharedWith.length > 0 ? 0.75 : 2,
                    gridTemplateColumns: { xs: '1fr', sm: 'minmax(0, max-content) minmax(80px, 1fr) minmax(0, max-content) auto' } }}>
                    {end(t('siteRecovery.protection.source'), connName(selected.source_cluster), '#1668E3')}
                    <Box data-testid='sr-plan-flow' data-state={PLAN_LINK[selected.status] || 'paused'} sx={{ minWidth: 0 }}>
                      <FlowLine state={PLAN_LINK[selected.status] || 'paused'} height={24} compact />
                    </Box>
                    {end(t('siteRecovery.protection.target'), connName(selected.target_cluster), '#1D9E75')}
                    <Box sx={{ justifySelf: { xs: 'start', sm: 'end' } }}>
                      <PlanStatusBadge status={selected.status} t={t} />
                    </Box>
                  </Box>
                )
              })()}

              {selectedOrphan && (
                <Alert severity='error' sx={{ mb: 2 }} icon={<i className='ri-link-unlink' />}>{t('siteRecovery.orphan.planHint')}</Alert>
              )}

              {/* Guests this plan shares with other plans, as "name (vmid, vmid)". */}
              {sharedWith.length > 0 && (
                <Typography variant='caption' color='text.secondary' sx={{ display: 'block', px: 0.5, mb: 2 }}>
                  {t('siteRecovery.plans.sharesGuestsWith', { plans: sharedWith.map(p => `${p.name} (${p.vmIds.join(', ')})`).join(', ') })}
                </Typography>
              )}

              <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 2.25 }}>
                {/* MOAVI: 부팅 순서 — 등급별 단계 (1 핵심 → 2 중요 → 3 표준), 단계 안은 boot_order 순 */}
                <Box>
                  <Box sx={{ mb: 1 }}>{sectionTitle(t('siteRecovery.dashboard.protectedVms'))}</Box>
                  <Box sx={{ display: 'flex', alignItems: 'stretch', gap: 1, flexDirection: { xs: 'column', md: 'row' } }}>
                    {(([1, 2, 3] as const).filter(tier => selected.vms.some(v => v.tier === tier))).map((tier, i) => {
                      const tierVms = selected.vms.filter(v => v.tier === tier).sort((a, b) => a.boot_order - b.boot_order)
                      return (
                        <Box key={tier} sx={{ display: 'contents' }}>
                          {i > 0 && (
                            <Box aria-hidden sx={{ alignSelf: 'center', color: 'text.disabled', transform: { xs: 'rotate(90deg)', md: 'none' } }}>
                              <i className='ri-arrow-right-s-line' />
                            </Box>
                          )}
                          <Box sx={{ flex: 1, minWidth: 0, border: 1, borderColor: alpha(TIER_TONE[tier], 0.45), borderRadius: 2, p: 1.25 }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.75 }}>
                              <Box sx={{ width: 22, height: 22, borderRadius: '50%', bgcolor: TIER_TONE[tier], color: '#fff', fontSize: '0.75rem', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{i + 1}</Box>
                              <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: TIER_TONE[tier] }}>{tierLabel(tier, t)}</Typography>
                              <Typography variant='caption' sx={{ color: 'text.secondary' }}>({tierVms.length})</Typography>
                            </Box>
                            <Stack spacing={0.5}>
                              {tierVms.map(vm => (
                                <Box key={vm.vm_id} sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 1, py: 0.5, border: 1, borderColor: 'divider', borderRadius: 1.5, minWidth: 0 }}>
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
                </Box>

                {/* MOAVI: 실행 기록 타임라인 */}
                {history && history.length > 0 && (
                  <Box>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
                      {sectionTitle(t('siteRecovery.plans.executionHistory'))}
                      <IconButton
                        size='small'
                        color='inherit'
                        aria-label={t('siteRecovery.plans.clearHistory')}
                        onClick={() => setConfirmClearHistory(true)}
                        sx={{ color: 'text.secondary', '&:hover': { color: 'error.main' } }}
                      >
                        <i className='ri-delete-bin-line' />
                      </IconButton>
                    </Box>
                    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 2 }}>
                      {history.slice(0, 10).map((exec, i) => {
                        const tone = EXEC_TONE[exec.status] || '#888780'
                        const took = exec.completed_at ? (Date.parse(exec.completed_at) - Date.parse(exec.started_at)) / 1000 : null
                        return (
                          <Box key={exec.id} sx={{ px: 1.5, py: 1, borderTop: i ? 1 : 0, borderColor: 'divider' }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                              <Box component='span' sx={{ fontSize: '0.7rem', fontWeight: 700, color: tone, bgcolor: alpha(tone, 0.12), px: 0.9, py: 0.15, borderRadius: 5 }}>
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
                            {exec.type === 'test' && (
                              <ExecutionScreenshots
                                executionId={exec.id}
                                vmNameMap={Object.fromEntries((selected.vms || []).map(v => [v.vm_id, v.vm_name]))}
                              />
                            )}
                          </Box>
                        )
                      })}
                    </Box>
                  </Box>
                )}
              </Box>
            </Box>

            {/* Actions keep their labels: these are the point of the screen and two of
                them are destructive enough that a bare pictogram would be a trap.
                MOAVI: 위험도별 색 — 페일오버 빨강, 테스트 페일오버 파랑, 정리 주황 */}
            <DialogActions sx={{ px: 2.5, pb: 2.5, pt: 1, gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {selectedOrphan ? (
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
                    onClick={() => { onFailback(selected.id); closeDrawer() }}
                  >
                    {t('siteRecovery.plans.openFailback')}
                  </Button>
                </>
              ) : (
                <>
                  <Button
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
                        onClick={() => { onEditPlan(selected.id); closeDrawer() }}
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
                    onClick={() => { onFailback(selected.id); closeDrawer() }}
                  >
                    {t('siteRecovery.plans.failback')}
                  </Button>
                  <Tooltip
                    title={selected.status === 'failed_over' || selected.status === 'partially_failed_over' ? t('siteRecovery.plans.failedOverTooltip') : t('siteRecovery.plans.testActiveTooltip')}
                    disableHoverListener={!(selected.active_test_execution_id || selected.status === 'executing' || selected.status === 'failed_over' || selected.status === 'partially_failed_over')}
                    arrow
                  >
                    <span>
                      <Button
                        variant='outlined' size='small' color='primary'
                        startIcon={<i className='ri-test-tube-line' />}
                        onClick={() => { onTestFailover(selected.id); closeDrawer() }}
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
                      onClick={() => { onCleanupTest(selected.id); closeDrawer() }}
                    >
                      {t('siteRecovery.failover.cleanup')}
                    </Button>
                  )}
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
                        onClick={() => { onFailover(selected.id); closeDrawer() }}
                        disabled={selected.status === 'failed_over' || selected.status === 'executing'}
                      >
                        {t('siteRecovery.plans.failover')}
                      </Button>
                    </span>
                  </Tooltip>
                </>
              )}
            </DialogActions>
          </>
        )}
      </Dialog>

      {/* Clear history confirmation */}
      <Dialog open={confirmClearHistory} onClose={() => setConfirmClearHistory(false)} maxWidth='sm' fullWidth>
        <DialogTitle>{t('siteRecovery.plans.clearHistory')}</DialogTitle>
        <DialogContent>
          <DialogContentText>{t('siteRecovery.plans.clearHistoryConfirm')}</DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirmClearHistory(false)}>{t('common.cancel')}</Button>
          <Button variant='contained' color='error' onClick={handleClearHistory}>
            {t('common.confirm')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
