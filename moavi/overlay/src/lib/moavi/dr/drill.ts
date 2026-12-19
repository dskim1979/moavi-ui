// MOAVI 사이트 복구 · 다른 하이퍼바이저 보호 — DR 훈련 · 그룹 복구 · 예약 (1분마다)
//  훈련: 그룹의 VM 을 정한 순서·간격대로 테스트 VM 으로 켜고(격리망) → 부팅·게스트 에이전트 응답 확인 → 결과 기록 → 지움
//        복제는 계속 돎. 실패하면 메일·감사 기록
//  복구: 그룹의 VM 을 순서대로 '장애 시 Proxmox 에서 켜기' (원본에 손대지 않음) — 앞 VM 이 켜진 뒤 간격만큼 기다렸다 다음
//  예약: 자동 삭제 시각이 지난 테스트 VM 지우기 · 예약 훈련 시작
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/dr/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { getTenantPrisma } from '@/lib/tenant'
import { runWithBackgroundTenant } from '@/lib/tenant/background'
import { getConnectionById } from '@/lib/connections/getConnection'
import { pveFetch } from '@/lib/proxmox/client'
import { requestJobCutover } from '@/lib/migration/warm/request-cutover'
import { cancelScheduledReplicaResume, hasReplicaCopy, isReplicaRunning, runReplicaFailover } from '@/lib/migration/warm/replica'

import { nextDrillRun } from './schedule'
import {
  allGroups, dueDrillGroups, expiredTests, failInterruptedDrills, finishDrill, getGroup, getTest, insertDrill, interruptedTests, listTests,
  runningDrillOf, setNextDrill, testsOfDrill, updateDrillResults, updateTest, type DrGroup, type DrillResult,
} from './store'
import { cleanupPromotedLeftovers, removeTestVm, startTestVm } from './test-vm'
import { expectedIntervalSec, rpoOf } from './view'
import { parseReplicaSchedule } from '@/lib/migration/warm/replica-schedule'
import { saveReplicaState } from '@/lib/migration/warm/replica'

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

// 진행 중인 훈련 멈추기 요청 (프로세스 공용)
const CANCELS = ((globalThis as any).__moaviDrillCancel ??= new Map<string, string>()) as Map<string, string>
export function requestDrillCancel(drillId: string, by: string): void { CANCELS.set(drillId, by) }
const cancelledBy = (drillId: string) => CANCELS.get(drillId) ?? null

/** 테스트 VM 이 다 만들어질 때까지 (또는 실패) */
async function waitTestReady(tenantId: string, testId: string, timeoutMs: number, drillId?: string) {
  const until = Date.now() + timeoutMs
  for (;;) {
    const t = await getTest(tenantId, testId)
    if (!t || t.state === 'ready' || t.state === 'failed' || Date.now() > until || (drillId && cancelledBy(drillId))) return t
    await sleep(5_000)
  }
}

/** 켜진 VM 이 부팅했는지 — 게스트 에이전트가 답하면 확실, 에이전트가 없으면 2분 넘게 켜져 있으면 부팅으로 봄 */
async function waitBoot(pveConn: any, node: string, vmid: number, timeoutMin: number, drillId?: string): Promise<{ ok: boolean; bootSec: number | null; agent: boolean | null; note: string | null }> {
  const vm = `/nodes/${encodeURIComponent(node)}/qemu/${vmid}`
  const t0 = Date.now()
  const config = await pveFetch<any>(pveConn, `${vm}/config`).catch(() => ({}))
  const hasAgent = /^(1|enabled=1)/.test(String(config?.agent ?? ''))
  while (Date.now() - t0 < timeoutMin * 60_000) {
    if (drillId && cancelledBy(drillId)) return { ok: false, bootSec: null, agent: null, note: 'Drill stopped' }
    const cur = await pveFetch<any>(pveConn, `${vm}/status/current`).catch(() => null)
    if (cur && cur.status !== 'running') return { ok: false, bootSec: null, agent: null, note: `VM is ${cur.status}` }
    if (hasAgent) {
      const ping = await pveFetch<any>(pveConn, `${vm}/agent/ping`, { method: 'POST' }).then(() => true).catch(() => false)
      if (ping) return { ok: true, bootSec: Math.round((Date.now() - t0) / 1000), agent: true, note: null }
    } else if (Number(cur?.uptime ?? 0) >= 120) {
      return { ok: true, bootSec: null, agent: false, note: 'No guest agent: running for 2 minutes without stopping' }
    }
    await sleep(10_000)
  }
  return hasAgent
    ? { ok: false, bootSec: null, agent: false, note: `Guest agent did not answer within ${timeoutMin} min` }
    : { ok: true, bootSec: null, agent: false, note: 'No guest agent: still running at the end of the wait' }
}

