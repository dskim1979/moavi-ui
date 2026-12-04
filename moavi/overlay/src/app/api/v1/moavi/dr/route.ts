// MOAVI 사이트 복구 · 다른 하이퍼바이저 보호 (VMware · XCP-ng → Proxmox 복제의 DR)
//  GET                : 보호 그룹 · 복제 · 테스트 VM · 훈련 기록 · 요약 숫자 (?summary=1 이면 위젯용 요약만)
//  GET ?options=<job> : 테스트 VM 만들기 창의 선택지 (브리지 · 저장소와 사본 방식 · NIC · 디스크 크기)
//  GET ?test=<id>     : 테스트 VM 하나 (작업 기록 포함)        GET ?drill=<id> : 훈련 보고서
//  POST { action }    : saveGroup · deleteGroup · drill · failover · schedule · createTest · groupTest · removeTest · keepTest · promoteTest
//  복제는 Enterprise (moavi_replica) — 라이선스가 내려가도 보기와 테스트 VM 지우기는 됨
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/dr/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'

import { authOptions } from '@/lib/auth/config'
import { hasServerFeature } from '@/lib/auth/requireEnterprise'
import { auditResource } from '@/lib/audit'
import { Features } from '@/lib/license/features'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { getCurrentTenantId, getSessionPrisma } from '@/lib/tenant'
import { getConnectionById } from '@/lib/connections/getConnection'
import { pveFetch } from '@/lib/proxmox/client'
import { migrateScope, scopedJobWhere } from '@/lib/migration/authorize'
import { parseReplicaSchedule } from '@/lib/migration/warm/replica-schedule'
import { hasReplicaCopy, replicaVmPlan } from '@/lib/migration/warm/replica'
import { cloneMethodFor } from '@/lib/moavi/dr/clone'
import { macOf, parseGuestIdentity, type TestNetwork } from '@/lib/moavi/dr/guest-identity'
import { nextDrillRun, parseDrillSchedule } from '@/lib/moavi/dr/schedule'
import {
  DEFAULT_DRILL, deleteGroup, getDrill, getGroup, getTest, listDrills, listGroups, listTests, saveGroup, testsOfDrill, updateTest,
  type DrGroup, type DrillSettings, type GroupMember,
} from '@/lib/moavi/dr/store'
import { promoteTestVm, removeTestVm, startTestVm } from '@/lib/moavi/dr/test-vm'
import { startDrill, startGroupFailover } from '@/lib/moavi/dr/drill'
import { replicaSummary } from '@/lib/moavi/dr/view'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

async function replicaJobs(prisma: any) {
  const rows = await prisma.migrationJob.findMany({ where: scopedJobWhere({}, await migrateScope()) as any, orderBy: { startedAt: 'desc' }, take: 500 })
  return (rows as any[]).filter(r => (r.config as any)?.replica === true)
}

function parseNetwork(v: any): TestNetwork {
  if (v?.mode === 'bridge' && typeof v.bridge === 'string' && /^[A-Za-z0-9._-]{1,32}$/.test(v.bridge)) {
    const vlan = Number(v.vlan)
    return { mode: 'bridge', bridge: v.bridge, vlan: Number.isInteger(vlan) && vlan >= 1 && vlan <= 4094 ? vlan : null }
  }
  return { mode: 'down' }
}
const keepHoursOf = (v: any): number | null => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 && n <= 24 * 90 ? n : null
}
const storageName = (v: any): string | null => (typeof v === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(v) ? v : null)

