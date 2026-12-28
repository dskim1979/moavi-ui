'use client'

// MOAVI 이관·복제 현황 — 인벤토리 'MOAVI > 이관·복제 현황' 화면의 위쪽
//  요약 숫자(보호 중인 복제 · 진행 중 이관 · 확인 필요 · 최근 7일 완료) → Proxmox 복제 표(복구 시점 막대) → 진행 중 이관(단계 칸) → 최근 기록(걸러 보기)
//  해결된 지난 실패(같은 VM 이 그 뒤 성공)는 확인 필요·기록에서 뺌. 줄을 누르면 그 작업(복제는 VM 의 복제 탭)으로
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState } from 'react'

import { Box, Button, Chip, LinearProgress, Stack, Typography } from '@mui/material'

import { Features, useLicense } from '@/contexts/LicenseContext'
import { migrationJobInventoryUrl, requestOpenMigrationJob } from '@/lib/migration/migrationJobOpen'
import { describeReplicaSchedule, type ReplicaSchedule } from '@/lib/migration/warm/replica-schedule'

import { useKo } from './MoaviVmwareParts'
import { replicaPhase, REPLICA_GREEN, useReplicaMap, type Replica } from './MoaviVmwareReplica'
import { fmtBytes, HV_META, type HvKind } from './vmwareModel'

export type StatusJob = {
  id: string; status: string; currentStep?: string | null; progress?: number | null; error?: string | null
  sourceVmName?: string | null; sourceVmId?: string | null; sourceConnectionId?: string | null
  targetNode?: string | null; targetVmid?: number | null; startedAt?: string | null; completedAt?: string | null
  transferSpeed?: string | null; bytesTransferred?: number | null; totalBytes?: number | null
  config?: Record<string, any> | null
}
type Hv = { id: string; name: string; type: string; vms?: unknown[] }

const WARM = new Set(['planning', 'enabling_cbt', 'preparing_disks', 'full_copy', 'delta_sync', 'awaiting_cutover', 'cutover', 'verify'])
const ACTIVE = new Set([...WARM, 'pending', 'preflight', 'creating_vm', 'transferring', 'configuring', 'converting_disks'])
const DONE = new Set(['completed', 'failed', 'cancelled'])

