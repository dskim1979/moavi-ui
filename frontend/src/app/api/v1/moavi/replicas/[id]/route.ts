// MOAVI Proxmox 로 복제 — 작업 하나 다루기
//  syncNow: 지금 복제 · schedule: 예약 바꾸기 · failover: 장애 시 Proxmox 에서 켜기(원본에 손대지 않음) · cutover: 이관으로 전환(원본 끄고 마지막 차이까지) · end: 복제 끝내기 · releaseSource: 장애 전환 뒤 원본 기준 스냅샷 풀기 · reprotect: 장애 전환 뒤 VMware 기준으로 다시 보호 (DR VM 을 지우고 처음부터 복제)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/replicas/[id]/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { after, NextResponse } from 'next/server'
import { withAudit } from '@/lib/audit/withAudit'
import { getServerSession } from 'next-auth'

import { authOptions } from '@/lib/auth/config'

import { getCurrentTenantId, getSessionPrisma } from '@/lib/tenant'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { hasServerFeature } from '@/lib/auth/requireEnterprise'
import { Features } from '@/lib/license/features'
import { auditResource } from '@/lib/audit'
import { migrateScope, scopedJobWhere } from '@/lib/migration/authorize'
import { cancelWarmMigrationJob, requestCancelRemovesTarget } from '@/lib/migration/warm/warm-pipeline'
import { requestJobCutover } from '@/lib/migration/warm/request-cutover'
import { parseReplicaSchedule } from '@/lib/migration/warm/replica-schedule'
import { cancelScheduledReplicaResume, hasReplicaCopy, isReplicaRunning, releaseReplicaSource, replicaHoldsSource, removeReplicaTarget, resumeReplicaJob, runReplicaFailover } from '@/lib/migration/warm/replica'

export const runtime = 'nodejs'

const ACTIVE = new Set(['pending', 'planning', 'enabling_cbt', 'preparing_disks', 'full_copy', 'delta_sync', 'awaiting_cutover'])

