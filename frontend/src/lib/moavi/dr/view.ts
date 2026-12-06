// MOAVI 사이트 복구 · 다른 하이퍼바이저 보호 — 화면에 보낼 복제 요약 · 복구 시점(RPO) 판정
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/dr/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { describeReplicaSchedule, nextReplicaRun, parseReplicaSchedule, type ReplicaSchedule } from '@/lib/migration/warm/replica-schedule'

/** 예약대로라면 복제 사이 간격 (초) */
export function expectedIntervalSec(s: ReplicaSchedule | null, syncIntervalSec?: number | null): number {
  if (!s) return syncIntervalSec || 3600
  if (s.kind === 'every') return s.hours * 3600
  if (s.kind === 'daily') return Math.round(86400 / Math.max(1, s.times.length))
  return Math.round((7 * 86400) / Math.max(1, s.days.length))
}

/** 복구 시점 판정 — 마지막 성공 복제가 예약 간격 + 1시간(복제 시간 여유) 안이면 지킴. 그룹 정책의 목표(targetSec)가 있으면 그 안 */
export function rpoOf(a: { lastSyncAt: string | null; lastErrorAt: string | null; intervalSec: number; now?: number; targetSec?: number }): { ok: boolean; ageSec: number | null; reason: 'ok' | 'late' | 'error' | 'none' } {
  const now = a.now ?? Date.now()
  const last = Date.parse(a.lastSyncAt || '')
  if (!Number.isFinite(last)) return { ok: false, ageSec: null, reason: 'none' }
  const ageSec = Math.round((now - last) / 1000)
  const err = Date.parse(a.lastErrorAt || '')
  if (Number.isFinite(err) && err > last && ageSec > a.intervalSec) return { ok: false, ageSec, reason: 'error' }
  return ageSec <= (a.targetSec ?? a.intervalSec + 3600) ? { ok: true, ageSec, reason: 'ok' } : { ok: false, ageSec, reason: 'late' }
}

export type ReplicaSummary = ReturnType<typeof replicaSummary>

export function replicaSummary(j: any, ko = true, rpoTargetSec?: number) {
  const c = (j.config ?? {}) as Record<string, any>
  const st = c.replicaState ?? {}
  const schedule = parseReplicaSchedule(c.replicaSchedule)
  const active = !['completed', 'failed', 'cancelled'].includes(j.status)
  const lastSyncAt = st.lastSyncAt ?? st.firstCopyAt ?? null
  const intervalSec = expectedIntervalSec(schedule, c.syncIntervalSec)
  const last = Date.parse(String(lastSyncAt || ''))
  return {
    id: j.id as string, status: j.status as string, currentStep: j.currentStep as string | null, active,
    name: (j.sourceVmName || j.sourceVmId) as string, sourceConnectionId: j.sourceConnectionId as string, sourceVmId: j.sourceVmId as string,
    engine: (st.engine ?? 'vmware') as 'vmware' | 'xcpng',
    targetConnectionId: c.targetConnectionId as string, targetNode: c.targetNode as string, targetStorage: c.targetStorage as string,
    targetVmid: (j.targetVmid ?? st.targetVmid ?? null) as number | null,
    hasCopy: Array.isArray(st.disks) && st.disks.length > 0,
    diskBytes: Array.isArray(st.disks) ? st.disks.reduce((s: number, d: any) => s + (d.capacityBytes || 0), 0) : 0,
    storages: Array.isArray(st.disks) ? [...new Set(st.disks.map((d: any) => d.storage))] as string[] : [],
    lastSyncAt, lastError: st.lastError ?? null, lastErrorAt: st.lastErrorAt ?? null,
    schedule, scheduleText: schedule ? describeReplicaSchedule(schedule, ko) : null,
    nextRunAt: schedule && active && st.disks?.length ? new Date(nextReplicaRun(schedule, Date.now(), Number.isFinite(last) ? last : null)).toISOString() : null,
    rpo: rpoOf({ lastSyncAt, lastErrorAt: st.lastErrorAt ?? null, intervalSec, targetSec: rpoTargetSec }),
    rpoTargetSec: rpoTargetSec ?? null,
    intervalSec, failover: c.replicaFailover ?? null,
    /** Proxmox 쪽 VM(예비본 또는 장애 시 켠 VM)이 지워짐 — 사이트 복구 화면에서 뺌 */
    targetDeleted: !!c.replicaTargetDeleted,
  }
}