export async function GET(req: Request) {
  const denied = await checkPermission(PERMISSIONS.VM_MIGRATE)
  if (denied) return denied
  const url = new URL(req.url)
  const ko = (url.searchParams.get('lang') ?? 'ko') !== 'en'
  const prisma = await getSessionPrisma()
  const tenantId = await getCurrentTenantId()
  const licensed = await hasServerFeature(Features.MOAVI_REPLICA)

  const optionsFor = url.searchParams.get('options')
  if (optionsFor) {
    const job = await prisma.migrationJob.findFirst({ where: scopedJobWhere({ id: optionsFor }, await migrateScope()) as any })
    const c = (job?.config ?? {}) as Record<string, any>
    if (!job || c.replica !== true || !hasReplicaCopy(c)) return bad('Replica not found or not copied yet', 404)
    const st = c.replicaState
    const conn = await getConnectionById(c.targetConnectionId)
    const node = encodeURIComponent(c.targetNode)
    const [storages, bridges] = await Promise.all([
      pveFetch<any[]>(conn as any, `/nodes/${node}/storage?content=images&enabled=1`).catch(() => []),
      pveFetch<any[]>(conn as any, `/nodes/${node}/network?type=any_bridge`).catch(() => []),
    ])
    const storageCfg = await Promise.all((storages ?? []).map(s => pveFetch<any>(conn as any, `/storage/${encodeURIComponent(s.storage)}`).catch(() => null)))
    const plan = replicaVmPlan(c, st, st.targetVmid)
    const nets = plan.paramsFor(false).nets
    const replicaStorages = [...new Set<string>(st.disks.map((d: any) => d.storage))]
    const typeOf = (id: string) => String((storages ?? []).find(s => s.storage === id)?.type ?? '')
    return NextResponse.json({
      data: {
        name: job.sourceVmName, isWindows: plan.isWindows, guestOs: plan.vmConfig?.guestOS ?? null,
        diskBytes: st.disks.reduce((s: number, d: any) => s + (d.capacityBytes || 0), 0),
        replicaStorages: replicaStorages.map(id => ({ id, type: typeOf(id), method: cloneMethodFor(typeOf(id)) })),
        storages: (storages ?? []).map((s, i) => ({
          id: String(s.storage), type: String(s.type), shared: !!s.shared, availBytes: Number(s.avail) || 0,
          volumeChain: !!(storageCfg[i] as any)?.['snapshot-as-volume-chain'],
        })),
        bridges: (bridges ?? []).map(b => String(b?.iface || '')).filter(Boolean).sort(),
        nics: Object.entries(nets).sort(([a], [b]) => Number(a.slice(3)) - Number(b.slice(3))).map(([k, v]) => ({
          index: Number(k.slice(3)), mac: macOf(v), bridge: /bridge=([^,]+)/.exec(v)?.[1] ?? null, vlan: Number(/tag=(\d+)/.exec(v)?.[1]) || null,
        })),
      },
    })
  }

  const testId = url.searchParams.get('test')
  if (testId) {
    const t = await getTest(tenantId, testId)
    return t ? NextResponse.json({ data: t }) : bad('Not found', 404)
  }
  const drillId = url.searchParams.get('drill')
  if (drillId) {
    const d = await getDrill(tenantId, drillId)
    if (!d) return bad('Not found', 404)
    const tests = await testsOfDrill(drillId)
    return NextResponse.json({ data: { ...d, tests: tests.map(t => ({ id: t.id, jobId: t.jobId, vmid: t.vmid, vmName: t.vmName, state: t.state, log: t.log })) } })
  }

  const [jobs, groups, tests, drills] = await Promise.all([replicaJobs(prisma), listGroups(tenantId), listTests(tenantId), listDrills(tenantId, url.searchParams.get('summary') ? 5 : 50)])
  const replicas = jobs.map(j => replicaSummary(j, ko))
  const byId = new Map(replicas.map(r => [r.id, r]))
  const live = replicas.filter(r => r.active && r.hasCopy && !r.failover)
  const lastDrill = drills.find(d => d.state !== 'running') ?? null
  const nextDrill = groups.filter(g => g.drill.enabled && g.nextDrillAt).map(g => g.nextDrillAt!).sort()[0] ?? null
  const testsLive = tests.filter(t => t.state === 'ready' || t.state === 'creating' || t.state === 'promoting')
  const kpis = {
    protected: live.length,
    vmware: live.filter(r => r.engine === 'vmware').length,
    xcpng: live.filter(r => r.engine === 'xcpng').length,
    rpoOk: live.filter(r => r.rpo.ok).length,
    lastDrill: lastDrill && { id: lastDrill.id, state: lastDrill.state, at: lastDrill.finishedAt ?? lastDrill.startedAt, group: lastDrill.groupName, vms: lastDrill.results.length, passed: lastDrill.results.filter(r => r.ok).length },
    nextDrillAt: nextDrill,
    testsRunning: testsLive.length,
    nextExpiry: testsLive.map(t => t.expiresAt).filter(Boolean).sort()[0] ?? null,
  }
  const groupView = (g: DrGroup) => {
    const members = g.members.map(m => ({ ...m, replica: byId.get(m.jobId) ?? null }))
    const lastOfGroup = drills.find(d => d.groupId === g.id && d.state !== 'running') ?? null
    return {
      ...g, members,
      rpoOk: members.filter(m => m.replica?.rpo.ok).length,
      lastSyncAt: members.map(m => m.replica?.lastSyncAt).filter(Boolean).sort()[0] ?? null,
      lastDrill: lastOfGroup && { id: lastOfGroup.id, state: lastOfGroup.state, at: lastOfGroup.finishedAt ?? lastOfGroup.startedAt },
      drillRunning: drills.some(d => d.groupId === g.id && d.state === 'running'),
    }
  }
  if (url.searchParams.get('summary')) {
    return NextResponse.json({ data: { licensed, kpis, groups: groups.map(groupView).map(g => ({ id: g.id, name: g.name, vms: g.members.length, rpoOk: g.rpoOk, lastSyncAt: g.lastSyncAt, lastDrill: g.lastDrill, drillRunning: g.drillRunning })) } })
  }
  return NextResponse.json({
    data: {
      licensed, kpis, groups: groups.map(groupView), replicas: replicas.filter(r => r.active || r.failover),
      tests: tests.map(({ log, ...t }) => ({ ...t, lastLog: log[log.length - 1] ?? null })), drills,
    },
  })
}