/** 훈련 시작 — 훈련 id 를 돌려주고 진행은 뒤에서 */
export async function startDrill(group: DrGroup, trigger: 'schedule' | 'manual', by: string | null): Promise<string> {
  if (await runningDrillOf(group.id)) throw new Error('A drill of this group is already running')
  if (!group.members.length) throw new Error('The group has no VMs')
  const drillId = await insertDrill({ tenantId: group.tenantId, groupId: group.id, groupName: group.name, trigger, createdBy: by })
  void runWithBackgroundTenant(group.tenantId, () => runDrill(group, drillId)).catch(err => console.error('[dr] drill', drillId, err))
  return drillId
}

async function runDrill(group: DrGroup, drillId: string): Promise<void> {
  const d = group.drill
  const prisma = getTenantPrisma(group.tenantId)
  const results: DrillResult[] = []
  let error: string | null = null
  try {
    for (const [i, m] of group.members.entries()) {
      if (cancelledBy(drillId)) break
      const job = await prisma.migrationJob.findUnique({ where: { id: m.jobId } })
      const vmName = job?.sourceVmName || job?.sourceVmId || m.jobId
      const r: DrillResult = { jobId: m.jobId, vmName, testId: null, vmid: null, ok: false, bootSec: null, agent: null, note: null }
      results.push(r)
      if (!job || !hasReplicaCopy(job.config as any)) { r.note = 'No finished replica copy'; await updateDrillResults(drillId, results); continue }
      try {
        r.testId = await startTestVm({
          tenantId: group.tenantId, jobId: m.jobId, groupId: group.id, drillId, kind: 'drill', network: d.network,
          identity: d.useIdentity ? m.identity ?? null : null, keepHours: null, start: true, copyStorage: group.copyStorage, createdBy: 'drill',
        })
        // 전체 복사가 필요한 저장소면 오래 걸릴 수 있음
        const t = await waitTestReady(group.tenantId, r.testId, 12 * 3_600_000, drillId)
        r.vmid = t?.vmid ?? null
        if (!t || t.state !== 'ready' || !t.vmid) { r.note = t?.error || 'Test VM not made'; await updateDrillResults(drillId, results); continue }
        const pveConn = await getConnectionById(t.connectionId)
        const boot = await waitBoot(pveConn, t.node, t.vmid, d.bootTimeoutMin || 10, drillId)
        Object.assign(r, boot)
      } catch (e: any) {
        r.note = String(e?.message || e)
      }
      await updateDrillResults(drillId, results)
      // 다음 VM 을 켜기 전 대기 — 마지막 VM 뒤에는 기다릴 것이 없음
      if (m.delaySec > 0 && i < group.members.length - 1 && !cancelledBy(drillId)) await sleep(m.delaySec * 1000)
    }
  } catch (e: any) {
    error = String(e?.message || e)
  }
  const stoppedBy = cancelledBy(drillId)
  CANCELS.delete(drillId)
  if (stoppedBy) error = `Drill stopped by ${stoppedBy}`
  const passed = !error && results.length > 0 && results.every(r => r.ok)
  await finishDrill(drillId, passed ? 'passed' : 'failed', results, error)
  await auditDrill(group, drillId, passed, results, error)
  // 그룹 정책의 훈련 결과 메일 — 실패할 때만(기본) · 항상 · 보내지 않음. 사용자가 멈춘 훈련은 보내지 않음
  const mailWhen = group.policy?.mail ?? 'fail'
  if (!stoppedBy && (mailWhen === 'always' || (mailWhen === 'fail' && !passed))) await drillMail(group, results, error, passed)
  // 남겨 둘 시간이 지나면 훈련 VM 지움
  const keep = Math.max(0, group.drill.keepMinutes || 0)
  const tests = await testsOfDrill(drillId)
  if (keep > 0) {
    const at = new Date(Date.now() + keep * 60_000).toISOString()
    for (const t of tests) if (t.state === 'ready' || t.state === 'failed') await updateTest(t.id, { expiresAt: at })
  } else {
    for (const t of tests) if (t.state !== 'removed') await removeTestVm(t, 'drill finished')
  }
}

