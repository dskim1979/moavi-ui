// MOAVI 관리 서버 이중화 (2대 액티브-스탠바이) — 설정 > 플랫폼 > 관리 서버 이중화
//  GET  : 상태 — 서버 도구(install/ha/moavi-ha)가 주 서버 DB 에 남긴 moavi_ha_status · moavi_ha_events, 그리고 pg_stat_replication(대기 서버 복제)
//  POST : { action: 'switchover' | 'resync' } — 요청을 moavi_ha_requests 에 남기면 서버 도구가 10초 안에 처리
//         (switchover: 주 서버의 도구, resync: 대기 서버의 도구 — 요청 표는 복제로 대기 서버에도 감)
//  읽기는 제공자 관리자만(라이선스가 끝나도 상태는 보이게), 요청은 Enterprise 추가 옵션(control_plane_ha) + 제공자 관리자
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/ha/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'
import { withAudit } from '@/lib/audit/withAudit'
import { getServerSession } from 'next-auth'

import { authOptions } from '@/lib/auth/config'
import { hasServerFeature } from '@/lib/auth/requireEnterprise'
import { auditResource } from '@/lib/audit'
import { prisma } from '@/lib/db/prisma'
import { Features } from '@/lib/license/features'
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

export async function GET() {
  const denied = await requireProviderAdmin(PERMISSIONS.ADMIN_SETTINGS)
  if (denied) return denied
  const licensed = await hasServerFeature(Features.HA)
  try {
    if (!(await tableExists('moavi_ha_status'))) return NextResponse.json({ data: { configured: false, licensed } })
    const [nodes, events, requests, replication]: any[][] = await Promise.all([
      db.$queryRawUnsafe(`SELECT node, role, keepalived, vip, vip_held, witness, witness_ok, peer, peer_ok, local_ip, needs_rejoin, version, updated_at FROM moavi_ha_status ORDER BY role, node`),
      db.$queryRawUnsafe(`SELECT id, at, node, kind, message FROM moavi_ha_events ORDER BY id DESC LIMIT 30`),
      db.$queryRawUnsafe(`SELECT id, at, action, requested_by, state, done_at, result FROM moavi_ha_requests ORDER BY id DESC LIMIT 5`),
      db.$queryRawUnsafe(`SELECT host(client_addr) AS client, state, sync_state,
          EXTRACT(EPOCH FROM replay_lag)::float8 AS replay_lag_sec,
          (pg_current_wal_lsn() - replay_lsn)::float8 AS lag_bytes, backend_start
        FROM pg_stat_replication`),
    ])
    const primary = nodes.find(n => n.role === 'primary') ?? null
    return NextResponse.json({
      data: {
        configured: nodes.length > 0,
        licensed,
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

async function handlePost(req: Request) {
  const guard = await haWriteGuard()
  if (guard) return guard
  const body = (await req.json().catch(() => ({}))) as { action?: string }
  if (body.action !== 'switchover' && body.action !== 'resync') return NextResponse.json({ error: 'action must be switchover or resync' }, { status: 400 })
  if (!(await tableExists('moavi_ha_requests'))) return NextResponse.json({ error: 'High availability is not configured on this installation' }, { status: 409 })
  // 이미 기다리는 같은 요청이 있으면 또 넣지 않음
  const pending: any[] = await db.$queryRawUnsafe(`SELECT id FROM moavi_ha_requests WHERE action = $1 AND state IN ('pending', 'running') AND at > now() - interval '10 minutes'`, body.action)
  if (pending.length) return NextResponse.json({ data: { id: Number(pending[0].id), state: 'pending' } })
  const session = await getServerSession(authOptions)
  const by = (session?.user as any)?.email || (session?.user as any)?.name || 'unknown'
  const rows: any[] = await db.$queryRawUnsafe(`INSERT INTO moavi_ha_requests (action, requested_by) VALUES ($1, $2) RETURNING id`, body.action, by)
  await auditResource('update', 'settings' as any, 'ha', 'moavi-ha', body.action === 'switchover' ? 'switchover' : 'resync', { action: body.action }).catch(() => {})
  return NextResponse.json({ data: { id: Number(rows[0].id), state: 'pending' } })
}

// MOAVI: 성공한 작업은 위에서 스스로 감사 기록을 남김 — 권한 거절·검사 실패·오류처럼 그 전에 끝난 요청은 withAudit 이 실패로 남김
export const POST = withAudit({ category: 'ha', resourceType: 'moavi_ha' }, handlePost)