const TXT = {
  ko: {
    title: '이관·복제 현황', sources: (n: number, v: number) => `원본 ${n}곳 · VM ${v}대`,
    kProtect: '보호 중인 복제', kActive: '진행 중 이관', kAttention: '확인 필요', kDone: '최근 7일 완료',
    kProtectSub: (late: number) => (late ? `${late}개 예약보다 늦음` : '모두 예약대로'), kActiveSub: (s: string) => s || '없음',
    kAttentionSub: (r: number, m: number) => [r && `복제 ${r}`, m && `이관 실패 ${m}`].filter(Boolean).join(' · ') || '없음',
    kDoneSub: (m: number, c: number) => `이관 ${m} · 전환 ${c}`,
    repTitle: 'Proxmox 복제', repHint: '원본은 그대로, Proxmox 에 예비본', repNone: '복제 중인 VM 이 없습니다. VM 을 오른쪽 클릭 → Proxmox 로 복제', repLocked: 'Proxmox 로 복제(원본을 그대로 두고 예비본·장애 시 켜기)는 Enterprise 기능입니다.',
    cVm: 'VM', cTarget: '대상', cState: '상태', cRpo: '복구 시점 (마지막 복제)', cNext: '다음',
    never: '아직 없음', ago: (s: string) => `${s} 전`, after: (s: string) => `${s} 뒤`, now: '지금',
    st: { waiting: '첫 복제 대기', first: '첫 복제 중', protect: '보호 중', retry: '다시 시도 대기', failing: '장애 시 켜는 중', cutover: '이관 전환 중', syncing: '복제 중' } as Record<string, string>,
    migTitle: '진행 중 이관', migNone: '진행 중인 이관이 없습니다',
    warmStages: ['준비', '전체 복사', '차이 복사', '전환', '확인'], coldStages: ['준비', '디스크 복사', '변환', '켜기·확인'],
    warm: '웜 이관', cold: '오프라인 이관', left: (s: string) => `남은 약 ${s}`,
    recTitle: '최근 기록', fAll: '전체', fMig: '이관', fRep: '복제', fFail: '실패', recNone: '기록이 없습니다', more: (n: number) => `${n}개 더 보기`,
    repFull: (g: string) => `복제 첫 전체${g ? ` ${g}` : ''}`, repEnd: '복제 끝냄', failover: '장애 시 Proxmox 에서 켬', cutoverDone: '복제 → 이관 전환',
    migDone: (t: string) => t, cancelled: '취소됨',
  },
  en: {
    title: 'Migrations and replicas', sources: (n: number, v: number) => `${n} sources · ${v} VMs`,
    kProtect: 'Protected replicas', kActive: 'Migrations running', kAttention: 'Needs attention', kDone: 'Done in 7 days',
    kProtectSub: (late: number) => (late ? `${late} behind schedule` : 'All on schedule'), kActiveSub: (s: string) => s || 'None',
    kAttentionSub: (r: number, m: number) => [r && `${r} replica`, m && `${m} failed`].filter(Boolean).join(' · ') || 'None',
    kDoneSub: (m: number, c: number) => `${m} migrated · ${c} cut over`,
    repTitle: 'Replicas to Proxmox', repHint: 'Source keeps running, standby copy on Proxmox', repNone: 'No replicas. Right-click a VM → Replicate to Proxmox', repLocked: 'Replication to Proxmox (standby copy with failover) is an Enterprise feature.',
    cVm: 'VM', cTarget: 'Target', cState: 'State', cRpo: 'Recovery point (last sync)', cNext: 'Next',
    never: 'none yet', ago: (s: string) => `${s} ago`, after: (s: string) => `in ${s}`, now: 'now',
    st: { waiting: 'Waiting for first run', first: 'First copy', protect: 'Protected', retry: 'Retry pending', failing: 'Failing over', cutover: 'Cutting over', syncing: 'Syncing' } as Record<string, string>,
    migTitle: 'Migrations running', migNone: 'No migration is running',
    warmStages: ['Prepare', 'Full copy', 'Delta', 'Cutover', 'Verify'], coldStages: ['Prepare', 'Disk copy', 'Convert', 'Boot and verify'],
    warm: 'warm', cold: 'offline', left: (s: string) => `about ${s} left`,
    recTitle: 'Recent', fAll: 'All', fMig: 'Migrations', fRep: 'Replicas', fFail: 'Failed', recNone: 'Nothing yet', more: (n: number) => `Show ${n} more`,
    repFull: (g: string) => `Replica first copy${g ? ` ${g}` : ''}`, repEnd: 'Replica ended', failover: 'Failed over to Proxmox', cutoverDone: 'Replica cut over',
    migDone: (t: string) => t, cancelled: 'Cancelled',
  },
}

function span(ms: number, ko: boolean) {
  const m = Math.max(0, Math.round(ms / 60000))
  if (m < 1) return ko ? '1분 미만' : '<1 min'
  if (m < 60) return ko ? `${m}분` : `${m} min`
  const h = Math.floor(m / 60)
  if (h < 48) return ko ? `${h}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${h} h${m % 60 ? ` ${m % 60} min` : ''}`
  return ko ? `${Math.floor(h / 24)}일 ${h % 24}시간` : `${Math.floor(h / 24)} d ${h % 24} h`
}

/** 예약 한 주기 (ms) — 복구 시점 막대의 기준 */
export function schedulePeriodMs(s: ReplicaSchedule | null | undefined): number {
  if (!s) return 86_400_000
  if (s.kind === 'every') return s.hours * 3_600_000
  if (s.kind === 'daily') return 86_400_000 / Math.max(1, s.times.length)
  return (7 * 86_400_000) / Math.max(1, s.days.length)
}

/** 복구 시점 막대: 마지막 복제에서 한 주기 대비 얼마나 지났나 → 채움·색 */
export function rpoBar(r: Pick<Replica, 'lastSyncAt' | 'lastError' | 'schedule'>, now = Date.now()): { pct: number; tone: 'ok' | 'warn' | 'bad' | 'none' } {
  const last = Date.parse(String(r.lastSyncAt || ''))
  if (!Number.isFinite(last)) return { pct: 0, tone: 'none' }
  const ratio = (now - last) / schedulePeriodMs(r.schedule)
  const tone = r.lastError || ratio > 1.5 ? 'bad' : ratio > 1 ? 'warn' : 'ok'
  return { pct: Math.max(3, Math.min(100, Math.round(ratio * 100))), tone }
}

