// MOAVI 관리 서버 이중화 (2대 액티브-스탠바이) — 설정 > 플랫폼 > 관리 서버 이중화
//  GET  : 상태 — 서버 도구(install/ha/moavi-ha)가 주 서버 DB 에 남긴 moavi_ha_status · moavi_ha_events, 그리고 pg_stat_replication(대기 서버 복제)
//         + 화면 구성 작업(moavi_ha_jobs) · 등록 코드(moavi_ha_enroll) 진행 · 이 서버의 이중화 도구(moavi-ha-agent)가 살아 있는지
//  POST : { action } — 요청을 DB 표에 남기면 서버 도구(컨테이너 밖 root)가 처리. 화면은 결과를 기다리지 않음
//    switchover · resync        : moavi_ha_requests (기존 — watch 가 10초 안에)
//    setup {vip, peer, witness?}: 이 서버를 주 서버로 구성하고 일회용 등록 코드를 만듦 (agent, 5초 안에)
//    reissue                    : 대기 서버가 아직 안 붙었을 때 새 등록 코드
//    take-code {jobId}          : 등록 코드를 한 번 보여 주고 DB 에서 지움
//    join {code}                : (대기 서버가 될 서버의 화면에서) 등록 코드로 주 서버에 연결
//    uninstall                  : 이중화 해제 (대기 서버가 먼저 빠진 것을 확인한 뒤에만 주 서버를 해제)
//    provision {...}            : Proxmox 에 대기 서버 VM 을 새로 만들어 설치·구성까지 (VM 은 이 화면이, 설치는 서버 도구가)
//  읽기는 제공자 관리자만(라이선스가 끝나도 상태는 보이게), 요청은 Enterprise 추가 옵션(control_plane_ha) + 제공자 관리자
//   예외: join 은 제공자 관리자만 — 새로 설치한 대기 서버에는 아직 라이선스가 없음. 코드는 라이선스가 있는 주 서버만 만들 수 있고,
//   연결되면 대기 서버는 주 서버의 DB(라이선스 포함)를 그대로 받음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/ha/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'
import { withAudit } from '@/lib/audit/withAudit'
import { getServerSession } from 'next-auth'

import { authOptions } from '@/lib/auth/config'
import { hasServerFeature } from '@/lib/auth/requireEnterprise'
import { audit, auditResource } from '@/lib/audit'
import { prisma } from '@/lib/db/prisma'
import { Features } from '@/lib/license/features'
import { checkProvision, checkSetup, isEnrollCode, JOB_DDL, type JobKind } from '@/lib/moavi/ha/jobs'
import { runProvisionVm, sweepProvisionJobs } from '@/lib/moavi/ha/provision'
import { haWriteGuard } from '@/lib/orchestrator/haRoute'
import { PERMISSIONS } from '@/lib/rbac'
import { requireProviderAdmin } from '@/lib/tenant/providerGuard'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const db = prisma as any
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

async function tableExists(name: string): Promise<boolean> {
  const r: any[] = await db.$queryRawUnsafe(`SELECT to_regclass($1) IS NOT NULL AS ok`, name)
  return r?.[0]?.ok === true
}

let tablesReady = false
async function ensureJobTables() {
  if (tablesReady) return
  for (const q of JOB_DDL) await db.$executeRawUnsafe(q)
  tablesReady = true
}

const KIND_KO: Record<string, string> = { setup: '주 서버 구성', reissue: '새 등록 코드', join: '대기 서버 연결', uninstall: '이중화 해제', provision: '대기 서버 VM 만들기' }

/** 끝난 작업의 결과를 감사 기록에 (요청자·결과) — 서버 도구는 감사 표에 직접 쓰지 않으므로 화면이 조회 때 옮김 */
async function auditFinishedJobs() {
  const rows: any[] = await db.$queryRawUnsafe(`UPDATE moavi_ha_jobs SET audited = true WHERE id IN (SELECT id FROM moavi_ha_jobs WHERE state IN ('done', 'failed') AND NOT audited ORDER BY id LIMIT 10) RETURNING id, kind, requested_by, state, result, params, vm`)
  for (const r of rows) {
    const p = { ...(r.params || {}) }
    delete p.code
    await audit({
      action: r.kind === 'uninstall' ? 'delete' : 'update', category: 'settings' as any, resourceType: 'ha', resourceId: 'moavi-ha',
      resourceName: `${KIND_KO[r.kind] || r.kind} 결과`, status: r.state === 'done' ? 'success' : 'failure',
      errorMessage: r.state === 'done' ? undefined : String(r.result || '').slice(0, 500),
      userId: 'system:moavi-ha', userEmail: r.requested_by || undefined,
      details: { job: Number(r.id), kind: r.kind, result: r.result, params: p, vm: r.vm ?? undefined, requestedBy: r.requested_by },
    }).catch(() => {})
  }
}

