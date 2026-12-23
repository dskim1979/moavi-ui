// MOAVI 사이트 복구 · 다른 하이퍼바이저 보호 (VMware · XCP-ng → Proxmox 복제의 DR)
//  GET                : 보호 그룹 · 복제 · 테스트 VM · 훈련 기록 · 요약 숫자 (?summary=1 이면 위젯용 요약만)
//  GET ?options=<job> : 테스트 VM 만들기 창의 선택지 (브리지 · 저장소와 사본 방식 · NIC · 디스크 크기)
//  GET ?test=<id>     : 테스트 VM 하나 (작업 기록 포함)        GET ?drill=<id> : 훈련 보고서
//  GET ?sources=1     : 복제를 새로 시작할 원본 — VMware 연결과 그 VM (보호 추가 창). XCP-ng 원본 DR 은 v1.2.x 에서
//  GET ?preflight=a,b : 마법사 — VM 마다 원본 포트그룹 · 복구 지점 가능 · 대상 여유 공간 · 상태
//  전체 GET 의 dashboard: 기존 사이트 복구(SRM) 대시보드와 같은 모양 — 사이트(원본 하이퍼바이저 → Proxmox) · 작업 · 수치 · 상태별 개수 · 최근 활동
//  POST { action }    : saveGroup · deleteGroup · drill · failover · reprotect · schedule · createTest · groupTest · removeTest · keepTest · promoteTest
//  복제는 Enterprise (moavi_replica) — 라이선스가 내려가도 보기와 테스트 VM 지우기는 됨
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/dr/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'
import { withAudit } from '@/lib/audit/withAudit'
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
import { describeReplicaSchedule, parseReplicaSchedule } from '@/lib/migration/warm/replica-schedule'
import { hasReplicaCopy, isReplicaRunning, replicaVmPlan, reprotectBlocker } from '@/lib/migration/warm/replica'
import { reprotectInBackground, reprotectPreflight } from '@/lib/moavi/dr/reprotect'
import { cloneMethodFor } from '@/lib/moavi/dr/clone'
import { macOf, parseGuestIdentity, type TestNetwork } from '@/lib/moavi/dr/guest-identity'
import { describeDrillSchedule, nextDrillRun, parseDrillSchedule } from '@/lib/moavi/dr/schedule'
import {
  DEFAULT_DRILL, deleteGroup, getDrill, getGroup, getTest, listDrills, listGroups, listTests, saveGroup, testsOfDrill, updateTest,
  type DrGroup, type DrillSettings, type GroupMember, DEFAULT_POLICY, parseGroupPolicy, type GroupPolicy,
} from '@/lib/moavi/dr/store'
import { powerTestVm, promoteTestVm, removeTestVm, startTestVm } from '@/lib/moavi/dr/test-vm'
import { pointBefore, requestDrillCancel, startDrill, startGroupFailover } from '@/lib/moavi/dr/drill'
import { replicaSummary, type ReplicaSummary } from '@/lib/moavi/dr/view'
import { HV_CONN_SELECT } from '@/lib/moavi/hv/types'
import { hvMonitorOf } from '@/lib/moavi/hv'
import { mapLimited } from '@/lib/moavi/bmc/status'
import { decryptSecret } from '@/lib/crypto/secret'
import { soapGetGuestStaticIpv4, soapLogin, soapLogout, type SoapSession } from '@/lib/vmware/soap'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })
/** 감사 기록용 예약 훈련 글 — '매월 마지막 일요일 03:00' / '꺼짐' */
/** 감사 기록용 그룹 정책 글 */
const policyText = (p: GroupPolicy) => ({
  replicaSchedule: p.replicaSchedule ? describeReplicaSchedule(p.replicaSchedule, true) : 'VM 마다 따로',
  rpoTargetMin: p.rpoTargetMin ?? '복제 주기 기준', mail: p.mail,
  points: p.points ? `${p.points.keep}개${p.points.dailyDays ? ` + 하루 1개 ${p.points.dailyDays}일` : ''}` : '마지막 복제본만',
  quiesce: p.quiesce ? '앱 일관성' : '일반', copyRate: p.copyRateLimit?.mbps ? `${p.copyRateLimit.mbps} MB/s` : '제한 없음',
  networkMap: p.networkMap?.length ?? 0, ipRules: p.ipRules?.length ?? 0, rpoMail: p.rpoMail !== false,
})
const drillText = (d: { enabled?: boolean; schedule?: unknown } | null | undefined) => {
  const s = d?.enabled ? parseDrillSchedule(d.schedule) : null
  return s ? describeDrillSchedule(s, true) : '꺼짐'
}