async function auditDrill(group: DrGroup, drillId: string, ok: boolean, results: DrillResult[], error: string | null) {
  try {
    const { auditResource } = await import('@/lib/audit')
    await auditResource('test' as any, 'replication', 'dr_drill', drillId, group.name,
      { vms: results.length, passed: results.filter(r => r.ok).length }, ok ? 'success' : 'failure', error ?? undefined)
  } catch (e) {
    console.error('[dr] audit not written:', e)
  }
}

async function drillMail(group: DrGroup, results: DrillResult[], error: string | null, passed = false) {
  try {
    const { getMonitorConfig, mailSettingsFor } = await import('@/lib/moavi/bmc/monitor')
    const { sendMail } = await import('@/lib/moavi/mail/smtp')
    const mail = await mailSettingsFor(await getMonitorConfig())
    if (!mail.available || !mail.enabled || !mail.smtp || !mail.recipients.length) return
    const rows = results.map(r => `<tr><td>${r.vmName}</td><td>${r.ok ? '통과' : '실패'}</td><td>${r.note ?? ''}</td></tr>`).join('')
    const subject = passed ? `[MOAVI] DR 훈련 통과 — ${group.name}` : `[MOAVI] DR 훈련 실패 — ${group.name}`
    const lead = passed
      ? `복제 작업 '${group.name}' 의 DR 훈련이 통과했습니다. VM ${results.length}대 모두 부팅을 확인했고 훈련 VM 은 정리됩니다.`
      : `복제 작업 '${group.name}' 의 DR 훈련이 실패했습니다.${error ? ` 원인: ${error}` : ''} 복제본은 그대로이며 복제는 계속됩니다.`
    await sendMail(mail.smtp, mail.recipients, subject,
      `<p>${lead}</p><table border="1" cellpadding="4" cellspacing="0"><tr><th>VM</th><th>결과</th><th>메모</th></tr>${rows}</table><p>MOAVI 사이트 복구 &gt; VMware → Proxmox DR 에서 확인하세요.</p>`,
      `${lead}\n\n${results.map(r => `${r.vmName}: ${r.ok ? '통과' : '실패'} ${r.note ?? ''}`).join('\n')}`)
  } catch (e: any) {
    console.error('[dr] mail failed:', String(e?.message || e))
  }
}

/**
 * 그룹 복구 — 순서대로 장애 시 켜기 (원본에 손대지 않음)
 *  앞 VM 의 켜기가 끝나야(또는 실패) 간격을 두고 다음 VM. 진행은 각 복제 작업의 상태·기록으로 보임
 */
export type GroupFailoverOptions = {
  /** 이 VM(복제 작업 id)만 복구 — 없으면 작업의 모든 VM */
  jobIds?: string[]
  /** 이 시각 이전의 가장 늦은 복구 지점으로 (null = 마지막 복제본) */
  at?: string | null
  /** VM 마다 정해 둔 복구 사이트 IP·호스트 이름을 넣고 켬 */
  useIdentity?: boolean
}

/** 그 시각 이전의 가장 늦은 복구 지점 id (없으면 null) */
export function pointBefore(config: any, at: string | null | undefined): string | null {
  const t = at ? Date.parse(at) : NaN
  if (!Number.isFinite(t)) return null
  const pts: any[] = (config?.replicaState?.points ?? []).filter((p: any) => Date.parse(p.at) <= t)
  pts.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  return pts[0]?.id ?? null
}