async function handlePost(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await checkPermission(PERMISSIONS.VM_MIGRATE)
  if (denied) return denied
  const { id } = await params
  const prisma = await getSessionPrisma()
  const tenantId = await getCurrentTenantId()
  const job = await prisma.migrationJob.findFirst({ where: scopedJobWhere({ id }, await migrateScope()) as any })
  const c = (job?.config ?? {}) as Record<string, any>
  if (!job || c.replica !== true) return NextResponse.json({ error: 'Replica not found' }, { status: 404 })
  const body = (await req.json().catch(() => ({}))) as { action?: string; networkDown?: boolean; removeTarget?: boolean; schedule?: unknown; pointId?: string; confirm?: string }
  // MOAVI: 장애 전환은 원본에 손대지 않으므로 XCP-ng 원본 풀에 기준 스냅샷·CBT 가 남음 — 원본이 살아난 뒤 여기서 풂 (Proxmox 쪽 VM 은 이제 운영이라 건드리지 않음)
  if (body.action === 'releaseSource') {
    if (job.status !== 'completed' || !c.replicaFailover) return NextResponse.json({ error: 'Only a replica that was failed over can release its source' }, { status: 409 })
    if (!replicaHoldsSource(c)) return NextResponse.json({ data: { state: 'released' } })
    const ok = await releaseReplicaSource(id, tenantId)
    await auditResource('delete' as any, 'migration', 'replica', id, job.sourceVmName || job.sourceVmId, { action: 'releaseSource', what: 'release source snapshot after failover', ok }).catch(() => {})
    return ok ? NextResponse.json({ data: { state: 'released' } }) : NextResponse.json({ error: 'The source pool was not reached or the snapshot was not removed — see the replica log' }, { status: 502 })
  }
  // MOAVI: 장애 전환의 짝 — VMware 원본이 살아 있으면 DR 에서 켠 VM 을 지우고 VMware 에서 처음부터 다시 복제 (DR 에서 바뀐 내용은 버림)
  if (body.action === 'reprotect') {
    const name = job.sourceVmName || job.sourceVmId
    if (String(body.confirm ?? '') !== name) return NextResponse.json({ error: 'Type the VM name to confirm' }, { status: 400 })
    if (!(await hasServerFeature(Features.MOAVI_REPLICA))) return NextResponse.json({ error: 'Replication to Proxmox needs an Enterprise license', feature: Features.MOAVI_REPLICA }, { status: 403 })
    const { reprotectPreflight, reprotectInBackground } = await import('@/lib/moavi/dr/reprotect')
    const why = await reprotectPreflight(prisma, job)
    if (why) return NextResponse.json({ error: why }, { status: 409 })
    const session = await getServerSession(authOptions).catch(() => null)
    const by = String((session?.user as any)?.name || session?.user?.email || '') || null
    reprotectInBackground(tenantId, [id], by)
    await auditResource('start' as any, 'migration', 'replica', id, name, { action: 'reprotect', what: 'protect again from VMware (DR VM removed, full copy)', targetVmid: job.targetVmid }).catch(() => {})
    return NextResponse.json({ data: { state: 'started' } })
  }
  if (!ACTIVE.has(job.status)) return NextResponse.json({ error: `The replica is ${job.status}` }, { status: 409 })
  // MOAVI: 복제는 Enterprise 이상 (moavi_replica) — 라이선스가 내려가도 '복제 끝내기' 는 됨 (원본·예비본 정리)
  //  '이관으로 전환' 은 서비스를 옮기는 것이라 이관 라이선스(Standard 이상)로도 됨
  const need = body.action === 'cutover' ? Features.VMWARE_MIGRATION : Features.MOAVI_REPLICA
  if (body.action !== 'end' && !(await hasServerFeature(need))) {
    return NextResponse.json({ error: need === Features.MOAVI_REPLICA ? 'Replication to Proxmox needs an Enterprise license' : 'Migration to Proxmox needs a Standard or higher license', feature: need }, { status: 403 })
  }
  const running = isReplicaRunning(id)
  const audit = (action: string, details: Record<string, unknown> = {}) =>
    auditResource(action as any, 'migration', 'replica', id, job.sourceVmName || job.sourceVmId, { action, ...details }).catch(() => {})

  switch (body.action) {
    case 'syncNow': {
      // 첫 복제를 예약 시각까지 기다리는 중이면 '지금 복제' 로 바로 시작
      if (!hasReplicaCopy(c) && !c.replicaStartAt) return NextResponse.json({ error: 'The first copy is still running' }, { status: 409 })
      await prisma.migrationJob.update({ where: { id }, data: { config: { ...c, replicaSyncNowAt: new Date().toISOString() } } })
      if (!running) { cancelScheduledReplicaResume(id); await resumeReplicaJob(id, tenantId) }
      await audit('update', { what: 'sync now' })
      return NextResponse.json({ data: { state: running ? 'requested' : 'started' } })
    }
    // MOAVI: 일시 중지 · 재개 — 다음 예약 복제를 건너뜀 (지금 복사 중인 회차는 끝까지, '지금 복제' 는 멈춘 채로도 됨)
    case 'pause': {
      if (c.replicaPausedAt) return NextResponse.json({ data: { state: 'paused' } })
      await prisma.migrationJob.update({ where: { id }, data: { config: { ...c, replicaPausedAt: new Date().toISOString() } } })
      await audit('suspend', { what: 'pause replica' })
      return NextResponse.json({ data: { state: 'paused' } })
    }
    case 'resume': {
      if (!c.replicaPausedAt) return NextResponse.json({ data: { state: 'resumed' } })
      const { replicaPausedAt: _p, ...rest } = c
      await prisma.migrationJob.update({ where: { id }, data: { config: rest } })
      await audit('resume', { what: 'resume replica' })
      return NextResponse.json({ data: { state: 'resumed' } })
    }
    case 'failover': {
      if (!hasReplicaCopy(c)) return NextResponse.json({ error: 'No finished copy to start yet' }, { status: 409 })
      const networkDown = body.networkDown !== false
      // 복구 지점 (없으면 마지막 복제본)
      const pointId = typeof body.pointId === 'string' && body.pointId ? body.pointId : null
      if (pointId && !(c.replicaState?.points ?? []).some((p: any) => p.id === pointId)) return NextResponse.json({ error: 'Recovery point not found' }, { status: 404 })
      await prisma.migrationJob.update({ where: { id }, data: { config: { ...c, replicaFailover: { at: new Date().toISOString(), networkDown, ...(pointId && { pointId }) } } } })
      if (running) {
        // 돌고 있는 복제는 '전환' 신호로 멈추고, 파이프라인이 replicaFailover 를 보고 원본 없이 켬
        await requestJobCutover(prisma as any, id)
      } else {
        cancelScheduledReplicaResume(id)
        after(() => runReplicaFailover({ jobId: id, tenantId, options: { networkDown, pointId } }).catch(err => console.error('[replica] failover', id, err)))
      }
      await audit('start', { what: 'failover', networkDown, ...(pointId && { recoveryPoint: pointId }) })
      return NextResponse.json({ data: { state: 'started' } })
    }
    case 'cutover': {
      if (!hasReplicaCopy(c)) return NextResponse.json({ error: 'The first copy is still running' }, { status: 409 })
      await requestJobCutover(prisma as any, id)
      if (!running) { cancelScheduledReplicaResume(id); await resumeReplicaJob(id, tenantId) }
      await audit('migrate', { what: 'cutover' })
      return NextResponse.json({ data: { state: 'started' } })
    }
    case 'schedule': {
      // 예약 바꾸기 — 돌고 있는 복제는 30초 안에 새 예약으로 다음 시각을 다시 셈
      const schedule = parseReplicaSchedule(body.schedule)
      if (!schedule) return NextResponse.json({ error: 'Invalid schedule' }, { status: 400 })
      await prisma.migrationJob.update({ where: { id }, data: { config: { ...c, replicaSchedule: schedule } } })
      await audit('update', { what: 'schedule', schedule })
      return NextResponse.json({ data: { schedule } })
    }
    case 'end': {
      const removeTarget = body.removeTarget === true
      // MOAVI: 사이트 복구의 테스트 VM 이 이 예비본의 스냅샷에서 떠 있으면(ZFS·Ceph) 예비본을 지울 수 없음 — 먼저 지우거나 운영으로 전환
      if (removeTarget) {
        const { activeTestsOfJob } = await import('@/lib/moavi/dr/drill')
        const tests = (await activeTestsOfJob(id)).filter(t => t.leftovers.some(Boolean))
        if (tests.length) return NextResponse.json({ error: `Remove the site recovery test VMs of this replica first: ${tests.map(t => t.vmid ?? t.vmName).join(', ')}` }, { status: 409 })
      }
      if (removeTarget) requestCancelRemovesTarget(id)
      cancelWarmMigrationJob(id)
      cancelScheduledReplicaResume(id)
      await prisma.migrationJob.update({ where: { id }, data: { status: 'cancelled', currentStep: 'cancelled', completedAt: new Date(), ...(removeTarget && { cancelRemovesTarget: true }) } })
      // 돌고 있지 않으면 파이프라인의 정리가 없으므로 여기서 예비본을 지움
      if (!running && removeTarget) after(() => removeReplicaTarget(id, tenantId).catch(err => console.error('[replica] remove', id, err)))
      // XCP-ng 복제가 원본 풀에 남긴 기준 스냅샷 · 우리가 켠 CBT 정리 (돌고 있으면 파이프라인의 취소 정리가 함)
      if (!running) after(() => releaseReplicaSource(id, tenantId).catch(err => console.error('[replica] release source', id, err)))
      await audit('delete', { what: 'end replica', removeTarget })
      return NextResponse.json({ data: { state: 'cancelled' } })
    }
    default:
      return NextResponse.json({ error: 'unknown action' }, { status: 400 })
  }
}

// MOAVI: 성공한 작업은 위에서 스스로 감사 기록을 남김 — 권한 거절·검사 실패·오류처럼 그 전에 끝난 요청은 withAudit 이 실패로 남김
export const POST = withAudit({ category: 'migration', resourceType: 'replica', resourceParam: 'id' }, handlePost)