async function replicaJobs(prisma: any) {
  const rows = await prisma.migrationJob.findMany({ where: scopedJobWhere({}, await migrateScope()) as any, orderBy: { startedAt: 'desc' }, take: 500 })
  return (rows as any[]).filter(r => (r.config as any)?.replica === true)
}

const BRIDGE_RE = /^[A-Za-z0-9._-]{1,32}$/
function parseNetwork(v: any): TestNetwork {
  if (v?.mode === 'map' && Array.isArray(v.map)) {
    const map = (v.map as any[]).slice(0, 64).filter(r => typeof r?.source === 'string' && r.source.length <= 128).map(r => {
      const vlan = Number(r.vlan)
      return r.mode === 'bridge' && typeof r.bridge === 'string' && BRIDGE_RE.test(r.bridge)
        ? { source: r.source as string, mode: 'bridge' as const, bridge: r.bridge as string, vlan: Number.isInteger(vlan) && vlan >= 1 && vlan <= 4094 ? vlan : null }
        : { source: r.source as string, mode: 'down' as const }
    })
    return { mode: 'map', map }
  }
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

/** 복제할 수 있는 원본 (VMware) 과 그 VM — 하이퍼바이저 현황 캐시를 씀. XCP-ng 원본 DR 은 v1.2.x 에서 (엔진은 이미 지원) */
async function replicaSources(prisma: any) {
  const conns = await prisma.connection.findMany({ where: { type: 'vmware' }, select: HV_CONN_SELECT, orderBy: { name: 'asc' } })
  return mapLimited(conns as any[], 4, async c => {
    try {
      const m: any = await hvMonitorOf(c)
      return { id: c.id, name: c.name, type: c.type, ok: true, vms: (m.vms ?? []).filter((v: any) => !v.template).map((v: any) => ({ mor: v.mor, name: v.name, power: v.power ?? null, host: v.host ?? null })).sort((a: any, b: any) => String(a.name).localeCompare(String(b.name))) }
    } catch (e: any) {
      return { id: c.id, name: c.name, type: c.type, ok: false, error: String(e?.message || e), vms: [] }
    }
  })
}

/** 복제 하나 → SRM 작업 모양 (토폴로지·보호 상태가 그대로 그림) */
function srmJob(r: ReplicaSummary, raw: any, storageType: string) {
  const running = /^(delta_\d+|full_copy|preparing_disks|enabling_cbt|planning)$/.test(String(r.currentStep ?? '')) || ['full_copy', 'preparing_disks', 'enabling_cbt', 'planning'].includes(r.status)
  const status = r.failover ? 'failed_over'
    : (r.rpo.reason === 'error' || r.currentStep === 'replica_retry') ? 'error'
    : running ? 'syncing'
    : r.paused ? 'paused'
    : !r.hasCopy ? 'pending'
    : 'synced'
  return {
    id: r.id, name: r.name, vm_ids: r.targetVmid ? [r.targetVmid] : [], vm_names: [r.name], tags: [],
    source_cluster: r.sourceConnectionId, target_cluster: r.targetConnectionId, target_pool: r.targetStorage,
    storage_engine: storageType === 'zfspool' ? 'zfs' : storageType || 'rbd', target_node: r.targetNode, vmid_prefix: 0,
    status, schedule: r.scheduleText ?? '', schedule_spec: null, timezone: '', rpo_target: r.intervalSec,
    last_sync: r.lastSyncAt, next_sync: r.nextRunAt, retry_count: 0, throughput_bps: r.transfer?.bps ? r.transfer.bps * 8 : 0,
    rate_limit_mbps: 0, bandwidth_windows: [], network_mapping: {}, progress_percent: running ? (r.transfer?.pct ?? Number(raw.progress ?? 0)) : 100,
    error_message: r.lastError ?? undefined, created_at: raw.startedAt, updated_at: r.lastSyncAt ?? raw.startedAt,
  }
}

async function srmDashboard(prisma: any, raws: any[], replicas: ReplicaSummary[], drills: any[], tests: any[], ko: boolean) {
  const live = replicas.filter(r => r.active || r.failover)
  // 대상 저장소 종류 (토폴로지의 저장소 그림) · 사이트 이름과 노드 수
  const storageType = new Map<string, string>()
  const pveNodes = new Map<string, number>()
  // 사이트 복구 구성도(MoaviDrMap): 대상 저장소 사용률(노드/저장소) · 대상 API 응답 시간(ms, /nodes 한 번 걸린 시간)
  const storeUse = new Map<string, number>()
  const latency: Record<string, number> = {}
  for (const cid of new Set(live.map(r => r.targetConnectionId))) {
    try {
      const conn = await getConnectionById(cid)
      const t0 = Date.now()
      const nodes = await pveFetch<any[]>(conn as any, '/nodes').catch(() => null)
      if (nodes) latency[cid] = Date.now() - t0
      const [st, res] = await Promise.all([pveFetch<any[]>(conn as any, '/storage').catch(() => []), pveFetch<any[]>(conn as any, '/cluster/resources?type=storage').catch(() => [])])
      for (const x of st ?? []) storageType.set(`${cid}/${x.storage}`, String(x.type))
      for (const x of res ?? []) if (Number(x.maxdisk) > 0) storeUse.set(`${cid}/${x.node}/${x.storage}`, (Number(x.disk) / Number(x.maxdisk)) * 100)
      pveNodes.set(cid, (nodes ?? []).length)
    } catch { /* 대상이 안 닿으면 그림만 기본 */ }
  }
  const ids = [...new Set(live.flatMap(r => [r.sourceConnectionId, r.targetConnectionId]))]
  const conns: any[] = ids.length ? await prisma.connection.findMany({ where: { id: { in: ids } }, select: { ...HV_CONN_SELECT, locationLabel: true } }) : []
  const mon = new Map<string, any>()
  await mapLimited(conns.filter(c => c.type === 'vmware' || c.type === 'xcpng'), 4, async c => { mon.set(c.id, await hvMonitorOf(c).catch(() => null)) })
  const rawById = new Map(raws.map(j => [j.id, j]))
  const jobs = live.map(r => srmJob(r, rawById.get(r.id) ?? {}, storageType.get(`${r.targetConnectionId}/${r.targetStorage}`) ?? ''))
  const sites = conns.map(c => {
    const isSrc = live.some(r => r.sourceConnectionId === c.id)
    const mine = jobs.filter(j => (isSrc ? j.source_cluster : j.target_cluster) === c.id)
    const m = mon.get(c.id)
    return {
      cluster_id: c.id, name: c.name, role: isSrc ? 'primary' : 'dr', platform: c.type === 'xcpng' ? 'xcpng' : c.type === 'vmware' ? 'vmware' : 'proxmox',
      status: isSrc && m === null ? 'offline' : mine.length && mine.every(j => j.status === 'error') ? 'degraded' : 'online',
      node_count: isSrc ? (m?.hosts?.length ?? 0) : (pveNodes.get(c.id) ?? 0),
      vm_count: isSrc ? (m?.vms?.length ?? mine.length) : mine.length,
    }
  })
  // 최근 24시간 복제 기록 (복제량 · 오류) 과 최근 활동
  const day = Date.now() - 86_400_000
  let bytes = 0, errors = 0
  const activity: any[] = []
  for (const j of raws) {
    const name = j.sourceVmName || j.sourceVmId
    for (const h of ((j.config as any)?.replicaState?.history ?? []) as any[]) {
      const at = Date.parse(h.at)
      if (at >= day) { bytes += Number(h.bytes ?? 0); if (!h.ok) errors++ }
      activity.push({
        timestamp: h.at, type: h.kind === 'failover' ? 'failover' : h.ok ? 'sync' : 'error', severity: h.ok ? (h.kind === 'failover' ? 'warning' : 'success') : 'error',
        message: h.kind === 'failover'
          ? (ko ? `${name}: 장애 시 Proxmox 에서 켬${h.ok ? '' : ' — 실패'}` : `${name}: failed over to Proxmox${h.ok ? '' : ' — failed'}`)
          : h.kind === 'reprotect'
          ? (ko ? `${name}: VMware 기준으로 다시 보호${h.ok ? ' — DR VM 을 지우고 처음부터 복제' : ` — 실패 (${h.error ?? ''})`}` : `${name}: protected again from VMware${h.ok ? ' — DR VM removed, copying from the start' : ` — failed (${h.error ?? ''})`}`)
          : h.ok
            ? (ko ? `${name}: ${h.kind === 'full' ? '첫 복제' : '복제'} 완료${h.bytes ? ` (${(h.bytes / 1073741824).toFixed(2)} GB)` : ''}` : `${name}: ${h.kind === 'full' ? 'first copy' : 'sync'} done${h.bytes ? ` (${(h.bytes / 1073741824).toFixed(2)} GB)` : ''}`)
            : (ko ? `${name}: 복제 실패 — ${h.error ?? ''}` : `${name}: sync failed — ${h.error ?? ''}`),
      })
    }
  }
  for (const d of drills) {
    if (d.state === 'running') continue
    const p = d.results.filter((r: any) => r.ok).length
    activity.push({ timestamp: d.finishedAt ?? d.startedAt, type: 'plan_tested', severity: d.state === 'passed' ? 'success' : 'error',
      message: ko ? `DR 훈련 ${d.state === 'passed' ? '통과' : '실패'} — ${d.groupName} (${d.results.length}대 중 ${p}대)` : `DR drill ${d.state} — ${d.groupName} (${p} of ${d.results.length})` })
  }
  for (const t of tests) {
    if (t.kind !== 'test') continue
    activity.push({ timestamp: t.createdAt, type: 'job_created', severity: t.state === 'failed' ? 'error' : 'info',
      message: ko ? `테스트 VM ${t.vmid ?? ''} ${t.vmName} — ${t.state === 'promoted' ? '운영으로 전환' : t.state === 'failed' ? '실패' : '만듦'}` : `Test VM ${t.vmid ?? ''} ${t.vmName} — ${t.state}` })
  }
  activity.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
  const protectedLive = live.filter(r => r.hasCopy && !r.failover)
  const ages = protectedLive.map(r => r.rpo.ageSec).filter((x): x is number => typeof x === 'number')
  const totalSrcVms = sites.filter(s => s.role === 'primary').reduce((n, s) => n + s.vm_count, 0)
  const count = (st: string) => jobs.filter(j => j.status === st).length
  // 구성도용: 연결 위치 · 주소, VM 마다 원본 데이터스토어와 대상 저장소(사용률)
  const hostOf = (u: string) => { try { return new URL(u).hostname } catch { return '' } }
  const map = {
    sites: Object.fromEntries(conns.map(c => [c.id, { location: c.locationLabel ?? null, host: hostOf(String(c.baseUrl ?? '')), hosts: mon.get(c.id)?.hosts?.length ?? null }])),
    stores: Object.fromEntries(live.map(r => {
      const m = mon.get(r.sourceConnectionId)
      const vm = m?.vms?.find((v: any) => v.mor === r.sourceVmId)
      const source = (vm?.datastores ?? []).map((mor: string) => m.datastores.find((d: any) => d.mor === mor)).filter(Boolean)
        .map((d: any) => ({ name: d.name, type: d.type, usedPct: d.capacity > 0 ? ((d.capacity - d.free) / d.capacity) * 100 : null }))
      const target = (r.storages.length ? r.storages : [r.targetStorage]).filter(Boolean)
        .map(id => ({ name: id, type: storageType.get(`${r.targetConnectionId}/${id}`) ?? '', usedPct: storeUse.get(`${r.targetConnectionId}/${r.targetNode}/${id}`) ?? null }))
      return [r.id, { source, target }]
    })),
    latencyMs: latency,
  }
  return {
    map,
    sites, jobs, connectivity: sites.some(s => s.status === 'offline') ? 'degraded' : 'connected',
    kpis: {
      protected_vms: protectedLive.length, unprotected_vms: Math.max(0, totalSrcVms - live.length),
      avg_rpo_seconds: ages.length ? Math.round(ages.reduce((a, b) => a + b, 0) / ages.length) : 0,
      last_sync: protectedLive.map(r => r.lastSyncAt).filter(Boolean).sort().pop() ?? '', replicated_bytes: bytes, error_count: errors,
      total_jobs: jobs.length, rpo_compliance: protectedLive.length ? Math.round((protectedLive.filter(r => r.rpo.ok).length / protectedLive.length) * 100) : 0,
      concurrent_jobs: count('syncing'), max_concurrent_jobs: 0,
    },
    summary: { synced: count('synced'), syncing: count('syncing'), pending: count('pending'), error: count('error'), paused: 0, no_match: 0, partial: 0 },
    activity: activity.slice(0, 40),
  }
}

export async function GET(req: Request) {
  const denied = await checkPermission(PERMISSIONS.VM_MIGRATE)
  if (denied) return denied
  const url = new URL(req.url)
  const ko = (url.searchParams.get('lang') ?? 'ko') !== 'en'
  const prisma = await getSessionPrisma()
  const tenantId = await getCurrentTenantId()
  const licensed = await hasServerFeature(Features.MOAVI_REPLICA)

  if (url.searchParams.get('sources')) return NextResponse.json({ data: await replicaSources(prisma) })

  // 마법사의 사전 점검 · 네트워크 단계 — VM 마다 원본 포트그룹 · 복구 지점 가능 여부 · 대상 여유 공간 · 상태
  const preflightFor = url.searchParams.get('preflight')
  if (preflightFor) {
    const ids = preflightFor.split(',').filter(Boolean).slice(0, 200)
    const scope = await migrateScope()
    const jobs = await prisma.migrationJob.findMany({ where: scopedJobWhere({ id: { in: ids } }, scope) as any })
    const storageCache = new Map<string, any[]>()
    const storagesOf = async (connId: string, node: string) => {
      const k = `${connId}/${node}`
      if (!storageCache.has(k)) {
        const conn = await getConnectionById(connId).catch(() => null)
        storageCache.set(k, conn ? await pveFetch<any[]>(conn as any, `/nodes/${encodeURIComponent(node)}/storage?content=images&enabled=1`).catch(() => []) ?? [] : [])
      }
      return storageCache.get(k)!
    }
    const POINT_TYPES = new Set(['zfspool', 'lvmthin', 'rbd'])
    // 원본 VM 의 고정 IP (VMware Tools) — IP 규칙으로 복구 사이트 IP 를 미리 채움. 원본 연결마다 한 번 로그인
    const sessions = new Map<string, Promise<SoapSession | null>>()
    const sessionOf = (connId: string) => {
      if (!sessions.has(connId)) sessions.set(connId, (async () => {
        const conn: any = await prisma.connection.findUnique({ where: { id: connId }, select: { baseUrl: true, apiTokenEnc: true, insecureTLS: true, type: true } }).catch(() => null)
        if (!conn || conn.type !== 'vmware' || !conn.apiTokenEnc) return null
        const creds = decryptSecret(conn.apiTokenEnc)
        const i = creds.indexOf(':')
        return soapLogin(conn.baseUrl.replace(/\/$/, ''), i > 0 ? creds.slice(0, i) : 'root', i > 0 ? creds.slice(i + 1) : creds, conn.insecureTLS).catch(() => null)
      })())
      return sessions.get(connId)!
    }
    const out = await mapLimited(ids, 4, async id => {
      const job: any = jobs.find((j: any) => j.id === id)
      if (!job) return { jobId: id, found: false }
      const c = (job.config ?? {}) as Record<string, any>
      const st = c.replicaState ?? {}
      const nics: any[] = Array.isArray(st.vmConfig?.nics) ? st.vmConfig.nics : Array.isArray(c.vmConfig?.nics) ? c.vmConfig.nics : []
      const disks: any[] = Array.isArray(st.disks) ? st.disks : []
      const used = [...new Set<string>(disks.map(d => String(d.storage)).filter(Boolean))]
      const all = c.targetConnectionId && c.targetNode ? await storagesOf(c.targetConnectionId, c.targetNode) : []
      const info = used.map(sid => {
        const s = all.find(x => x.storage === sid)
        return { id: sid, type: String(s?.type ?? ''), availBytes: Number(s?.avail) || 0, points: POINT_TYPES.has(String(s?.type ?? '')) }
      })
      const diskBytes = disks.reduce((n, d) => n + (Number(d.capacityBytes) || 0), 0)
      let guestIps: Array<{ index: number; mac: string; address: string; prefix: number; gateway: string | null; dns: string[] }> = []
      if (st.engine !== 'xcpng' && job.sourceConnectionId && job.sourceVmId) {
        const ses = await sessionOf(job.sourceConnectionId)
        const ips = ses ? await soapGetGuestStaticIpv4(ses, job.sourceVmId).catch(() => []) : []
        const macIdx = (mac: string) => nics.findIndex(n => String(n?.macAddress ?? n?.mac ?? '').toLowerCase() === mac.toLowerCase())
        guestIps = ips.map(ip => ({ index: Math.max(0, macIdx(ip.mac)), mac: ip.mac, address: ip.address, prefix: ip.prefixLength, gateway: ip.gateway ?? null, dns: ip.dns }))
      }
      return {
        jobId: id, found: true, name: job.sourceVmName, engine: st.engine === 'xcpng' ? 'xcpng' : 'vmware',
        status: job.status, hasCopy: hasReplicaCopy(c), failedOver: !!c.replicaFailover, lastError: st.lastError ?? null,
        // CBT 기준점 — 디스크마다 changeId 가 있으면 다음 복제는 바뀐 블록만
        cbt: disks.length ? disks.every(d => d.changeId && d.changeId !== '*') : null,
        networks: [...new Set(nics.map(n => String(n?.network ?? '')).filter(Boolean))],
        storages: info, diskBytes, guestIps,
        pointsSupported: info.length > 0 && info.every(x => x.points) && new Set(info.map(x => x.type)).size === 1,
        targetConnectionId: c.targetConnectionId ?? null, targetNode: c.targetNode ?? null,
        isWindows: /windows/i.test(String(st.vmConfig?.guestOS ?? c.vmConfig?.guestOS ?? '')),
      }
    })
    // 대상 노드의 브리지 (네트워크 단계 선택지)
    const first: any = out.find((x: any) => x.found && x.targetConnectionId)
    let bridges: string[] = []
    if (first) {
      const conn = await getConnectionById(first.targetConnectionId).catch(() => null)
      const bs = conn ? await pveFetch<any[]>(conn as any, `/nodes/${encodeURIComponent(first.targetNode)}/network?type=any_bridge`).catch(() => []) : []
      bridges = (bs ?? []).map(b => String(b?.iface || '')).filter(Boolean).sort()
    }
    for (const p of sessions.values()) void p.then(x => x && soapLogout(x).catch(() => {}))
    return NextResponse.json({ data: { members: out, bridges } })
  }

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
  // 지워진 VM(예비본·장애 시 켠 VM)의 복제는 대시보드·목록에서 뺌
  // 그룹 정책의 복구 시점 목표(RPO)가 있으면 그 VM 은 그 목표로 판정
  const rpoTarget = new Map<string, number>()
  for (const g of groups) if (g.policy.rpoTargetMin) for (const m of g.members) rpoTarget.set(m.jobId, g.policy.rpoTargetMin * 60)
  const replicas = jobs.map(j => replicaSummary(j, ko, rpoTarget.get(j.id), isReplicaRunning(j.id))).filter(r => !r.targetDeleted)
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
    syncing: live.filter(r => /^(delta_\d+|full_copy|preparing_disks|enabling_cbt|planning)$/.test(String(r.currentStep ?? ''))).length,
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
      /** 그룹 복제 주기와 다른 주기로 도는 VM 수 (VM 화면에서 따로 바꾼 경우) */
      scheduleDiffers: g.policy.replicaSchedule ? members.filter(m => m.replica && JSON.stringify(m.replica.schedule) !== JSON.stringify(g.policy.replicaSchedule)).length : 0,
      policyText: { replicaSchedule: g.policy.replicaSchedule ? describeReplicaSchedule(g.policy.replicaSchedule, ko) : null },
    }
  }
  if (url.searchParams.get('summary')) {
    return NextResponse.json({ data: { licensed, kpis, groups: groups.map(groupView).map(g => ({ id: g.id, name: g.name, vms: g.members.length, rpoOk: g.rpoOk, lastSyncAt: g.lastSyncAt, lastDrill: g.lastDrill, drillRunning: g.drillRunning })) } })
  }
  const dashboard = await srmDashboard(prisma, jobs, replicas, drills, tests, ko).catch((e: any) => { console.error('[dr] dashboard', e); return null })
  return NextResponse.json({
    data: {
      licensed, kpis, dashboard, groups: groups.map(groupView), replicas: replicas.filter(r => r.active || r.failover),
      tests: tests.map(({ log, ...t }) => ({ ...t, lastLog: log[log.length - 1] ?? null })), drills,
    },
  })
}