export async function startGroupFailover(group: DrGroup, networkDown: boolean, opts: GroupFailoverOptions = {}): Promise<void> {
  // VM 별 복구 — jobIds 를 주면 그 VM 만 (순서 · 기다리는 시간은 작업에 정한 그대로)
  const members = opts.jobIds?.length ? group.members.filter(m => opts.jobIds!.includes(m.jobId)) : group.members
  void runWithBackgroundTenant(group.tenantId, async () => {
    const prisma = getTenantPrisma(group.tenantId)
    for (const [i, m] of members.entries()) {
      const job = await prisma.migrationJob.findUnique({ where: { id: m.jobId } })
      const c = (job?.config ?? {}) as Record<string, any>
      if (!job || !hasReplicaCopy(c) || c.replicaFailover || ['completed', 'failed', 'cancelled'].includes(job.status)) continue
      const pointId = pointBefore(c, opts.at)
      const identity = opts.useIdentity && m.identity ? m.identity : null
      await prisma.migrationJob.update({ where: { id: m.jobId }, data: { config: { ...c, replicaFailover: { at: new Date().toISOString(), networkDown, group: group.id, ...(pointId && { pointId }), ...(identity && { identity }) } } } })
      if (isReplicaRunning(m.jobId)) {
        await requestJobCutover(prisma as any, m.jobId)
      } else {
        cancelScheduledReplicaResume(m.jobId)
        void runReplicaFailover({ jobId: m.jobId, tenantId: group.tenantId, options: { networkDown, pointId, identity } }).catch(err => console.error('[dr] failover', m.jobId, err))
      }
      // 켜기가 끝날 때까지 (최대 1시간)
      const until = Date.now() + 3_600_000
      for (;;) {
        await sleep(10_000)
        const j = await prisma.migrationJob.findUnique({ where: { id: m.jobId }, select: { status: true } })
        if (!j || ['completed', 'failed', 'cancelled'].includes(j.status) || Date.now() > until) break
      }
      if (m.delaySec > 0 && i < members.length - 1) await sleep(m.delaySec * 1000)
    }
  }).catch(err => console.error('[dr] group failover', group.id, err))
}

// ── 예약 (1분마다) ──
let ticking = false
export async function drTick(now = new Date()): Promise<void> {
  if (ticking) return
  ticking = true
  try {
    for (const t of await expiredTests(now)) await removeTestVm(t, 'auto-delete time reached')
    await checkRpo(now).catch(err => console.error('[dr] rpo check', err))
    for (const g of await dueDrillGroups(now)) {
      const next = g.drill.schedule ? new Date(nextDrillRun(g.drill.schedule, now.getTime())).toISOString() : null
      await setNextDrill(g.id, next)
      if (await runningDrillOf(g.id)) continue
      await startDrill(g, 'schedule', null).catch(err => console.error('[dr] scheduled drill', g.id, err))
    }
  } catch (e) {
    console.error('[dr] tick failed:', e)
  } finally {
    ticking = false
  }
}

/**
 * RPO 경보 — 그룹의 복제가 RPO 목표보다 오래 맞춰지지 않으면 메일 한 번, 다시 맞으면 한 번 (그룹 정책 rpoMail)
 *  목표가 없으면 복제 주기 + 1시간 (화면의 '늦음' 과 같은 기준)
 */
