// MOAVI Proxmox 로 복제 — 복제 작업 찾기 (?connId=&vmId= 이면 그 VMware VM 의 마지막 복제, 없으면 전체)
//  복제 = 웜 이관을 전환 없이 계속 (lib/migration/warm/replica.ts). 시작은 POST /api/v1/migrations { replica: true }
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/replicas/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'

import { getSessionPrisma } from '@/lib/tenant'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { migrateScope, scopedJobWhere } from '@/lib/migration/authorize'
import { isReplicaResumeScheduled, isReplicaRunning, replicaHoldsSource } from '@/lib/migration/warm/replica'
import { nextReplicaRun, parseReplicaSchedule } from '@/lib/migration/warm/replica-schedule'

export const runtime = 'nodejs'

/** 화면에 보낼 모양 (원본 VM 구성 같은 큰 것은 빼고) */
function replicaView(j: any) {
  const c = (j.config ?? {}) as Record<string, any>
  const st = c.replicaState ?? {}
  const schedule = parseReplicaSchedule(c.replicaSchedule)
  const last = Date.parse(String(st.lastSyncAt || ''))
  const active = !['completed', 'failed', 'cancelled'].includes(j.status)
  return {
    id: j.id, status: j.status, currentStep: j.currentStep, error: j.error, progress: j.progress,
    bytesTransferred: j.bytesTransferred != null ? Number(j.bytesTransferred) : null, totalBytes: j.totalBytes != null ? Number(j.totalBytes) : null, transferSpeed: j.transferSpeed ?? null,
    sourceConnectionId: j.sourceConnectionId, sourceVmId: j.sourceVmId, sourceVmName: j.sourceVmName,
    targetConnectionId: c.targetConnectionId, targetNode: c.targetNode, targetStorage: c.targetStorage, targetVmid: j.targetVmid ?? st.targetVmid ?? null,
    syncIntervalSec: c.syncIntervalSec ?? null, startedAt: j.startedAt, completedAt: j.completedAt,
    firstCopyAt: st.firstCopyAt ?? null, lastSyncAt: st.lastSyncAt ?? null, lastSyncBytes: st.lastSyncBytes ?? null, passes: st.passes ?? 0,
    lastError: st.lastError ?? null, lastErrorAt: st.lastErrorAt ?? null, hasCopy: Array.isArray(st.disks) && st.disks.length > 0,
    diskBytes: Array.isArray(st.disks) ? st.disks.reduce((s: number, d: any) => s + (d.capacityBytes || 0), 0) : Number(j.totalBytes ?? 0),
    schedule, nextRunAt: schedule && active && st.disks?.length ? new Date(nextReplicaRun(schedule, Date.now(), Number.isFinite(last) ? last : null)).toISOString() : null,
    startAt: c.replicaStartAt ?? null,
    points: (Array.isArray(st.points) ? st.points : []).map((p: any) => ({ id: String(p.id), at: String(p.at), quiesced: !!p.quiesced })),
    pointPolicy: c.replicaPoints ?? null, quiesce: c.replicaQuiesce === true,
    failover: c.replicaFailover ?? null, reprotect: c.replicaReprotect ?? null, engine: st.engine ?? 'vmware', sourceHeld: replicaHoldsSource(c), running: isReplicaRunning(j.id), retryScheduled: isReplicaResumeScheduled(j.id),
  }
}

export async function GET(req: Request) {
  const denied = await checkPermission(PERMISSIONS.VM_MIGRATE)
  if (denied) return denied
  const prisma = await getSessionPrisma()
  const url = new URL(req.url)
  const connId = url.searchParams.get('connId'), vmId = url.searchParams.get('vmId')
  const rows = await prisma.migrationJob.findMany({
    where: scopedJobWhere({ ...(connId && { sourceConnectionId: connId }), ...(vmId && { sourceVmId: vmId }) }, await migrateScope()) as any,
    orderBy: { startedAt: 'desc' },
    take: connId && vmId ? 20 : 300,
  })
  const replicas = rows.filter(r => (r.config as any)?.replica === true).map(replicaView)
  // MOAVI: 한 VM 의 복제 탭 — 끝낸 복제(복제 끝내기 · 예비본 VM 삭제)는 보이지 않고 새로 복제할 수 있게
  // (장애 전환으로 켠 Proxmox VM 을 지운 것도 — replicaTargetDeleted)
  const latest = rows.find(r => (r.config as any)?.replica === true) as any
  if (connId && vmId) return NextResponse.json({ data: latest && latest.status !== 'cancelled' && !(latest.config as any)?.replicaTargetDeleted ? replicas[0] : null })
  return NextResponse.json({ data: replicas })
}