async function handlePost(req: Request) {
  const denied = await checkPermission(PERMISSIONS.VM_MIGRATE)
  if (denied) return denied
  const body = (await req.json().catch(() => ({}))) as Record<string, any>
  const action = String(body.action || '')
  // 지우기는 라이선스와 상관없이 (정리)
  if (!['removeTest', 'deleteGroup', 'cancelDrill', 'powerTest'].includes(action) && !(await hasServerFeature(Features.MOAVI_REPLICA))) {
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
          // 끝낸(지운) 복제는 조용히 뺌 — 남아 있으면 그룹을 고칠 수 없게 되므로
          if (!(await scoped(String(m?.jobId)))) continue
          if (members.some(x => x.jobId === m.jobId)) continue
          // 이 탭은 VMware → Proxmox DR — 새로 넣는 VM 은 VMware 원본만 (XCP-ng 원본 DR 은 v1.2.x 에서)
          const had = body.id ? (await getGroup(tenantId, String(body.id)))?.members.some(x => x.jobId === String(m.jobId)) : false
          if (!had) {
            const job = await scoped(String(m.jobId))
            const src = job?.sourceConnectionId ? await prisma.connection.findUnique({ where: { id: job.sourceConnectionId }, select: { type: true } }) : null
            if (src && src.type !== 'vmware') return bad(`'${job?.sourceVmName || m.jobId}' is not replicated from VMware. VMware → Proxmox DR takes VMware VMs only.`, 400)
          }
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
        // 한 VM 은 한 그룹에만 — 그룹마다 복제 주기·훈련이 달라 겹치면 서로 덮어씀
        const others = (await listGroups(tenantId)).filter(g => g.id !== old?.id)
        for (const m of members) {
          const other = others.find(g => g.members.some(x => x.jobId === m.jobId))
          if (other) {
            const j = await scoped(m.jobId)
            return bad(`'${j?.sourceVmName || m.jobId}' is already in the replication job '${other.name}'. A VM can be in one job only — remove it there first.`, 409)
          }
        }
        const policy: GroupPolicy = 'policy' in body ? parseGroupPolicy(body.policy) : old?.policy ?? DEFAULT_POLICY
        // 그룹 복제 주기 — 그룹의 모든 VM 복제에 적용 (새로 넣은 VM 포함)
        // 그룹 정책을 VM 복제마다 — 주기 · 복구 지점 · 앱 일관성 · 대역폭 · 복구 사이트 네트워크 (다음 패스부터)
        let scheduleApplied = 0
        for (const m of members) {
          const job = await scoped(m.jobId)
          if (!job) continue
          const c = (job.config ?? {}) as Record<string, any>
          const patch: Record<string, any> = {}
          if (policy.replicaSchedule && JSON.stringify(c.replicaSchedule ?? null) !== JSON.stringify(policy.replicaSchedule)) { patch.replicaSchedule = policy.replicaSchedule; scheduleApplied++ }
          if ('policy' in body) {
            patch.replicaPoints = policy.points ?? null
            patch.replicaQuiesce = policy.quiesce === true
            // 대역폭 · 네트워크 대응은 작업이 정했을 때만 덮어씀 (VM 마다 복제 시작 때 정한 값은 작업이 그 값을 거둘 때만 지움)
            if (policy.copyRateLimit) patch.copyRateLimit = policy.copyRateLimit
            else if (old?.policy?.copyRateLimit) patch.copyRateLimit = undefined
            if (policy.networkMap?.length) patch.networkMap = policy.networkMap
            else if (old?.policy?.networkMap?.length) patch.networkMap = undefined
          }
          const next = { ...c, ...patch }
          if (JSON.stringify(next) !== JSON.stringify(c)) await prisma.migrationJob.update({ where: { id: job.id }, data: { config: next } })
        }
        const id = await saveGroup({ policy,
          id: old?.id, tenantId, name, members, testNetwork: parseNetwork(body.testNetwork), testKeepHours: keepHoursOf(body.testKeepHours),
          copyStorage: 'copyStorage' in body ? storageName(body.copyStorage) : old?.copyStorage ?? null, drill, nextDrillAt: drill.enabled && schedule ? new Date(nextDrillRun(schedule, Date.now())).toISOString() : null,
        })
        // 어떤 VM 을 넣고 뺐는지 감사 기록에 (이름으로)
        const nameOfJob = async (jobId: string) => { const j = await scoped(jobId); return j?.sourceVmName || j?.sourceVmId || jobId }
        const before = new Set((old?.members ?? []).map(m => m.jobId)), after = new Set(members.map(m => m.jobId))
        const added = await Promise.all([...after].filter(x => !before.has(x)).map(nameOfJob))
        const removed = await Promise.all([...before].filter(x => !after.has(x)).map(nameOfJob))
        await audit(old ? 'update' : 'create', 'dr_group', id, name, {
          vms: members.length, drill: drill.enabled, ...(added.length && { addedVms: added }), ...(removed.length && { removedVms: removed }),
          ...(old && old.name !== name && { renamedFrom: old.name }),
          // 예약 훈련을 켜고 끄거나 바꾼 것 (전·후)
          ...(old && drillText(old.drill) !== drillText(drill) && { drillSchedule: { before: drillText(old.drill), after: drillText(drill) } }),
          ...(!old && drill.enabled && { drillSchedule: drillText(drill) }),
          // 그룹 정책 (전·후) · 복제 주기를 바꾼 VM 수
          ...(old && JSON.stringify(old.policy) !== JSON.stringify(policy) && { policy: { before: policyText(old.policy), after: policyText(policy) } }),
          ...(!old && { policy: policyText(policy) }),
          ...(scheduleApplied && { scheduleAppliedVms: scheduleApplied }),
        })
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
        const at = typeof body.at === 'string' && Number.isFinite(Date.parse(body.at)) ? new Date(body.at).toISOString() : null
        // VM 별 복구: 작업에 든 VM 만 받음
        const jobIds = Array.isArray(body.jobIds) ? [...new Set(body.jobIds.map(String))].filter(id => g.members.some(m => m.jobId === id)) : null
        if (Array.isArray(body.jobIds) && !jobIds?.length) return bad('Pick at least one VM of the job')
        await startGroupFailover(g, body.networkDown !== false, { at, useIdentity: body.useIdentity === true, ...(jobIds && { jobIds }) })
        await audit('start', 'dr_group', g.id, g.name, { what: 'failover', networkDown: body.networkDown !== false, ...(at && { recoveryPoint: at }), useIdentity: body.useIdentity === true,
          ...(jobIds && jobIds.length < g.members.length && { jobIds }) })
        return NextResponse.json({ data: { state: 'started' } })
      }
      case 'reprotect': {
        // 장애 전환의 짝 — VMware 기준으로 다시 보호: 원본이 살아 있는 VM 만, DR 에서 켠 VM 을 지우고 처음부터 복제
        const g = await getGroup(tenantId, String(body.groupId))
        if (!g) return bad('Group not found', 404)
        if (String(body.confirm ?? '') !== g.name) return bad('Type the group name to confirm')
        const pick = Array.isArray(body.jobIds) ? new Set(body.jobIds.map(String)) : null
        const jobs: any[] = []
        for (const m of g.members) {
          if (pick && !pick.has(m.jobId)) continue
          const job = await scoped(m.jobId)
          if (job && !reprotectBlocker(job as any)) jobs.push(job)
        }
        if (!jobs.length) return bad('No VM of this job is failed over', 409)
        // 원본이 하나라도 없으면 아무것도 지우지 않음 (DR VM 이 유일한 운영본일 수 있음)
        for (const job of jobs) {
          const why = await reprotectPreflight(prisma, job)
          if (why) return bad(`${job.sourceVmName || job.sourceVmId}: ${why}`, 409)
        }
        reprotectInBackground(tenantId, jobs.map(j => j.id), by)
        await audit('start', 'dr_group', g.id, g.name, { what: 'reprotect from VMware', vms: jobs.map(j => j.sourceVmName || j.sourceVmId) })
        return NextResponse.json({ data: { state: 'started', count: jobs.length } })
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
        await saveGroup({ ...g, policy: { ...g.policy, replicaSchedule: schedule } })
        await audit('update', 'dr_group', g.id, g.name, { what: 'replica schedule', schedule: describeReplicaSchedule(schedule, true) })
        return NextResponse.json({ data: { schedule } })
      }
      case 'createTest': {
        const job = await scoped(String(body.jobId))
        if (!job) return bad('Replica not found', 404)
        const id = await startTestVm({
          tenantId, jobId: job.id, groupId: body.groupId ? String(body.groupId) : null, network: parseNetwork(body.network),
          identity: parseGuestIdentity(body.identity), keepHours: keepHoursOf(body.keepHours), start: body.start !== false,
          copyStorage: storageName(body.copyStorage), createdBy: by, pointId: typeof body.pointId === 'string' ? body.pointId : null,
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
            start: body.start !== false, copyStorage: g.copyStorage, createdBy: by, pointId: pointBefore(job.config, typeof body.at === 'string' ? body.at : null),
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
      case 'powerTest': {
        const t = await getTest(tenantId, String(body.id))
        if (!t) return bad('Not found', 404)
        const op = ['start', 'shutdown', 'stop'].includes(body.op) ? body.op : null
        if (!op) return bad('Unknown power action')
        await powerTestVm(t, op)
        await audit(op === 'start' ? 'start' : 'stop', 'dr_test', t.id, t.vmName, { op })
        return NextResponse.json({ data: { ok: true } })
      }
      case 'cancelDrill': {
        const d = await getDrill(tenantId, String(body.id))
        if (!d) return bad('Not found', 404)
        if (d.state !== 'running') return bad('The drill is not running', 409)
        requestDrillCancel(d.id, by ?? 'a user')
        await audit('stop', 'dr_drill', d.id, d.groupName, { what: 'stop drill' })
        return NextResponse.json({ data: { state: 'stopping' } })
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

// MOAVI: 성공한 작업은 위에서 스스로 감사 기록을 남김 — 권한 거절·검사 실패·오류처럼 그 전에 끝난 요청은 withAudit 이 실패로 남김
export const POST = withAudit({ category: 'replication', resourceType: 'moavi_dr' }, handlePost)