const REQ_KO: Record<string, string> = { switchover: '수동 전환', resync: '대기 서버 다시 맞추기', detach: '대기 서버 빼기(해제)' }
/** 전환·다시 맞추기 요청의 결과도 감사 기록에 — 감사 칸이 없던 예전 요청은 기록한 것으로 둠 */
async function auditFinishedRequests() {
  if (!(await tableExists('moavi_ha_requests'))) return
  await db.$executeRawUnsafe(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'moavi_ha_requests' AND column_name = 'audited') THEN
    ALTER TABLE moavi_ha_requests ADD COLUMN audited boolean NOT NULL DEFAULT true; ALTER TABLE moavi_ha_requests ALTER COLUMN audited SET DEFAULT false; END IF; END $$`)
  const rows: any[] = await db.$queryRawUnsafe(`UPDATE moavi_ha_requests SET audited = true WHERE id IN (SELECT id FROM moavi_ha_requests WHERE state IN ('done', 'failed') AND NOT audited ORDER BY id LIMIT 10) RETURNING id, action, requested_by, state, result`)
  for (const r of rows) {
    await audit({
      action: 'update', category: 'settings' as any, resourceType: 'ha', resourceId: 'moavi-ha',
      resourceName: `${REQ_KO[r.action] || r.action} 결과`, status: r.state === 'done' ? 'success' : 'failure',
      errorMessage: r.state === 'done' ? undefined : String(r.result || '').slice(0, 500),
      userId: 'system:moavi-ha', userEmail: r.requested_by || undefined,
      details: { request: Number(r.id), action: r.action, result: r.result, requestedBy: r.requested_by },
    }).catch(() => {})
  }
}

async function jobsView() {
  await auditFinishedRequests().catch(() => {})
  if (!(await tableExists('moavi_ha_jobs'))) return { agent: null, job: null, enroll: null }
  sweepProvisionJobs().catch(() => {})
  await auditFinishedJobs().catch(() => {})
  const [agents, jobs, enrolls]: any[][] = await Promise.all([
    db.$queryRawUnsafe(`SELECT node, version, role, seen_at, seen_at > now() - interval '90 seconds' AS alive FROM moavi_ha_agent ORDER BY seen_at DESC LIMIT 1`),
    db.$queryRawUnsafe(`SELECT id, at, kind, requested_by, state, stage, right(COALESCE(log, ''), 6000) AS log, code IS NOT NULL AS has_code, done_at, result, vm FROM moavi_ha_jobs WHERE at > now() - interval '1 day' ORDER BY id DESC LIMIT 1`),
    db.$queryRawUnsafe(`SELECT id, peer, expires_at, used_at, progress, progress_at, done, blob <> '' AS live FROM moavi_ha_enroll ORDER BY id DESC LIMIT 1`),
  ])
  const a = agents[0], j = jobs[0], e = enrolls[0]
  return {
    agent: a ? { node: a.node, version: a.version, role: a.role, seenAt: a.seen_at, alive: a.alive === true } : null,
    job: j ? { id: Number(j.id), at: j.at, kind: j.kind, by: j.requested_by, state: j.state, stage: j.stage, log: j.log, hasCode: j.has_code === true, doneAt: j.done_at, result: j.result, vm: j.vm ?? null } : null,
    enroll: e ? { id: Number(e.id), peer: e.peer, expiresAt: e.expires_at, usedAt: e.used_at, progress: e.progress, progressAt: e.progress_at, done: e.done === true, live: e.live === true } : null,
  }
}

export async function GET() {
  const denied = await requireProviderAdmin(PERMISSIONS.ADMIN_SETTINGS)
  if (denied) return denied
  const licensed = await hasServerFeature(Features.HA)
  try {
    const jv = await jobsView()
    if (!(await tableExists('moavi_ha_status'))) return NextResponse.json({ data: { configured: false, licensed, ...jv } })
    const [nodes, events, requests, replication]: any[][] = await Promise.all([
      db.$queryRawUnsafe(`SELECT node, role, keepalived, vip, vip_held, witness, witness_ok, peer, peer_ok, local_ip, needs_rejoin, version, updated_at FROM moavi_ha_status ORDER BY role, node`),
      db.$queryRawUnsafe(`SELECT id, at, node, kind, message FROM moavi_ha_events ORDER BY id DESC LIMIT 30`),
      db.$queryRawUnsafe(`SELECT id, at, action, requested_by, state, done_at, result FROM moavi_ha_requests ORDER BY id DESC LIMIT 5`),
      db.$queryRawUnsafe(`SELECT host(client_addr) AS client, state, sync_state, application_name,
          EXTRACT(EPOCH FROM replay_lag)::float8 AS replay_lag_sec,
          (pg_current_wal_lsn() - replay_lsn)::float8 AS lag_bytes, backend_start
        FROM pg_stat_replication`),
    ])
    const primary = nodes.find(n => n.role === 'primary') ?? null
    return NextResponse.json({
      data: {
        // 해제한 뒤 남은 상태 행은 무시 — 이 서버 도구가 단독(single)이라고 알리면 구성 안 됨으로
        configured: nodes.length > 0 && !(jv.agent?.alive && jv.agent.role === 'single'),
        licensed,
        ...jv,
        primary: primary && {
          node: primary.node, vip: primary.vip, vipHeld: primary.vip_held, keepalived: primary.keepalived, witness: primary.witness, witnessOk: primary.witness_ok,
          peer: primary.peer, peerOk: primary.peer_ok, localIp: primary.local_ip, version: primary.version, updatedAt: primary.updated_at,
        },
        standby: replication.map(r => ({ client: r.client, state: r.state, syncState: r.sync_state, replayLagSec: num(r.replay_lag_sec), lagBytes: num(r.lag_bytes), since: r.backend_start })),
        events: events.map(e => ({ id: Number(e.id), at: e.at, node: e.node, kind: e.kind, message: e.message })),
        requests: requests.map(r => ({ id: Number(r.id), at: r.at, action: r.action, by: r.requested_by, state: r.state, doneAt: r.done_at, result: r.result })),
      },
    })
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message || e) }, { status: 500 })
  }
}

async function requester(): Promise<string> {
  const session = await getServerSession(authOptions)
  return (session?.user as any)?.email || (session?.user as any)?.name || 'unknown'
}

async function busyJob(): Promise<any | null> {
  const r: any[] = await db.$queryRawUnsafe(`SELECT id, kind, state FROM moavi_ha_jobs WHERE state IN ('pending', 'running', 'vm') AND at > now() - interval '2 hours' ORDER BY id DESC LIMIT 1`)
  return r[0] ?? null
}

async function agentAlive(): Promise<{ alive: boolean; role?: string }> {
  const r: any[] = await db.$queryRawUnsafe(`SELECT role FROM moavi_ha_agent WHERE seen_at > now() - interval '90 seconds' ORDER BY seen_at DESC LIMIT 1`)
  return r[0] ? { alive: true, role: r[0].role } : { alive: false }
}

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

async function insertJob(kind: JobKind, params: Record<string, unknown>, state = 'pending'): Promise<number> {
  const by = await requester()
  const rows: any[] = await db.$queryRawUnsafe(
    `INSERT INTO moavi_ha_jobs (kind, params, requested_by, state, started_at) VALUES ($1, $2::jsonb, $3, $4, CASE WHEN $4 = 'vm' THEN now() END) RETURNING id`,
    kind, JSON.stringify(params), by, state)
  return Number(rows[0].id)
}

async function handleJob(action: string, body: any): Promise<Response> {
  // join 만 라이선스 없이 (위 머리말) — 나머지는 Enterprise 이중화 옵션 + 제공자 관리자
  const guard = action === 'join' ? await requireProviderAdmin(PERMISSIONS.ADMIN_SETTINGS) : await haWriteGuard()
  if (guard) return guard
  await ensureJobTables()

  if (action === 'take-code') {
    const id = Number(body?.jobId)
    if (!Number.isInteger(id)) return bad('작업 번호(jobId)가 없습니다')
    const r: any[] = await db.$queryRawUnsafe(`UPDATE moavi_ha_jobs j SET code = NULL FROM (SELECT id, code FROM moavi_ha_jobs WHERE id = $1 FOR UPDATE) o WHERE j.id = o.id AND o.code IS NOT NULL RETURNING o.code`, id)
    if (!r[0]?.code) return bad('등록 코드를 이미 보여 주었거나 만료되었습니다 — 필요하면 새 코드를 만드세요', 404)
    await auditResource('read', 'settings' as any, 'ha', 'moavi-ha', '등록 코드 보기', { job: id }).catch(() => {})
    return NextResponse.json({ data: { code: r[0].code } })
  }

  const agent = await agentAlive()
  if (!agent.alive) return bad('이 서버의 이중화 도구(moavi-ha-agent)가 응답하지 않습니다 — 이 버전으로 업그레이드했는지 확인하거나 셸 명령으로 구성하세요', 409)
  const busy = await busyJob()
  if (busy) return bad(`이미 진행 중인 작업이 있습니다 (#${busy.id} ${KIND_KO[busy.kind] || busy.kind})`, 409)
  const configured = agent.role === 'ha'

  let id: number
  let name: string
  let details: Record<string, unknown>
  switch (action) {
    case 'setup': {
      if (configured) return bad('이미 이중화가 구성되어 있습니다', 409)
      const v = checkSetup(body || {})
      if ('error' in v) return bad(v.error)
      id = await insertJob('setup', v); name = '주 서버 구성'; details = v
      break
    }
    case 'reissue': {
      if (!configured) return bad('이중화가 구성되어 있지 않습니다', 409)
      const rep: any[] = await db.$queryRawUnsafe(`SELECT 1 FROM pg_stat_replication LIMIT 1`)
      if (rep.length) return bad('대기 서버가 이미 연결되어 있습니다', 409)
      id = await insertJob('reissue', {}); name = '새 등록 코드'; details = {}
      break
    }
    case 'join': {
      if (configured) return bad('이미 이중화가 구성된 서버입니다', 409)
      if (!isEnrollCode(body?.code)) return bad('등록 코드 형식이 아닙니다 (MHA1. 로 시작)')
      if (body?.confirm !== true) return bad('이 서버의 데이터가 주 서버 것으로 바뀐다는 데 동의가 필요합니다')
      id = await insertJob('join', { code: String(body.code).trim() }); name = '대기 서버 연결'; details = {}
      break
    }
    case 'uninstall': {
      if (!configured) return bad('이중화가 구성되어 있지 않습니다', 409)
      const rep: any[] = await db.$queryRawUnsafe(`SELECT 1 FROM pg_stat_replication WHERE state = 'streaming' LIMIT 1`)
      if (!rep.length) return bad('대기 서버가 복제받고 있지 않아 화면에서 해제할 수 없습니다 — 매뉴얼의 셸 해제 순서(대기 서버 먼저)를 따르세요', 409)
      id = await insertJob('uninstall', {}); name = '이중화 해제'; details = {}
      break
    }
    case 'provision': {
      if (configured) return bad('이미 이중화가 구성되어 있습니다', 409)
      const v = checkProvision(body || {})
      if ('error' in v) return bad(v.error)
      id = await insertJob('provision', { ...v, vmIp: v.vmIp.split('/')[0], vmUser: 'moavi' }, 'vm'); name = '대기 서버 VM 만들기'; details = v
      void runProvisionVm(id, v)
      break
    }
    default:
      return bad('알 수 없는 요청입니다')
  }
  await auditResource(action === 'uninstall' ? 'delete' : 'update', 'settings' as any, 'ha', 'moavi-ha', `${name} 요청`, { job: id, action, ...details }).catch(() => {})
  return NextResponse.json({ data: { id, state: action === 'provision' ? 'vm' : 'pending' } })
}

async function handlePost(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { action?: string; [k: string]: unknown }
  if (body.action && body.action !== 'switchover' && body.action !== 'resync') {
    try { return await handleJob(body.action, body) } catch (e: any) { return bad(String(e?.message || e), 500) }
  }
  const guard = await haWriteGuard()
  if (guard) return guard
  if (body.action !== 'switchover' && body.action !== 'resync') return bad('요청 종류(action)는 switchover 또는 resync 여야 합니다')
  if (!(await tableExists('moavi_ha_requests'))) return bad('이 서버에는 이중화가 구성되어 있지 않습니다', 409)
  // 다시 맞추기 요청은 복제로 대기 서버에 감 — 복제받는 대기 서버가 없으면 닿지 않으므로 받지 않음 (대기 서버에서 rejoin)
  if (body.action === 'resync') {
    const rep: any[] = await db.$queryRawUnsafe(`SELECT 1 FROM pg_stat_replication LIMIT 1`)
    if (!rep.length) return bad('복제받는 대기 서버가 없어 화면의 요청이 닿지 않습니다 — 대기 서버에서 sudo moavi-ha rejoin 을 실행하세요', 409)
  }
  // 이미 기다리는 같은 요청이 있으면 또 넣지 않음
  const pending: any[] = await db.$queryRawUnsafe(`SELECT id FROM moavi_ha_requests WHERE action = $1 AND state IN ('pending', 'running') AND at > now() - interval '10 minutes'`, body.action)
  if (pending.length) return NextResponse.json({ data: { id: Number(pending[0].id), state: 'pending' } })
  const by = await requester()
  const rows: any[] = await db.$queryRawUnsafe(`INSERT INTO moavi_ha_requests (action, requested_by) VALUES ($1, $2) RETURNING id`, body.action, by)
  await auditResource('update', 'settings' as any, 'ha', 'moavi-ha', body.action === 'switchover' ? 'switchover' : 'resync', { action: body.action }).catch(() => {})
  return NextResponse.json({ data: { id: Number(rows[0].id), state: 'pending' } })
}

// MOAVI: 성공한 작업은 위에서 스스로 감사 기록을 남김 — 권한 거절·검사 실패·오류처럼 그 전에 끝난 요청은 withAudit 이 실패로 남김
export const POST = withAudit({ category: 'ha', resourceType: 'moavi_ha' }, handlePost)