export async function POST(req: Request) {
  const denied = await checkPermission(PERMISSIONS.VM_MIGRATE)
  if (denied) return denied
  const body = (await req.json().catch(() => ({}))) as Record<string, any>
  const action = String(body.action || '')
  // 지우기는 라이선스와 상관없이 (정리)
  if (action !== 'removeTest' && action !== 'deleteGroup' && !(await hasServerFeature(Features.MOAVI_REPLICA))) {
    return NextResponse.json({ error: 'Site recovery for other hypervisors needs an Enterprise license', feature: Features.MOAVI_REPLICA }, { status: 403 })
  }
  const prisma = await getSessionPrisma()
  const tenantId = await getCurrentTenantId()
  const session = await getServerSession(authOptions).catch(() => null)
  const by = String((session?.user as any)?.name || session?.user?.email || '') || null
  const scoped = async (jobId: string) => {
    const job = await prisma.migrationJob.findFirst({ where: scopedJobWhere({ id: jobId }, await migrateScope()) as any })
    return job && (job.config as any)?.replica === true ? job : null
  }
  const audit = (a: string, type: string, id: string, name: string, details: Record<string, unknown> = {}) =>
    auditResource(a as any, 'replication', type, id, name, details).catch(() => {})

  try {
    switch (action) {
      case 'saveGroup': {
        const name = String(body.name ?? '').trim().slice(0, 80)
        if (!name) return bad('Name the group')
        const members: GroupMember[] = []
        for (const m of Array.isArray(body.members) ? body.members : []) {
          if (!(await scoped(String(m?.jobId)))) return bad(`Replica ${m?.jobId} not found`, 404)
          if (members.some(x => x.jobId === m.jobId)) continue
          members.push({ jobId: String(m.jobId), delaySec: Math.min(3600, Math.max(0, Math.round(Number(m.delaySec) || 0))), identity: parseGuestIdentity(m.identity) })
        }
        const d = body.drill ?? {}
        const schedule = parseDrillSchedule(d.schedule)
        const drill: DrillSettings = {
          ...DEFAULT_DRILL, enabled: !!d.enabled && !!schedule, schedule, network: parseNetwork(d.network),
          keepMinutes: Math.min(7 * 1440, Math.max(0, Math.round(Number(d.keepMinutes) || 0))),
          bootTimeoutMin: Math.min(120, Math.max(2, Math.round(Number(d.bootTimeoutMin) || 10))), useIdentity: d.useIdentity !== false,
        }
        const old = body.id ? await getGroup(tenantId, String(body.id)) : null
        if (body.id && !old) return bad('Group not found', 404)
        const id = await saveGroup({
          id: old?.id, tenantId, name, members, testNetwork: parseNetwork(body.testNetwork), testKeepHours: keepHoursOf(body.testKeepHours),
          copyStorage: storageName(body.copyStorage), drill, nextDrillAt: drill.enabled && schedule ? new Date(nextDrillRun(schedule, Date.now())).toISOString() : null,
        })
        await audit(old ? 'update' : 'create', 'dr_group', id, name, { vms: members.length, drill: drill.enabled })
        return NextResponse.json({ data: { id } })
      }
      case 'deleteGroup': {
        const g = await getGroup(tenantId, String(body.id))
        if (!g) return bad('Group not found', 404)
        await deleteGroup(tenantId, g.id)
        await audit('delete', 'dr_group', g.id, g.name)
        return NextResponse.json({ data: { ok: true } })
      }
      case 'drill': {
        const g = await getGroup(tenantId, String(body.groupId))
        if (!g) return bad('Group not found', 404)
        const id = await startDrill(g, 'manual', by)
        await audit('test', 'dr_drill', id, g.name, { trigger: 'manual' })
        return NextResponse.json({ data: { id } })
      }
      case 'failover': {
        const g = await getGroup(tenantId, String(body.groupId))
        if (!g) return bad('Group not found', 404)
        if (String(body.confirm ?? '') !== g.name) return bad('Type the group name to confirm')
        await startGroupFailover(g, body.networkDown !== false)
        await audit('start', 'dr_group', g.id, g.name, { what: 'failover', networkDown: body.networkDown !== false })
        return NextResponse.json({ data: { state: 'started' } })
      }
      case 'schedule': {
        // 그룹의 모든 복제에 같은 예약
        const g = await getGroup(tenantId, String(body.groupId))
        if (!g) return bad('Group not found', 404)
        const schedule = parseReplicaSchedule(body.schedule)
        if (!schedule) return bad('Invalid schedule')
        for (const m of g.members) {
          const job = await scoped(m.jobId)
          if (job) await prisma.migrationJob.update({ where: { id: job.id }, data: { config: { ...(job.config as any), replicaSchedule: schedule } } })
        }
        await audit('update', 'dr_group', g.id, g.name, { what: 'replica schedule', schedule })
        return NextResponse.json({ data: { schedule } })
      }
      case 'createTest': {
        const job = await scoped(String(body.jobId))
        if (!job) return bad('Replica not found', 404)
        const id = await startTestVm({
          tenantId, jobId: job.id, groupId: body.groupId ? String(body.groupId) : null, network: parseNetwork(body.network),
          identity: parseGuestIdentity(body.identity), keepHours: keepHoursOf(body.keepHours), start: body.start !== false,
          copyStorage: storageName(body.copyStorage), createdBy: by,
        })
        await audit('clone', 'dr_test', id, job.sourceVmName || job.sourceVmId, { network: body.network?.mode, keepHours: keepHoursOf(body.keepHours) })
        return NextResponse.json({ data: { id } })
      }
      case 'groupTest': {
        const g = await getGroup(tenantId, String(body.groupId))
        if (!g) return bad('Group not found', 404)
        const ids: string[] = []
        for (const m of g.members) {
          const job = await scoped(m.jobId)
          if (!job || !hasReplicaCopy(job.config as any)) continue
          ids.push(await startTestVm({
            tenantId, jobId: job.id, groupId: g.id, network: body.network ? parseNetwork(body.network) : g.testNetwork,
            identity: body.useIdentity === false ? null : m.identity ?? null, keepHours: body.keepHours !== undefined ? keepHoursOf(body.keepHours) : g.testKeepHours,
            start: body.start !== false, copyStorage: g.copyStorage, createdBy: by,
          }))
        }
        await audit('clone', 'dr_group', g.id, g.name, { what: 'test VMs', count: ids.length })
        return NextResponse.json({ data: { ids } })
      }
      case 'removeTest': {
        const t = await getTest(tenantId, String(body.id))
        if (!t) return bad('Not found', 404)
        if (t.state === 'creating' || t.state === 'removing' || t.state === 'promoting') return bad('Wait until the current step ends', 409)
        void removeTestVm(t, `removed by ${by ?? 'a user'}`)
        await audit('delete', 'dr_test', t.id, t.vmName)
        return NextResponse.json({ data: { state: 'removing' } })
      }
      case 'keepTest': {
        const t = await getTest(tenantId, String(body.id))
        if (!t) return bad('Not found', 404)
        const h = keepHoursOf(body.keepHours)
        await updateTest(t.id, { expiresAt: h ? new Date(Date.now() + h * 3_600_000).toISOString() : null })
        await audit('update', 'dr_test', t.id, t.vmName, { keepHours: h })
        return NextResponse.json({ data: { ok: true } })
      }
      case 'promoteTest': {
        const t = await getTest(tenantId, String(body.id))
        if (!t) return bad('Not found', 404)
        if (String(body.confirm ?? '') !== String(t.vmid ?? '')) return bad('Type the VM id to confirm')
        const br = storageName(body.bridge)
        const vlan = Number(body.vlan)
        await promoteTestVm(t, {
          bridge: br, vlan: Number.isInteger(vlan) && vlan >= 1 && vlan <= 4094 ? vlan : null, restoreMac: body.restoreMac === true,
          name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : null, qcow2: body.qcow2 === true, onboot: body.onboot === true,
        }, by)
        await audit('update', 'dr_test', t.id, t.vmName, { what: 'promote to production', restoreMac: body.restoreMac === true, qcow2: body.qcow2 === true })
        return NextResponse.json({ data: { state: 'promoting' } })
      }
      default:
        return bad('unknown action')
    }
  } catch (e: any) {
    return bad(String(e?.message || e), 409)
  }
}