/** 복제 줄의 상태 — 패스가 실제로 도는 중이면 '복제 중 N%' */
export function replicaState(r: Replica): { key: string; color: string; pct: number | null } {
  const ph = replicaPhase(r)
  const copying = r.hasCopy && (r.status === 'full_copy' || (r.status === 'delta_sync' && /^delta_\d+$/.test(r.currentStep ?? '') && r.running))
  if (ph.key === 'protect' && copying) {
    const pct = r.totalBytes && r.bytesTransferred != null ? Math.min(99, Math.round((r.bytesTransferred / r.totalBytes) * 100)) : null
    return { key: 'syncing', color: '#1668E3', pct }
  }
  return { key: ph.key, color: ph.color, pct: ph.key === 'first' ? r.progress ?? 0 : null }
}

/** 이관 단계 칸: 지금 몇 번째 칸인가 */
export function migrationStage(j: Pick<StatusJob, 'status' | 'currentStep'>): { warm: boolean; index: number } {
  const warm = WARM.has(j.status)
  if (warm) {
    const i = j.status === 'full_copy' ? 1 : j.status === 'delta_sync' || j.status === 'awaiting_cutover' ? 2 : j.status === 'cutover' ? 3 : j.status === 'verify' ? 4 : 0
    return { warm, index: i }
  }
  const i = j.status === 'transferring' ? 1 : j.status === 'configuring' || j.status === 'converting_disks' ? 2 : 0
  return { warm, index: i }
}

const vmKey = (j: { sourceConnectionId?: string | null; sourceVmId?: string | null; sourceVmName?: string | null }) => `${j.sourceConnectionId ?? ''}|${j.sourceVmId ?? j.sourceVmName ?? ''}`

/** 해결된 실패 — 같은 VM 이 그 뒤에 이관을 마쳤거나 복제가 성공함 */
export function resolvedFailures(jobs: StatusJob[], replicas: Map<string, Replica>): Set<string> {
  const okAt = new Map<string, number>()
  const bump = (k: string, t: number) => { if (Number.isFinite(t) && t > (okAt.get(k) ?? 0)) okAt.set(k, t) }
  for (const j of jobs) {
    if (j.status === 'completed') bump(vmKey(j), Date.parse(String(j.completedAt || j.startedAt || '')))
    const r = replicas.get(j.id)
    if (r?.lastSyncAt) bump(vmKey(j), Date.parse(r.lastSyncAt))
  }
  const out = new Set<string>()
  for (const j of jobs) {
    if (j.status !== 'failed') continue
    const at = Date.parse(String(j.completedAt || j.startedAt || ''))
    if ((okAt.get(vmKey(j)) ?? 0) > at) out.add(j.id)
  }
  return out
}

function openJob(j: StatusJob) {
  if (!requestOpenMigrationJob(j.id)) window.location.href = migrationJobInventoryUrl(j.id, j.sourceConnectionId)
}

const TONE = { ok: REPLICA_GREEN, warn: '#EF9F27', bad: '#E24B4A', none: 'transparent' }

function Kpi({ label, value, sub, color }: { label: string; value: number; sub: string; color?: string }) {
  return (
    <Box sx={{ flex: 1, minWidth: 140, bgcolor: 'action.hover', borderRadius: 2, px: 1.5, py: 1.25 }}>
      <Typography variant='caption' sx={{ color: 'text.secondary' }}>{label}</Typography>
      <Typography sx={{ fontSize: 22, fontWeight: 700, lineHeight: 1.3, color: value ? color : 'text.primary' }}>{value}</Typography>
      <Typography variant='caption' sx={{ color: 'text.disabled', fontSize: 11 }}>{sub}</Typography>
    </Box>
  )
}

function HvIcon({ type }: { type?: string }) {
  const meta = type && type in HV_META ? HV_META[type as HvKind] : null
  return meta ? <img src={meta.logo} alt='' width={14} height={14} style={{ flexShrink: 0 }} /> : <i className='ri-server-line' style={{ fontSize: 14, opacity: 0.6 }} />
}

const pill = (label: string, color: string) => (
  <Box component='span' sx={{ fontSize: 11.5, fontWeight: 600, px: 1, py: 0.25, borderRadius: 1, bgcolor: `${color}1F`, color, whiteSpace: 'nowrap' }}>{label}</Box>
)

const GRID = { display: 'grid', gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1.2fr) minmax(0,0.9fr) minmax(0,1.3fr) minmax(0,0.8fr)', gap: 1, alignItems: 'center' }

