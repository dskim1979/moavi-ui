// MOAVI 다른 하이퍼바이저(vCenter·Hyper-V·Nutanix·XCP-ng) 경보 확인·삭제 — MOAVI 안에서만 기록 (관리 서버 경보는 그대로)
//  POST ?action=ack|unack|delete|restore { items: [{ id, since, connectionId, name?, severity?, message? }] }
//  확인·확인 취소: 연결 보기 권한 · 삭제·되돌리기: 알림 관리 권한 — 이 테넌트의 연결 경보만, 한 건마다 감사 기록
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/hv/alarms/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'
import { hvRouteError } from '@/lib/moavi/hvRouteError' // MOAVI
import { withAudit } from '@/lib/audit/withAudit'
import { getServerSession } from 'next-auth'

import { authOptions } from '@/lib/auth/config'
import { audit } from '@/lib/audit'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { getCurrentTenantId, getSessionPrisma } from '@/lib/tenant'
import { HV_KINDS } from '@/lib/moavi/hv'
import { HV_ALARM_ACTIONS, saveHvAlarmAction, type HvAlarmAction } from '@/lib/moavi/hv/alarmAcks'

export const runtime = 'nodejs'

const PREFIX = 'vmw-'

async function handlePost(req: Request) {
  try {
    const action = new URL(req.url).searchParams.get('action') as HvAlarmAction
    if (!HV_ALARM_ACTIONS.includes(action)) return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
    const denied = await checkPermission(action === 'delete' || action === 'restore' ? PERMISSIONS.ALERTS_MANAGE : PERMISSIONS.CONNECTION_VIEW)
    if (denied) return denied
    const session = await getServerSession(authOptions)
    if (!session?.user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
    const body = await req.json().catch(() => ({}))
    const raw: any[] = Array.isArray(body?.items) ? body.items.slice(0, 1000) : []
    const items = raw
      .map(x => ({ id: String(x?.id ?? ''), since: String(x?.since ?? ''), connectionId: String(x?.connectionId ?? ''), name: String(x?.name ?? '').slice(0, 200), severity: String(x?.severity ?? ''), message: String(x?.message ?? '').slice(0, 300) }))
      .filter(x => x.connectionId && x.id.startsWith(`${PREFIX}${x.connectionId}-`))
    if (!items.length) return NextResponse.json({ ok: true, count: 0 })
    // 이 테넌트에 있는 하이퍼바이저 연결의 경보만
    const prisma = await getSessionPrisma()
    const conns = await prisma.connection.findMany({ where: { id: { in: [...new Set(items.map(i => i.connectionId))] }, type: { in: HV_KINDS } }, select: { id: true, name: true, type: true } })
    const byId = new Map(conns.map(c => [c.id, c]))
    const mine = items.filter(i => byId.has(i.connectionId))
    if (!mine.length) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const u = session.user as any
    const by = String(u?.email || u?.name || u?.id || 'unknown')
    const tenantId = await getCurrentTenantId()
    const done = await saveHvAlarmAction(tenantId, mine, action, by)
    const decision = { ack: 'acknowledged', unack: 'unacknowledged', delete: 'deleted', restore: 'restored' }[action]
    for (const id of done) {
      const i = mine.find(x => x.id === id)!
      const c = byId.get(i.connectionId)!
      await audit({
        action: action === 'delete' ? 'delete' : 'update', category: 'alerts', resourceType: 'moavi_hv_alarm', resourceId: id, resourceName: `${c.name} · ${i.name}`,
        details: { decision, connection: c.name, type: c.type, message: i.message, severity: i.severity, since: i.since },
      }).catch(() => {})
    }
    return NextResponse.json({ ok: true, count: done.length })
  } catch (e: any) {
    return hvRouteError(e) // MOAVI: 닿지 못하면 502 + 한국어
  }
}

// MOAVI: 성공한 작업은 위에서 스스로 감사 기록을 남김 — 권한 거절·검사 실패·오류처럼 그 전에 끝난 요청은 withAudit 이 실패로 남김
export const POST = withAudit({ category: 'alerts', resourceType: 'moavi_hv_alarm' }, handlePost)
