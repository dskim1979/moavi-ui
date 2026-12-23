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

/** 'N MB/s' → 초당 바이트 (엔진이 남기는 글, 1 MB = 1 MiB) */
export function speedBps(v: unknown): number | null {
  const m = /([\d.]+)\s*(KB|MB|GB)\/s/i.exec(String(v ?? ''))
  if (!m) return null
  const n = Number(m[1]) * (m[2].toUpperCase() === 'GB' ? 1024 ** 3 : m[2].toUpperCase() === 'MB' ? 1024 ** 2 : 1024)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** 지금 복사 중인 회차 — 몇 % · 얼마 복사 · 얼마 남음 · 속도 · 남은 시간 (복사 중이 아니면 null) */
export function transferOf(j: any, running: boolean) {
  const step = String(j.currentStep ?? '')
  const full = j.status === 'full_copy'
  const delta = j.status === 'delta_sync' && /^delta_\d+$/.test(step)
  if (!running || (!full && !delta)) return null
  const total = Number(j.totalBytes ?? 0) || 0
  const done = Math.min(Number(j.bytesTransferred ?? 0) || 0, total || Infinity)
  const bps = speedBps(j.transferSpeed)
  const pct = total > 0 ? Math.min(99, Math.floor((done / total) * 100)) : (full ? Math.min(99, Number(j.progress) || 0) : null)
  const remaining = total > 0 ? Math.max(0, total - done) : null
  return {
    phase: (full ? 'full' : 'delta') as 'full' | 'delta',
    pct, doneBytes: total > 0 ? done : null, totalBytes: total || null, remainingBytes: remaining,
    bps, etaSec: remaining !== null && bps ? Math.round(remaining / bps) : null,
  }
}

export type ReplicaSummary = ReturnType<typeof replicaSummary>

export function replicaSummary(j: any, ko = true, rpoTargetSec?: number, running = false) {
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
    /** 일시 중지됨 (다음 예약 복제를 건너뜀) */
    paused: !!c.replicaPausedAt,
    nextRunAt: schedule && active && !c.replicaPausedAt && st.disks?.length ? new Date(nextReplicaRun(schedule, Date.now(), Number.isFinite(last) ? last : null)).toISOString() : null,
    rpo: rpoOf({ lastSyncAt, lastErrorAt: st.lastErrorAt ?? null, intervalSec, targetSec: rpoTargetSec }),
    rpoTargetSec: rpoTargetSec ?? null,
    intervalSec, failover: c.replicaFailover ?? null,
    /** VMware 기준으로 다시 보호한 때 (다시 보호가 실패했으면 status 가 failed) */
    reprotect: c.replicaReprotect ?? null,
    /** 복구 지점 (새 것이 앞) · 정책 · 앱 일관성 */
    points: (Array.isArray(st.points) ? st.points : []).map((p: any) => ({ id: String(p.id), at: String(p.at), quiesced: !!p.quiesced, method: String(p.method) })),
    pointPolicy: (c.replicaPoints ?? null) as { keep: number; dailyDays?: number } | null,
    quiesce: c.replicaQuiesce === true,
    /** Proxmox 쪽 VM(예비본 또는 장애 시 켠 VM)이 지워짐 — 사이트 복구 화면에서 뺌 */
    targetDeleted: !!c.replicaTargetDeleted,
    /** 지금 복사 중이면 진행 (몇 % · 복사한 양 · 남은 양 · 속도 · 남은 시간) */
    transfer: transferOf(j, running),
    /** 최근 복제 회차 (새것부터 12번) — 양 · 걸린 시간 · 평균 속도 */
    recent: (Array.isArray(st.history) ? st.history : []).slice(0, 12).map((h: any) => ({
      at: String(h.at), kind: h.kind as string, ok: !!h.ok, bytes: Number(h.bytes) || 0, durationSec: Number(h.durationSec) || 0,
      bps: h.ok && Number(h.durationSec) > 0 ? Math.round((Number(h.bytes) || 0) / Number(h.durationSec)) : null,
    })),
  }
}