export default function MoaviMigrationStatus({ jobs, hypervisors }: { jobs: StatusJob[]; hypervisors: Hv[] }) {
  const ko = useKo()
  const L = TXT[ko ? 'ko' : 'en']
  const { hasFeature, loading: licLoading } = useLicense()
  const repLicensed = licLoading || hasFeature(Features.MOAVI_REPLICA)
  const now = Date.now()
  const typeOf = useMemo(() => new Map(hypervisors.map(h => [h.id, h.type])), [hypervisors])
  const replicaJobs = jobs.filter(j => j.config?.replica === true)
  const replicas = useReplicaMap(replicaJobs.length > 0)
  const resolved = useMemo(() => resolvedFailures(jobs, replicas), [jobs, replicas])
  const [filter, setFilter] = useState<'all' | 'mig' | 'rep' | 'fail'>('all')
  const [shown, setShown] = useState(8)

  // 복제 표: VM 마다 가장 최근의 살아 있는 복제
  const activeReps = replicaJobs
    .filter(j => !DONE.has(j.status))
    .map(j => ({ j, r: replicas.get(j.id) }))
    .filter((x): x is { j: StatusJob; r: Replica } => !!x.r)
  const migrations = jobs.filter(j => j.config?.replica !== true && ACTIVE.has(j.status))

  const late = activeReps.filter(({ r }) => rpoBar(r, now).tone !== 'ok' && r.hasCopy).length
  const repAttention = activeReps.filter(({ r }) => ['retry'].includes(replicaPhase(r).key)).length
    + replicaJobs.filter(j => j.status === 'failed' && !resolved.has(j.id) && j.config?.replica === true).length
  const migFailed = jobs.filter(j => j.config?.replica !== true && j.status === 'failed' && !resolved.has(j.id) && now - Date.parse(String(j.completedAt || j.startedAt || '')) < 7 * 86_400_000).length
  const week = jobs.filter(j => j.status === 'completed' && now - Date.parse(String(j.completedAt || '')) < 7 * 86_400_000)
  const doneMig = week.filter(j => j.config?.replica !== true).length
  const doneCut = week.filter(j => j.config?.replica === true).length
  const stageNow = migrations[0] ? (migrationStage(migrations[0]).warm ? L.warmStages : L.coldStages)[migrationStage(migrations[0]).index] : ''

  const records = jobs.filter(j => DONE.has(j.status) || (j.config?.replica === true && replicas.get(j.id)?.lastSyncAt))
    .filter(j => !resolved.has(j.id))
    .filter(j => filter === 'all' || (filter === 'rep' ? j.config?.replica === true : filter === 'mig' ? j.config?.replica !== true : j.status === 'failed'))

  return (
    <Box data-testid='moavi-migration-status'>
      <Stack direction='row' alignItems='center' spacing={1} sx={{ mb: 1.5 }}>
        <Typography variant='h6' fontWeight={600}>{L.title}</Typography>
        <Typography variant='body2' sx={{ color: 'text.secondary' }}>{L.sources(hypervisors.length, hypervisors.reduce((s, h) => s + (h.vms?.length ?? 0), 0))}</Typography>
      </Stack>

      <Stack direction='row' spacing={1.25} sx={{ mb: 2.5, flexWrap: 'wrap', rowGap: 1.25 }}>
        <Kpi label={L.kProtect} value={activeReps.length} sub={L.kProtectSub(late)} color={REPLICA_GREEN} />
        <Kpi label={L.kActive} value={migrations.length} sub={L.kActiveSub(stageNow)} color='#1668E3' />
        <Kpi label={L.kAttention} value={repAttention + migFailed} sub={L.kAttentionSub(repAttention, migFailed)} color='#E24B4A' />
        <Kpi label={L.kDone} value={doneMig + doneCut} sub={L.kDoneSub(doneMig, doneCut)} />
      </Stack>

      {/* Proxmox 복제 */}
      <Stack direction='row' alignItems='baseline' spacing={1} sx={{ mb: 0.75 }}>
        <Typography variant='subtitle2' fontWeight={600}>{L.repTitle}</Typography>
        <Typography variant='caption' sx={{ color: 'text.secondary' }}>{L.repHint}</Typography>
      </Stack>
      <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 2, overflow: 'hidden', mb: 2.5 }}>
        {activeReps.length === 0 ? (
          <Typography variant='body2' sx={{ color: 'text.secondary', px: 1.5, py: 1.5 }}>{repLicensed ? L.repNone : L.repLocked}</Typography>
        ) : (
          <>
            <Box sx={{ ...GRID, px: 1.5, py: 0.75, bgcolor: 'action.hover' }}>
              {[L.cVm, L.cTarget, L.cState, L.cRpo, L.cNext].map(h => <Typography key={h} variant='caption' sx={{ color: 'text.secondary' }}>{h}</Typography>)}
            </Box>
            {activeReps.map(({ j, r }) => {
              const st = replicaState(r)
              const bar = rpoBar(r, now)
              const next = r.nextRunAt ? Date.parse(r.nextRunAt) - now : null
              return (
                <Box key={j.id} data-testid={`moavi-rep-row-${j.id}`} onClick={() => openJob(j)} sx={{ ...GRID, px: 1.5, py: 1, borderTop: 1, borderColor: 'divider', cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' } }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Stack direction='row' spacing={0.75} alignItems='center'><HvIcon type={typeOf.get(j.sourceConnectionId ?? '')} /><Typography variant='body2' noWrap fontWeight={600}>{j.sourceVmName || j.sourceVmId}</Typography></Stack>
                    <Typography variant='caption' noWrap component='div' sx={{ color: r.lastError ? 'error.main' : 'text.disabled', fontSize: 11 }}>
                      {r.lastError ? r.lastError.slice(0, 90) : r.schedule ? describeReplicaSchedule(r.schedule, ko) : ''}
                    </Typography>
                  </Box>
                  <Typography variant='body2' noWrap>{r.targetNode} · VM {r.targetVmid ?? '-'}</Typography>
                  <Box>{pill(`${L.st[st.key] ?? st.key}${st.pct != null ? ` ${st.pct}%` : ''}`, st.color)}</Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant='body2' noWrap>{r.lastSyncAt ? L.ago(span(now - Date.parse(r.lastSyncAt), ko)) : L.never}</Typography>
                    {st.key === 'first' ? (
                      <LinearProgress variant='determinate' value={st.pct ?? 0} sx={{ height: 4, borderRadius: 2, mt: 0.5 }} />
                    ) : (
                      <Box sx={{ height: 4, borderRadius: 2, bgcolor: 'action.hover', mt: 0.5 }}><Box sx={{ width: `${bar.pct}%`, height: 4, borderRadius: 2, bgcolor: TONE[bar.tone] }} /></Box>
                    )}
                  </Box>
                  <Typography variant='body2' noWrap sx={{ color: 'text.secondary' }}>{next == null ? '-' : next <= 60_000 ? L.now : L.after(span(next, ko))}</Typography>
                </Box>
              )
            })}
          </>
        )}
      </Box>

      {/* 진행 중 이관 */}
      <Typography variant='subtitle2' fontWeight={600} sx={{ mb: 0.75 }}>{L.migTitle}</Typography>
      <Stack spacing={1} sx={{ mb: 2.5 }}>
        {migrations.length === 0 && <Typography variant='body2' sx={{ color: 'text.secondary', border: 1, borderColor: 'divider', borderRadius: 2, px: 1.5, py: 1.5 }}>{L.migNone}</Typography>}
        {migrations.map(j => {
          const sg = migrationStage(j)
          const stages = sg.warm ? L.warmStages : L.coldStages
          const kind = typeOf.get(j.sourceConnectionId ?? '')
          const bytes = j.totalBytes ? `${fmtBytes(j.bytesTransferred ?? 0)} / ${fmtBytes(j.totalBytes)}` : ''
          return (
            <Box key={j.id} data-testid={`moavi-mig-row-${j.id}`} onClick={() => openJob(j)} sx={{ border: 1, borderColor: 'divider', borderRadius: 2, px: 1.5, py: 1.25, cursor: 'pointer', '&:hover': { borderColor: 'primary.main' } }}>
              <Stack direction='row' alignItems='center' spacing={1}>
                <HvIcon type={kind} />
                <Typography variant='body2' fontWeight={600} noWrap>{j.sourceVmName || j.sourceVmId}</Typography>
                <Typography variant='caption' noWrap sx={{ color: 'text.secondary' }}>
                  {kind && kind in HV_META ? HV_META[kind as HvKind].title : ''} → {j.targetNode}{j.targetVmid ? ` · VM ${j.targetVmid}` : ''} · {sg.warm ? L.warm : L.cold}
                </Typography>
                <Box sx={{ flex: 1 }} />
                <Typography variant='caption' noWrap sx={{ color: 'text.secondary' }}>{[j.transferSpeed, bytes].filter(Boolean).join(' · ')}</Typography>
              </Stack>
              <Stack direction='row' spacing={0.5} sx={{ mt: 1 }}>
                {stages.map((s, i) => {
                  const done = i < sg.index, cur = i === sg.index
                  return (
                    <Box key={s} sx={{ flex: 1, textAlign: 'center', fontSize: 11, py: 0.5, borderRadius: 1,
                      bgcolor: done ? `${REPLICA_GREEN}1F` : cur ? '#1668E31F' : 'action.hover',
                      color: done ? REPLICA_GREEN : cur ? 'var(--mui-palette-primary-main)' : 'text.disabled', fontWeight: cur ? 700 : 400 }}>
                      {s}{cur && j.progress != null ? ` ${j.progress}%` : ''}
                    </Box>
                  )
                })}
              </Stack>
            </Box>
          )
        })}
      </Stack>

      {/* 최근 기록 */}
      <Stack direction='row' alignItems='center' spacing={0.5} sx={{ mb: 0.75 }}>
        <Typography variant='subtitle2' fontWeight={600}>{L.recTitle}</Typography>
        <Box sx={{ flex: 1 }} />
        {(['all', 'mig', 'rep', 'fail'] as const).map(f => (
          <Chip key={f} size='small' label={{ all: L.fAll, mig: L.fMig, rep: L.fRep, fail: L.fFail }[f]} onClick={() => { setFilter(f); setShown(8) }}
            variant={filter === f ? 'filled' : 'outlined'} sx={{ height: 22, fontSize: 11.5, border: filter === f ? undefined : 'none' }} data-testid={`moavi-rec-filter-${f}`} />
        ))}
      </Stack>
      <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 2, overflow: 'hidden' }}>
        {records.length === 0 && <Typography variant='body2' sx={{ color: 'text.secondary', px: 1.5, py: 1.5 }}>{L.recNone}</Typography>}
        {records.slice(0, shown).map((j, i) => {
          const rep = j.config?.replica === true
          const r = replicas.get(j.id)
          const ok = j.status !== 'failed' && j.status !== 'cancelled'
          const at = rep && !DONE.has(j.status) ? r?.lastSyncAt : j.completedAt || j.startedAt
          const dur = j.startedAt && j.completedAt ? Math.round((Date.parse(j.completedAt) - Date.parse(j.startedAt)) / 1000) : null
          const what = j.status === 'failed' ? (j.error || '').slice(0, 100)
            : j.status === 'cancelled' ? (rep ? L.repEnd : L.cancelled)
            : rep && j.status === 'completed' ? (j.currentStep === 'failover' ? L.failover : L.cutoverDone)
            : rep ? L.repFull(r?.lastSyncBytes ? fmtBytes(r.lastSyncBytes) : '')
            : `${typeOf.get(j.sourceConnectionId ?? '') && (typeOf.get(j.sourceConnectionId ?? '')! in HV_META) ? HV_META[typeOf.get(j.sourceConnectionId ?? '') as HvKind].title : ''} → ${j.targetNode}${j.targetVmid ? ` · VM ${j.targetVmid}` : ''}`
          return (
            <Stack key={j.id} direction='row' alignItems='center' spacing={1.25} onClick={() => openJob(j)} data-testid={`moavi-rec-row-${j.id}`}
              sx={{ px: 1.5, py: 0.9, borderTop: i ? 1 : 0, borderColor: 'divider', cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' } }}>
              <i className={ok ? 'ri-check-line' : j.status === 'cancelled' ? 'ri-close-line' : 'ri-error-warning-line'} style={{ fontSize: 16, color: ok ? REPLICA_GREEN : j.status === 'cancelled' ? 'var(--mui-palette-text-disabled)' : 'var(--mui-palette-error-main)' }} />
              <Typography variant='body2' noWrap sx={{ minWidth: 120, maxWidth: 220 }}>{j.sourceVmName || j.sourceVmId}</Typography>
              <Typography variant='body2' noWrap sx={{ color: j.status === 'failed' ? 'error.main' : 'text.secondary', flex: 1, minWidth: 0 }}>{what}</Typography>
              <Typography variant='caption' noWrap sx={{ color: 'text.disabled' }}>
                {[dur != null && !rep ? span(dur * 1000, ko) : '', at ? new Date(at).toLocaleString(ko ? 'ko-KR' : 'en-US', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''].filter(Boolean).join(' · ')}
              </Typography>
            </Stack>
          )
        })}
      </Box>
      {records.length > shown && (
        <Button size='small' onClick={() => setShown(s => s + 20)} sx={{ mt: 0.75 }}>{L.more(Math.min(20, records.length - shown))}</Button>
      )}
    </Box>
  )
}