let lastRpoCheck = 0
async function checkRpo(now: Date): Promise<void> {
  if (now.getTime() - lastRpoCheck < 5 * 60_000) return
  lastRpoCheck = now.getTime()
  for (const g of await allGroups()) {
    if (g.policy.rpoMail === false) continue
    const prisma = getTenantPrisma(g.tenantId)
    for (const m of g.members) {
      const job = await prisma.migrationJob.findUnique({ where: { id: m.jobId } }).catch(() => null)
      const c = (job?.config ?? {}) as Record<string, any>
      const st = c.replicaState
      if (!job || !st || c.replicaFailover || ['completed', 'failed', 'cancelled'].includes(job.status)) continue
      const intervalSec = expectedIntervalSec(parseReplicaSchedule(c.replicaSchedule), c.syncIntervalSec)
      const rpo = rpoOf({ lastSyncAt: st.lastSyncAt ?? st.firstCopyAt ?? null, lastErrorAt: st.lastErrorAt ?? null, intervalSec, now: now.getTime(), targetSec: g.policy.rpoTargetMin ? g.policy.rpoTargetMin * 60 : undefined })
      if (rpo.reason === 'none') continue
      const late = !rpo.ok
      if (late && !st.rpoAlertAt) {
        await saveReplicaState(prisma as any, m.jobId, { rpoAlertAt: now.toISOString() })
        await rpoMail(g, job, rpo.ageSec, true)
      } else if (!late && st.rpoAlertAt) {
        await saveReplicaState(prisma as any, m.jobId, { rpoAlertAt: null })
        await rpoMail(g, job, rpo.ageSec, false)
      }
    }
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!)

async function rpoMail(g: DrGroup, job: any, ageSec: number | null, late: boolean) {
  try {
    const { getMonitorConfig, mailSettingsFor } = await import('@/lib/moavi/bmc/monitor')
    const { sendMail } = await import('@/lib/moavi/mail/smtp')
    const mail = await mailSettingsFor(await getMonitorConfig())
    if (!mail.available || !mail.enabled || !mail.smtp || !mail.recipients.length) return
    const vm = String(job.sourceVmName || job.sourceVmId)
    const age = ageSec == null ? '' : ageSec >= 3600 ? `${Math.floor(ageSec / 3600)}시간 ${Math.round((ageSec % 3600) / 60)}분` : `${Math.round(ageSec / 60)}분`
    const target = g.policy.rpoTargetMin ? `${g.policy.rpoTargetMin}분` : '복제 주기 + 1시간'
    const subject = late ? `[MOAVI] RPO 목표 초과 — ${vm} (${g.name})` : `[MOAVI] RPO 정상화 — ${vm} (${g.name})`
    const lead = late
      ? `복제 작업 '${g.name}' 의 VM '${vm}' 이 RPO 목표(${target})보다 오래 복제되지 않았습니다. 마지막 복제 뒤 ${age} 지났습니다. 지금 장애가 나면 그만큼의 변경을 잃습니다.`
      : `복제 작업 '${g.name}' 의 VM '${vm}' 의 복제가 다시 RPO 목표(${target}) 안으로 들어왔습니다.`
    await sendMail(mail.smtp, mail.recipients, subject,
      `<p>${esc(lead)}</p><p>MOAVI 사이트 복구 &gt; VMware → Proxmox DR 에서 확인하세요.</p>`, `${lead}\n\nMOAVI 사이트 복구 > VMware → Proxmox DR 에서 확인하세요.`)
  } catch (e: any) {
    console.error('[dr] rpo mail failed:', String(e?.message || e))
  }
}

/** 운영 전환된 사본의 남은 ZFS 스냅샷 — 그 복제가 끝난 뒤 정리 (10분마다) */
async function promotedSweep(): Promise<void> {
  try {
    const { prisma } = await import('@/lib/db/prisma')
    const rows: any[] = await (prisma as any).$queryRawUnsafe(`SELECT id, tenant_id FROM moavi_dr_tests WHERE state = 'promoted' AND jsonb_array_length(leftovers) > 0`).catch(() => [])
    for (const r of rows) {
      const t = await getTest(r.tenant_id, r.id)
      const job = t && await getTenantPrisma(t.tenantId).migrationJob.findUnique({ where: { id: t.jobId }, select: { status: true } })
      if (t && (!job || ['completed', 'failed', 'cancelled'].includes(job.status))) await cleanupPromotedLeftovers(t).catch(() => {})
    }
  } catch (e) {
    console.error('[dr] promoted sweep failed:', e)
  }
}

const G = globalThis as unknown as { __moaviDrTimer?: ReturnType<typeof setInterval> }

/** 부팅 때 — 끊긴 훈련은 실패로, 만들던 테스트 VM 은 정리, 1분마다 예약 확인 */
export async function startDrScheduler(): Promise<void> {
  if (G.__moaviDrTimer) return
  const failed = await failInterruptedDrills()
  if (failed) console.log(`[dr] drills interrupted by the restart: ${failed}`)
  for (const t of await interruptedTests()) {
    if (t.state === 'promoting') { await updateTest(t.id, { state: 'ready', phase: null, error: 'MOAVI restarted during the promotion; check the VM and promote again' }); continue }
    await updateTest(t.id, { state: 'failed', phase: null, error: 'MOAVI restarted while this test VM was being made or removed' })
    const fresh = await getTest(null, t.id)
    if (fresh) void removeTestVm(fresh, 'interrupted by a restart').catch(() => {})
  }
  let n = 0
  G.__moaviDrTimer = setInterval(() => {
    void drTick()
    // Proxmox 화면에서 예비본 VM 을 지운 복제 — 2분마다 확인해 끝냄 (VMware VM 의 복제 탭에서 사라지게)
    if (++n % 2 === 0) void import('@/lib/migration/warm/replica').then(m => m.sweepDeletedReplicaTargets()).catch(e => console.error('[dr] deleted replica sweep failed:', e))
    if (n % 10 === 0) void promotedSweep()
  }, 60_000)
  G.__moaviDrTimer.unref?.()
}

/** 그 복제에 아직 테스트 VM(사본)이 있는지 — 예비본을 지우기 전에 (ZFS·Ceph 는 스냅샷에 매여 있음) */
export async function activeTestsOfJob(jobId: string) {
  const { testsOfJob } = await import('./store')
  return (await testsOfJob(jobId)).filter(t => t.state !== 'failed' || t.vmid)
}

export { getGroup, listTests }
